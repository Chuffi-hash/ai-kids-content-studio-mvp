import { createHash } from 'crypto';
import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg';
import { LocalStorageService } from '../storage/local-storage.service.js';
import type { BindableCharacter } from './character-binding.js';

/** Bump to rebuild every cached cutout after changing the algorithm. */
const CUTOUT_VERSION = 2;

export interface RgbaImage {
  data: Buffer;
  width: number;
  height: number;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export class BackdropError extends Error {}

function distance(data: Buffer, i: number, c: number[]): number {
  return Math.hypot(data[i] - c[0], data[i + 1] - c[1], data[i + 2] - c[2]);
}

function backdropColor({ data, width, height }: RgbaImage): number[] {
  const samples: number[][] = [];
  for (let s = 0; s < 32; s++) {
    const x = Math.floor((s / 31) * (width - 1));
    const y = Math.floor((s / 31) * (height - 1));
    for (const [px, py] of [[x, 1], [x, height - 2], [1, y], [width - 2, y]]) {
      const i = (py * width + px) * 4;
      samples.push([data[i], data[i + 1], data[i + 2]]);
    }
  }
  const median = [0, 1, 2].map((c) => samples.map((p) => p[c]).sort((a, b) => a - b)[samples.length >> 1]);
  const matching = samples.filter((p) => Math.hypot(p[0] - median[0], p[1] - median[1], p[2] - median[2]) < 40);
  if (matching.length < samples.length * 0.9) throw new BackdropError('backdrop is not a plain colour');
  return median;
}

interface Subject {
  image: RgbaImage;
  bg: number[];
  /** 1 = not part of the character. */
  outside: Uint8Array;
  box: Box;
  size: number;
}

interface Pocket {
  pixels: number[];
  /** Centre, relative to the picture. */
  x: number;
  y: number;
}

function forNeighbours(p: number, width: number, total: number, to: (q: number) => void): void {
  const x = p % width;
  if (x > 0) to(p - 1);
  if (x + 1 < width) to(p + 1);
  if (p >= width) to(p - width);
  if (p + width < total) to(p + width);
}

/** Pixels reachable from the seeds through pixels that pass the test. Marks them in `seen`. */
function flood(seeds: number[], seen: Uint8Array, width: number, test: (p: number) => boolean): number[] {
  const found: number[] = [];
  const visit = (p: number) => {
    if (seen[p] || !test(p)) return;
    seen[p] = 1;
    found.push(p);
  };
  seeds.forEach(visit);
  for (let i = 0; i < found.length; i++) forNeighbours(found[i], width, seen.length, visit);
  return found;
}

function backdropTest(data: Buffer, bg: number[]) {
  return (p: number) => {
    const i = p * 4;
    const high = Math.max(data[i], data[i + 1], data[i + 2]);
    const low = Math.min(data[i], data[i + 1], data[i + 2]);
    return distance(data, i, bg) <= 86 && (high - low) / (high || 1) < 0.48;
  };
}

/** Drops specks and generator watermarks, which are tiny islands apart from the character. */
function keepCharacterOnly(outside: Uint8Array, width: number): { box: Box; size: number } {
  const seen = Uint8Array.from(outside);
  const islands: number[][] = [];
  for (let p = 0; p < seen.length; p++) {
    if (!seen[p]) islands.push(flood([p], seen, width, () => true));
  }
  const size = islands.reduce((max, island) => Math.max(max, island.length), 0);
  const box: Box = { left: width, top: outside.length / width, right: -1, bottom: -1 };
  for (const island of islands) {
    const keep = island.length >= size * 0.02;
    for (const p of island) {
      if (!keep) { outside[p] = 1; continue; }
      const x = p % width;
      const y = (p - x) / width;
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x);
      box.top = Math.min(box.top, y);
      box.bottom = Math.max(box.bottom, y);
    }
  }
  return { box, size };
}

