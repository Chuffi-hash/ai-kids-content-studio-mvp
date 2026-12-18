import fs from 'fs';
import os from 'os';
import path from 'path';
import { randomUUID } from 'crypto';
import { promisify } from 'util';
import { spawn, type ChildProcessWithoutNullStreams, execFile } from 'child_process';
import readline from 'readline';
// @ts-ignore
import ffmpegStatic from '@ffmpeg-installer/ffmpeg';
import { MouthShape, VisemeCue } from '../animation/vector-animation.engine.js';
import {
  generateAudioAlignedVisemeCues,
  parseWavPcmSamples,
} from './viseme-generator.js';

const execFileAsync = promisify(execFile);

export type AlignmentMode =
  | 'phoneme_aligned'
  | 'word_aligned'
  | 'speech_recognized_visemes'
  | 'audio_envelope_approx'
  | 'unaligned';

export type AlignmentTimingSource =
  | 'forced_aligner'
  | 'word_aligner'
  | 'rhubarb_recognizer'
  | 'wav_energy_envelope'
  | 'none';

export function resolveRhubarbRecognizer(language: string): 'pocketSphinx' | 'phonetic' {
  const normalized = (language || '').trim().toLowerCase().replace(/_/g, '-');
  return /^(en|english)(-|$)/.test(normalized) ? 'pocketSphinx' : 'phonetic';
}

function findBundledRhubarbBinary(): string | undefined {
  const executableName = process.platform === 'win32' ? 'rhubarb.exe' : 'rhubarb';
  const roots = [
    path.resolve(process.cwd(), 'tools', 'rhubarb'),
    path.resolve(process.cwd(), 'backend', 'tools', 'rhubarb'),
  ];

  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    const pending: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }];
    while (pending.length > 0) {
      const current = pending.pop()!;
      if (current.depth > 5) continue;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(current.dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        const candidate = path.join(current.dir, entry.name);
        if (entry.isFile() && entry.name.toLowerCase() === executableName.toLowerCase()) {
          return candidate;
        }
        if (entry.isDirectory()) {
          pending.push({ dir: candidate, depth: current.depth + 1 });
        }
      }
    }
  }

  return undefined;
}

export interface LipSyncMeta {
  mode: AlignmentMode;
  provider: string;
  isApproximate: boolean;
  isPhonemeAligned: boolean;
  timingSource: AlignmentTimingSource;
  alignedAt?: string;
  warning?: string;
}

export interface AudioAlignmentInput {
  audioPath?: string;
  audioBuffer?: Buffer;
  text: string;
  lang: string;
  durationMs: number;
}

export interface AudioAlignmentResult {
  mode: AlignmentMode;
  provider: string;
  isApproximate: boolean;
  isPhonemeAligned: boolean;
  timingSource: AlignmentTimingSource;
  visemeCues: VisemeCue[];
  wordTimings?: Array<{ text: string; startMs: number; endMs: number }>;
  wordTimingSource?: 'forced_aligner' | 'estimated' | 'none';
  wordTimingIsApproximate?: boolean;
  wordTimingWarning?: string;
  warning?: string;
}

export interface AudioAlignmentProvider {
  readonly name: string;
  readonly alignmentMode: AlignmentMode;
  isAvailable(): Promise<boolean>;
  align(input: AudioAlignmentInput): Promise<AudioAlignmentResult>;
}

/**
 * Maps Preston Blair / Rhubarb Lip Sync mouth codes (A..H, X) to studio MouthShape.
 */
export function mapPrestonBlairMouthCode(code: string): MouthShape {
  const c = (code || '').trim().toUpperCase();
  if (c === 'X') return 'rest';
  if (c === 'A') return 'closed';
  if (c === 'B' || c === 'G') return 'wide';
  if (c === 'E' || c === 'F') return 'round';
  if (c === 'C' || c === 'D' || c === 'H') return 'open';
  return 'rest';
}

export type RhubarbCommandRunner = (args: string[]) => Promise<{ stdout: string; stderr: string }>;

