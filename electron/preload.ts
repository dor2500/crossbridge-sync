import { contextBridge, ipcRenderer } from 'electron';
import { PlatformOS, TransportMode } from './types';

contextBridge.exposeInMainWorld('crossbridge', {
  getSystemOverview: () => ipcRenderer.invoke('system:overview'),
  getPeers: () => ipcRenderer.invoke('peers:list'),
  addManualPeer: (ip: string, port: number) => ipcRenderer.invoke('peers:add-manual', ip, port),
  pairWithPeer: (ip: string, port: number, pin: string) => ipcRenderer.invoke('peers:pair', ip, port, pin),
  getFolderPresets: () => ipcRenderer.invoke('folders:presets'),
  pickCustomFolder: () => ipcRenderer.invoke('folders:pick-custom'),
  scanApps: (targetOs: PlatformOS) => ipcRenderer.invoke('apps:scan', targetOs),
  installApp: (packageId: string) => ipcRenderer.invoke('apps:install', packageId),
  startTransfer: (ip: string, port: number, pin: string, transport: TransportMode, paths: string[]) =>
    ipcRenderer.invoke('transfer:start', ip, port, pin, transport, paths),
  pauseTransfer: () => ipcRenderer.invoke('transfer:pause'),
  resumeTransfer: () => ipcRenderer.invoke('transfer:resume'),
  cancelTransfer: () => ipcRenderer.invoke('transfer:cancel'),
  getTelemetry: () => ipcRenderer.invoke('transfer:telemetry'),
  exportUsbStaging: (drivePath: string, paths: string[]) => ipcRenderer.invoke('usb:export-staging', drivePath, paths),
  importUsbStaging: (stagingDir: string) => ipcRenderer.invoke('usb:import-staging', stagingDir),
  onPeersUpdated: (cb: (peers: unknown[]) => void) => {
    const listener = (_event: unknown, peers: unknown[]) => cb(peers);
    ipcRenderer.on('peers:updated', listener);
    return () => ipcRenderer.off('peers:updated', listener);
  },
  onTelemetry: (cb: (telemetry: unknown) => void) => {
    const listener = (_event: unknown, data: unknown) => cb(data);
    ipcRenderer.on('transfer:telemetry-event', listener);
    return () => ipcRenderer.off('transfer:telemetry-event', listener);
  }
});