function findSubject(image: RgbaImage): Subject {
  const { data, width, height } = image;
  const total = width * height;
  const bg = backdropColor(image);
  const outside = new Uint8Array(total);
  const edges: number[] = [];
  for (let x = 0; x < width; x++) edges.push(x, total - width + x);
  for (let y = 0; y < height; y++) edges.push(y * width, y * width + width - 1);
  flood(edges, outside, width, backdropTest(data, bg));

  const rough = keepCharacterOnly(outside, width);
  if (rough.size < total * 0.005) throw new BackdropError('no character found on the backdrop');

  // Ground shadow is the backdrop colour darkened evenly; only look for it at the feet.
  const feet = Math.round(rough.box.bottom - (rough.box.bottom - rough.box.top) * 0.05) * width;
  const isShadow = (p: number) => {
    if (p < feet) return false;
    const i = p * 4;
    const shade = (data[i] + data[i + 1] + data[i + 2]) / (bg[0] + bg[1] + bg[2]);
    return shade > 0.5 && [0, 1, 2].every((c) => Math.abs(data[i + c] - shade * bg[c]) < 14);
  };
  const besideFeet: number[] = [];
  for (let p = feet; p < total; p++) {
    if (outside[p]) forNeighbours(p, width, total, (q) => { if (!outside[q]) besideFeet.push(q); });
  }
  flood(besideFeet, outside, width, isShadow);

  return { image, bg, outside, ...keepCharacterOnly(outside, width) };
}

/** Backdrop-coloured areas enclosed by the character below the head: gaps between limbs, or white clothing. */
function enclosedPockets({ image, bg, outside, box, size }: Subject): Pocket[] {
  const { data, width, height } = image;
  const seen = Uint8Array.from(outside);
  const isBackdrop = backdropTest(data, bg);
  const pockets: Pocket[] = [];
  const belowHead = Math.round(box.top + (box.bottom - box.top) * 0.35);
  for (let p = belowHead * width; p < seen.length; p++) {
    const pixels = flood([p], seen, width, isBackdrop);
    if (pixels.length < 12 || pixels.length > size * 0.03) continue;
    const distances = pixels.map((q) => distance(data, q * 4, bg)).sort((a, b) => a - b);
    if (distances[distances.length >> 1] > 25) continue;
    const x = pixels.reduce((sum, q) => sum + (q % width), 0) / pixels.length / width;
    const y = pixels.reduce((sum, q) => sum + Math.floor(q / width), 0) / pixels.length / height;
    pockets.push({ pixels, x, y });
  }
  return pockets;
}

/**
 * Opens the gaps between moving limbs. A gap comes and goes as the character walks, while a
 * white button or pattern stays in the same place, so anything seen in most frames is kept.
 */
function openLimbGaps(subjects: Subject[]): void {
  const pocketsByFrame = subjects.map(enclosedPockets);
  pocketsByFrame.forEach((pockets, frame) => {
    for (const pocket of pockets) {
      const seenIn = pocketsByFrame.filter((others) =>
        others.some((other) => Math.hypot(other.x - pocket.x, other.y - pocket.y) < 0.03)).length;
      if (seenIn > subjects.length / 2) continue;
      for (const p of pocket.pixels) subjects[frame].outside[p] = 1;
    }
  });
}

/** Clears everything outside the character and un-blends edge pixels so no pale halo remains. */
function applyTransparency({ image, bg, outside }: Subject): void {
  const { data, width, height } = image;
  const source = Buffer.from(data);
  const RADIUS = 2;
  for (let p = 0; p < outside.length; p++) {
    const i = p * 4;
    if (outside[p]) { data.fill(0, i, i + 4); continue; }
    const x = p % width;
    const y = (p - x) / width;
    let nearEdge = false;
    let solid = 0;
    for (let ny = Math.max(0, y - RADIUS); ny <= Math.min(height - 1, y + RADIUS); ny++) {
      for (let nx = Math.max(0, x - RADIUS); nx <= Math.min(width - 1, x + RADIUS); nx++) {
        const n = ny * width + nx;
        if (outside[n]) nearEdge = true;
        else solid = Math.max(solid, distance(source, n * 4, bg));
      }
    }
    if (!nearEdge || !solid) continue;
    const alpha = Math.min(1, distance(source, i, bg) / solid);
    for (let c = 0; c < 3; c++) {
      data[i + c] = Math.max(0, Math.min(255, Math.round((source[i + c] - (1 - alpha) * bg[c]) / (alpha || 1))));
    }
    data[i + 3] = Math.round(alpha * 255);
  }
}