/**
 * Speech-recognition-based mouth-cue adapter backed by Rhubarb Lip Sync CLI.
 * Rhubarb returns time-coded mouth shapes, not phoneme or word-level alignment records.
 */
export class RhubarbLipSyncAlignmentProvider implements AudioAlignmentProvider {
  public readonly name = 'rhubarb_lip_sync';
  public readonly alignmentMode: AlignmentMode = 'speech_recognized_visemes';
  private binPath: string;
  private ffmpegPath: string;
  private runner?: RhubarbCommandRunner;

  constructor(options?: { binPath?: string; runner?: RhubarbCommandRunner }) {
    this.binPath =
      options?.binPath ||
      process.env.RHUBARB_BIN ||
      findBundledRhubarbBinary() ||
      (process.platform === 'win32' ? 'rhubarb.exe' : 'rhubarb');
    this.ffmpegPath = (ffmpegStatic as any)?.path || 'ffmpeg';
    this.runner = options?.runner;
  }

  public async isAvailable(): Promise<boolean> {
    if (this.runner) return true;
    try {
      await execFileAsync(this.binPath, ['--version'], { timeout: 3000 });
      return true;
    } catch {
      return false;
    }
  }

  public async align(input: AudioAlignmentInput): Promise<AudioAlignmentResult> {
    const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'rhubarb-align-'));
    try {
      let wavPath = input.audioPath;
      if (!wavPath || !fs.existsSync(wavPath)) {
        if (!input.audioBuffer || input.audioBuffer.length === 0) {
          throw new Error('No audio file or buffer available for Rhubarb alignment');
        }
        wavPath = path.join(tempDir, `${randomUUID()}.wav`);
        await fs.promises.writeFile(wavPath, input.audioBuffer);
      }

      // Ensure 16kHz mono WAV when invoking real Rhubarb CLI on compressed formats
      if (!this.runner && !wavPath.toLowerCase().endsWith('.wav')) {
        const converted = path.join(tempDir, 'input-16k.wav');
        await execFileAsync(this.ffmpegPath, [
          '-y', '-i', wavPath, '-ar', '16000', '-ac', '1', converted,
        ]);
        wavPath = converted;
      }

      const args = [
        '--recognizer',
        resolveRhubarbRecognizer(input.lang),
        '--exportFormat',
        'json',
        '--quiet',
      ];
      if (input.text && input.text.trim().length > 0) {
        const dialogPath = path.join(tempDir, 'dialog.txt');
        await fs.promises.writeFile(dialogPath, input.text.trim(), 'utf8');
        args.push('--dialogFile', dialogPath);
      }
      args.push(wavPath);

      const { stdout } = this.runner
        ? await this.runner(args)
        : await execFileAsync(this.binPath, args, { maxBuffer: 4 * 1024 * 1024 });

      const parsed = JSON.parse(stdout || '{}');
      const mouthCuesRaw = Array.isArray(parsed.mouthCues) ? parsed.mouthCues : [];
      if (mouthCuesRaw.length === 0) {
        throw new Error('Rhubarb produced empty mouthCues array');
      }

      const visemeCues: VisemeCue[] = mouthCuesRaw.map((cue: any) => {
        const startMs = Math.max(0, Math.round(Number(cue.start || 0) * 1000));
        const endMs = Math.max(startMs + 20, Math.round(Number(cue.end || 0) * 1000));
        return {
          timeMs: startMs,
          shape: mapPrestonBlairMouthCode(String(cue.value || 'X')),
          durationMs: Math.max(20, endMs - startMs),
        };
      });

      return {
        mode: 'speech_recognized_visemes',
        provider: this.name,
        isApproximate: true,
        isPhonemeAligned: false,
        timingSource: 'rhubarb_recognizer',
        visemeCues,
        warning: 'Rhubarb speech-recognition mouth cues are time-coded visemes, not phoneme/word forced-alignment timestamps.',
      };
    } finally {
      await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

/**
 * Audio RMS energy envelope aligner.
 * Detects actual voiced vs silent intervals from decoded WAV PCM samples, then distributes
 * text-derived mouth shapes across those real voiced intervals.
 * Explicitly reports `mode: 'audio_envelope_approx'` and `isApproximate: true` — never claims
 * phoneme-level forced alignment.
 */
export class WavEnergyEnvelopeAlignmentProvider implements AudioAlignmentProvider {
  public readonly name = 'wav_energy_envelope';
  public readonly alignmentMode: AlignmentMode = 'audio_envelope_approx';
  private ffmpegPath: string;

  constructor() {
    this.ffmpegPath = (ffmpegStatic as any)?.path || 'ffmpeg';
  }

  public async isAvailable(): Promise<boolean> {
    return true;
  }

  private async resolveWavBuffer(input: AudioAlignmentInput): Promise<Buffer | undefined> {
    if (input.audioBuffer && parseWavPcmSamples(input.audioBuffer)) {
      return input.audioBuffer;
    }

    if (input.audioPath && fs.existsSync(input.audioPath)) {
      const fileBuf = await fs.promises.readFile(input.audioPath);
      if (parseWavPcmSamples(fileBuf)) {
        return fileBuf;
      }

      // Decode compressed audio (e.g. MP3) to mono PCM WAV via ffmpeg
      const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'wav-env-'));
      try {
        const outWav = path.join(tempDir, 'decoded.wav');
        await execFileAsync(this.ffmpegPath, [
          '-y', '-i', input.audioPath, '-ar', '16000', '-ac', '1', '-f', 'wav', outWav,
        ]);
        if (fs.existsSync(outWav)) {
          return await fs.promises.readFile(outWav);
        }
      } catch {
        // Unable to decode audio to WAV
      } finally {
        await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      }
    }

    return undefined;
  }

  public async align(input: AudioAlignmentInput): Promise<AudioAlignmentResult> {
    const wavBuffer = await this.resolveWavBuffer(input);
    const wav = parseWavPcmSamples(wavBuffer);
    if (!wav) {
      return {
        mode: 'unaligned',
        provider: this.name,
        isApproximate: false,
        isPhonemeAligned: false,
        timingSource: 'none',
        visemeCues: [],
        warning:
          'Audio alignment skipped: could not decode WAV/PCM audio samples and no phoneme forced aligner is available.',
      };
    }

    const visemeCues = generateAudioAlignedVisemeCues(
      input.text,
      input.durationMs,
      wavBuffer,
    );

    return {
      mode: 'audio_envelope_approx',
      provider: this.name,
      isApproximate: true,
      isPhonemeAligned: false,
      timingSource: 'wav_energy_envelope',
      visemeCues,
      warning:
        'Approximate mouth movement aligned to WAV RMS energy envelopes; no phoneme forced aligner is active.',
    };
  }
}

