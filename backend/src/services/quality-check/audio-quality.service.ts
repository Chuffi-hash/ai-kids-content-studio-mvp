import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { execFile } from 'child_process';
import { FFMPEG_PATH, FFPROBE_PATH } from '../../utils/ffmpeg-paths.js';

const execFileAsync = promisify(execFile);

export type QualitySeverity = 'error' | 'warn' | 'info';

export interface QualityIssue {
  code: string;
  severity: QualitySeverity;
  message: string;
  fix?: 'normalize' | 'trim' | 'regenerate' | 'generate_background' | 'edit_scene';
}

export interface AudioMetrics {
  durationSec: number;
  sampleRate: number | null;
  integratedLufs: number | null;
  truePeakDb: number | null;
  maxVolumeDb: number | null;
  meanVolumeDb: number | null;
  leadingSilenceSec: number;
  trailingSilenceSec: number;
  longestInternalGapSec: number;
  totalSilenceSec: number;
}

export const AUDIO_QC_THRESHOLDS = {
  silenceNoiseDb: -45,
  silenceMinSec: 0.35,
  truePeakMaxDb: -1.0,
  maxVolumeClipDb: -0.1,
  lufsMin: -23,
  lufsMax: -13,
  unevenLu: 4,
  leadingSilenceMaxSec: 0.8,
  trailingSilenceMaxSec: 1.2,
  internalGapMaxSec: 2.0,
  // Speaking rate in letters per second of voiced audio (spaces and punctuation not counted).
  // Devanagari counts vowel signs as letters, so Hindi runs faster than English by this measure.
  lettersPerSec: { hi: [7, 24], en: [8, 22] } as Record<string, [number, number]>,
  normalizeTargetLufs: -16,
  normalizeTruePeakDb: -1.5,
  trimKeepSec: 0.15,
};

const num = (re: RegExp, text: string): number | null => {
  const m = text.match(re);
  if (!m) return null;
  const v = parseFloat(m[1]);
  return Number.isFinite(v) ? v : null;
};

/** Parses the stderr of one ebur128 + silencedetect + volumedetect ffmpeg pass. */
export function parseAnalysisOutput(stderr: string, durationSec: number): Omit<AudioMetrics, 'durationSec' | 'sampleRate'> {
  const summary = stderr.slice(stderr.lastIndexOf('Summary:'));
  const integrated = num(/I:\s+(-?[\d.]+|-inf)\s+LUFS/, summary);
  const peak = num(/Peak:\s+(-?[\d.]+)\s+dBFS/, summary);

  const silences: Array<{ start: number; end: number }> = [];
  let openStart: number | null = null;
  for (const line of stderr.split(/\r?\n/)) {
    const s = line.match(/silence_start:\s*(-?[\d.]+)/);
    if (s) openStart = Math.max(0, parseFloat(s[1]));
    const e = line.match(/silence_end:\s*([\d.]+)/);
    if (e && openStart !== null) {
      silences.push({ start: openStart, end: parseFloat(e[1]) });
      openStart = null;
    }
  }
  if (openStart !== null) silences.push({ start: openStart, end: durationSec });

  const edge = 0.05;
  let leading = 0;
  let trailing = 0;
  let longestInternal = 0;
  let total = 0;
  for (const s of silences) {
    const len = Math.max(0, s.end - s.start);
    total += len;
    if (s.start <= edge) leading = len;
    else if (s.end >= durationSec - edge) trailing = len;
    else longestInternal = Math.max(longestInternal, len);
  }

  return {
    // ebur128 reports -70 LUFS when no block is loud enough to measure (silence or very short clips).
    integratedLufs: integrated !== null && integrated > -69.9 ? integrated : null,
    truePeakDb: peak,
    maxVolumeDb: num(/max_volume:\s*(-?[\d.]+)\s*dB/, stderr),
    meanVolumeDb: num(/mean_volume:\s*(-?[\d.]+)\s*dB/, stderr),
    leadingSilenceSec: round2(leading),
    trailingSilenceSec: round2(trailing),
    longestInternalGapSec: round2(longestInternal),
    totalSilenceSec: round2(total),
  };
}

const round2 = (v: number) => Math.round(v * 100) / 100;