function crop(image: RgbaImage, box: Box): RgbaImage {
  const width = box.right - box.left + 1;
  const height = box.bottom - box.top + 1;
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const from = ((box.top + y) * image.width + box.left) * 4;
    image.data.copy(data, y * width * 4, from, from + width * 4);
  }
  return { data, width, height };
}

/** Same margins as the standing cutouts, so the character keeps its size when it starts walking. */
function withMargin(box: Box, image: RgbaImage): Box {
  const padX = Math.round((box.right - box.left + 1) * 0.1);
  const padY = Math.round((box.bottom - box.top + 1) * 0.08);
  return {
    left: Math.max(0, box.left - padX),
    top: Math.max(0, box.top - padY),
    right: Math.min(image.width - 1, box.right + padX),
    bottom: Math.min(image.height - 1, box.bottom + padY),
  };
}

/** Cuts out a whole cycle with one shared crop, so the character doesn't jitter between frames. */
export function cutOutCycle(images: RgbaImage[]): RgbaImage[] {
  const subjects = images.map(findSubject);
  openLimbGaps(subjects);
  subjects.forEach(applyTransparency);
  const boxes = subjects.map((subject) => subject.box);
  const sameSize = images.every((i) => i.width === images[0].width && i.height === images[0].height);
  const shared = boxes.reduce((a, b) => ({
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  }));
  return images.map((image, i) => crop(image, withMargin(sameSize ? shared : boxes[i], image)));
}

function runFfmpeg(args: string[], input?: Buffer): Promise<{ stdout: Buffer; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegInstaller.path, args, { windowsHide: true });
    const out: Buffer[] = [];
    let stderr = '';
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.stdin.on('error', () => {});
    child.on('close', (code) =>
      code === 0 ? resolve({ stdout: Buffer.concat(out), stderr }) : reject(new Error(stderr.slice(-400))));
    child.stdin.end(input);
  });
}

async function decode(file: string): Promise<RgbaImage> {
  // PAM output carries its own dimensions in a text header.
  const { stdout } = await runFfmpeg([
    '-v', 'error', '-i', file, '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'pam', '-pix_fmt', 'rgba', '-',
  ]);
  const marker = 'ENDHDR\n';
  const headerEnd = stdout.indexOf(marker) + marker.length;
  const header = stdout.toString('latin1', 0, headerEnd);
  const width = Number(/WIDTH (\d+)/.exec(header)?.[1]);
  const height = Number(/HEIGHT (\d+)/.exec(header)?.[1]);
  const data = stdout.subarray(headerEnd);
  if (!width || !height || data.length !== width * height * 4) throw new Error(`Could not decode ${file}`);
  return { data, width, height };
}

async function encodePng(image: RgbaImage): Promise<Buffer> {
  const { stdout } = await runFfmpeg([
    '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${image.width}x${image.height}`, '-i', '-',
    '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-',
  ], image.data);
  return stdout;
}