export function normalizeWhisperXWordTimings(
  words: unknown,
  durationMs: number,
): Array<{ text: string; startMs: number; endMs: number }> {
  if (!Array.isArray(words) || !Number.isFinite(durationMs) || durationMs <= 0) return [];

  const normalized: Array<{ text: string; startMs: number; endMs: number }> = [];
  for (const item of words) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const text = String(raw.text || '').trim();
    const startSeconds = Number(raw.start);
    const endSeconds = Number(raw.end);
    if (!text || !Number.isFinite(startSeconds) || !Number.isFinite(endSeconds)) continue;

    const startMs = Math.max(0, Math.min(durationMs, Math.round(startSeconds * 1000)));
    const endMs = Math.max(startMs, Math.min(durationMs, Math.round(endSeconds * 1000)));
    if (endMs <= startMs) continue;
    normalized.push({ text, startMs, endMs });
  }

  return normalized.sort((a, b) => a.startMs - b.startMs);
}

type WhisperXPendingRequest = {
  resolve: (words: Array<{ text: string; startMs: number; endMs: number }>) => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
  /** Health-check requests receive the raw worker response instead of word timings. */
  resolveRaw?: (response: Record<string, unknown>) => void;
};

export interface WhisperXHealth {
  enabled: boolean;
  pythonExecutable: string;
  workerScript?: string;
  importable: boolean;
  workerResponding: boolean;
  whisperxVersion?: string;
  torchVersion?: string;
  device?: string;
  ffmpegOnWorkerPath?: boolean;
  loadedLanguages: string[];
  warmedLanguages: string[];
  error?: string;
}