export async function probeAudio(filePath: string): Promise<{ durationSec: number; sampleRate: number | null }> {
  const { stdout } = await execFileAsync(FFPROBE_PATH, [
    '-v', 'error',
    '-select_streams', 'a:0',
    '-show_entries', 'stream=sample_rate:format=duration',
    '-of', 'json',
    filePath,
  ]);
  const data = JSON.parse(stdout);
  const durationSec = parseFloat(data?.format?.duration);
  const sampleRate = parseInt(data?.streams?.[0]?.sample_rate, 10);
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    throw new Error('ffprobe returned no duration');
  }
  return { durationSec, sampleRate: Number.isFinite(sampleRate) ? sampleRate : null };
}

export async function analyzeAudioFile(filePath: string): Promise<AudioMetrics> {
  const { durationSec, sampleRate } = await probeAudio(filePath);
  const t = AUDIO_QC_THRESHOLDS;
  // framelog=56 (trace) keeps ebur128's per-frame lines out of the info-level log.
  const af = `ebur128=peak=true:framelog=56,silencedetect=n=${t.silenceNoiseDb}dB:d=${t.silenceMinSec},volumedetect`;
  const { stderr } = await execFileAsync(
    FFMPEG_PATH,
    ['-hide_banner', '-nostats', '-i', filePath, '-af', af, '-f', 'null', '-'],
    { timeout: 60000, maxBuffer: 16 * 1024 * 1024 },
  );
  return { durationSec: round2(durationSec), sampleRate, ...parseAnalysisOutput(stderr, durationSec) };
}

export function countLetters(text: string): number {
  return (text.match(/[\p{L}\p{M}]/gu) || []).length;
}

/** Rules for one clip on its own. Story-wide rules (uneven levels) are applied by the caller. */
export function evaluateClip(metrics: AudioMetrics, opts: { text?: string; lang?: string } = {}): QualityIssue[] {
  const t = AUDIO_QC_THRESHOLDS;
  const issues: QualityIssue[] = [];

  if ((metrics.truePeakDb !== null && metrics.truePeakDb > t.truePeakMaxDb) ||
      (metrics.maxVolumeDb !== null && metrics.maxVolumeDb >= t.maxVolumeClipDb)) {
    issues.push({
      code: 'CLIPPING',
      severity: 'warn',
      message: `Peaks reach ${metrics.truePeakDb ?? metrics.maxVolumeDb} dB, so loud parts may crackle. Normalize to bring peaks down.`,
      fix: 'normalize',
    });
  }

  if (metrics.integratedLufs === null) {
    issues.push({ code: 'NO_SPEECH', severity: 'error', message: 'No measurable speech in this clip (silent or too short).', fix: 'regenerate' });
  } else if (metrics.integratedLufs < t.lufsMin) {
    issues.push({ code: 'TOO_QUIET', severity: 'warn', message: `Too quiet (${metrics.integratedLufs} LUFS; aim for about ${t.normalizeTargetLufs}).`, fix: 'normalize' });
  } else if (metrics.integratedLufs > t.lufsMax) {
    issues.push({ code: 'TOO_LOUD', severity: 'warn', message: `Too loud (${metrics.integratedLufs} LUFS; aim for about ${t.normalizeTargetLufs}).`, fix: 'normalize' });
  }

  if (metrics.leadingSilenceSec > t.leadingSilenceMaxSec) {
    issues.push({ code: 'LEADING_SILENCE', severity: 'warn', message: `${metrics.leadingSilenceSec}s of silence before speech starts.`, fix: 'trim' });
  }
  if (metrics.trailingSilenceSec > t.trailingSilenceMaxSec) {
    issues.push({ code: 'TRAILING_SILENCE', severity: 'info', message: `${metrics.trailingSilenceSec}s of silence after speech ends.`, fix: 'trim' });
  }
  if (metrics.longestInternalGapSec > t.internalGapMaxSec) {
    issues.push({ code: 'LONG_PAUSE', severity: 'warn', message: `A ${metrics.longestInternalGapSec}s pause in the middle; viewers may think the video stalled.`, fix: 'regenerate' });
  }

  const letters = opts.text ? countLetters(opts.text) : 0;
  const voicedSec = metrics.durationSec - metrics.totalSilenceSec;
  if (letters >= 15 && voicedSec > 0.3) {
    const lang = (opts.lang || '').toLowerCase().startsWith('hi') ? 'hi' : 'en';
    const [lo, hi] = t.lettersPerSec[lang];
    const rate = round2(letters / voicedSec);
    if (rate > hi) {
      issues.push({ code: 'SPEECH_TOO_FAST', severity: 'warn', message: `Audio is shorter than the text needs (${rate} letters/s); speech may be cut off or skipped.`, fix: 'regenerate' });
    } else if (rate < lo) {
      issues.push({ code: 'SPEECH_TOO_SLOW', severity: 'warn', message: `Audio is much longer than the text needs (${rate} letters/s); the voice may have repeated or garbled words.`, fix: 'regenerate' });
    }
  }

  return issues;
}

