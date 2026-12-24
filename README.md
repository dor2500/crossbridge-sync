<p align="center">
  <img src="assets/banner.png" alt="CrossBridge Sync Banner" width="100%" />
</p>

<h1 align="center">CrossBridge Sync</h1>

<p align="center">
  <strong>Cross-Platform PC-to-PC File, Browser Profile &amp; Application Migration Tool</strong><br/>
  Migrate seamlessly between Windows, macOS, and Linux over <strong>LAN TCP/mDNS</strong> or <strong>USB Direct Link</strong>.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-38BDF8?style=for-the-badge" alt="Platforms" />
  <img src="https://img.shields.io/badge/Integrity-SHA--256%20Verified-10B981?style=for-the-badge" alt="SHA-256 Verified" />
  <img src="https://img.shields.io/badge/License-MIT-6366F1?style=for-the-badge" alt="MIT License" />
</p>

---

## Features

- **Zero-Config LAN Discovery (mDNS / UDP):** Automatically discovers CrossBridge peers on your local network and displays hostname, OS, IPv4, and transport badge.
- **Manual Direct IP + 6-Digit PIN Pairing:** Connect directly by IP & port (`192.168.1.50:45450`) with a 6-digit PIN handshake.
- **USB Direct Link & Offline USB Staging:**
  - Automatically detects **USB Ethernet / RNDIS / NCM** bridge interfaces (`169.254.x.x` link-local or `192.168.x.x` USB NICs) and prioritizes direct high-speed binding.
  - Includes **USB Storage Staging Export/Import** with a SHA-256 `migration-manifest.json` fallback for standard flash drives or external SSDs.
- **High-Throughput Chunked Transfer Engine:** Streams files in 256 KB chunks over TCP with pause/resume/cancel, live speed (MB/s), ETA telemetry, and per-file **SHA-256 checksum verification**.
- **Intelligent Software & Cross-OS Equivalent Mapping:**
  - Scans installed software (Windows Registry `Uninstall` keys, macOS `/Applications`, Linux `dpkg`).
  - Resolves native equivalents across **Windows (`winget`)**, **macOS (`Homebrew`)**, and **Linux (`Flatpak`)** via `src/data/app_catalog.json`, with one-click silent installation.

---

## Screenshots

### Connection Hub (LAN & USB Direct)
![Connection Hub](assets/screenshot-dashboard.png)

### Migration Wizard (Files, Browser Profiles & Cross-OS Apps)
![Migration Wizard](assets/screenshot-migration.png)

---

## Architecture

```mermaid
flowchart LR
  subgraph SourcePC["Source PC (Win / macOS / Linux)"]
    UI1["React Dark-Mode UI"] --> IPC1["Electron Main + IPC"]
    IPC1 --> DISC1["mDNS / UDP 45451 + USB NIC Monitor"]
    IPC1 --> SCAN["OS App Scanner + app_catalog.json"]
    IPC1 --> TX["Chunked TCP Sender (256 KB + SHA-256)"]
  end

  TX -- "LAN TCP :45450 or USB Direct RNDIS/NCM" --> RX
  DISC1 <-- "Peer Discovery" --> DISC2

  subgraph TargetPC["Target PC (Win / macOS / Linux)"]
    RX["Chunked TCP Receiver + SHA-256 Verifier"] --> IPC2["Electron Main + IPC"]
    DISC2["mDNS / UDP 45451 Listener"] --> IPC2
    IPC2 --> PKG["Native Installer (winget / brew / flatpak)"]
    IPC2 --> UI2["Live Transfer Monitor"]
  end
```

---

## USB Cable Modes & Wiring Guide

1. **USB-to-USB Bridge / RNDIS / NCM Direct Link (Fastest):**
   - Connect both PCs using a USB-to-USB host bridge cable or USB4/Thunderbolt IP-over-USB link (or USB-C/Ethernet gadget adapter).
   - CrossBridge Sync automatically detects the `169.254.x.x` link-local or USB NIC interface and badges the peer as **`USB Direct`**.
2. **USB Flash Drive / External SSD Staging (Universal Fallback):**
   - Plug a removable USB drive into the source PC, open **Migration Wizard → USB Staging**, and click **Export Selected Files + SHA-256 Manifest**.
   - Move the drive to the target PC and click **Choose Staging Folder & Import** to restore and verify every file's SHA-256 checksum.

---

## Quick Start

### End Users (Windows Installer)
1. Download **`CrossBridge-Sync-Setup.exe`** from the [GitHub Releases](https://github.com/dor2500/crossbridge-sync/releases) page.
2. Run the installer on both PCs.
3. Launch **CrossBridge Sync**, pair using the 6-digit PIN, select your files/apps, and start migrating!

### Developers
```bash
git clone https://github.com/dor2500/crossbridge-sync.git
cd crossbridge-sync
npm install
npm run build
npm run dist:win
```

---

## License

MIT © 2026 [dor2500](https://github.com/dor2500)

## תנאי שימוש ופרטיות | Terms and Privacy

[תנאי שימוש | Terms of Use](TERMS.md) · [מדיניות פרטיות | Privacy Policy](PRIVACY.md)