const WHISPERX_NEGATIVE_PROBE_TTL_MS = 60_000;
/** An idle worker holds a loaded model (hundreds of MB); stop it and reload on the next request. */
const WHISPERX_IDLE_SHUTDOWN_MS = Number(process.env.WHISPERX_IDLE_SHUTDOWN_MS) || 5 * 60_000;

/** Kill a child and everything under it. Plain child.kill() leaves the Windows venv launcher's Python behind. */
function killProcessTree(child: ChildProcessWithoutNullStreams | undefined): void {
  if (!child || child.pid === undefined || child.exitCode !== null) return;
  try {
    if (process.platform === 'win32') {
      execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
    } else {
      child.kill('SIGKILL');
    }
  } catch {
    // Already gone.
  }
}

function backendRootDir(): string {
  const cwd = process.cwd();
  return fs.existsSync(path.join(cwd, 'scripts', 'whisperx-align-worker.py')) || !fs.existsSync(path.join(cwd, 'backend'))
    ? cwd
    : path.join(cwd, 'backend');
}

/**
 * Optional local forced aligner for exact TTS transcripts.
 *
 * The Python process stays alive and caches one WhisperX alignment model per
 * language, avoiding a multi-hundred-megabyte model reload for every dialogue.
 * Install WhisperX in the backend Python environment and set WHISPERX_ENABLED=true
 * to activate it. Without it, the existing Rhubarb/WAV viseme path remains active
 * and word timing is explicitly marked as estimated.
 */
export class WhisperXForcedAlignmentProvider implements AudioAlignmentProvider {
  public readonly name = 'whisperx_forced_aligner';
  public readonly alignmentMode: AlignmentMode = 'word_aligned';

  private static singleton: WhisperXForcedAlignmentProvider | null = null;
  private worker?: ChildProcessWithoutNullStreams;
  private startup?: Promise<void>;
  private available?: Promise<boolean>;
  private availableCheckedAt = 0;
  private requestQueue: Promise<void> = Promise.resolve();
  private pending = new Map<string, WhisperXPendingRequest>();
  private idleTimer?: ReturnType<typeof setTimeout>;
  private static exitHooked = false;

  /** Stop the worker now (it restarts on demand). */
  public shutdown(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
    const child = this.worker;
    this.worker = undefined;
    this.startup = undefined;
    killProcessTree(child);
  }

