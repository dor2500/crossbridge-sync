export type PlatformOS = 'win32' | 'darwin' | 'linux';
export type TransportMode = 'USB Direct' | 'LAN TCP' | 'USB Staging';

export interface NetworkInterfaceInfo {
  name: string;
  address: string;
  netmask: string;
  mac: string;
  isUsb: boolean;
  isLinkLocal: boolean;
  transportHint: TransportMode;
}

export interface DiscoveredPeer {
  id: string;
  hostname: string;
  os: PlatformOS;
  ip: string;
  port: number;
  transport: TransportMode;
  lastSeen: number;
  trusted: boolean;
}

export interface UserFolderPreset {
  id: string;
  label: string;
  path: string;
  exists: boolean;
  sizeBytes: number;
  fileCount: number;
  category: 'user' | 'browser' | 'custom';
}

export interface InstalledApp {
  id: string;
  name: string;
  version: string;
  publisher: string;
  source: 'registry' | 'winget' | 'brew' | 'applications' | 'dpkg' | 'flatpak';
  catalogId?: string;
  targetEquivalent?: {
    name: string;
    packageId: string;
    hasConfigMigration: boolean;
  };
}

export interface TransferFileItem {
  id: string;
  relativePath: string;
  absolutePath: string;
  sizeBytes: number;
  transferredBytes: number;
  sha256: string;
  status: 'queued' | 'transferring' | 'verifying' | 'completed' | 'failed' | 'paused';
  error?: string;
}

export interface TransferTelemetry {
  jobId: string;
  status: 'idle' | 'connecting' | 'transferring' | 'paused' | 'completed' | 'error';
  transport: TransportMode;
  targetPeer?: string;
  totalFiles: number;
  completedFiles: number;
  totalBytes: number;
  transferredBytes: number;
  speedBytesPerSec: number;
  etaSeconds: number;
  currentFile?: string;
  files: TransferFileItem[];
  message?: string;
}

export interface SystemOverview {
  hostname: string;
  os: PlatformOS;
  arch: string;
  pin: string;
  listenPort: number;
  interfaces: NetworkInterfaceInfo[];
  usbBridgeDetected: boolean;
  usbStorageDrives: { label: string; path: string }[];
  adbDevices: string[];
}
