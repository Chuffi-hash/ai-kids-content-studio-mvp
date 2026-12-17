import { inflateRawSync } from 'zlib';

export type OverlayFormat = 'png' | 'jpeg' | 'webp' | 'gif' | 'webm' | 'mp4' | 'svg' | 'lottie';

export interface DetectedFormat {
  format: OverlayFormat;
  mimeType: string;
  extension: string;
  animated: boolean;
}

const MAX_LOTTIE_BYTES = 50 * 1024 * 1024;

function describe(format: OverlayFormat, mimeType: string, extension: string, animated: boolean): DetectedFormat {
  return { format, mimeType, extension, animated };
}

/** Identifies a file by its bytes; the file name is never trusted. */
export function detectOverlayFormat(data: Buffer): DetectedFormat | null {
  if (data.length < 12) return null;
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return describe('png', 'image/png', 'png', false);
  }
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return describe('jpeg', 'image/jpeg', 'jpg', false);
  if (/^GIF8[79]a/.test(data.toString('latin1', 0, 6))) return describe('gif', 'image/gif', 'gif', true);
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') {
    const animated = data.toString('latin1', 12, 16) === 'VP8X' && (data[20] & 0x02) !== 0;
    return describe('webp', 'image/webp', 'webp', animated);
  }
  if (data.readUInt32BE(0) === 0x1a45dfa3 && data.subarray(0, 4096).includes('webm')) {
    return describe('webm', 'video/webm', 'webm', true);
  }
  if (data.toString('latin1', 4, 8) === 'ftyp') return describe('mp4', 'video/mp4', 'mp4', true);
  if (data.readUInt32BE(0) === 0x504b0304) {
    return readZipEntries(data).some((e) => /^(animations|a)\/.+\.json$/.test(e.name))
      ? describe('lottie', 'application/json', 'lottie', true)
      : null;
  }
  const head = data.toString('utf8', 0, 4096).replace(/^﻿/, '').trimStart();
  if (head.startsWith('<') && /<svg[\s>]/i.test(head)) return describe('svg', 'image/svg+xml', 'svg', false);
  if (head.startsWith('{') && parseLottie(data.toString('utf8'))) return describe('lottie', 'application/json', 'json', true);
  return null;
}

export interface LottieInfo {
  width: number;
  height: number;
  frameRate: number;
  durationMs: number;
}

export function parseLottie(text: string): (LottieInfo & { json: any }) | null {
  let json: any;
  try {
    json = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return null;
  }
  if (!Array.isArray(json?.layers) || !(json.fr > 0) || !(json.op > (json.ip ?? 0)) || !(json.w > 0) || !(json.h > 0)) return null;
  return {
    json,
    width: Math.round(json.w),
    height: Math.round(json.h),
    frameRate: json.fr,
    durationMs: Math.round(((json.op - (json.ip ?? 0)) / json.fr) * 1000),
  };
}

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  offset: number;
}

function readZipEntries(data: Buffer): ZipEntry[] {
  let end = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 65557); i--) {
    if (data.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return [];
  const entries: ZipEntry[] = [];
  let at = data.readUInt32LE(end + 16);
  for (let n = data.readUInt16LE(end + 10); n > 0 && at + 46 <= data.length && data.readUInt32LE(at) === 0x02014b50; n--) {
    const nameLength = data.readUInt16LE(at + 28);
    entries.push({
      method: data.readUInt16LE(at + 10),
      compressedSize: data.readUInt32LE(at + 20),
      offset: data.readUInt32LE(at + 42),
      name: data.toString('utf8', at + 46, at + 46 + nameLength),
    });
    at += 46 + nameLength + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32);
  }
  return entries;
}

function readZipEntry(data: Buffer, entry: ZipEntry): Buffer {
  const start = entry.offset + 30 + data.readUInt16LE(entry.offset + 26) + data.readUInt16LE(entry.offset + 28);
  const body = data.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) return body;
  if (entry.method === 8) return inflateRawSync(body, { maxOutputLength: MAX_LOTTIE_BYTES });
  throw new Error('This .lottie file uses an unsupported compression method');
}

/** Returns plain Lottie JSON from a .json or .lottie file, with packed images embedded and expressions removed. */
export function extractLottieJson(data: Buffer): string {
  let text = data.toString('utf8');
  let images = new Map<string, Buffer>();
  if (data.readUInt32BE(0) === 0x504b0304) {
    const entries = readZipEntries(data);
    const animation = entries.find((e) => /^(animations|a)\/.+\.json$/.test(e.name));
    if (!animation) throw new Error('This .lottie file contains no animation');
    text = readZipEntry(data, animation).toString('utf8');
    images = new Map(
      entries
        .filter((e) => /^(images|i)\/[^/]+$/.test(e.name))
        .map((e) => [e.name.split('/')[1], readZipEntry(data, e)] as const),
    );
  }
  const parsed = parseLottie(text);
  if (!parsed) throw new Error('This file is not a valid Lottie animation');
  for (const asset of parsed.json.assets || []) {
    if (typeof asset?.p !== 'string' || asset.p.startsWith('data:')) continue;
    const image = images.get(asset.p);
    const type = image && detectOverlayFormat(image);
    if (!image || !type || !type.mimeType.startsWith('image/')) {
      throw new Error(`The Lottie animation needs the image "${asset.p}", which is not inside the file`);
    }
    asset.p = `data:${type.mimeType};base64,${image.toString('base64')}`;
    asset.u = '';
    asset.e = 1;
  }
  return JSON.stringify(removeExpressions(parsed.json));
}