  private touchIdleTimer(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (this.pending.size > 0) return this.touchIdleTimer();
      this.shutdown();
    }, WHISPERX_IDLE_SHUTDOWN_MS);
    this.idleTimer.unref?.();
  }

  private static hookProcessExit(): void {
    if (this.exitHooked) return;
    this.exitHooked = true;
    const stop = () => this.singleton?.shutdown();
    process.once('exit', stop);
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK'] as const) {
      process.once(signal, () => { stop(); process.exit(0); });
    }
  }

  public static getInstance(): WhisperXForcedAlignmentProvider {
    if (!this.singleton) this.singleton = new WhisperXForcedAlignmentProvider();
    return this.singleton;
  }

  /**
   * WHISPERX_PYTHON may be relative ("./.venv-whisperx/Scripts/python.exe"); it is resolved
   * against the backend folder so the worker starts no matter where the server was launched.
   * Without it, a backend/.venv-whisperx interpreter is used when present.
   */
  public getPythonExecutable(): string {
    const configured = process.env.WHISPERX_PYTHON?.trim();
    if (configured) {
      const looksLikePath = configured.includes('/') || configured.includes('\\') || configured.startsWith('.');
      return looksLikePath ? path.resolve(backendRootDir(), configured) : configured;
    }
    const venvPython = process.platform === 'win32'
      ? path.join(backendRootDir(), '.venv-whisperx', 'Scripts', 'python.exe')
      : path.join(backendRootDir(), '.venv-whisperx', 'bin', 'python');
    if (fs.existsSync(venvPython)) return venvPython;
    return process.platform === 'win32' ? 'python' : 'python3';
  }

  /** whisperx.load_audio shells out to `ffmpeg`; expose the bundled binary and force UTF-8 pipes. */
  private getWorkerEnv(): NodeJS.ProcessEnv {
    const ffmpegBinary = (ffmpegStatic as any)?.path as string | undefined;
    const ffmpegDir = ffmpegBinary && fs.existsSync(ffmpegBinary) ? path.dirname(ffmpegBinary) : '';
    const pathKey = Object.keys(process.env).find((key) => key.toLowerCase() === 'path') || 'PATH';
    const currentPath = process.env[pathKey] || '';
    return {
      ...process.env,
      [pathKey]: ffmpegDir ? `${ffmpegDir}${path.delimiter}${currentPath}` : currentPath,
      PYTHONIOENCODING: 'utf-8',
      PYTHONUTF8: '1',
      WHISPERX_PARENT_PID: String(process.pid),
    };
  }

  public getWorkerScript(): string | undefined {
    const candidates = [
      process.env.WHISPERX_ALIGN_WORKER,
      path.resolve(backendRootDir(), 'scripts', 'whisperx-align-worker.py'),
      path.resolve(process.cwd(), 'scripts', 'whisperx-align-worker.py'),
      path.resolve(process.cwd(), 'backend', 'scripts', 'whisperx-align-worker.py'),
    ].filter((value): value is string => Boolean(value && value.trim()));

    return candidates.map((candidate) => path.resolve(candidate)).find((candidate) => fs.existsSync(candidate));
  }

  public async isAvailable(): Promise<boolean> {
    // Explicit opt-in: WhisperX downloads sizeable language models and can be CPU/GPU intensive.
    if (process.env.WHISPERX_ENABLED?.trim().toLowerCase() !== 'true') return false;
    // A failed probe is retried after a minute, so installing WhisperX needs no restart.
    if (this.available && Date.now() - this.availableCheckedAt > WHISPERX_NEGATIVE_PROBE_TTL_MS) {
      const previous = await this.available;
      if (!previous) this.available = undefined;
    }
    if (!this.available) {
      this.availableCheckedAt = Date.now();
      this.available = (async () => {
        const script = this.getWorkerScript();
        if (!script) return false;
        try {
          // Importing torch + whisperx on CPU Windows routinely takes 10-40s on a cold start.
          await execFileAsync(this.getPythonExecutable(), ['-c', 'import whisperx'], {
            timeout: Number(process.env.WHISPERX_PROBE_TIMEOUT_MS) || 90_000,
            maxBuffer: 1024 * 1024,
            env: this.getWorkerEnv(),
            windowsHide: true,
          });
          return true;
        } catch (error: any) {
          console.warn('[WhisperX] Python probe failed:', String(error?.stderr || error?.message || error).slice(0, 600));
          return false;
        }
      })();
    }
    return this.available;
  }

  private rejectPending(error: Error): void {
    for (const request of this.pending.values()) {
      clearTimeout(request.timeout);
      request.reject(error);
    }
    this.pending.clear();
  }

  private async ensureWorker(): Promise<void> {
    if (this.worker && this.worker.exitCode === null && !this.worker.killed) return;
    if (this.startup) return this.startup;

    this.startup = new Promise<void>((resolve, reject) => {
      const script = this.getWorkerScript();
      if (!script) {
        reject(new Error('WhisperX alignment worker script was not found. Set WHISPERX_ALIGN_WORKER.'));
        return;
      }

      const child = spawn(this.getPythonExecutable(), [script], {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: this.getWorkerEnv(),
        windowsHide: true,
      }) as ChildProcessWithoutNullStreams;
      this.worker = child;
      WhisperXForcedAlignmentProvider.hookProcessExit();
      this.touchIdleTimer();

      const output = readline.createInterface({ input: child.stdout });
      output.on('line', (line) => {
        let response: any;
        try {
          response = JSON.parse(line);
        } catch {
          console.warn('[WhisperX] Ignoring non-JSON worker output.');
          return;
        }
        const pending = this.pending.get(String(response.id || ''));
        if (!pending) return;
        clearTimeout(pending.timeout);
        this.pending.delete(String(response.id));
        if (pending.resolveRaw) {
          pending.resolveRaw(response);
          return;
        }
        if (!response.ok) {
          pending.reject(new Error(String(response.error || 'WhisperX alignment failed.')));
          return;
        }
        const words = normalizeWhisperXWordTimings(response.words, Number(response.durationMs) || 0);
        pending.resolve(words);
      });

      child.stderr.on('data', (chunk: Buffer) => {
        const diagnostic = String(chunk).trim();
        if (diagnostic) console.warn('[WhisperX]', diagnostic.slice(0, 2000));
      });

      child.once('error', (error) => {
        this.worker = undefined;
        this.startup = undefined;
        this.rejectPending(error);
        reject(error);
      });

      child.once('exit', (code, signal) => {
        const error = new Error(`WhisperX worker exited (code=${code ?? 'none'}, signal=${signal ?? 'none'}).`);
        this.worker = undefined;
        this.startup = undefined;
        this.rejectPending(error);
      });

      child.once('spawn', () => resolve());
    }).catch((error) => {
      this.startup = undefined;
      throw error;
    });

    return this.startup;
  }

  private async alignSerial(input: AudioAlignmentInput): Promise<AudioAlignmentResult> {
    let audioPath = input.audioPath;
    let tempDir: string | undefined;
    if (!audioPath || !fs.existsSync(audioPath)) {
      if (!input.audioBuffer?.length) throw new Error('WhisperX needs an audio file or buffer.');
      tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'whisperx-audio-'));
      audioPath = path.join(tempDir, 'input.audio');
      await fs.promises.writeFile(audioPath, input.audioBuffer);
    }

    try {
      await this.ensureWorker();
      const child = this.worker;
      if (!child || !child.stdin.writable) throw new Error('WhisperX worker is not accepting requests.');

      this.touchIdleTimer();
      const id = randomUUID();
      const timeoutMs = Number(process.env.WHISPERX_ALIGN_TIMEOUT_MS) || 180000;
      const words = await new Promise<Array<{ text: string; startMs: number; endMs: number }>>((resolve, reject) => {
        const timeout = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error(`WhisperX alignment timed out after ${timeoutMs}ms.`));
        }, timeoutMs);
        this.pending.set(id, { resolve, reject, timeout });

        child.stdin.write(JSON.stringify({
          id,
          audioPath,
          text: input.text,
          lang: input.lang,
          durationMs: input.durationMs,
        }) + String.fromCharCode(10), (error) => {
          if (!error) return;
          const pending = this.pending.get(id);
          if (pending) {
            clearTimeout(pending.timeout);
            this.pending.delete(id);
          }
          reject(error);
        });
      });

      if (words.length === 0) throw new Error('WhisperX returned no usable word timestamps.');
      return {
        mode: 'word_aligned',
        provider: this.name,
        isApproximate: false,
        isPhonemeAligned: false,
        timingSource: 'forced_aligner',
        visemeCues: [],
        wordTimings: words,
        wordTimingSource: 'forced_aligner',
        wordTimingIsApproximate: false,
      };
    } finally {
      if (tempDir) await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  /**
   * Real health check: starts the persistent worker and asks it for versions, device and
   * ffmpeg visibility. warmupLanguages loads (and on first use downloads) those models.
   */
  public async healthCheck(options: { warmupLanguages?: string[]; timeoutMs?: number } = {}): Promise<WhisperXHealth> {
    const health: WhisperXHealth = {
      enabled: process.env.WHISPERX_ENABLED?.trim().toLowerCase() === 'true',
      pythonExecutable: this.getPythonExecutable(),
      workerScript: this.getWorkerScript(),
      importable: false,
      workerResponding: false,
      loadedLanguages: [],
      warmedLanguages: [],
    };
    if (!health.enabled) {
      health.error = 'WHISPERX_ENABLED is not true.';
      return health;
    }
    health.importable = await this.isAvailable();
    if (!health.importable) {
      health.error = 'The configured Python cannot import whisperx (see backend log for the probe error).';
      return health;
    }
    const run = async () => {
      await this.ensureWorker();
      const child = this.worker;
      if (!child || !child.stdin.writable) throw new Error('WhisperX worker is not accepting requests.');
      const id = randomUUID();
      const timeoutMs = options.timeoutMs ?? (options.warmupLanguages?.length ? 900_000 : 120_000);
      return new Promise<Record<string, unknown>>((resolve, reject) => {
        const timeout = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error(`WhisperX health check timed out after ${timeoutMs}ms.`));
        }, timeoutMs);
        this.pending.set(id, { resolve: () => undefined, resolveRaw: resolve, reject, timeout });
        child.stdin.write(JSON.stringify({ id, op: 'ping', warmupLanguages: options.warmupLanguages || [] }) + String.fromCharCode(10));
      });
    };
    const operation = this.requestQueue.then(run);
    this.requestQueue = operation.then(() => undefined, () => undefined);
    try {
      const response = await operation;
      if (!response.ok) {
        health.error = String(response.error || 'WhisperX worker reported an error.');
        return health;
      }
      health.workerResponding = true;
      health.whisperxVersion = String(response.whisperxVersion || '');
      health.torchVersion = String(response.torchVersion || '');
      health.device = String(response.device || '');
      health.ffmpegOnWorkerPath = Boolean(response.ffmpeg);
      health.loadedLanguages = Array.isArray(response.loadedLanguages) ? response.loadedLanguages.map(String) : [];
      health.warmedLanguages = Array.isArray(response.warmedLanguages) ? response.warmedLanguages.map(String) : [];
      if (!health.ffmpegOnWorkerPath) health.error = 'ffmpeg is not visible to the WhisperX worker; audio cannot be decoded.';
    } catch (error: any) {
      health.error = error?.message || String(error);
    }
    return health;
  }

  public align(input: AudioAlignmentInput): Promise<AudioAlignmentResult> {
    const operation = this.requestQueue.then(() => this.alignSerial(input));
    this.requestQueue = operation.then(() => undefined, () => undefined);
    return operation;
  }
}

