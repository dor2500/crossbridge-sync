import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import os from 'os';
import path from 'path';
import { DiscoveryService, getLocalInterfaces, getUsbStorageAndAdb, TRANSFER_PORT } from './discovery';
import { TransferEngine } from './transfer';
import { APP_CATALOG, getUserFolderPresets, installPackageOnLocalOS, scanInstalledApps } from './apps';
import { PlatformOS, SystemOverview, TransportMode } from './types';

const isSmokeTest = process.argv.includes('--smoke-test');

const discovery = new DiscoveryService();
const transfer = new TransferEngine();
let mainWindow: BrowserWindow | null = null;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: '#0F172A',
    title: 'CrossBridge Sync',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist-renderer', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpc(): void {
  ipcMain.handle('system:overview', async (): Promise<SystemOverview> => {
    const interfaces = getLocalInterfaces();
    const { usbStorageDrives, adbDevices } = await getUsbStorageAndAdb();
    return {
      hostname: os.hostname(),
      os: process.platform as PlatformOS,
      arch: process.arch,
      pin: transfer.getPin(),
      listenPort: TRANSFER_PORT,
      interfaces,
      usbBridgeDetected: interfaces.some((i) => i.isUsb),
      usbStorageDrives,
      adbDevices
    };
  });

  ipcMain.handle('peers:list', () => discovery.getPeers());

  ipcMain.handle('peers:add-manual', (_e, ip: string, port: number) => {
    return discovery.addManualPeer(ip, port || TRANSFER_PORT);
  });

  ipcMain.handle('peers:pair', async (_e, ip: string, port: number, pin: string) => {
    const res = await transfer.pairWithPeer(ip, port || TRANSFER_PORT, pin);
    if (res.ok) {
      discovery.markTrusted(`${ip}:${port || TRANSFER_PORT}`);
    }
    return res;
  });

  ipcMain.handle('folders:presets', () => getUserFolderPresets());

  ipcMain.handle('folders:pick-custom', async () => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory', 'multiSelections']
    });
    if (result.canceled) return [];
    return result.filePaths;
  });

  ipcMain.handle('apps:scan', (_e, targetOs: PlatformOS) => scanInstalledApps(targetOs));

  ipcMain.handle('apps:install', (_e, packageId: string) => installPackageOnLocalOS(packageId));

  ipcMain.handle(
    'transfer:start',
    async (_e, ip: string, port: number, pin: string, transport: TransportMode, paths: string[]) => {
      transfer.startTransfer(ip, port || TRANSFER_PORT, pin, transport, paths).catch((err) => {
        console.error('[Transfer] Fatal error:', err);
      });
      return { started: true };
    }
  );

  ipcMain.handle('transfer:pause', () => {
    transfer.pauseTransfer();
    return true;
  });

  ipcMain.handle('transfer:resume', () => {
    transfer.resumeTransfer();
    return true;
  });

  ipcMain.handle('transfer:cancel', () => {
    transfer.cancelTransfer();
    return true;
  });

  ipcMain.handle('transfer:telemetry', () => transfer.getTelemetry());

  ipcMain.handle('usb:export-staging', (_e, drivePath: string, paths: string[]) =>
    transfer.exportUsbStaging(drivePath, paths)
  );

  ipcMain.handle('usb:import-staging', async () => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory'],
      title: 'Select CrossBridge_Staging folder on USB drive'
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return transfer.importUsbStaging(result.filePaths[0]);
  });

  discovery.on('peers-updated', (peers) => {
    mainWindow?.webContents.send('peers:updated', peers);
  });

  transfer.on('telemetry', (data) => {
    mainWindow?.webContents.send('transfer:telemetry-event', data);
  });
}

app.whenReady().then(() => {
  if (isSmokeTest) {
    const interfaces = getLocalInterfaces();
    console.log(
      JSON.stringify({
        status: 'CROSSBRIDGE_SMOKE_TEST_OK',
        hostname: os.hostname(),
        platform: process.platform,
        catalogApps: APP_CATALOG.length,
        interfacesCount: interfaces.length,
        pinGenerated: transfer.getPin().length === 6
      })
    );
    app.exit(0);
    return;
  }

  registerIpc();
  discovery.start();
  transfer.startServer();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  discovery.stop();
  transfer.stopServer();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
