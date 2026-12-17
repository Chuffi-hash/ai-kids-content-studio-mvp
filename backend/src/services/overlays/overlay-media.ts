import { execFile, spawn } from 'child_process';
import { once } from 'events';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
// @ts-ignore
import ffmpegStatic from '@ffmpeg-installer/ffmpeg';
// @ts-ignore
import ffprobeStatic from '@ffprobe-installer/ffprobe';
import { Resvg } from '@resvg/resvg-js';
import { AlphaStats, BackgroundMode, KeyOptions, detectBackgroundColor, keyFrame, measureAlpha, parseHexColor, toHexColor } from './background-key.js';
import { DetectedFormat, OverlayFormat, detectOverlayFormat, extractLottieJson, parseLottie, sanitizeSvg, splitAnimatedWebp } from './overlay-format.js';

const execFileAsync = promisify(execFile);
const FFMPEG: string = (ffmpegStatic as any)?.path || 'ffmpeg';
const FFPROBE: string = (ffprobeStatic as any)?.path || 'ffprobe';
const MAX_PIXELS = 4096 * 4096;
const MAX_VIDEO_MS = 60_000;

export interface OverlayProcessingOptions {
  background: BackgroundMode;
  color?: string;
  tolerance?: number;
  softness?: number;
}

export interface ProcessedOverlay {
  status: 'ready' | 'needs_review' | 'reference';
  statusReason?: string;
  format: OverlayFormat;
  mimeType: string;
  codec?: string;
  hasTransparency: boolean;
  width: number;
  height: number;
  durationMs?: number;
  frameRate?: number;
  /** File names inside the asset's folder. */
  files: { primary: string; original: string; thumbnail?: string; preview?: string; attempt?: string };
  processing: OverlayProcessingOptions & { alpha?: AlphaStats };
}

interface MediaInfo {
  width: number;
  height: number;
  codec: string;
  durationMs: number;
  frameRate: number;
  nativeAlpha: boolean;
}

async function probe(file: string): Promise<MediaInfo> {
  const { stdout } = await execFileAsync(
    FFPROBE,
    ['-v', 'error', '-select_streams', 'v:0', '-show_streams', '-show_format', '-of', 'json', file],
    { timeout: 30_000 },
  );
  const data = JSON.parse(stdout);
  const stream = data.streams?.[0];
  if (!stream?.width || !stream?.height) throw new Error('This file has no picture that can be read');
  const [num, den] = String(stream.avg_frame_rate || stream.r_frame_rate || '0/1').split('/').map(Number);
  return {
    width: stream.width,
    height: stream.height,
    codec: stream.codec_name,
    durationMs: Math.round(Number(stream.duration || data.format?.duration || 0) * 1000),
    frameRate: den > 0 && num > 0 ? Math.round((num / den) * 1000) / 1000 : 0,
    nativeAlpha: stream.tags?.alpha_mode === '1' || /^(yuva|rgba|bgra|argb|abgr|gbrap|pal8|ya)/.test(stream.pix_fmt || ''),
  };
}

/** ffmpeg's built-in VP8/VP9 decoders drop the alpha layer; the libvpx ones keep it. */
function decoderFor(codec: string): string[] {
  if (codec === 'vp9') return ['-c:v', 'libvpx-vp9'];
  if (codec === 'vp8') return ['-c:v', 'libvpx'];
  return [];
}

async function* readFrames(
  file: string,
  codec: string,
  width: number,
  height: number,
  options: { filter?: string; limit?: number } = {},
): AsyncGenerator<Buffer> {
  const child = spawn(FFMPEG, [
    '-v', 'error', ...decoderFor(codec), '-i', file, '-an',
    ...(options.filter ? ['-vf', options.filter] : []),
    ...(options.limit ? ['-frames:v', String(options.limit)] : []),
    '-vsync', '0', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-',
  ]);
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-2000); });
  const closed = once(child, 'close');
  closed.catch(() => {});
  const size = width * height * 4;
  let frame = Buffer.allocUnsafe(size);
  let filled = 0;
  try {
    for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
      for (let at = 0; at < chunk.length; ) {
        const take = Math.min(size - filled, chunk.length - at);
        chunk.copy(frame, filled, at, at + take);
        filled += take;
        at += take;
        if (filled === size) {
          yield frame;
          frame = Buffer.allocUnsafe(size);
          filled = 0;
        }
      }
    }
    const [code] = await closed;
    if (code !== 0) throw new Error(`The file could not be read: ${stderr.trim().split('\n').pop() || `ffmpeg exit ${code}`}`);
  } finally {
    if (child.exitCode === null) child.kill();
  }
}