export class AudioAlignmentProviderRegistry {
  private static customProviders: AudioAlignmentProvider[] = [];
  private static warnedMissingRhubarb = false;

  public static registerProvider(provider: AudioAlignmentProvider): void {
    this.customProviders = [
      provider,
      ...this.customProviders.filter((p) => p.name !== provider.name),
    ];
  }

  public static clearCustomProviders(): void {
    this.customProviders = [];
  }

  public static async resolveBestProvider(
    preferredProvider?: AudioAlignmentProvider,
  ): Promise<AudioAlignmentProvider> {
    if (preferredProvider && (await preferredProvider.isAvailable())) {
      return preferredProvider;
    }

    for (const custom of this.customProviders) {
      if (await custom.isAvailable()) {
        return custom;
      }
    }

    const rhubarb = new RhubarbLipSyncAlignmentProvider();
    if (await rhubarb.isAvailable()) {
      return rhubarb;
    }

    if (!this.warnedMissingRhubarb) {
      console.warn(
        '[AudioAlignment] Rhubarb Lip Sync is not installed or RHUBARB_BIN is invalid. ' +
        'Using approximate WAV energy alignment. Run "npm run setup:rhubarb" from the backend directory ' +
        'or configure RHUBARB_BIN to enable speech-recognition mouth cues.',
      );
      this.warnedMissingRhubarb = true;
    }
    return new WavEnergyEnvelopeAlignmentProvider();
  }

