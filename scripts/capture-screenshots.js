const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const assetsDir = path.join(__dirname, '..', 'assets');
const rendererIndex = path.join(__dirname, '..', 'dist-renderer', 'index.html');

ipcMain.handle('system:overview', () => ({
  hostname: os.hostname(),
  os: process.platform,
  arch: process.arch,
  pin: '482915',
  listenPort: 45450,
  interfaces: [
    { name: 'USB RNDIS Bridge', address: '169.254.112.44', netmask: '255.255.0.0', mac: '02:50:f2:00:01:02', isUsb: true, isLinkLocal: true, transportHint: 'USB Direct' },
    { name: 'Ethernet / Wi-Fi', address: '192.168.1.24', netmask: '255.255.255.0', mac: 'a4:bb:6d:11:22:33', isUsb: false, isLinkLocal: false, transportHint: 'LAN TCP' }
  ],
  usbBridgeDetected: true,
  usbStorageDrives: [{ label: 'MIGRATION_SSD (E:)', path: 'E:\\' }],
  adbDevices: []
}));

ipcMain.handle('peers:list', () => [
  { id: '169.254.112.90:45450', hostname: 'WORKSTATION-PRO', os: 'win32', ip: '169.254.112.90', port: 45450, transport: 'USB Direct', lastSeen: Date.now(), trusted: true },
  { id: '192.168.1.50:45450', hostname: 'MacBook-Pro-M3', os: 'darwin', ip: '192.168.1.50', port: 45450, transport: 'LAN TCP', lastSeen: Date.now(), trusted: false }
]);

ipcMain.handle('folders:presets', () => [
  { id: 'desktop', label: 'Desktop', path: 'C:\\Users\\Demo\\Desktop', exists: true, sizeBytes: 1450000000, fileCount: 142, category: 'user' },
  { id: 'documents', label: 'Documents', path: 'C:\\Users\\Demo\\Documents', exists: true, sizeBytes: 4820000000, fileCount: 680, category: 'user' },
  { id: 'downloads', label: 'Downloads', path: 'C:\\Users\\Demo\\Downloads', exists: true, sizeBytes: 8340000000, fileCount: 215, category: 'user' },
  { id: 'pictures', label: 'Pictures', path: 'C:\\Users\\Demo\\Pictures', exists: true, sizeBytes: 12400000000, fileCount: 1840, category: 'user' },
  { id: 'chrome-profile', label: 'Chrome Profile', path: 'C:\\Users\\Demo\\AppData\\Local\\Google\\Chrome\\User Data', exists: true, sizeBytes: 640000000, fileCount: 410, category: 'browser' },
  { id: 'zen-profile', label: 'Zen Browser Profiles', path: 'C:\\Users\\Demo\\AppData\\Roaming\\zen\\Profiles', exists: true, sizeBytes: 310000000, fileCount: 190, category: 'browser' }
]);

ipcMain.handle('transfer:telemetry', () => ({
  jobId: 'idle',
  status: 'idle',
  transport: 'USB Direct',
  totalFiles: 0,
  completedFiles: 0,
  totalBytes: 0,
  transferredBytes: 0,
  speedBytesPerSec: 0,
  etaSeconds: 0,
  files: []
}));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    show: false,
    backgroundColor: '#0F172A',
    webPreferences: {
      preload: path.join(__dirname, '..', 'dist-electron', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  await win.loadFile(rendererIndex);
  await new Promise((r) => setTimeout(r, 900));

  const img1 = await win.webContents.capturePage();
  fs.writeFileSync(path.join(assetsDir, 'screenshot-dashboard.png'), img1.toPNG());

  await win.webContents.executeJavaScript(`
    const buttons = Array.from(document.querySelectorAll('button'));
    const wizardBtn = buttons.find(b => b.textContent && b.textContent.includes('Migration Wizard'));
    if (wizardBtn) wizardBtn.click();
  `);
  await new Promise((r) => setTimeout(r, 500));

  const img2 = await win.webContents.capturePage();
  fs.writeFileSync(path.join(assetsDir, 'screenshot-migration.png'), img2.toPNG());

  app.exit(0);
});
