import assert from 'node:assert/strict';
import test from 'node:test';
import type { EducationalOverlay } from './manifest';
import { evaluateCharacterPose } from './characters/animation-evaluator';
import { PIP_THE_BEAR } from './characters/rigs';
import { resolveAssetOverlayBox, resolveAssetOverlayTiming } from './overlays/asset-overlay-layout';

const clip = { src: 'data:,', kind: 'video' as const, width: 400, height: 200, durationMs: 1000 };
const overlay = (extra: Partial<EducationalOverlay> = {}) => ({ id: 'o', type: 'asset', asset: clip, ...extra }) as EducationalOverlay & { asset: typeof clip };

test('An overlay starts and stops on exact frames, and never outlives its scene', () => {
  assert.deepEqual(resolveAssetOverlayTiming(overlay({ startMs: 1500, durationMs: 1000 }), 5000, 30), { from: 45, durationInFrames: 30, playFrames: 30, skipFrames: 0 });
  assert.equal(resolveAssetOverlayTiming(overlay({ startMs: 4500, durationMs: 9000 }), 5000, 30)?.durationInFrames, 15);
  assert.equal(resolveAssetOverlayTiming(overlay({ startMs: 5000 }), 5000, 30), null);
  // Two overlays placed back to back share no frame and leave no gap, whatever the rounding.
  const first = resolveAssetOverlayTiming(overlay({ startMs: 0, durationMs: 1017 }), 5000, 30)!;
  const second = resolveAssetOverlayTiming(overlay({ startMs: 1017, durationMs: 500 }), 5000, 30)!;
  assert.equal(first.from + first.durationInFrames, second.from);
});

test('Speed, trimming and "disappear at the end" change how long a clip plays', () => {
  const fast = resolveAssetOverlayTiming(overlay({ speed: 2, trimStartMs: 500, durationMs: 3000 }), 5000, 30)!;
  assert.deepEqual([fast.playFrames, fast.skipFrames, fast.durationInFrames], [7, 8, 90]);
  assert.equal(resolveAssetOverlayTiming(overlay({ durationMs: 3000, endBehavior: 'hide' }), 5000, 30)?.durationInFrames, 30);
  assert.equal(resolveAssetOverlayTiming(overlay({ durationMs: 3000, endBehavior: 'hide', loop: true }), 5000, 30)?.durationInFrames, 90);
});

test('An overlay keeps its shape and relative place in every format', () => {
  const at = (format: any, width: number, height: number, override?: any) =>
    resolveAssetOverlayBox({ overlay: overlay({ x: 960, y: 180, width: 300 }), format, width, height, override });
  assert.deepEqual(at('16:9', 1280, 720), { x: 960, y: 180, width: 300, height: 150, anchor: { x: 0.5, y: 0.5 } });
  assert.deepEqual(at('16:9', 1920, 1080), { x: 1440, y: 270, width: 450, height: 225, anchor: { x: 0.5, y: 0.5 } });
  assert.deepEqual(at('9:16', 720, 1280), { x: 540, y: 320, width: 300, height: 150, anchor: { x: 0.5, y: 0.5 } });
  // A position set for one format is in that format's own canvas, so it scales with the resolution.
  const moved = at('9:16', 1080, 1920, { x: 100, y: 200, scale: 2 });
  assert.deepEqual([moved.x, moved.y, moved.width], [150, 300, 900]);
});

test('An attached overlay follows the character while it walks and grows', () => {
  const instance: any = { instanceId: 'bear', characterId: 'pip', name: 'Pip', x: 200, y: 400, scale: 1, rotation: 0 };
  const walk: any = {
    clipId: 'w', instanceId: 'bear', action: 'walk', startMs: 0, durationMs: 2000, loop: false, motionMode: 'motion_path',
    motionPath: { startX: 200, startY: 400, endX: 800, endY: 400, startScale: 1, endScale: 2, easing: 'linear' },
  };
  const boxAt = (ms: number) => {
    const pose = evaluateCharacterPose(instance, [walk], ms, [], []);
    const box = resolveAssetOverlayBox({
      overlay: overlay({ width: 100, attach: { instanceId: 'bear', anchor: 'above_head' } }),
      format: '16:9', width: 1280, height: 720,
      attachedTo: { pose, restScale: 1, isRaster: false, rig: PIP_THE_BEAR },
    });
    return { box, pose };
  };
  const start = boxAt(0);
  const end = boxAt(2000);
  assert.ok(Math.abs(start.box.x - 200) < 5);
  assert.ok(Math.abs(end.box.x - 800) < 10, `follows to the end: ${end.box.x}`);
  assert.equal(Math.round(start.box.width), 100);
  assert.equal(Math.round(end.box.width), 200);
  for (const { box, pose } of [start, end]) {
    assert.ok(box.y < pose.y - 80 * pose.scale, 'sits above the head');
    assert.deepEqual(box.anchor, { x: 0.5, y: 1 });
  }
});
