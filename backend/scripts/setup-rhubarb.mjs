import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const execFileAsync = promisify(execFile);
const VERSION = '1.14.0';
const RELEASE_BASE = `https://github.com/DanielSWolf/rhubarb-lip-sync/releases/download/v${VERSION}`;
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(scriptDir, '..');
const installRoot = path.join(backendDir, 'tools', 'rhubarb');
const installDir = path.join(installRoot, VERSION);

function getPlatformAsset() {
  if (process.platform === 'win32' && process.arch === 'x64') return 'Windows';
  if (process.platform === 'darwin' && ['x64', 'arm64'].includes(process.arch)) return 'macOS';
  if (process.platform === 'linux' && process.arch === 'x64') return 'Linux';
  throw new Error(`Rhubarb v${VERSION} has no configured release asset for ${process.platform}/${process.arch}. Set RHUBARB_BIN manually.`);
}

async function findBundledBinary(root) {
  if (!fsSync.existsSync(root)) return undefined;
  const target = process.platform === 'win32' ? 'rhubarb.exe' : 'rhubarb';
  const pending = [{ dir: root, depth: 0 }];
  while (pending.length) {
    const { dir, depth } = pending.pop();
    if (depth > 6) continue;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const candidate = path.join(dir, entry.name);
      if (entry.isFile() && entry.name.toLowerCase() === target) return candidate;
      if (entry.isDirectory()) pending.push({ dir: candidate, depth: depth + 1 });
    }
  }
  return undefined;
}

async function resolveConfiguredBinary() {
  if (process.env.RHUBARB_BIN) {
    const configured = path.resolve(backendDir, process.env.RHUBARB_BIN);
    if (fsSync.existsSync(configured)) return configured;
    try {
      await execFileAsync(process.env.RHUBARB_BIN, ['--version'], { timeout: 5000 });
      return process.env.RHUBARB_BIN;
    } catch {
      throw new Error(`RHUBARB_BIN is set but cannot be executed: ${process.env.RHUBARB_BIN}`);
    }
  }

  const bundled = await findBundledBinary(installRoot);
  if (bundled) return bundled;
  return process.platform === 'win32' ? 'rhubarb.exe' : 'rhubarb';
}

async function checkBinary(binaryPath) {
  try {
    const { stdout, stderr } = await execFileAsync(binaryPath, ['--version'], { timeout: 8000 });
    process.stdout.write((stdout || stderr || `Rhubarb executable is available: ${binaryPath}\n`).trim() + '\n');
    return true;
  } catch (error) {
    return false;
  }
}

async function main() {
  if (process.argv.includes('--check')) {
    const binaryPath = await resolveConfiguredBinary();
    if (!(await checkBinary(binaryPath))) {
      console.error('Rhubarb Lip Sync is not installed or is not executable.');
      console.error('Run "npm run setup:rhubarb" in the backend directory, or set RHUBARB_BIN to the executable path.');
      process.exitCode = 1;
    }
    return;
  }

  const platformAsset = getPlatformAsset();
  const archiveName = `Rhubarb-Lip-Sync-${VERSION}-${platformAsset}.zip`;
  const downloadUrl = `${RELEASE_BASE}/${archiveName}`;
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rhubarb-install-'));
  const archivePath = path.join(tempDir, archiveName);
  const extractionDir = path.join(tempDir, 'extracted');

  try {
    console.log(`Downloading official Rhubarb Lip Sync ${VERSION} for ${platformAsset}...`);
    const response = await fetch(downloadUrl, { redirect: 'follow' });
    if (!response.ok || !response.body) {
      throw new Error(`Download failed with HTTP ${response.status}: ${downloadUrl}`);
    }
    await pipeline(Readable.fromWeb(response.body), fsSync.createWriteStream(archivePath));
    const archiveStats = await fs.stat(archivePath);
    if (archiveStats.size < 1024 * 1024) {
      throw new Error(`Downloaded archive is unexpectedly small (${archiveStats.size} bytes); refusing to extract it.`);
    }

    await fs.mkdir(extractionDir, { recursive: true });
    if (process.platform === 'win32') {
      const quotePs = (value) => value.replace(/'/g, "''");
      const command = `Expand-Archive -LiteralPath '${quotePs(archivePath)}' -DestinationPath '${quotePs(extractionDir)}' -Force`;
      await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { timeout: 180000 });
    } else {
      await execFileAsync('unzip', ['-q', '-o', archivePath, '-d', extractionDir], { timeout: 180000 });
    }

    const extractedBinary = await findBundledBinary(extractionDir);
    if (!extractedBinary) throw new Error(`Archive did not contain the expected ${process.platform === 'win32' ? 'rhubarb.exe' : 'rhubarb'} executable.`);

    await fs.rm(installDir, { recursive: true, force: true });
    await fs.mkdir(installDir, { recursive: true });
    await fs.cp(extractionDir, installDir, { recursive: true });
    const installedBinary = await findBundledBinary(installDir);
    if (!installedBinary) throw new Error('Rhubarb executable was not found after installation.');

    if (process.platform !== 'win32') {
      await fs.chmod(installedBinary, 0o755);
    }
    if (!(await checkBinary(installedBinary))) {
      throw new Error(`Installed executable failed its --version check: ${installedBinary}`);
    }

    console.log(`Rhubarb installed successfully: ${installedBinary}`);
    console.log('The backend detects this bundled location automatically; no PATH change is required.');
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((error) => {
  console.error(`Rhubarb setup failed: ${error?.message || error}`);
  process.exitCode = 1;
});
