const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const unpackedExe = path.join(__dirname, '..', 'dist', 'win-unpacked', 'CrossBridge Sync.exe');
const localElectron = path.join(__dirname, '..', 'node_modules', 'electron', 'dist', 'electron.exe');

const targetBin = fs.existsSync(unpackedExe) ? unpackedExe : localElectron;
const args = fs.existsSync(unpackedExe) ? ['--smoke-test'] : ['.', '--smoke-test'];

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

console.log(`Running smoke test on: ${targetBin}`);
const res = spawnSync(targetBin, args, { env, encoding: 'utf8', timeout: 15000 });
if (res.status !== 0) {
  console.error('Smoke test failed:', res.stderr || res.error);
  process.exit(res.status || 1);
}
console.log('Smoke test passed with exit code 0.');