  public static async alignAudio(
    input: AudioAlignmentInput,
    options?: { provider?: AudioAlignmentProvider },
  ): Promise<AudioAlignmentResult> {
    if (!input.text || !input.text.trim()) {
      return {
        mode: 'unaligned',
        provider: 'none',
        isApproximate: false,
        isPhonemeAligned: false,
        timingSource: 'none',
        visemeCues: [],
        warning: 'Dialogue line has empty text.',
      };
    }

    const primary = await this.resolveBestProvider(options?.provider);
    let baseResult: AudioAlignmentResult;
    try {
      const result = await primary.align(input);
      if (result.mode !== 'unaligned' || primary instanceof WavEnergyEnvelopeAlignmentProvider) {
        baseResult = result;
      } else {
        baseResult = await new WavEnergyEnvelopeAlignmentProvider().align(input);
      }
    } catch (err: any) {
      console.warn(
        `[AudioAlignment] Primary provider "${primary.name}" failed (${err?.message || err}); falling back to WAV energy envelope alignment.`,
      );
      baseResult = await new WavEnergyEnvelopeAlignmentProvider().align(input);
    }

    // Viseme recognition and word-level forced alignment are different tasks.
    // WhisperX augments (never replaces) the existing mouth-cue provider.
    const wordAligner = WhisperXForcedAlignmentProvider.getInstance();
    if (await wordAligner.isAvailable()) {
      try {
        const wordResult = await wordAligner.align(input);
        return {
          ...baseResult,
          wordTimings: wordResult.wordTimings,
          wordTimingSource: 'forced_aligner',
          wordTimingIsApproximate: false,
          wordTimingWarning: undefined,
        };
      } catch (err: any) {
        return {
          ...baseResult,
          wordTimingSource: baseResult.wordTimings ? (baseResult.wordTimingSource || 'estimated') : 'estimated',
          wordTimingIsApproximate: true,
          wordTimingWarning: `WhisperX word alignment failed; estimated word timing will be used. ${err?.message || String(err)}`,
        };
      }
    }

    return {
      ...baseResult,
      wordTimingSource: baseResult.wordTimings ? (baseResult.wordTimingSource || 'forced_aligner') : 'estimated',
      wordTimingIsApproximate: baseResult.wordTimingIsApproximate ?? true,
      wordTimingWarning: baseResult.wordTimingWarning || 'WhisperX is not installed or enabled; word timing will be estimated.',
    };
  }

