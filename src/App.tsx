import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Cable,
  CheckCircle2,
  Cpu,
  FolderOpen,
  HardDrive,
  Laptop,
  Network,
  Package,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Square,
  Usb,
  Wifi
} from 'lucide-react';
import {
  DiscoveredPeer,
  InstalledApp,
  PlatformOS,
  SystemOverview,
  TransferTelemetry,
  UserFolderPreset
} from './types';

type ActiveTab = 'hub' | 'wizard' | 'monitor';
type WizardSubTab = 'files' | 'apps' | 'usb';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function osLabel(osName: PlatformOS): string {
  if (osName === 'win32') return 'Windows';
  if (osName === 'darwin') return 'macOS';
  return 'Linux';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('hub');
  const [wizardTab, setWizardTab] = useState<WizardSubTab>('files');

  const [overview, setOverview] = useState<SystemOverview | null>(null);
  const [peers, setPeers] = useState<DiscoveredPeer[]>([]);
  const [selectedPeer, setSelectedPeer] = useState<DiscoveredPeer | null>(null);

  const [manualIp, setManualIp] = useState('192.168.1.50:45450');
  const [targetPin, setTargetPin] = useState('');
  const [pairMessage, setPairMessage] = useState<string | null>(null);

  const [folders, setFolders] = useState<UserFolderPreset[]>([]);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());

  const [targetOs, setTargetOs] = useState<PlatformOS>('win32');
  const [apps, setApps] = useState<InstalledApp[]>([]);
  const [scanningApps, setScanningApps] = useState(false);
  const [selectedAppIds, setSelectedAppIds] = useState<Set<string>>(new Set());
  const [appStatusMsg, setAppStatusMsg] = useState<string | null>(null);

  const [selectedDrive, setSelectedDrive] = useState('');
  const [usbStatusMsg, setUsbStatusMsg] = useState<string | null>(null);

  const [telemetry, setTelemetry] = useState<TransferTelemetry>({
    jobId: 'idle',
    status: 'idle',
    transport: 'LAN TCP',
    totalFiles: 0,
    completedFiles: 0,
    totalBytes: 0,
    transferredBytes: 0,
    speedBytesPerSec: 0,
    etaSeconds: 0,
    files: []
  });

  useEffect(() => {
    if (!window.crossbridge) return;

    const loadInitial = async () => {
      const [sys, initialPeers, presets, initialTelemetry] = await Promise.all([
        window.crossbridge.getSystemOverview(),
        window.crossbridge.getPeers(),
        window.crossbridge.getFolderPresets(),
        window.crossbridge.getTelemetry()
      ]);
      setOverview(sys);
      setPeers(initialPeers);
      setFolders(presets);
      setTelemetry(initialTelemetry);
      if (sys.usbStorageDrives.length > 0) {
        setSelectedDrive(sys.usbStorageDrives[0].path);
      }
    };

    loadInitial();
    const unsubPeers = window.crossbridge.onPeersUpdated((updated) => setPeers(updated));
    const unsubTelemetry = window.crossbridge.onTelemetry((data) => setTelemetry(data));

    return () => {
      unsubPeers();
      unsubTelemetry();
    };
  }, []);

  const refreshSystem = async () => {
    if (!window.crossbridge) return;
    const sys = await window.crossbridge.getSystemOverview();
    setOverview(sys);
    if (sys.usbStorageDrives.length > 0 && !selectedDrive) {
      setSelectedDrive(sys.usbStorageDrives[0].path);
    }
  };

  const handleAddManualPeer = async () => {
    const [ipPart, portPart] = manualIp.trim().split(':');
    if (!ipPart) return;
    const port = Number(portPart) || 45450;
    const peer = await window.crossbridge.addManualPeer(ipPart, port);
    setSelectedPeer(peer);
    setPairMessage(`Added ${peer.ip}:${peer.port}. Enter target 6-digit PIN to pair.`);
  };

  const handlePairPeer = async () => {
    if (!selectedPeer || targetPin.trim().length !== 6) {
      setPairMessage('Select a peer and enter a valid 6-digit PIN.');
      return;
    }
    const res = await window.crossbridge.pairWithPeer(selectedPeer.ip, selectedPeer.port, targetPin.trim());
    setPairMessage(res.message);
    if (res.ok) {
      setSelectedPeer({ ...selectedPeer, trusted: true });
    }
  };

  const togglePath = (p: string) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  };

  const handlePickCustomFolder = async () => {
    const picked = await window.crossbridge.pickCustomFolder();
    if (!picked || picked.length === 0) return;
    const newPresets: UserFolderPreset[] = picked.map((p, i) => ({
      id: `custom-${Date.now()}-${i}`,
      label: p.split(/[\\/]/).pop() || p,
      path: p,
      exists: true,
      sizeBytes: 0,
      fileCount: 0,
      category: 'custom'
    }));
    setFolders((prev) => [...prev, ...newPresets]);
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      picked.forEach((p) => next.add(p));
      return next;
    });
  };

  const handleScanApps = async (osOverride?: PlatformOS) => {
    const target = osOverride || targetOs;
    setScanningApps(true);
    setAppStatusMsg(null);
    try {
      const scanned = await window.crossbridge.scanApps(target);
      setApps(scanned);
    } finally {
      setScanningApps(false);
    }
  };

  const handleInstallSelectedApps = async () => {
    const targets = apps.filter((a) => selectedAppIds.has(a.id) && a.targetEquivalent);
    if (targets.length === 0) return;
    setAppStatusMsg(`Installing ${targets.length} mapped package(s) via native package manager...`);
    let successCount = 0;
    for (const app of targets) {
      if (!app.targetEquivalent) continue;
      const res = await window.crossbridge.installApp(app.targetEquivalent.packageId);
      if (res.ok) successCount++;
    }
    setAppStatusMsg(`Completed: ${successCount}/${targets.length} packages installed.`);
  };

  const handleStartTransfer = async () => {
    if (!selectedPeer || selectedPaths.size === 0) return;
    await window.crossbridge.startTransfer(
      selectedPeer.ip,
      selectedPeer.port,
      targetPin.trim() || overview?.pin || '000000',
      selectedPeer.transport,
      Array.from(selectedPaths)
    );
    setActiveTab('monitor');
  };

  const handleExportUsbStaging = async () => {
    if (!selectedDrive || selectedPaths.size === 0) {
      setUsbStatusMsg('Select a removable USB drive and at least one folder in Files & Folders.');
      return;
    }
    setUsbStatusMsg('Exporting payload & SHA-256 manifest to USB drive...');
    const res = await window.crossbridge.exportUsbStaging(selectedDrive, Array.from(selectedPaths));
    setUsbStatusMsg(`Exported ${res.count} files to ${res.stagingDir}`);
  };

  const handleImportUsbStaging = async () => {
    setUsbStatusMsg('Select CrossBridge_Staging folder...');
    const res = await window.crossbridge.importUsbStaging('');
    if (res) {
      setUsbStatusMsg(`Imported ${res.importedCount} files (${res.verifiedCount} SHA-256 verified).`);
    } else {
      setUsbStatusMsg(null);
    }
  };

  const progressPct = useMemo(() => {
    if (!telemetry.totalBytes) return 0;
    return Math.min(100, Math.round((telemetry.transferredBytes / telemetry.totalBytes) * 100));
  }, [telemetry]);

  return (
    <div className="min-h-screen bg-[#0F172A] text-slate-100 flex flex-col">
      {/* Top Header */}
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center">
            <Cable className="w-5 h-5 text-[#38BDF8]" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-white">CrossBridge Sync</h1>
            <p className="text-xs text-slate-400">Cross-Platform PC-to-PC File & App Migration</p>
          </div>
        </div>

        <nav className="flex items-center gap-2 bg-slate-950/70 p-1 rounded-xl border border-slate-800">
          <button
            onClick={() => setActiveTab('hub')}
            className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition ${
              activeTab === 'hub' ? 'bg-[#38BDF8] text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Network className="w-4 h-4" />
            Connection Hub
          </button>
          <button
            onClick={() => setActiveTab('wizard')}
            className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition ${
              activeTab === 'wizard' ? 'bg-[#38BDF8] text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            <FolderOpen className="w-4 h-4" />
            Migration Wizard
          </button>
          <button
            onClick={() => setActiveTab('monitor')}
            className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition ${
              activeTab === 'monitor' ? 'bg-[#38BDF8] text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Activity className="w-4 h-4" />
            Live Monitor
          </button>
        </nav>

        <div className="flex items-center gap-3">
          {overview && (
            <div className="text-right">
              <div className="text-xs text-slate-400">Local Pairing PIN</div>
              <div className="font-mono text-sm font-bold text-[#38BDF8] tracking-widest">{overview.pin}</div>
            </div>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 p-6 max-w-7xl w-full mx-auto space-y-6">
        {activeTab === 'hub' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Local Machine & Interfaces */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-white flex items-center gap-2">
                  <Laptop className="w-4 h-4 text-[#38BDF8]" />
                  This Computer
                </h2>
                <button
                  onClick={refreshSystem}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                  title="Refresh network & USB interfaces"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>

              {overview && (
                <div className="space-y-3 text-sm">
                  <div className="flex justify-between py-1.5 border-b border-slate-800">
                    <span className="text-slate-400">Hostname</span>
                    <span className="font-medium text-white">{overview.hostname}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-slate-800">
                    <span className="text-slate-400">OS / Arch</span>
                    <span className="font-medium text-white">
                      {osLabel(overview.os)} ({overview.arch})
                    </span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-slate-800">
                    <span className="text-slate-400">USB Direct Link</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                        overview.usbBridgeDetected
                          ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {overview.usbBridgeDetected ? 'USB NIC Active' : 'Standby'}
                    </span>
                  </div>

                  <div className="pt-2">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                      Active Network Interfaces
                    </div>
                    <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                      {overview.interfaces.map((iface, idx) => (
                        <div
                          key={`${iface.name}-${idx}`}
                          className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center justify-between"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-200 truncate">{iface.name}</div>
                            <div className="text-xs font-mono text-slate-400">{iface.address}</div>
                          </div>
                          <span
                            className={`text-[11px] px-2 py-0.5 rounded-md font-medium shrink-0 ${
                              iface.isUsb
                                ? 'bg-sky-500/15 text-[#38BDF8] border border-sky-400/30'
                                : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            {iface.transportHint}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Discovered Peers & Direct IP */}
            <div className="lg:col-span-2 bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-semibold text-white flex items-center gap-2">
                    <Wifi className="w-4 h-4 text-[#38BDF8]" />
                    Discovered Peers (mDNS / UDP & USB Direct)
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Peers on your LAN or USB-to-USB bridge appear automatically.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={manualIp}
                    onChange={(e) => setManualIp(e.target.value)}
                    placeholder="192.168.1.50:45450"
                    className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-sm font-mono text-white focus:outline-none focus:border-[#38BDF8]"
                  />
                  <button
                    onClick={handleAddManualPeer}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm font-medium text-white flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4 text-[#38BDF8]" />
                    Direct IP
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {peers.length === 0 ? (
                  <div className="col-span-2 py-12 text-center border border-dashed border-slate-800 rounded-xl text-slate-400 text-sm">
                    Listening for CrossBridge peers on UDP 45451... Or enter a target IP above.
                  </div>
                ) : (
                  peers.map((peer) => {
                    const isSelected = selectedPeer?.id === peer.id;
                    return (
                      <button
                        key={peer.id}
                        onClick={() => setSelectedPeer(peer)}
                        className={`text-left p-4 rounded-xl border transition ${
                          isSelected
                            ? 'bg-sky-500/10 border-[#38BDF8]'
                            : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-white">{peer.hostname}</span>
                          <span
                            className={`text-xs px-2 py-0.5 rounded-full font-medium flex items-center gap-1 ${
                              peer.transport === 'USB Direct'
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-sky-500/15 text-[#38BDF8]'
                            }`}
                          >
                            {peer.transport === 'USB Direct' ? <Usb className="w-3 h-3" /> : <Wifi className="w-3 h-3" />}
                            {peer.transport}
                          </span>
                        </div>
                        <div className="mt-2 flex items-center justify-between text-xs text-slate-400">
                          <span className="font-mono">
                            {peer.ip}:{peer.port}
                          </span>
                          <span>{osLabel(peer.os)}</span>
                        </div>
                        {peer.trusted && (
                          <div className="mt-2 text-xs text-emerald-400 flex items-center gap-1">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            Paired & Trusted
                          </div>
                        )}
                      </button>
                    );
                  })
                )}
              </div>

              {/* Pairing Bar */}
              {selectedPeer && (
                <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-white">
                      Pair with {selectedPeer.hostname} ({selectedPeer.ip})
                    </div>
                    {pairMessage && <div className="text-xs text-[#38BDF8] mt-0.5">{pairMessage}</div>}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={6}
                      value={targetPin}
                      onChange={(e) => setTargetPin(e.target.value)}
                      placeholder="6-digit PIN"
                      className="w-32 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-sm font-mono text-center tracking-widest text-white focus:outline-none focus:border-[#38BDF8]"
                    />
                    <button
                      onClick={handlePairPeer}
                      className="px-4 py-1.5 rounded-lg bg-[#38BDF8] hover:bg-sky-300 text-slate-950 font-semibold text-sm"
                    >
                      Verify & Pair
                    </button>
                    <button
                      onClick={() => setActiveTab('wizard')}
                      className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-medium text-sm"
                    >
                      Select Data →
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'wizard' && (
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setWizardTab('files')}
                  className={`px-4 py-2 rounded-lg text-sm font-medium ${
                    wizardTab === 'files' ? 'bg-sky-500/20 text-[#38BDF8] border border-sky-400/30' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Files & Browser Profiles
                </button>
                <button
                  onClick={() => setWizardTab('apps')}
                  className={`px-4 py-2 rounded-lg text-sm font-medium ${
                    wizardTab === 'apps' ? 'bg-sky-500/20 text-[#38BDF8] border border-sky-400/30' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Installed Software & Cross-OS Mapping
                </button>
                <button
                  onClick={() => setWizardTab('usb')}
                  className={`px-4 py-2 rounded-lg text-sm font-medium ${
                    wizardTab === 'usb' ? 'bg-sky-500/20 text-[#38BDF8] border border-sky-400/30' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  USB Staging (Offline Fallback)
                </button>
              </div>

              <button
                onClick={handleStartTransfer}
                disabled={!selectedPeer || selectedPaths.size === 0}
                className="px-5 py-2 rounded-xl bg-[#38BDF8] hover:bg-sky-300 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-semibold text-sm flex items-center gap-2"
              >
                <Send className="w-4 h-4" />
                Start Migration ({selectedPaths.size} selected)
              </button>
            </div>

            {wizardTab === 'files' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-slate-400">
                    Select user libraries, browser profiles (Chrome, Edge, Firefox, Zen), or custom directories.
                  </p>
                  <button
                    onClick={handlePickCustomFolder}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm text-white flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4 text-[#38BDF8]" />
                    Add Custom Folder
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {folders.map((folder) => {
                    const checked = selectedPaths.has(folder.path);
                    return (
                      <label
                        key={folder.id}
                        className={`p-4 rounded-xl border cursor-pointer flex items-start gap-3 transition ${
                          !folder.exists
                            ? 'opacity-45 bg-slate-950/30 border-slate-800/60 cursor-not-allowed'
                            : checked
                            ? 'bg-sky-500/10 border-[#38BDF8]'
                            : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={!folder.exists}
                          checked={checked}
                          onChange={() => togglePath(folder.path)}
                          className="mt-1 accent-[#38BDF8]"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-white text-sm">{folder.label}</span>
                            <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 uppercase">
                              {folder.category}
                            </span>
                          </div>
                          <div className="text-xs text-slate-400 truncate mt-1" title={folder.path}>
                            {folder.path}
                          </div>
                          <div className="text-xs text-slate-500 mt-1">
                            {folder.exists ? `${folder.fileCount} sampled files • ${formatBytes(folder.sizeBytes)}` : 'Not found'}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {wizardTab === 'apps' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="text-sm text-slate-300">Target OS:</span>
                    <select
                      value={targetOs}
                      onChange={(e) => {
                        const val = e.target.value as PlatformOS;
                        setTargetOs(val);
                        handleScanApps(val);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white"
                    >
                      <option value="win32">Windows (winget)</option>
                      <option value="darwin">macOS (Homebrew)</option>
                      <option value="linux">Linux (Flatpak)</option>
                    </select>
                    <button
                      onClick={() => handleScanApps()}
                      disabled={scanningApps}
                      className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm font-medium text-white flex items-center gap-2"
                    >
                      <Cpu className="w-4 h-4 text-[#38BDF8]" />
                      {scanningApps ? 'Scanning...' : 'Scan Installed Software'}
                    </button>
                  </div>

                  <button
                    onClick={handleInstallSelectedApps}
                    disabled={selectedAppIds.size === 0}
                    className="px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-semibold text-sm flex items-center gap-1.5"
                  >
                    <Package className="w-4 h-4" />
                    Install Mapped Equivalents ({selectedAppIds.size})
                  </button>
                </div>

                {appStatusMsg && (
                  <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-400/30 text-sm text-[#38BDF8]">
                    {appStatusMsg}
                  </div>
                )}

                <div className="border border-slate-800 rounded-xl overflow-hidden">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-950 text-slate-400 text-xs uppercase">
                      <tr>
                        <th className="p-3 w-10">Pick</th>
                        <th className="p-3">Source Application</th>
                        <th className="p-3">Version</th>
                        <th className="p-3">Target OS Equivalent</th>
                        <th className="p-3">Package ID</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {apps.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="p-8 text-center text-slate-400">
                            Click "Scan Installed Software" to inspect local apps and resolve cross-OS equivalents.
                          </td>
                        </tr>
                      ) : (
                        apps.slice(0, 60).map((app) => (
                          <tr key={app.id} className="hover:bg-slate-800/40">
                            <td className="p-3">
                              <input
                                type="checkbox"
                                disabled={!app.targetEquivalent}
                                checked={selectedAppIds.has(app.id)}
                                onChange={() => {
                                  setSelectedAppIds((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(app.id)) next.delete(app.id);
                                    else next.add(app.id);
                                    return next;
                                  });
                                }}
                                className="accent-[#38BDF8]"
                              />
                            </td>
                            <td className="p-3 font-medium text-white">{app.name}</td>
                            <td className="p-3 text-slate-400 font-mono text-xs">{app.version}</td>
                            <td className="p-3">
                              {app.targetEquivalent ? (
                                <span className="text-emerald-400 font-medium">{app.targetEquivalent.name}</span>
                              ) : (
                                <span className="text-slate-500">Manual / No Mapping</span>
                              )}
                            </td>
                            <td className="p-3 font-mono text-xs text-[#38BDF8]">
                              {app.targetEquivalent?.packageId || '—'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {wizardTab === 'usb' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="p-5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-4">
                  <h3 className="font-semibold text-white flex items-center gap-2">
                    <HardDrive className="w-4 h-4 text-[#38BDF8]" />
                    Export to USB Storage Staging
                  </h3>
                  <p className="text-xs text-slate-400">
                    Use when transferring via a USB flash drive or external SSD without a USB-to-USB bridge cable.
                  </p>
                  <select
                    value={selectedDrive}
                    onChange={(e) => setSelectedDrive(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-sm text-white"
                  >
                    {overview?.usbStorageDrives.length ? (
                      overview.usbStorageDrives.map((d) => (
                        <option key={d.path} value={d.path}>
                          {d.label}
                        </option>
                      ))
                    ) : (
                      <option value="">No removable USB drives detected</option>
                    )}
                  </select>
                  <button
                    onClick={handleExportUsbStaging}
                    className="w-full py-2 rounded-lg bg-[#38BDF8] hover:bg-sky-300 text-slate-950 font-semibold text-sm"
                  >
                    Export Selected Files + SHA-256 Manifest
                  </button>
                </div>

                <div className="p-5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-4">
                  <h3 className="font-semibold text-white flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    Import & Verify from USB Staging
                  </h3>
                  <p className="text-xs text-slate-400">
                    Select a <code className="text-sky-300">CrossBridge_Staging</code> folder on the target PC to
                    restore files and verify every SHA-256 checksum.
                  </p>
                  <button
                    onClick={handleImportUsbStaging}
                    className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-semibold text-sm"
                  >
                    Choose Staging Folder & Import
                  </button>
                </div>

                {usbStatusMsg && (
                  <div className="md:col-span-2 p-3 rounded-xl bg-sky-500/10 border border-sky-400/30 text-sm text-[#38BDF8]">
                    {usbStatusMsg}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'monitor' && (
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-3">
                  <h2 className="text-lg font-semibold text-white">Live Transfer Telemetry</h2>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-sky-500/15 text-[#38BDF8] border border-sky-400/30">
                    {telemetry.transport}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-800 text-slate-200 uppercase">
                    {telemetry.status}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  {telemetry.currentFile ? `Transferring: ${telemetry.currentFile}` : telemetry.message || 'Ready for transfer'}
                </p>
              </div>

              <div className="flex items-center gap-2">
                {telemetry.status === 'transferring' && (
                  <button
                    onClick={() => window.crossbridge.pauseTransfer()}
                    className="px-3 py-1.5 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/30 text-sm flex items-center gap-1.5"
                  >
                    <Pause className="w-4 h-4" />
                    Pause
                  </button>
                )}
                {telemetry.status === 'paused' && (
                  <button
                    onClick={() => window.crossbridge.resumeTransfer()}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-sm flex items-center gap-1.5"
                  >
                    <Play className="w-4 h-4" />
                    Resume
                  </button>
                )}
                {(telemetry.status === 'transferring' || telemetry.status === 'paused') && (
                  <button
                    onClick={() => window.crossbridge.cancelTransfer()}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/20 text-rose-300 border border-rose-500/30 text-sm flex items-center gap-1.5"
                  >
                    <Square className="w-4 h-4" />
                    Cancel
                  </button>
                )}
              </div>
            </div>

            {/* Stats Grid */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800">
                <div className="text-xs text-slate-400">Progress</div>
                <div className="text-2xl font-bold text-white mt-1">{progressPct}%</div>
                <div className="text-xs text-slate-500 mt-1">
                  {formatBytes(telemetry.transferredBytes)} / {formatBytes(telemetry.totalBytes)}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800">
                <div className="text-xs text-slate-400">Throughput</div>
                <div className="text-2xl font-bold text-[#38BDF8] mt-1">
                  {(telemetry.speedBytesPerSec / (1024 * 1024)).toFixed(1)} MB/s
                </div>
                <div className="text-xs text-slate-500 mt-1">256 KB Chunked Stream</div>
              </div>
              <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800">
                <div className="text-xs text-slate-400">ETA</div>
                <div className="text-2xl font-bold text-white mt-1">{telemetry.etaSeconds}s</div>
                <div className="text-xs text-slate-500 mt-1">Estimated Remaining</div>
              </div>
              <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800">
                <div className="text-xs text-slate-400">Files Verified</div>
                <div className="text-2xl font-bold text-emerald-400 mt-1">
                  {telemetry.completedFiles} / {telemetry.totalFiles}
                </div>
                <div className="text-xs text-slate-500 mt-1">SHA-256 Integrity</div>
              </div>
            </div>

            {/* Progress Bar */}
            <div className="w-full h-3 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
              <div
                className="h-full bg-gradient-to-r from-sky-500 to-[#38BDF8] transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            {/* File Queue */}
            <div className="border border-slate-800 rounded-xl overflow-hidden max-h-72 overflow-y-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-950 text-slate-400 text-xs uppercase sticky top-0">
                  <tr>
                    <th className="p-3">File</th>
                    <th className="p-3">Size</th>
                    <th className="p-3">SHA-256</th>
                    <th className="p-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {telemetry.files.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="p-8 text-center text-slate-400">
                        No active transfer job.
                      </td>
                    </tr>
                  ) : (
                    telemetry.files.map((f) => (
                      <tr key={f.id}>
                        <td className="p-3 font-mono text-xs text-slate-200 truncate max-w-xs">{f.relativePath}</td>
                        <td className="p-3 text-xs text-slate-400">{formatBytes(f.sizeBytes)}</td>
                        <td className="p-3 font-mono text-xs text-slate-500">
                          {f.sha256 ? `${f.sha256.slice(0, 14)}...` : 'Pending'}
                        </td>
                        <td className="p-3">
                          <span
                            className={`text-xs px-2 py-0.5 rounded-full font-medium inline-flex items-center gap-1 ${
                              f.status === 'completed'
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : f.status === 'failed'
                                ? 'bg-rose-500/15 text-rose-400'
                                : 'bg-sky-500/15 text-[#38BDF8]'
                            }`}
                          >
                            {f.status === 'completed' && <CheckCircle2 className="w-3 h-3" />}
                            {f.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
