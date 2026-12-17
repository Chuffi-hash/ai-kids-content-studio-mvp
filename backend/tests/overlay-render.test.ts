import 'dotenv/config';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
// @ts-ignore
import ffmpegStatic from '@ffmpeg-installer/ffmpeg';
import { prisma } from '../src/services/database/database.service.js';
import { importOverlay, overlayProcessingIdle } from '../src/services/overlays/overlay-asset.service.js';
import { RemotionManifestAdapter } from '../src/services/video-assembly/remotion-manifest.adapter.js';

const ffmpeg = ffmpegStatic.path as string;
const FPS = 30;
const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-render-'));
process.env.STORAGE_DIR = path.relative(process.cwd(), storage);

const app = express();
app.use('/storage', express.static(storage));
const server = app.listen(0);
const assetIds: string[] = [];
const levels: number[][] = [];
let warnings: string[] = [];

/** One second of plain grey that gets brighter by 7 every frame, so a pixel tells which frame is shown. */
const levelOfFrame = (frame: number) => 20 + 7 * frame;
const spots = { plain: 100, trimmed: 400, looped: 700, hidden: 1000 };
const attached = { x: 900, y: 560 };
const samples = [...Object.values(spots).map((x) => ({ x, y: 330 })), { x: 640, y: 550 }, attached];

before(async () => {
  const clip = path.join(storage, 'counter.webm');
  execFileSync(ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', `nullsrc=s=64x64:r=${FPS}:d=1,format=gray,geq=lum='20+7*N'`,
    '-vf', 'scale=out_range=tv,format=yuv420p', '-c:v', 'libvpx-vp9', '-lossless', '1', clip]);
  const asset = await importOverlay({ data: fs.readFileSync(clip), name: 'Frame counter', processing: { background: 'keep' } });
  assetIds.push(asset.id);
  await overlayProcessingIdle();

  const place = (id: keyof typeof spots, extra: object) => ({
    id, type: 'asset', overlayAssetId: asset.id, x: spots[id], y: 330, width: 100, height: 100, startMs: 500, durationMs: 2000, ...extra,
  });
  const scene = {
    sceneId: 's1', number: 1, title: 't', estimatedDurationMs: 3000, endMs: 3000, startMs: 0,
    animationData: {
      durationMs: 3000,
      background: { removed: true },
      characterInstances: [{ instanceId: 'bear', characterId: 'char-rig-pip-bear', name: 'Pip', ...attached, scale: 1 }],
      overlays: [
        // Saved far away: it must be drawn on the character instead.
        { ...place('plain', {}), id: 'attached', x: 60, y: 660, attach: { instanceId: 'bear', anchor: 'around' } },
        place('plain', {}),
        place('trimmed', { trimStartMs: 200, speed: 2 }),
        place('looped', { loop: true }),
        place('hidden', { endBehavior: 'hide' }),
        { ...place('plain', {}), id: 'off', visible: false, x: 640, y: 550 },
        { id: 'gone', name: 'Lost heart', type: 'asset', overlayAssetId: 'no-such-overlay' },
      ],
    },
  };
  const adapter = new RemotionManifestAdapter({ serverOrigin: `http://localhost:${(server.address() as AddressInfo).port}` });
  const manifest = await adapter.buildManifest({ storyId: 'overlay-render-test', title: 't' }, [scene], { fps: FPS, format: '16:9', resolution: '720p', embedBase64Audio: true });
  warnings = (manifest.validationWarnings || []).map((w) => w.message);

  const manifestFile = path.join(storage, 'manifest.json');
  const output = path.join(storage, 'out.mp4');
  fs.writeFileSync(manifestFile, JSON.stringify(manifest));
  const remotionDir = path.resolve('../remotion');
  await new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(remotionDir, 'node_modules/tsx/dist/cli.mjs'), 'src/render.ts', manifestFile, output, path.join(storage, 'public')], { cwd: remotionDir });
    let log = '';
    child.stdout.on('data', (chunk) => { log += chunk; });
    child.stderr.on('data', (chunk) => { log += chunk; });
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(log.slice(-3000)))));
  });

  for (const { x, y } of samples) {
    const raw = execFileSync(ffmpeg, ['-v', 'error', '-i', output, '-vf', `crop=16:16:${x - 8}:${y - 8},scale=1:1:flags=area,format=rgb24`, '-f', 'rawvideo', '-']);
    levels.push(Array.from({ length: raw.length / 3 }, (_, i) => raw[i * 3]));
  }
}, { timeout: 400_000 });

after(async () => {
  await prisma.overlayAsset.deleteMany({ where: { id: { in: assetIds } } });
  server.close();
  await prisma.$disconnect();
  fs.rmSync(storage, { recursive: true, force: true });
});

/** Which clip frame is visible at each video frame, or null when only the backdrop is. */
function assertFrames(spot: number, expected: (frame: number) => number | null) {
  const backdrop = levels[spot][0];
  assert.ok(expected(0) === null && expected(89) === null, 'the backdrop is measured on an empty frame');
  const wrong: string[] = [];
  levels[spot].forEach((level, frame) => {
    const want = expected(frame);
    const ideal = want === null ? backdrop : levelOfFrame(want);
    if (Math.abs(level - ideal) > 3) wrong.push(`video frame ${frame}: level ${level}, expected ${want === null ? 'nothing' : `clip frame ${want} (${ideal})`}`);
  });
  assert.equal(levels[spot].length, 90);
  assert.deepEqual(wrong, []);
}

const during = (frame: number, show: (local: number) => number | null) => (frame >= 15 && frame < 75 ? show(frame - 15) : null);

test('A clip starts on its exact frame, plays every frame once, and holds the last one', () => {
  assertFrames(0, (frame) => during(frame, (local) => Math.min(29, local)));
});

test('Trim and speed land on the right clip frames', () => {
  assertFrames(1, (frame) => during(frame, (local) => Math.min(28, 6 + local * 2)));
});

test('A looping clip starts again without a missing or doubled frame', () => {
  assertFrames(2, (frame) => during(frame, (local) => local % 30));
});

test('A clip set to disappear is gone after its last frame', () => {
  assertFrames(3, (frame) => during(frame, (local) => (local < 30 ? local : null)));
});

test('An attached overlay is drawn on its character', () => {
  const wrong = levels[5].slice(15, 75).filter((level, local) => Math.abs(level - levelOfFrame(Math.min(29, local))) > 3);
  assert.deepEqual(wrong, []);
});

test('A hidden overlay is not drawn, and a missing one is reported by name', () => {
  assertFrames(4, () => null);
  assert.ok(warnings.some((message) => message.includes('Lost heart')), warnings.join('\n'));
});
