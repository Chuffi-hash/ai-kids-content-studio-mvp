import fs from 'fs';
import os from 'os';
import path from 'path';
import { randomUUID } from 'crypto';
import { promisify } from 'util';
import { execFile } from 'child_process';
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
    try {
      const res = await primary.align(input);
      if (res.mode !== 'unaligned' || primary instanceof WavEnergyEnvelopeAlignmentProvider) {
        return res;
      }
    } catch (err: any) {
      console.warn(
        `[AudioAlignment] Primary provider "${primary.name}" failed (${err?.message || err}); falling back to WAV energy envelope alignment.`,
      );
    }

    const fallback = new WavEnergyEnvelopeAlignmentProvider();
    return fallback.align(input);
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
