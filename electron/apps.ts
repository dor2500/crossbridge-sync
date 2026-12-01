import os from 'os';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { InstalledApp, PlatformOS, UserFolderPreset } from './types';

const execFileAsync = promisify(execFile);

interface CatalogApp {
  id: string;
  name: string;
  category: string;
  winget?: string;
  brew?: string;
  flatpak?: string;
  configPaths?: Partial<Record<PlatformOS, string>>;
}

function loadCatalog(): CatalogApp[] {
  const candidates = [
    path.join(__dirname, '..', 'src', 'data', 'app_catalog.json'),
    path.join(process.cwd(), 'src', 'data', 'app_catalog.json'),
    path.join(process.resourcesPath || '', 'app.asar', 'src', 'data', 'app_catalog.json')
  ];

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        const raw = fs.readFileSync(candidate, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.apps)) {
          return parsed.apps;
        }
      }
    } catch {
      // Try next path
    }
  }
  return [];
}

export const APP_CATALOG = loadCatalog();

async function quickFolderStats(dirPath: string, maxFiles = 2000): Promise<{ exists: boolean; sizeBytes: number; fileCount: number }> {
  try {
    const stat = await fsp.stat(dirPath);
    if (!stat.isDirectory()) {
      return { exists: true, sizeBytes: stat.size, fileCount: 1 };
    }
  } catch {
    return { exists: false, sizeBytes: 0, fileCount: 0 };
  }

  let sizeBytes = 0;
  let fileCount = 0;
  const queue: string[] = [dirPath];

  while (queue.length > 0 && fileCount < maxFiles) {
    const current = queue.shift()!;
    try {
      const entries = await fsp.readdir(current, { withFileTypes: true });
      for (const entry of entries) {
        if (fileCount >= maxFiles) break;
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) {
          queue.push(full);
        } else if (entry.isFile()) {
          fileCount++;
          try {
            const st = await fsp.stat(full);
            sizeBytes += st.size;
          } catch {
            // Skip unreadable file
          }
        }
      }
    } catch {
      // Skip restricted directory
    }
  }

  return { exists: true, sizeBytes, fileCount };
}

export async function getUserFolderPresets(): Promise<UserFolderPreset[]> {
  const home = os.homedir();
  const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');

  const defs: { id: string; label: string; path: string; category: 'user' | 'browser' }[] = [
    { id: 'desktop', label: 'Desktop', path: path.join(home, 'Desktop'), category: 'user' },
    { id: 'documents', label: 'Documents', path: path.join(home, 'Documents'), category: 'user' },
    { id: 'downloads', label: 'Downloads', path: path.join(home, 'Downloads'), category: 'user' },
    { id: 'pictures', label: 'Pictures', path: path.join(home, 'Pictures'), category: 'user' },
    { id: 'videos', label: 'Videos', path: path.join(home, 'Videos'), category: 'user' }
  ];

  if (process.platform === 'win32') {
    defs.push(
      { id: 'chrome-profile', label: 'Chrome Profile', path: path.join(localAppData, 'Google', 'Chrome', 'User Data'), category: 'browser' },
      { id: 'edge-profile', label: 'Edge Profile', path: path.join(localAppData, 'Microsoft', 'Edge', 'User Data'), category: 'browser' },
      { id: 'firefox-profile', label: 'Firefox Profiles', path: path.join(appData, 'Mozilla', 'Firefox', 'Profiles'), category: 'browser' },
      { id: 'zen-profile', label: 'Zen Browser Profiles', path: path.join(appData, 'zen', 'Profiles'), category: 'browser' }
    );
  } else if (process.platform === 'darwin') {
    defs.push(
      { id: 'chrome-profile', label: 'Chrome Profile', path: path.join(home, 'Library', 'Application Support', 'Google', 'Chrome'), category: 'browser' },
      { id: 'edge-profile', label: 'Edge Profile', path: path.join(home, 'Library', 'Application Support', 'Microsoft Edge'), category: 'browser' },
      { id: 'firefox-profile', label: 'Firefox Profiles', path: path.join(home, 'Library', 'Application Support', 'Firefox', 'Profiles'), category: 'browser' },
      { id: 'zen-profile', label: 'Zen Browser Profiles', path: path.join(home, 'Library', 'Application Support', 'zen', 'Profiles'), category: 'browser' }
    );
  } else {
    defs.push(
      { id: 'chrome-profile', label: 'Chrome Profile', path: path.join(home, '.config', 'google-chrome'), category: 'browser' },
      { id: 'edge-profile', label: 'Edge Profile', path: path.join(home, '.config', 'microsoft-edge'), category: 'browser' },
      { id: 'firefox-profile', label: 'Firefox Profiles', path: path.join(home, '.mozilla', 'firefox'), category: 'browser' },
      { id: 'zen-profile', label: 'Zen Browser Profiles', path: path.join(home, '.zen'), category: 'browser' }
    );
  }

  const results = await Promise.all(
    defs.map(async (d) => {
      const stats = await quickFolderStats(d.path, 800);
      return {
        id: d.id,
        label: d.label,
        path: d.path,
        exists: stats.exists,
        sizeBytes: stats.sizeBytes,
        fileCount: stats.fileCount,
        category: d.category
      };
    })
  );

  return results;
}