async function firstFrame(file: string, info: MediaInfo): Promise<Buffer> {
  for await (const frame of readFrames(file, info.codec, info.width, info.height, { limit: 1 })) return frame;
  throw new Error('The file has no frames');
}

/** Reads a finished file back and measures the transparency that is really in it. */
async function measureFileAlpha(file: string, info: MediaInfo, still: boolean): Promise<AlphaStats> {
  const scale = Math.min(1, 240 / Math.max(info.width, info.height));
  const width = Math.max(2, Math.round(info.width * scale));
  const height = Math.max(2, Math.round(info.height * scale));
  const all: AlphaStats[] = [];
  const options = { filter: `scale=${width}:${height}:flags=area`, limit: still ? 1 : undefined };
  for await (const frame of readFrames(file, info.codec, width, height, options)) all.push(measureAlpha(frame, width, height));
  if (all.length === 0) throw new Error('The file has no frames');
  const mean = (key: keyof AlphaStats) => all.reduce((sum, s) => sum + s[key], 0) / all.length;
  return {
    transparent: mean('transparent'),
    visible: Math.max(...all.map((s) => s.visible)),
    edgeTransparent: mean('edgeTransparent'),
  };
}

async function writeKeyed(input: string, info: MediaInfo, output: string, still: boolean, key: KeyOptions): Promise<void> {
  // 4:2:0 video needs even sides; padding keeps the picture unscaled.
  const evenSides = info.width % 2 === 0 && info.height % 2 === 0;
  const encoder = spawn(FFMPEG, [
    '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${info.width}x${info.height}`,
    ...(still ? [] : ['-r', String(info.frameRate || 30)]), '-i', '-',
    ...(still || evenSides ? [] : ['-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2:color=black@0']),
    ...(still
      ? ['-frames:v', '1', '-c:v', 'png', '-pix_fmt', 'rgba']
      : ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', '-b:v', '0', '-crf', '24', '-deadline', 'good', '-cpu-used', '4', '-row-mt', '1', '-threads', '4']),
    output,
  ]);
  let stderr = '';
  encoder.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-2000); });
  encoder.stdin.on('error', () => {});
  const closed = once(encoder, 'close');
  closed.catch(() => {});
  try {
    for await (const frame of readFrames(input, info.codec, info.width, info.height, { limit: still ? 1 : undefined })) {
      keyFrame(frame, info.width, info.height, key);
      if (encoder.exitCode !== null) break;
      if (!encoder.stdin.write(frame)) await Promise.race([once(encoder.stdin, 'drain'), closed]);
    }
    encoder.stdin.end();
    const [code] = await closed;
    if (code !== 0) throw new Error(`The transparent file could not be written: ${stderr.trim().split('\n').pop()}`);
  } finally {
    if (encoder.exitCode === null) encoder.kill();
  }
}

const fitInside = (size: number) => `scale=${size}:${size}:force_original_aspect_ratio=decrease`;

async function writeThumbnail(input: string, info: MediaInfo, output: string, still: boolean): Promise<void> {
  const seek = still || !info.durationMs ? [] : ['-ss', (info.durationMs / 2000).toFixed(3)];
  await execFileAsync(FFMPEG, [
    '-y', '-v', 'error', ...decoderFor(info.codec), '-i', input, ...seek, '-frames:v', '1',
    '-vf', fitInside(320), '-pix_fmt', 'rgba', output,
  ], { timeout: 120_000 });
}

async function writePreview(input: string, info: MediaInfo, output: string): Promise<void> {
  await execFileAsync(FFMPEG, [
    '-y', '-v', 'error', ...decoderFor(info.codec), '-i', input, '-an',
    '-vf', `${fitInside(480)},scale=trunc(iw/2)*2:trunc(ih/2)*2`,
    '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', '-b:v', '0', '-crf', '34', '-deadline', 'realtime', '-cpu-used', '8', output,
  ], { timeout: 300_000, maxBuffer: 16 * 1024 * 1024 });
}

function assertUsableSize(width: number, height: number, durationMs = 0): void {
  if (width * height > MAX_PIXELS) throw new Error('This file is larger than 4096 x 4096 pixels');
  if (durationMs > MAX_VIDEO_MS) throw new Error('Overlay animations can be at most 60 seconds long');
}