function localImagePath(url: string): string | null {
  const match = /\/storage\/images\/([^/?#]+)/.exec(url);
  if (!match) return null;
  const name = path.basename(decodeURIComponent(match[1]));
  const base = process.env.STORAGE_DIR || './storage';
  return [base, path.join('backend', base), path.join('..', base)]
    .map((dir) => path.resolve(process.cwd(), dir, 'images', name))
    .find((file) => fs.existsSync(file)) || null;
}

function isAlreadyTransparent({ data, width, height }: RgbaImage): boolean {
  return [0, width - 1, (height - 1) * width, width * height - 1].every((p) => data[p * 4 + 3] < 12);
}

type CutoutResult = { urls: string[] } | { failed: string };
const jobs = new Map<string, Promise<CutoutResult>>();

async function buildCutouts(urls: string[], key: string): Promise<CutoutResult> {
  const names = urls.map((_, i) => `walk-cutout-${key}-${i}.png`);
  const cached = names.map((name) => `/storage/images/${name}`);
  if (cached.every((url) => localImagePath(url))) return { urls: cached };

  const files = urls.map(localImagePath);
  if (files.some((file) => !file)) return { urls };
  const images = await Promise.all(files.map((file) => decode(file!)));
  if (images.some(isAlreadyTransparent)) return { urls };

  try {
    const storage = new LocalStorageService();
    const cutouts = cutOutCycle(images);
    await Promise.all(cutouts.map(async (cutout, i) =>
      storage.saveFile(await encodePng(cutout), names[i], 'image/png')));
    return { urls: cached };
  } catch (error) {
    if (error instanceof BackdropError) return { failed: error.message };
    throw error;
  }
}

function cutoutsFor(urls: string[]): Promise<CutoutResult> {
  const key = createHash('sha1').update(JSON.stringify([CUTOUT_VERSION, urls])).digest('hex').slice(0, 16);
  let job = jobs.get(key);
  if (!job) {
    job = buildCutouts(urls, key);
    jobs.set(key, job);
    job.catch(() => jobs.delete(key));
  }
  return job;
}

/**
 * A standing side view is often a cutout of one of the walk frames. Use that frame's cutout for it,
 * so the character doesn't change size or jump when the walk ends.
 */
function viewsMatchingWalk(canonical: any, cutoutByFrame: Map<string, string>): Record<string, any> | undefined {
  const views = canonical.references.directionalViews;
  if (!views || typeof views !== 'object') return views;
  const assets: any[] = Array.isArray(canonical.assets) ? canonical.assets : [];
  return Object.fromEntries(Object.entries<any>(views).map(([direction, view]) => {
    const url = typeof view === 'string' ? view : view?.url;
    const origin = assets.find((asset) => url && asset?.url === url)?.referenceImageUrl;
    const source = [url, origin].filter(Boolean).map((u) => String(u).replace(/^https?:\/\/[^/]+/, ''));
    const cutout = source.map((u) => cutoutByFrame.get(u)).find(Boolean);
    return [direction, cutout || view];
  }));
}

/**
 * Copies of the characters whose walk cycles point at transparent cutouts. The stored originals
 * are untouched: cutouts are cached files named after the frames they came from, so regenerating
 * a frame produces a fresh set.
 */
export async function withWalkCutouts<T extends BindableCharacter>(characters: T[]): Promise<T[]> {
  return Promise.all(characters.map(async (character) => {
    const canonical: any = character.canonicalAppearance;
    const gaits = canonical?.references?.animationSequences;
    if (!gaits || typeof gaits !== 'object') return character;

    const animationSequences: Record<string, any> = {};
    const cutoutByFrame = new Map<string, string>();
    for (const [gait, byDirection] of Object.entries<any>(gaits)) {
      animationSequences[gait] = { ...byDirection };
      for (const [direction, sequence] of Object.entries<any>(byDirection || {})) {
        const frames: any[] = Array.isArray(sequence?.frames) ? sequence.frames : [];
        const urls = frames.map((frame) => (typeof frame === 'string' ? frame : frame?.url));
        if (!urls.length || urls.some((url) => !url)) continue;
        try {
          const result = await cutoutsFor(urls);
          if ('urls' in result) urls.forEach((url, i) => cutoutByFrame.set(url, result.urls[i]));
          animationSequences[gait][direction] = 'urls' in result
            ? { ...sequence, frames: frames.map((frame, i) => (typeof frame === 'string' ? result.urls[i] : { ...frame, url: result.urls[i] })) }
            // Standing still looks better in a finished video than walking inside a box.
            : { ...sequence, validationStatus: 'failed' };
          if ('failed' in result) {
            console.warn(`[WalkCutouts] ${character.id} ${gait}/${direction} not used: ${result.failed}`);
          }
        } catch (error) {
          console.warn(`[WalkCutouts] ${character.id} ${gait}/${direction} could not be processed:`, error);
        }
      }
    }
    return {
      ...character,
      canonicalAppearance: {
        ...canonical,
        references: {
          ...canonical.references,
          animationSequences,
          directionalViews: viewsMatchingWalk(canonical, cutoutByFrame),
        },
      },
    };
  }));
}
