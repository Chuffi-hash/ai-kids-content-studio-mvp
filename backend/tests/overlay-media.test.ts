import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-ignore
import ffmpegStatic from '@ffmpeg-installer/ffmpeg';
import { detectOverlayFormat, extractLottieJson, sanitizeSvg } from '../src/services/overlays/overlay-format.js';
import { processOverlayFile } from '../src/services/overlays/overlay-media.js';

const ffmpeg = (ffmpegStatic as any).path as string;

async function withDir(run: (dir: string) => Promise<void>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-test-'));
  try {
    await run(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** A red square moving over a flat background, as a generated clip would look. */
function makeClip(file: string, background: string, extra: string[] = []) {
  execFileSync(ffmpeg, [
    '-y', '-v', 'error', '-f', 'lavfi', '-i', `color=${background}:s=160x160:r=10:d=1`, '-f', 'lavfi', '-i', 'color=red:s=60x60:r=10:d=1',
    '-filter_complex', '[0][1]overlay=x=20+t*60:y=50:shortest=1', ...extra, file,
  ]);
}

function pixel(file: string, x: number, y: number, codec?: string): number[] {
  const out = execFileSync(ffmpeg, [
    '-v', 'error', ...(codec ? ['-c:v', codec] : []), '-i', file, '-frames:v', '1', '-vf', `format=rgba,crop=1:1:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-',
  ]);
  return Array.from(out);
}

test('A file is identified by its content, not its name', () => {
  assert.equal(detectOverlayFormat(Buffer.from('%PDF-1.7 not an overlay at all')), null);
  assert.equal(detectOverlayFormat(Buffer.from('<html><body>hello there</body></html>')), null);
  assert.equal(detectOverlayFormat(Buffer.from('{"not":"a lottie file"}')), null);
  assert.equal(detectOverlayFormat(Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>'))?.format, 'svg');
});

test('An MP4 on green becomes a WebM that is really see-through, and the original is kept', () => withDir(async (dir) => {
  makeClip(path.join(dir, 'original.mp4'), '0x00FF00', ['-pix_fmt', 'yuv420p']);
  const before = fs.readFileSync(path.join(dir, 'original.mp4'));
  const result = await processOverlayFile(dir, 'original.mp4', { background: 'auto' });
  assert.equal(result.status, 'ready', result.statusReason);
  assert.equal(result.format, 'webm');
  assert.equal(result.hasTransparency, true);
  assert.equal(result.durationMs, 1000);
  assert.equal(result.frameRate, 10);
  const primary = path.join(dir, result.files.primary);
  assert.ok(pixel(primary, 5, 5, 'libvpx-vp9')[3] < 16, 'corner is see-through');
  const [r, g, , a] = pixel(primary, 50, 80, 'libvpx-vp9');
  assert.ok(a > 240 && r > 200 && g < 60, `subject stays red and solid: ${[r, g, a]}`);
  assert.ok(fs.existsSync(path.join(dir, result.files.thumbnail!)) && fs.existsSync(path.join(dir, result.files.preview!)));
  assert.deepEqual(fs.readFileSync(path.join(dir, 'original.mp4')), before);
}));

test('A clip whose background cannot be removed is never called transparent', () => withDir(async (dir) => {
  execFileSync(ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=160x160:r=10:d=1', '-pix_fmt', 'yuv420p', path.join(dir, 'busy.mp4')]);
  const automatic = await processOverlayFile(dir, 'busy.mp4', { background: 'auto' });
  assert.equal(automatic.status, 'needs_review');
  assert.equal(automatic.hasTransparency, false);
  assert.equal(automatic.files.primary, 'busy.mp4');
  const wrongColor = await processOverlayFile(dir, 'busy.mp4', { background: 'color', color: '#123456' });
  assert.equal(wrongColor.status, 'needs_review');
  assert.equal(wrongColor.hasTransparency, false);
  const kept = await processOverlayFile(dir, 'busy.mp4', { background: 'keep' });
  assert.equal(kept.status, 'ready');
  assert.equal(kept.hasTransparency, false);
}));

test('A WebM that only claims an alpha layer is checked by its pixels', () => withDir(async (dir) => {
  execFileSync(ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=160x160:r=10:d=0.5', '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', path.join(dir, 'fake.webm')]);
  const result = await processOverlayFile(dir, 'fake.webm', { background: 'auto' });
  assert.equal(result.hasTransparency, false);
  assert.equal(result.status, 'needs_review');
}));

test('On a white background, white inside the subject is kept', () => withDir(async (dir) => {
  execFileSync(ffmpeg, [
    '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=white:s=100x100', '-f', 'lavfi', '-i', 'color=red:s=60x60', '-f', 'lavfi', '-i', 'color=white:s=10x10',
    '-filter_complex', '[0][1]overlay=20:20[a];[a][2]overlay=45:45', '-frames:v', '1', path.join(dir, 'white.png'),
  ]);
  const result = await processOverlayFile(dir, 'white.png', { background: 'auto' });
  assert.equal(result.status, 'ready', result.statusReason);
  const primary = path.join(dir, result.files.primary);
  assert.equal(pixel(primary, 5, 5)[3], 0);
  assert.equal(pixel(primary, 50, 50)[3], 255);
}));

test('SVG keeps its drawing and loses everything that can run or load', () => {
  const clean = sanitizeSvg(`<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" onload="alert(1)">
    <script>alert(1)</script><style>@import url(http://evil.test)</style><foreignObject><div><script>x</script></div></foreignObject>
    <a href="javascript:alert(1)"><text>link</text></a><image href="http://evil.test/a.png"/><use href="&#106;avascript:alert(1)"/>
    <rect width="10" height="10" fill="url(#g)"/><circle r="2" fill="url(http://evil.test)"/></svg>`);
  assert.doesNotMatch(clean, /script|onload|evil|foreignObject|@import|alert/i);
  assert.match(clean, /<rect width="10" height="10" fill="url\(#g\)"\/>/);
  assert.throws(() => sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><rect width=10 onload=alert(1)></svg>'));
});

test('A Lottie file reports its length and cannot carry code', () => withDir(async (dir) => {
  const lottie = { v: '5', fr: 30, ip: 0, op: 75, w: 200, h: 100, layers: [{ ty: 4, ks: { r: { a: 0, k: 0, x: 'evil()' }, p: { a: 0, k: [1, 2] } } }] };
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify(lottie));
  const result = await processOverlayFile(dir, 'a.json', { background: 'auto' });
  assert.deepEqual([result.format, result.durationMs, result.width, result.height], ['lottie', 2500, 200, 100]);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, result.files.primary), 'utf8'), /evil/);
  assert.throws(
    () => extractLottieJson(Buffer.from(JSON.stringify({ ...lottie, assets: [{ id: 'i', p: 'missing.png' }] }))),
    /missing\.png/,
  );
}));