/** Why a file that should be see-through is not, or null when the transparency is real. */
export function transparencyProblem(alpha: AlphaStats, keyed: boolean): string | null {
  if (alpha.visible < 0.0005) return 'Almost nothing is left after removing the background. Lower the strength or choose another colour.';
  if (alpha.transparent < 0.02) return 'The background is still there.';
  if (keyed && alpha.edgeTransparent < 0.8) return 'Part of the background is still visible around the edges.';
  return null;
}

/** Turns an original file into a usable overlay. Results are written next to the original, which is never changed. */
export async function processOverlayFile(dir: string, originalName: string, options: OverlayProcessingOptions): Promise<ProcessedOverlay> {
  const data = await fs.promises.readFile(path.join(dir, originalName));
  const detected = detectOverlayFormat(data);
  if (!detected) throw new Error('This file type is not supported. Use PNG, SVG, WebM, GIF, WebP, Lottie, MP4 or JPEG.');

  const stamp = Date.now().toString(36);
  if (detected.format === 'svg') return processSvg(dir, originalName, data, options, stamp);
  if (detected.format === 'lottie') return processLottie(dir, originalName, data, options, stamp);
  if (detected.format === 'webp' && detected.animated) return processAnimatedWebp(dir, originalName, data, options, stamp);
  return processRaster(dir, originalName, detected, options, stamp);
}

async function processRaster(
  dir: string,
  originalName: string,
  detected: DetectedFormat,
  options: OverlayProcessingOptions,
  stamp: string,
): Promise<ProcessedOverlay> {
  const original = path.join(dir, originalName);
  const info = await probe(original);
  const still = !detected.animated;
  assertUsableSize(info.width, info.height, still ? 0 : info.durationMs);

  const finish = async (
    primary: string,
    primaryInfo: MediaInfo,
    result: Pick<ProcessedOverlay, 'status' | 'statusReason' | 'hasTransparency' | 'processing'>,
    attempt?: string,
  ): Promise<ProcessedOverlay> => {
    const primaryPath = path.join(dir, primary);
    const thumbnail = `thumbnail-${stamp}.png`;
    await writeThumbnail(primaryPath, primaryInfo, path.join(dir, thumbnail), still);
    const preview = still ? undefined : `preview-${stamp}.webm`;
    if (preview) await writePreview(primaryPath, primaryInfo, path.join(dir, preview));
    const type = primary === originalName
      ? { format: detected.format, mimeType: detected.mimeType }
      : still ? { format: 'png' as const, mimeType: 'image/png' } : { format: 'webm' as const, mimeType: 'video/webm' };
    return {
      ...type,
      ...result,
      codec: primaryInfo.codec,
      width: primaryInfo.width,
      height: primaryInfo.height,
      durationMs: still ? undefined : primaryInfo.durationMs || info.durationMs,
      frameRate: still ? undefined : primaryInfo.frameRate,
      files: { primary, original: originalName, thumbnail, preview, attempt },
    };
  };

  if (info.nativeAlpha) {
    const alpha = await measureFileAlpha(original, info, still);
    if (!transparencyProblem(alpha, false)) {
      return finish(originalName, info, { status: 'ready', hasTransparency: true, processing: { ...options, alpha } });
    }
  }
  if (options.background === 'keep') {
    return finish(originalName, info, {
      status: detected.format === 'jpeg' ? 'reference' : 'ready',
      hasTransparency: false,
      processing: options,
    });
  }

  const glow = options.background === 'glow';
  const color = glow
    ? ([0, 0, 0] as [number, number, number])
    : options.color ? parseHexColor(options.color) : detectBackgroundColor(await firstFrame(original, info), info.width, info.height);
  if (!color) {
    return finish(originalName, info, {
      status: 'needs_review',
      statusReason: 'The background is not one flat colour, so it could not be removed. Choose a colour, or keep the background.',
      hasTransparency: false,
      processing: options,
    });
  }

  const key: KeyOptions = {
    mode: glow ? 'glow' : 'color',
    color,
    tolerance: options.tolerance ?? (glow ? 10 : 35),
    softness: options.softness ?? 30,
  };
  const used: OverlayProcessingOptions = { background: options.background, color: toHexColor(color), tolerance: key.tolerance, softness: key.softness };
  const output = `processed-${stamp}.${still ? 'png' : 'webm'}`;
  await writeKeyed(original, info, path.join(dir, output), still, key);

  const outputInfo = await probe(path.join(dir, output));
  const alpha = await measureFileAlpha(path.join(dir, output), outputInfo, still);
  const problem = outputInfo.nativeAlpha ? transparencyProblem(alpha, true) : 'The new file has no transparency.';
  if (problem) {
    return finish(originalName, info, { status: 'needs_review', statusReason: problem, hasTransparency: false, processing: { ...used, alpha } }, output);
  }
  return finish(output, outputInfo, { status: 'ready', hasTransparency: true, processing: { ...used, alpha } });
}