/** lottie-web evaluates expressions (a string "x" on a property) as JavaScript. */
function removeExpressions(value: any): any {
  if (Array.isArray(value)) return value.map(removeExpressions);
  if (!value || typeof value !== 'object') return value;
  const out: any = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === 'x' && typeof child === 'string') continue;
    out[key] = removeExpressions(child);
  }
  return out;
}

const SVG_ELEMENTS = new Set([
  'svg', 'g', 'defs', 'symbol', 'use', 'title', 'desc', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'textpath', 'lineargradient', 'radialgradient', 'stop', 'pattern', 'clippath', 'mask', 'marker', 'image',
  'filter', 'fegaussianblur', 'feoffset', 'feblend', 'fecolormatrix', 'fecomposite', 'feflood', 'femerge', 'femergenode',
  'femorphology', 'fedropshadow', 'feturbulence', 'fedisplacementmap', 'fecomponenttransfer', 'fefunca', 'fefuncr', 'fefuncg',
  'fefuncb', 'animate', 'animatetransform', 'animatemotion', 'mpath',
]);

/** Rebuilds an SVG from known drawing elements only: no scripts, style sheets, handlers or outside links. */
export function sanitizeSvg(source: string): string {
  const text = source
    .replace(/^﻿/, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!DOCTYPE[^>[]*(\[[\s\S]*?\])?[^>]*>/gi, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  const token = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)|</g;
  let out = '';
  let skipped: string | null = null;
  let skipDepth = 0;
  for (const match of text.matchAll(token)) {
    const [, closing, rawName, attributes, selfClosing, content] = match;
    if (content !== undefined) {
      if (!skipped) out += content.replace(/>/g, '&gt;');
      continue;
    }
    if (!rawName) {
      if (skipped) continue;
      throw new Error('This SVG is not well formed');
    }
    const name = rawName.toLowerCase();
    if (skipped) {
      if (name === skipped && !selfClosing) skipDepth += closing ? -1 : 1;
      if (skipDepth === 0) skipped = null;
      continue;
    }
    if (!SVG_ELEMENTS.has(name)) {
      if (!closing && !selfClosing) {
        skipped = name;
        skipDepth = 1;
      }
      continue;
    }
    if (closing) {
      out += `</${rawName}>`;
      continue;
    }
    let kept = '';
    for (const [, key, , doubleQuoted, singleQuoted] of attributes.matchAll(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
      const value = doubleQuoted ?? singleQuoted ?? '';
      if (isSafeSvgAttribute(key.toLowerCase(), value)) kept += ` ${key}="${value.replace(/"/g, '&quot;').replace(/</g, '&lt;')}"`;
    }
    out += `<${rawName}${kept}${selfClosing ? '/' : ''}>`;
  }
  if (!/^\s*<svg[\s>]/i.test(out)) throw new Error('This SVG is not well formed');
  return out.trim();
}

function isSafeSvgAttribute(name: string, value: string): boolean {
  const decoded = value
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)))
    .replace(/&#(\d+);?/g, (_, dec) => String.fromCodePoint(Math.min(Number(dec), 0x10ffff)))
    .replace(/[\s\u0000-\u001f\\]+/g, '')
    .toLowerCase();
  if (name.startsWith('on')) return false;
  if (name === 'href' || name === 'xlink:href') return /^#|^data:image\/(png|jpeg|webp|gif);base64,/.test(decoded);
  if (name === 'attributename') return !/^(on|href|xlink:href)/.test(decoded);
  if (name.startsWith('xmlns')) return /^http:\/\/www\.w3\.org\/(2000\/svg|1999\/xlink)$/.test(decoded);
  return !/javascript:|expression\(|@import|url\((?!['"]?#)/.test(decoded);
}

/** Rebuilds the frames of an animated WebP as still WebP files, which ffmpeg can read. */
export function splitAnimatedWebp(data: Buffer): { width: number; height: number; frames: Array<{ data: Buffer; durationMs: number }> } {
  const width = data.readUIntLE(24, 3) + 1;
  const height = data.readUIntLE(27, 3) + 1;
  const frames: Array<{ data: Buffer; durationMs: number }> = [];
  for (let at = 12; at + 8 <= data.length; ) {
    const size = data.readUInt32LE(at + 4);
    if (data.toString('latin1', at, at + 4) === 'ANMF') {
      const frame = data.subarray(at + 8, at + 8 + size);
      const header = Buffer.alloc(18);
      header.write('VP8X', 0, 'latin1');
      header.writeUInt32LE(10, 4);
      header[8] = 0x10;
      frame.copy(header, 12, 6, 12);
      const body = Buffer.concat([Buffer.from('WEBP'), header, frame.subarray(16)]);
      const riff = Buffer.alloc(8);
      riff.write('RIFF', 0, 'latin1');
      riff.writeUInt32LE(body.length, 4);
      frames.push({ data: Buffer.concat([riff, body]), durationMs: frame.readUIntLE(12, 3) });
    }
    at += 8 + size + (size % 2);
  }
  return { width, height, frames };
}
