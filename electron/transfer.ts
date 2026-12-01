import net from 'net';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { EventEmitter } from 'events';
import { TRANSFER_PORT } from './discovery';
import { TransferFileItem, TransferTelemetry, TransportMode } from './types';

const CHUNK_SIZE = 256 * 1024; // 256 KB chunks

interface FrameHeader {
  type: 'PAIR_REQ' | 'PAIR_ACK' | 'FILE_START' | 'FILE_CHUNK' | 'FILE_END' | 'JOB_DONE';
  pin?: string;
  ok?: boolean;
  message?: string;
  fileId?: string;
  relativePath?: string;
  sizeBytes?: number;
  offset?: number;
  sha256?: string;
  payloadLen?: number;
}

function encodeFrame(header: FrameHeader, payload?: Buffer): Buffer {
  const headerBuf = Buffer.from(JSON.stringify(header), 'utf8');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(headerBuf.length, 0);
  if (payload && payload.length > 0) {
    return Buffer.concat([lenBuf, headerBuf, payload]);
  }
  return Buffer.concat([lenBuf, headerBuf]);
}

async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

async function collectFiles(paths: string[]): Promise<TransferFileItem[]> {
  const items: TransferFileItem[] = [];

  for (const inputPath of paths) {
    try {
      const st = await fsp.stat(inputPath);
      const baseDir = path.dirname(inputPath);
      if (st.isFile()) {
        items.push({
          id: `file-${items.length}`,
          relativePath: path.basename(inputPath),
          absolutePath: inputPath,
          sizeBytes: st.size,
          transferredBytes: 0,
          sha256: '',
          status: 'queued'
        });
      } else if (st.isDirectory()) {
        const queue: string[] = [inputPath];
        while (queue.length > 0) {
          const cur = queue.shift()!;
          try {
            const entries = await fsp.readdir(cur, { withFileTypes: true });
            for (const entry of entries) {
              const full = path.join(cur, entry.name);
              if (entry.isDirectory()) {
                queue.push(full);
              } else if (entry.isFile()) {
                try {
                  const fst = await fsp.stat(full);
                  items.push({
                    id: `file-${items.length}`,
                    relativePath: path.relative(baseDir, full),
                    absolutePath: full,
                    sizeBytes: fst.size,
                    transferredBytes: 0,
                    sha256: '',
                    status: 'queued'
                  });
                } catch {
                  // Skip unreadable file
                }
              }
            }
          } catch {
            // Skip unreadable directory
          }
        }
      }
    } catch {
      // Skip invalid path
    }
  }

  return items;
}

export class TransferEngine extends EventEmitter {
  private server: net.Server | null = null;
  private localPin = String(Math.floor(100000 + Math.random() * 900000));
  private receiveRoot = path.join(os.homedir(), 'CrossBridge_Received');
  private paused = false;
  private cancelled = false;

  private telemetry: TransferTelemetry = {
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
  };

  getPin(): string {
    return this.localPin;
  }

  getReceiveRoot(): string {
    return this.receiveRoot;
  }

  getTelemetry(): TransferTelemetry {
    return this.telemetry;
  }

  startServer(): void {
    if (this.server) return;
    const srv = net.createServer((socket) => {
      this.handleIncomingSocket(socket);
    });
    srv.on('error', (err) => {
      console.error('[Transfer] Server error:', err.message);
    });
    srv.listen(TRANSFER_PORT, '0.0.0.0');
    this.server = srv;
  }

  stopServer(): void {
    if (this.server) {
      try {
        this.server.close();
      } catch {
        // Ignore
      }
      this.server = null;
    }
  }

  pauseTransfer(): void {
    this.paused = true;
    this.telemetry.status = 'paused';
    this.emitTelemetry();
  }

  resumeTransfer(): void {
    this.paused = false;
    if (this.telemetry.status === 'paused') {
      this.telemetry.status = 'transferring';
      this.emitTelemetry();
    }
  }

  cancelTransfer(): void {
    this.cancelled = true;
    this.paused = false;
  }

  private emitTelemetry(): void {
    this.emit('telemetry', { ...this.telemetry, files: this.telemetry.files.slice(0, 100) });
  }