/** Flags clips that sit far from the story's median loudness. */
export function unevenLevelIssues(lufsByClip: Array<number | null>): Array<QualityIssue | null> {
  const values = lufsByClip.filter((v): v is number => v !== null).sort((a, b) => a - b);
  if (values.length < 3) return lufsByClip.map(() => null);
  const median = values[Math.floor(values.length / 2)];
  return lufsByClip.map((v) =>
    v !== null && Math.abs(v - median) > AUDIO_QC_THRESHOLDS.unevenLu
      ? {
          code: 'UNEVEN_LEVEL',
          severity: 'warn' as const,
          message: `${round2(v - median) > 0 ? 'Louder' : 'Quieter'} than the rest of the story by ${Math.abs(round2(v - median))} LU.`,
          fix: 'normalize' as const,
        }
      : null,
  );
}

function outputCodecArgs(ext: string): string[] {
  if (ext === '.wav') return ['-c:a', 'pcm_s16le'];
  if (ext === '.ogg') return ['-c:a', 'libvorbis', '-q:a', '5'];
  return ['-c:a', 'libmp3lame', '-q:a', '3'];
}

/** Writes a loudness-normalized copy of a clip. Keeps sample rate (loudnorm otherwise outputs 192 kHz). */
export async function normalizeLoudness(inPath: string, outPath: string): Promise<void> {
  const { sampleRate } = await probeAudio(inPath);
  const t = AUDIO_QC_THRESHOLDS;
  await execFileAsync(FFMPEG_PATH, [
    '-y', '-hide_banner', '-loglevel', 'error', '-i', inPath,
    '-af', `loudnorm=I=${t.normalizeTargetLufs}:TP=${t.normalizeTruePeakDb}:LRA=11`,
    '-ar', String(sampleRate || 24000),
    ...outputCodecArgs(path.extname(outPath).toLowerCase()),
    outPath,
  ], { timeout: 60000 });
}

/** Writes a copy with silence trimmed from start and end, keeping a short natural margin. */
export async function trimSilence(inPath: string, outPath: string): Promise<void> {
  const t = AUDIO_QC_THRESHOLDS;
  const { sampleRate } = await probeAudio(inPath);
  const rate = sampleRate || 24000;
  const trim = `silenceremove=start_periods=1:start_threshold=${t.silenceNoiseDb}dB`;
  const keepMs = Math.round(t.trimKeepSec * 1000);
  await execFileAsync(FFMPEG_PATH, [
    '-y', '-hide_banner', '-loglevel', 'error', '-i', inPath,
    '-af', `${trim},areverse,${trim},areverse,adelay=${keepMs}|${keepMs},apad=pad_len=${Math.round(t.trimKeepSec * rate)}`,
    ...outputCodecArgs(path.extname(outPath).toLowerCase()),
    outPath,
  ], { timeout: 60000 });
}

/** Normalizes a freshly generated clip in place. Returns false (and leaves the file as is) on failure. */
export async function normalizeGeneratedClip(filePath: string): Promise<boolean> {
  const tmp = filePath.replace(/(\.[a-z0-9]+)$/i, '.norm$1');
  try {
    await normalizeLoudness(filePath, tmp);
    await fs.promises.rename(tmp, filePath);
    return true;
  } catch (err) {
    console.warn(`[AudioQuality] Could not normalize ${path.basename(filePath)}:`, (err as Error).message);
    await fs.promises.unlink(tmp).catch(() => {});
    return false;
  }
}
