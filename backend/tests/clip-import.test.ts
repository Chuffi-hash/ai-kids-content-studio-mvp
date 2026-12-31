import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectClipFormat,
  isImportedClipUrl,
  clampClipDurationMs,
  titleFromClipFilename,
  planClipAssignment,
  validateClipAssignInput,
} from '../src/services/clip-import/clip-import.service.js';
import { isSceneClip, isFlowSceneClip } from '../src/services/google-flow/flow-image-pair.js';
import {
  resolveVideoProductionConfig,
  mergeVideoProductionConfig,
} from '../src/services/production-config/video-production-config.service.js';
import { RemotionManifestAdapter } from '../src/services/video-assembly/remotion-manifest.adapter.js';

function ftyp(brand: string): Buffer {
  const buf = Buffer.alloc(16);
  buf.writeUInt32BE(16, 0);
  buf.write('ftyp', 4, 'ascii');
  buf.write(brand.padEnd(4, ' '), 8, 'ascii');
  return buf;
}

test('detectClipFormat recognises mp4, mov and webm by magic bytes', () => {
  assert.equal(detectClipFormat(ftyp('isom'))?.format, 'mp4');
  assert.equal(detectClipFormat(ftyp('mp42'))?.format, 'mp4');
  assert.equal(detectClipFormat(ftyp('qt'))?.format, 'mov');
  const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(detectClipFormat(webm)?.format, 'webm');
  assert.equal(detectClipFormat(Buffer.from('not a video at all')), null);
  assert.equal(detectClipFormat(Buffer.alloc(4)), null);
});

test('isImportedClipUrl only accepts server-stored imported clips', () => {
  assert.equal(isImportedClipUrl('/storage/videos/imported-clip-story-1-abc.mp4'), true);
  assert.equal(isImportedClipUrl('/storage/videos/imported-clip-story-1-abc.mov'), true);
  assert.equal(isImportedClipUrl('/storage/videos/flow-scene-a-1.mp4'), false);
  assert.equal(isImportedClipUrl('https://example.com/clip.mp4'), false);
  assert.equal(isImportedClipUrl('/storage/videos/../secret.mp4'), false);
  assert.equal(isImportedClipUrl(null), false);
});

test('isSceneClip covers Flow clips and imported clips, not arbitrary videos', () => {
  assert.equal(isSceneClip('/storage/videos/flow-scene-a-1.mp4'), true);
  assert.equal(isSceneClip('/storage/videos/imported-clip-story-1-abc.webm'), true);
  assert.equal(isSceneClip('/storage/videos/imported-clip-story-1-abc.mov'), true);
  assert.equal(isSceneClip('/storage/videos/scene-clip-1.mp4'), false);
  assert.equal(isFlowSceneClip('/storage/videos/imported-clip-story-1-abc.mp4'), false);
});

test('clampClipDurationMs and titleFromClipFilename', () => {
  assert.equal(clampClipDurationMs(5200), 5200);
  assert.equal(clampClipDurationMs(100), 1500);
  assert.equal(clampClipDurationMs(999_000), 120_000);
  assert.equal(clampClipDurationMs(0), null);
  assert.equal(clampClipDurationMs(undefined), null);
  assert.equal(titleFromClipFilename('01-kishkindha_army.mp4'), 'Kishkindha army');
  assert.equal(titleFromClipFilename('hanuman-landing.mov'), 'Hanuman landing');
  assert.equal(titleFromClipFilename('02.mp4'), 'Imported clip');
});

const clip = (n: number, durationMs?: number) => ({
  url: `/storage/videos/imported-clip-story-${n}.mp4`,
  filename: `0${n}-clip.mp4`,
  durationMs,
});

test('planClipAssignment assigns in order and creates extra scenes', () => {
  const scenes = [
    { sceneId: 's1', number: 1, order: 0, startMs: 0, endMs: 5000 },
    { sceneId: 's2', number: 2, order: 1, startMs: 5000, endMs: 10000 },
  ];
  const plan = planClipAssignment(scenes, [clip(1, 4000), clip(2, 6000), clip(3, 3000)]);
  assert.deepEqual(plan.assignments.map((a) => a.sceneId), ['s1', 's2', null]);
  assert.equal(plan.createdCount, 1);
  assert.deepEqual(
    plan.timeline.map((t) => [t.key, t.startMs, t.endMs]),
    [['s1', 0, 4000], ['s2', 4000, 10000], ['new:2', 10000, 13000]],
  );
});