  /**
   * Aligns narration/subtitle words without producing character mouth cues.
   * The caller must keep estimated fallback metadata explicit in persisted scene data.
   */
  public static async alignWordTimings(input: AudioAlignmentInput): Promise<{
    wordTimings?: Array<{ text: string; startMs: number; endMs: number }>;
    wordTimingSource: 'forced_aligner' | 'estimated' | 'none';
    wordTimingIsApproximate: boolean;
    wordTimingWarning?: string;
  }> {
    if (!input.text?.trim()) {
      return {
        wordTimingSource: 'none',
        wordTimingIsApproximate: true,
        wordTimingWarning: 'No narration text is available for word alignment.',
      };
    }

    const aligner = WhisperXForcedAlignmentProvider.getInstance();
    if (!(await aligner.isAvailable())) {
      return {
        wordTimingSource: 'estimated',
        wordTimingIsApproximate: true,
        wordTimingWarning: 'WhisperX is not installed or enabled; narration word timing will be estimated.',
      };
    }

    try {
      const result = await aligner.align(input);
      return {
        wordTimings: result.wordTimings,
        wordTimingSource: 'forced_aligner',
        wordTimingIsApproximate: false,
      };
    } catch (error: any) {
      return {
        wordTimingSource: 'estimated',
        wordTimingIsApproximate: true,
        wordTimingWarning: `WhisperX narration alignment failed; estimated timing will be used. ${error?.message || String(error)}`,
      };
    }
  }
}

export function buildLipSyncMeta(result: AudioAlignmentResult): LipSyncMeta {
  return {
    mode: result.mode,
    provider: result.provider,
    isApproximate: result.isApproximate,
    isPhonemeAligned: result.isPhonemeAligned,
    timingSource: result.timingSource,
    alignedAt: new Date().toISOString(),
    warning: result.warning,
  };
}