  private handleIncomingSocket(socket: net.Socket): void {
    let buffer = Buffer.alloc(0);
    let authenticated = false;
    let activeWriteStream: fs.WriteStream | null = null;
    let activeHash: crypto.Hash | null = null;
    let activeFileDest = '';
    let expectedPayload = 0;
    let pendingHeader: FrameHeader | null = null;

    const processBuffer = () => {
      while (true) {
        if (pendingHeader && expectedPayload > 0) {
          if (buffer.length < expectedPayload) return;
          const payload = buffer.subarray(0, expectedPayload);
          buffer = buffer.subarray(expectedPayload);
          if (activeWriteStream && activeHash) {
            activeWriteStream.write(payload);
            activeHash.update(payload);
          }
          pendingHeader = null;
          expectedPayload = 0;
          continue;
        }

        if (buffer.length < 4) return;
        const headerLen = buffer.readUInt32BE(0);
        if (buffer.length < 4 + headerLen) return;

        const headerRaw = buffer.subarray(4, 4 + headerLen).toString('utf8');
        buffer = buffer.subarray(4 + headerLen);
        const header = JSON.parse(headerRaw) as FrameHeader;

        if (header.type === 'PAIR_REQ') {
          authenticated = header.pin === this.localPin;
          socket.write(
            encodeFrame({
              type: 'PAIR_ACK',
              ok: authenticated,
              message: authenticated ? 'Paired successfully' : 'Invalid 6-digit PIN'
            })
          );
          continue;
        }

        if (!authenticated) {
          socket.write(encodeFrame({ type: 'PAIR_ACK', ok: false, message: 'Not authenticated' }));
          socket.destroy();
          return;
        }

        if (header.type === 'FILE_START' && header.relativePath) {
          const safeRel = header.relativePath.replace(/^(\.\.[/\\])+/, '');
          activeFileDest = path.join(this.receiveRoot, safeRel);
          fs.mkdirSync(path.dirname(activeFileDest), { recursive: true });
          activeWriteStream = fs.createWriteStream(activeFileDest);
          activeHash = crypto.createHash('sha256');
        } else if (header.type === 'FILE_CHUNK' && header.payloadLen) {
          pendingHeader = header;
          expectedPayload = header.payloadLen;
        } else if (header.type === 'FILE_END') {
          if (activeWriteStream && activeHash) {
            const ws = activeWriteStream;
            const digest = activeHash.digest('hex');
            ws.end();
            const verified = !header.sha256 || digest === header.sha256;
            socket.write(
              encodeFrame({
                type: 'PAIR_ACK',
                ok: verified,
                fileId: header.fileId,
                message: verified ? 'SHA-256 verified' : 'SHA-256 checksum mismatch'
              })
            );
          }
          activeWriteStream = null;
          activeHash = null;
        } else if (header.type === 'JOB_DONE') {
          socket.write(encodeFrame({ type: 'PAIR_ACK', ok: true, message: 'Job complete' }));
        }
      }
    };

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      try {
        processBuffer();
      } catch (err) {
        console.error('[Transfer] Receive error:', err);
        socket.destroy();
      }
    });
  }

  async pairWithPeer(ip: string, port: number, pin: string): Promise<{ ok: boolean; message: string }> {
    return new Promise((resolve) => {
      const socket = net.createConnection({ host: ip, port, timeout: 5000 }, () => {
        socket.write(encodeFrame({ type: 'PAIR_REQ', pin }));
      });

      let buf = Buffer.alloc(0);
      socket.on('data', (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        if (buf.length < 4) return;
        const len = buf.readUInt32BE(0);
        if (buf.length < 4 + len) return;
        const header = JSON.parse(buf.subarray(4, 4 + len).toString('utf8')) as FrameHeader;
        socket.destroy();
        resolve({ ok: Boolean(header.ok), message: header.message || 'Paired' });
      });

      socket.on('error', (err) => {
        resolve({ ok: false, message: err.message });
      });
      socket.on('timeout', () => {
        socket.destroy();
        resolve({ ok: false, message: 'Connection timed out' });
      });
    });
  }

  async startTransfer(
    ip: string,
    port: number,
    pin: string,
    transport: TransportMode,
    sourcePaths: string[]
  ): Promise<void> {
    this.paused = false;
    this.cancelled = false;
    const files = await collectFiles(sourcePaths);
    const totalBytes = files.reduce((acc, f) => acc + f.sizeBytes, 0);

    this.telemetry = {
      jobId: `job-${Date.now()}`,
      status: 'connecting',
      transport,
      targetPeer: `${ip}:${port}`,
      totalFiles: files.length,
      completedFiles: 0,
      totalBytes,
      transferredBytes: 0,
      speedBytesPerSec: 0,
      etaSeconds: 0,
      files
    };
    this.emitTelemetry();

    const socket = net.createConnection({ host: ip, port });
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('error', reject);
    });

    const waitAck = (): Promise<FrameHeader> =>
      new Promise((resolve, reject) => {
        let buf = Buffer.alloc(0);
        const onData = (chunk: Buffer) => {
          buf = Buffer.concat([buf, chunk]);
          if (buf.length < 4) return;
          const len = buf.readUInt32BE(0);
          if (buf.length < 4 + len) return;
          socket.off('data', onData);
          resolve(JSON.parse(buf.subarray(4, 4 + len).toString('utf8')) as FrameHeader);
        };
        socket.on('data', onData);
        socket.once('error', reject);
      });

    socket.write(encodeFrame({ type: 'PAIR_REQ', pin }));
    const pairAck = await waitAck();
    if (!pairAck.ok) {
      socket.destroy();
      this.telemetry.status = 'error';
      this.telemetry.message = pairAck.message || 'Authentication failed';
      this.emitTelemetry();
      return;
    }

    this.telemetry.status = 'transferring';
    const startTime = Date.now();

    for (const file of files) {
      if (this.cancelled) break;
      this.telemetry.currentFile = file.relativePath;
      file.status = 'transferring';
      this.emitTelemetry();

      file.sha256 = await computeFileSha256(file.absolutePath);
      socket.write(
        encodeFrame({
          type: 'FILE_START',
          fileId: file.id,
          relativePath: file.relativePath,
          sizeBytes: file.sizeBytes
        })
      );

      const fh = await fsp.open(file.absolutePath, 'r');
      const chunkBuf = Buffer.alloc(CHUNK_SIZE);
      let offset = 0;

      try {
        while (offset < file.sizeBytes) {
          if (this.cancelled) break;
          while (this.paused && !this.cancelled) {
            await new Promise((r) => setTimeout(r, 200));
          }
          const { bytesRead } = await fh.read(chunkBuf, 0, CHUNK_SIZE, offset);
          if (bytesRead === 0) break;

          const slice = chunkBuf.subarray(0, bytesRead);
          const ok = socket.write(
            encodeFrame({ type: 'FILE_CHUNK', fileId: file.id, payloadLen: bytesRead }, slice)
          );
          if (!ok) {
            await new Promise<void>((r) => socket.once('drain', r));
          }

          offset += bytesRead;
          file.transferredBytes = offset;
          this.telemetry.transferredBytes += bytesRead;

          const elapsedSec = Math.max(0.1, (Date.now() - startTime) / 1000);
          this.telemetry.speedBytesPerSec = this.telemetry.transferredBytes / elapsedSec;
          const remainingBytes = Math.max(0, this.telemetry.totalBytes - this.telemetry.transferredBytes);
          this.telemetry.etaSeconds =
            this.telemetry.speedBytesPerSec > 0
              ? Math.ceil(remainingBytes / this.telemetry.speedBytesPerSec)
              : 0;
          this.emitTelemetry();
        }
      } finally {
        await fh.close();
      }

      file.status = 'verifying';
      this.emitTelemetry();
      socket.write(encodeFrame({ type: 'FILE_END', fileId: file.id, sha256: file.sha256 }));
      const verifyAck = await waitAck();
      file.status = verifyAck.ok ? 'completed' : 'failed';
      if (!verifyAck.ok) file.error = verifyAck.message;
      this.telemetry.completedFiles++;
      this.emitTelemetry();
    }

    socket.write(encodeFrame({ type: 'JOB_DONE' }));
    socket.end();
    this.telemetry.status = this.cancelled ? 'paused' : 'completed';
    this.telemetry.currentFile = undefined;
    this.emitTelemetry();
  }

  async exportUsbStaging(destDrivePath: string, sourcePaths: string[]): Promise<{ ok: boolean; stagingDir: string; count: number }> {
    const stagingDir = path.join(destDrivePath, 'CrossBridge_Staging');
    await fsp.mkdir(stagingDir, { recursive: true });
    const files = await collectFiles(sourcePaths);
    const manifest: { relativePath: string; sizeBytes: number; sha256: string }[] = [];

    for (const file of files) {
      const target = path.join(stagingDir, 'payload', file.relativePath);
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.copyFile(file.absolutePath, target);
      const sha256 = await computeFileSha256(target);
      manifest.push({ relativePath: file.relativePath, sizeBytes: file.sizeBytes, sha256 });
    }

    await fsp.writeFile(
      path.join(stagingDir, 'migration-manifest.json'),
      JSON.stringify({ exportedAt: new Date().toISOString(), sourceOs: process.platform, files: manifest }, null, 2)
    );

    return { ok: true, stagingDir, count: manifest.length };
  }

  async importUsbStaging(stagingDir: string): Promise<{ ok: boolean; importedCount: number; verifiedCount: number }> {
    const manifestPath = path.join(stagingDir, 'migration-manifest.json');
    const raw = await fsp.readFile(manifestPath, 'utf8');
    const manifest = JSON.parse(raw) as { files: { relativePath: string; sha256: string }[] };
    let importedCount = 0;
    let verifiedCount = 0;

    for (const entry of manifest.files) {
      const src = path.join(stagingDir, 'payload', entry.relativePath);
      const dst = path.join(this.receiveRoot, entry.relativePath);
      await fsp.mkdir(path.dirname(dst), { recursive: true });
      await fsp.copyFile(src, dst);
      importedCount++;
      const sha = await computeFileSha256(dst);
      if (sha === entry.sha256) verifiedCount++;
    }

    return { ok: true, importedCount, verifiedCount };
  }
}
