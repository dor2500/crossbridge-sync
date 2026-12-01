import os from 'os';
import dgram from 'dgram';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { EventEmitter } from 'events';
import { DiscoveredPeer, NetworkInterfaceInfo, PlatformOS, TransportMode } from './types';

const execFileAsync = promisify(execFile);

export const DISCOVERY_PORT = 45451;
export const TRANSFER_PORT = 45450;
const MDNS_ADDR = '224.0.0.251';

const USB_NAME_PATTERNS = [
  /usb/i,
  /rndis/i,
  /ncm/i,
  /ecm/i,
  /gadget/i,
  /tether/i,
  /apple mobile/i,
  /android/i,
  /remote ndis/i,
  /bridge/i
];

export function isUsbInterface(name: string, address: string): boolean {
  if (address.startsWith('169.254.')) return true;
  if (address.startsWith('192.168.42.') || address.startsWith('172.20.10.')) return true;
  return USB_NAME_PATTERNS.some((re) => re.test(name));
}

export function getLocalInterfaces(): NetworkInterfaceInfo[] {
  const raw = os.networkInterfaces();
  const list: NetworkInterfaceInfo[] = [];

  for (const [name, addrs] of Object.entries(raw)) {
    if (!addrs) continue;
    for (const info of addrs) {
      if (info.family !== 'IPv4' || info.internal) continue;
      const isLinkLocal = info.address.startsWith('169.254.');
      const isUsb = isUsbInterface(name, info.address);
      const transportHint: TransportMode = isUsb ? 'USB Direct' : 'LAN TCP';
      list.push({
        name,
        address: info.address,
        netmask: info.netmask,
        mac: info.mac,
        isUsb,
        isLinkLocal,
        transportHint
      });
    }
  }

  // Prioritize USB Direct interfaces first, then LAN
  return list.sort((a, b) => Number(b.isUsb) - Number(a.isUsb));
}

export async function getUsbStorageAndAdb(): Promise<{
  usbStorageDrives: { label: string; path: string }[];
  adbDevices: string[];
}> {
  const usbStorageDrives: { label: string; path: string }[] = [];
  const adbDevices: string[] = [];

  if (process.platform === 'win32') {
    try {
      const { stdout } = await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-Command',
          'Get-CimInstance Win32_LogicalDisk -Filter "DriveType=2" | Select-Object DeviceID, VolumeName | ConvertTo-Json -Compress'
        ],
        { timeout: 3000 }
      );
      const trimmed = stdout.trim();
      if (trimmed) {
        const parsed = JSON.parse(trimmed);
        const items = Array.isArray(parsed) ? parsed : [parsed];
        for (const d of items) {
          if (d?.DeviceID) {
            usbStorageDrives.push({
              label: d.VolumeName ? `${d.VolumeName} (${d.DeviceID})` : `Removable Drive (${d.DeviceID})`,
              path: `${d.DeviceID}\\`
            });
          }
        }
      }
    } catch {
      // Ignore if WMI query fails
    }
  } else if (process.platform === 'darwin') {
    try {
      const { stdout } = await execFileAsync('ls', ['/Volumes'], { timeout: 2000 });
      for (const vol of stdout.split('\n').map((s) => s.trim()).filter(Boolean)) {
        if (vol !== 'Macintosh HD') {
          usbStorageDrives.push({ label: vol, path: `/Volumes/${vol}` });
        }
      }
    } catch {
      // Ignore
    }
  } else {
    try {
      const user = os.userInfo().username;
      const { stdout } = await execFileAsync('ls', [`/media/${user}`], { timeout: 2000 });
      for (const vol of stdout.split('\n').map((s) => s.trim()).filter(Boolean)) {
        usbStorageDrives.push({ label: vol, path: `/media/${user}/${vol}` });
      }
    } catch {
      // Ignore
    }
  }

  try {
    const { stdout } = await execFileAsync('adb', ['devices'], { timeout: 2000 });
    const lines = stdout.split('\n').slice(1);
    for (const line of lines) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 2 && parts[1] === 'device') {
        adbDevices.push(parts[0]);
      }
    }
  } catch {
    // ADB not installed or no devices
  }

  return { usbStorageDrives, adbDevices };
}

function computeBroadcastAddress(ip: string, netmask: string): string {
  const ipParts = ip.split('.').map(Number);
  const maskParts = netmask.split('.').map(Number);
  if (ipParts.length !== 4 || maskParts.length !== 4) return '255.255.255.255';
  return ipParts.map((part, idx) => (part | (~maskParts[idx] & 255)) >>> 0).join('.');
}