function matchCatalogApp(appName: string, targetOs: PlatformOS): {
  catalogId?: string;
  targetEquivalent?: InstalledApp['targetEquivalent'];
} {
  const lower = appName.toLowerCase();
  for (const cat of APP_CATALOG) {
    const catLower = cat.name.toLowerCase();
    const keywords = [cat.id, catLower, ...(catLower.split('/').map((s) => s.trim()))];
    if (keywords.some((kw) => kw.length >= 3 && lower.includes(kw))) {
      const pkg =
        targetOs === 'win32'
          ? cat.winget
          : targetOs === 'darwin'
          ? cat.brew
          : cat.flatpak;

      if (pkg) {
        return {
          catalogId: cat.id,
          targetEquivalent: {
            name: cat.name,
            packageId: pkg,
            hasConfigMigration: Boolean(cat.configPaths?.[targetOs])
          }
        };
      }
    }
  }
  return {};
}

export async function scanInstalledApps(targetOs: PlatformOS = process.platform as PlatformOS): Promise<InstalledApp[]> {
  const apps: InstalledApp[] = [];
  const seen = new Set<string>();

  if (process.platform === 'win32') {
    try {
      const psScript = `
        $paths = @(
          'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
          'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
          'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
        )
        Get-ItemProperty $paths -ErrorAction SilentlyContinue |
          Where-Object { $_.DisplayName -and $_.DisplayName.Trim() -ne '' } |
          Select-Object DisplayName, DisplayVersion, Publisher |
          Sort-Object DisplayName -Unique |
          Select-Object -First 120 |
          ConvertTo-Json -Compress
      `;
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-Command', psScript],
        { timeout: 8000, maxBuffer: 4 * 1024 * 1024 }
      );
      const trimmed = stdout.trim();
      if (trimmed) {
        const parsed = JSON.parse(trimmed);
        const list = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of list) {
          const name = String(item.DisplayName || '').trim();
          if (!name || seen.has(name.toLowerCase())) continue;
          seen.add(name.toLowerCase());
          const match = matchCatalogApp(name, targetOs);
          apps.push({
            id: `reg-${apps.length}`,
            name,
            version: String(item.DisplayVersion || 'Unknown'),
            publisher: String(item.Publisher || 'Unknown'),
            source: 'registry',
            ...match
          });
        }
      }
    } catch {
      // Registry scan fallback
    }
  } else if (process.platform === 'darwin') {
    try {
      const entries = await fsp.readdir('/Applications');
      for (const entry of entries) {
        if (!entry.endsWith('.app')) continue;
        const name = entry.replace(/\.app$/, '');
        if (seen.has(name.toLowerCase())) continue;
        seen.add(name.toLowerCase());
        const match = matchCatalogApp(name, targetOs);
        apps.push({
          id: `mac-${apps.length}`,
          name,
          version: 'Installed',
          publisher: 'macOS Application',
          source: 'applications',
          ...match
        });
      }
    } catch {
      // Ignore
    }
  } else {
    try {
      const { stdout } = await execFileAsync('dpkg-query', ['-W', '-f=${Package}\t${Version}\n'], { timeout: 5000 });
      for (const line of stdout.split('\n').slice(0, 120)) {
        const [name, version] = line.split('\t');
        if (!name || seen.has(name.toLowerCase())) continue;
        seen.add(name.toLowerCase());
        const match = matchCatalogApp(name, targetOs);
        if (match.catalogId) {
          apps.push({
            id: `dpkg-${apps.length}`,
            name,
            version: version || 'Unknown',
            publisher: 'Linux Package',
            source: 'dpkg',
            ...match
          });
        }
      }
    } catch {
      // Ignore
    }
  }

  // Sort catalog-matched apps first
  return apps.sort((a, b) => Number(Boolean(b.targetEquivalent)) - Number(Boolean(a.targetEquivalent)));
}

export async function installPackageOnLocalOS(packageId: string): Promise<{ ok: boolean; output: string }> {
  try {
    if (process.platform === 'win32') {
      const { stdout, stderr } = await execFileAsync(
        'winget',
        ['install', '--id', packageId, '--silent', '--accept-package-agreements', '--accept-source-agreements'],
        { timeout: 120000 }
      );
      return { ok: true, output: stdout || stderr || `Installed ${packageId}` };
    }
    if (process.platform === 'darwin') {
      const { stdout, stderr } = await execFileAsync('brew', ['install', packageId], { timeout: 120000 });
      return { ok: true, output: stdout || stderr || `Installed ${packageId}` };
    }
    const { stdout, stderr } = await execFileAsync('flatpak', ['install', '-y', packageId], { timeout: 120000 });
    return { ok: true, output: stdout || stderr || `Installed ${packageId}` };
  } catch (err) {
    return { ok: false, output: err instanceof Error ? err.message : String(err) };
  }
}
