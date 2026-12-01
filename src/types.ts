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
  source: string;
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

export interface CrossBridgeAPI {
  getSystemOverview: () => Promise<SystemOverview>;
  getPeers: () => Promise<DiscoveredPeer[]>;
  addManualPeer: (ip: string, port: number) => Promise<DiscoveredPeer>;
  pairWithPeer: (ip: string, port: number, pin: string) => Promise<{ ok: boolean; message: string }>;
  getFolderPresets: () => Promise<UserFolderPreset[]>;
  pickCustomFolder: () => Promise<string[] | null>;
  scanApps: (targetOs: PlatformOS) => Promise<InstalledApp[]>;
  installApp: (packageId: string) => Promise<{ ok: boolean; output: string }>;
  startTransfer: (
    ip: string,
    port: number,
    pin: string,
    transport: TransportMode,
    paths: string[]
  ) => Promise<{ started: boolean }>;
  pauseTransfer: () => Promise<boolean>;
  resumeTransfer: () => Promise<boolean>;
  cancelTransfer: () => Promise<boolean>;
  getTelemetry: () => Promise<TransferTelemetry>;
  exportUsbStaging: (drivePath: string, paths: string[]) => Promise<{ ok: boolean; stagingDir: string; count: number }>;
  importUsbStaging: (stagingDir: string) => Promise<{ ok: boolean; importedCount: number; verifiedCount: number } | null>;
  onPeersUpdated: (cb: (peers: DiscoveredPeer[]) => void) => () => void;
  onTelemetry: (cb: (telemetry: TransferTelemetry) => void) => () => void;
}

declare global {
  interface Window {
    crossbridge: CrossBridgeAPI;
  }
}