async function processSvg(
  dir: string,
  originalName: string,
  data: Buffer,
  options: OverlayProcessingOptions,
  stamp: string,
): Promise<ProcessedOverlay> {
  const svg = sanitizeSvg(data.toString('utf8'));
  const image = new Resvg(svg);
  const scale = Math.min(1, 320 / Math.max(image.width, image.height));
  const rendered = new Resvg(svg, { fitTo: { mode: 'width', value: Math.max(1, Math.round(image.width * scale)) } }).render();
  const alpha = measureAlpha(rendered.pixels, rendered.width, rendered.height);
  if (alpha.visible === 0) throw new Error('This SVG draws nothing that can be shown');
  const primary = `processed-${stamp}.svg`;
  const thumbnail = `thumbnail-${stamp}.png`;
  await fs.promises.writeFile(path.join(dir, primary), svg, 'utf8');
  await fs.promises.writeFile(path.join(dir, thumbnail), rendered.asPng());
  return {
    status: 'ready',
    format: 'svg',
    mimeType: 'image/svg+xml',
    hasTransparency: !transparencyProblem(alpha, false),
    width: Math.round(image.width),
    height: Math.round(image.height),
    files: { primary, original: originalName, thumbnail },
    processing: { ...options, alpha },
  };
}

async function processLottie(
  dir: string,
  originalName: string,
  data: Buffer,
  options: OverlayProcessingOptions,
  stamp: string,
): Promise<ProcessedOverlay> {
  const json = extractLottieJson(data);
  const info = parseLottie(json)!;
  assertUsableSize(info.width, info.height, info.durationMs);
  const primary = `processed-${stamp}.json`;
  await fs.promises.writeFile(path.join(dir, primary), json, 'utf8');
  return {
    status: 'ready',
    format: 'lottie',
    mimeType: 'application/json',
    // Lottie always draws on an empty canvas.
    hasTransparency: true,
    width: info.width,
    height: info.height,
    durationMs: info.durationMs,
    frameRate: info.frameRate,
    files: { primary, original: originalName },
    processing: options,
  };
}

async function processAnimatedWebp(
  dir: string,
  originalName: string,
  data: Buffer,
  options: OverlayProcessingOptions,
  stamp: string,
): Promise<ProcessedOverlay> {
  const { width, height, frames } = splitAnimatedWebp(data);
  if (frames.length === 0) throw new Error('This animated WebP has no frames');
  const durationMs = frames.reduce((sum, frame) => sum + frame.durationMs, 0);
  assertUsableSize(width, height, durationMs);
  const middle = path.join(dir, `frame-${stamp}.webp`);
  const thumbnail = `thumbnail-${stamp}.png`;
  await fs.promises.writeFile(middle, frames[frames.length >> 1].data);
  try {
    const info = await probe(middle);
    const alpha = await measureFileAlpha(middle, info, true);
    await writeThumbnail(middle, info, path.join(dir, thumbnail), true);
    const transparent = !transparencyProblem(alpha, false);
    const usable = transparent || options.background === 'keep';
    return {
      status: usable ? 'ready' : 'needs_review',
      statusReason: usable ? undefined : 'This animated WebP has a background, which cannot be removed from this format. Import an MP4 or WebM, or keep the background.',
      format: 'webp',
      mimeType: 'image/webp',
      hasTransparency: transparent,
      width,
      height,
      durationMs,
      frameRate: durationMs > 0 ? Math.round((frames.length / durationMs) * 100_000) / 100 : undefined,
      files: { primary: originalName, original: originalName, thumbnail },
      processing: { ...options, alpha },
    };
  } finally {
    await fs.promises.rm(middle, { force: true });
  }
}