test('planClipAssignment keeps later scene durations, shifts them contiguously', () => {
  const scenes = [
    { sceneId: 's1', startMs: 0, endMs: 5000 },
    { sceneId: 's2', startMs: 5000, endMs: 9000 },
    { sceneId: 's3', startMs: 9000, endMs: 14000 },
  ];
  const plan = planClipAssignment(scenes, [clip(1, 8000)]);
  assert.equal(plan.createdCount, 0);
  assert.deepEqual(
    plan.timeline.map((t) => [t.key, t.startMs, t.endMs]),
    [['s1', 0, 8000], ['s2', 8000, 12000], ['s3', 12000, 17000]],
  );
});

test('planClipAssignment without durations keeps scene length, defaults new scenes', () => {
  const plan = planClipAssignment(
    [{ sceneId: 's1', startMs: 0, endMs: 7000 }],
    [clip(1), clip(2)],
  );
  assert.deepEqual(plan.assignments.map((a) => a.durationMs), [7000, 5000]);
});

test('validateClipAssignInput rejects empty, oversized and foreign urls', () => {
  assert.match(validateClipAssignInput([]) || '', /non-empty/);
  assert.match(validateClipAssignInput([{ url: 'https://x/y.mp4' }]) || '', /uploaded clip/);
  assert.equal(validateClipAssignInput([clip(1)]), null);
});

test('clipVolume defaults to 0 and round-trips through production config', () => {
  const base = resolveVideoProductionConfig({ visualBible: {} } as any);
  assert.equal(base.renderSettings.clipVolume, 0);

  const merged = mergeVideoProductionConfig(base, {
    renderSettings: { clipVolume: 0.8 },
  } as any);
  assert.equal(merged.renderSettings.clipVolume, 0.8);

  const clamped = mergeVideoProductionConfig(merged, {
    renderSettings: { clipVolume: 5 },
  } as any);
  assert.equal(clamped.renderSettings.clipVolume, 1);

  const kept = mergeVideoProductionConfig(clamped, {
    renderSettings: { musicVolume: 0.5 },
  } as any);
  assert.equal(kept.renderSettings.clipVolume, 1);
});

test('manifest plays imported clips over their scene and carries clipVolume', async () => {
  const adapter = new RemotionManifestAdapter({ serverOrigin: 'http://localhost:5001' });
  const scene = (n: number, extra: any = {}) => ({
    id: `scene-${n}`,
    sceneId: `scene-${n}`,
    number: n,
    title: `Scene ${n}`,
    narration: '',
    startMs: 0,
    endMs: 4000,
    estimatedDurationMs: 4000,
    shots: [],
    animationData: {},
    ...extra,
  });
  const scenes = [
    scene(1, {
      videoUrl: '/storage/videos/imported-clip-story-1.mp4',
      animationData: { importedClip: { source: 'import', filename: '01.mp4' } },
    }),
    scene(2, { videoUrl: '/storage/videos/imported-clip-story-2.mov' }),
    scene(3),
  ];
  const manifest: any = await adapter.buildManifest(
    { id: 'story-clips', title: 'Clips' } as any,
    scenes as any,
    { format: '9:16', resolution: '1080p', embedBase64Images: false, clipVolume: 0.9 } as any,
  );
  assert.equal(manifest.clipVolume, 0.9);
  assert.equal(manifest.scenes[0].shots.length, 1);
  assert.match(manifest.scenes[0].shots[0].videoUrl, /imported-clip-story-1\.mp4$/);
  assert.equal(manifest.scenes[0].shots[0].endMs, manifest.scenes[0].durationMs);
  assert.match(manifest.scenes[1].shots[0].videoUrl, /imported-clip-story-2\.mov$/);
  assert.equal(manifest.scenes[2].shots, undefined);

  const silent: any = await adapter.buildManifest(
    { id: 'story-clips', title: 'Clips' } as any,
    scenes as any,
    { format: '9:16', resolution: '1080p', embedBase64Images: false } as any,
  );
  assert.equal(silent.clipVolume, 0, 'clip sound defaults off (song-only)');
});