export class DiscoveryService extends EventEmitter {
  private socket: dgram.Socket | null = null;
  private timer: NodeJS.Timeout | null = null;
  private peers = new Map<string, DiscoveredPeer>();
  private instanceId = `${os.hostname()}-${process.pid}`;

  start(): void {
    if (this.socket) return;
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });

    sock.on('error', (err) => {
      console.error('[Discovery] UDP error:', err.message);
    });

    sock.on('message', (msg, rinfo) => {
      try {
        const packet = JSON.parse(msg.toString('utf8'));
        if (packet?.magic !== 'CROSSBRIDGE_V1') return;
        if (packet.instanceId === this.instanceId) return;

        const isUsb = isUsbInterface('', rinfo.address) || packet.transport === 'USB Direct';
        const peerId = `${rinfo.address}:${packet.port || TRANSFER_PORT}`;
        const existing = this.peers.get(peerId);

        this.peers.set(peerId, {
          id: peerId,
          hostname: String(packet.hostname || rinfo.address),
          os: (packet.os as PlatformOS) || 'win32',
          ip: rinfo.address,
          port: Number(packet.port) || TRANSFER_PORT,
          transport: isUsb ? 'USB Direct' : 'LAN TCP',
          lastSeen: Date.now(),
          trusted: existing?.trusted ?? false
        });

        this.emit('peers-updated', this.getPeers());
      } catch {
        // Ignore malformed packets
      }
    });

    sock.bind(DISCOVERY_PORT, () => {
      try {
        sock.setBroadcast(true);
        sock.addMembership(MDNS_ADDR);
      } catch {
        // Multicast membership may fail on restricted adapters
      }
      this.broadcastPresence();
    });

    this.socket = sock;
    this.timer = setInterval(() => {
      this.broadcastPresence();
      this.pruneStalePeers();
    }, 3000);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.socket) {
      try {
        this.socket.close();
      } catch {
        // Ignore
      }
      this.socket = null;
    }
  }

  getPeers(): DiscoveredPeer[] {
    return Array.from(this.peers.values()).sort((a, b) => {
      if (a.transport !== b.transport) {
        return a.transport === 'USB Direct' ? -1 : 1;
      }
      return a.hostname.localeCompare(b.hostname);
    });
  }

  markTrusted(peerId: string): void {
    const peer = this.peers.get(peerId);
    if (peer) {
      peer.trusted = true;
      this.emit('peers-updated', this.getPeers());
    }
  }

  addManualPeer(ip: string, port: number, hostname?: string, osName: PlatformOS = 'win32'): DiscoveredPeer {
    const peerId = `${ip}:${port}`;
    const isUsb = isUsbInterface('', ip);
    const peer: DiscoveredPeer = {
      id: peerId,
      hostname: hostname || ip,
      os: osName,
      ip,
      port,
      transport: isUsb ? 'USB Direct' : 'LAN TCP',
      lastSeen: Date.now(),
      trusted: false
    };
    this.peers.set(peerId, peer);
    this.emit('peers-updated', this.getPeers());
    return peer;
  }

  private broadcastPresence(): void {
    if (!this.socket) return;
    const interfaces = getLocalInterfaces();
    const hasUsb = interfaces.some((i) => i.isUsb);

    const payload = Buffer.from(
      JSON.stringify({
        magic: 'CROSSBRIDGE_V1',
        instanceId: this.instanceId,
        hostname: os.hostname(),
        os: process.platform,
        port: TRANSFER_PORT,
        transport: hasUsb ? 'USB Direct' : 'LAN TCP'
      })
    );

    const targets = new Set<string>(['255.255.255.255', MDNS_ADDR]);
    for (const iface of interfaces) {
      targets.add(computeBroadcastAddress(iface.address, iface.netmask));
    }

    for (const addr of targets) {
      this.socket.send(payload, 0, payload.length, DISCOVERY_PORT, addr, () => {
        // Ignore send errors on down interfaces
      });
    }
  }

  private pruneStalePeers(): void {
    const now = Date.now();
    let changed = false;
    for (const [id, peer] of this.peers.entries()) {
      if (now - peer.lastSeen > 15000 && !peer.trusted) {
        this.peers.delete(id);
        changed = true;
      }
    }
    if (changed) {
      this.emit('peers-updated', this.getPeers());
    }
  }
}
