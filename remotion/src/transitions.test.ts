import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampSlideFrames,
  easeProgress,
  getMotionBlurPx,
  getSlideTransform,
  resolveSlide,
  slideCssTransform,
  type SlideDirection,
  type SlideEasing,
} from './transitions';
import { getSceneSequenceLayout, getVideoDurationInFrames } from './manifest';

const DIRECTIONS: SlideDirection[] = ['left', 'right', 'up', 'down'];
const EASINGS: SlideEasing[] = ['ease-in-out', 'ease-out', 'linear'];

test('easing hits 0 and 1 and is monotonic', () => {
  for (const easing of EASINGS) {
    assert.equal(easeProgress(0, easing), 0);
    assert.equal(easeProgress(1, easing), 1);
    let prev = 0;
    for (let i = 1; i <= 100; i += 1) {
      const v = easeProgress(i / 100, easing);
      assert.ok(v >= prev - 1e-9, `${easing} not monotonic at ${i}`);
      prev = v;
    }
  }
  assert.ok(Math.abs(easeProgress(0.5, 'ease-in-out') - 0.5) < 1e-3);
  assert.ok(easeProgress(0.5, 'ease-out') > 0.5);
});

test('slide transform moves in the stated direction for every direction', () => {
  const expected: Record<SlideDirection, [number, number]> = {
    left: [-100, 0],
    right: [100, 0],
    up: [0, -100],
    down: [0, 100],
  };
  for (const dir of DIRECTIONS) {
    const [ex, ey] = expected[dir];
    assert.deepEqual(getSlideTransform(0, dir, 'out'), { xPct: 0, yPct: 0 });
    assert.deepEqual(getSlideTransform(1, dir, 'out'), { xPct: ex, yPct: ey });
    assert.deepEqual(getSlideTransform(0, dir, 'in'), { xPct: 0 - ex, yPct: 0 - ey });
    assert.deepEqual(getSlideTransform(1, dir, 'in'), { xPct: 0, yPct: 0 });
    const midOut = getSlideTransform(0.5, dir, 'out');
    const midIn = getSlideTransform(0.5, dir, 'in');
    assert.equal(Math.abs(midOut.xPct - midIn.xPct) + Math.abs(midOut.yPct - midIn.yPct), 100, 'panels stay edge to edge');
  }
  assert.equal(slideCssTransform({ xPct: -50, yPct: 0 }), 'translate3d(-50%, 0%, 0)');
});

test('resolveSlide defaults, clamps duration 200-1200 and rejects non-slide', () => {
  assert.equal(resolveSlide({ type: 'fade' }), null);
  assert.equal(resolveSlide(undefined), null);
  assert.deepEqual(resolveSlide({ type: 'slide' }), { type: 'slide', durationMs: 500, direction: 'left', easing: 'ease-in-out', motionBlur: false });
  assert.equal(resolveSlide({ type: 'slide', durationMs: 50 })!.durationMs, 200);
  assert.equal(resolveSlide({ type: 'slide', durationMs: 9000 })!.durationMs, 1200);
  assert.equal(resolveSlide({ type: 'slide', direction: 'sideways' })!.direction, 'left');
});

test('motion blur is 0 at the ends, peaks near the middle, and scales with height', () => {
  assert.equal(getMotionBlurPx(0, 'ease-in-out', 1080), 0);
  assert.equal(getMotionBlurPx(1, 'ease-in-out', 1080), 0);
  const mid = getMotionBlurPx(0.5, 'ease-in-out', 1080);
  assert.ok(mid > 5 && mid <= 6.01, `mid blur ${mid}`);
  assert.ok(getMotionBlurPx(0.5, 'ease-in-out', 1920) > mid);
});

test('clampSlideFrames caps to 40% of both scenes', () => {
  assert.equal(clampSlideFrames(30, 300, 300), 30);
  assert.equal(clampSlideFrames(60, 100, 300), 40);
  assert.equal(clampSlideFrames(60, 300, 50), 20);
});

test('slide overlaps scenes without changing total duration; first scene slide is a cut', () => {
  const scenes = [
    { id: 'one', durationMs: 3000, transition: { type: 'slide' as const, durationMs: 500 } },
    { id: 'two', durationMs: 3000, transition: { type: 'slide' as const, durationMs: 500, direction: 'up' as const } },
    { id: 'three', durationMs: 3000, transition: { type: 'fade' as const, durationMs: 500 } },
  ];
  const layout = getSceneSequenceLayout(scenes, 30);
  assert.equal(layout[0].transitionInFrames, 0);
  assert.equal(layout[0].transitionIn, null);
  assert.equal(layout[1].transitionInFrames, 15);
  assert.equal(layout[1].transitionIn?.direction, 'up');
  assert.equal(layout[0].transitionOutFrames, 15);
  assert.equal(layout[0].transitionOut?.direction, 'up');
  assert.equal(layout[1].transitionOut, null);
  assert.equal(layout[2].transitionIn, null);
  assert.equal(layout[1].from, 75);
  assert.equal(getVideoDurationInFrames(scenes, 30), 270);
});

test('slide window is capped to 40% of the shorter neighbouring scene', () => {
  const layout = getSceneSequenceLayout([
    { id: 'a', durationMs: 1000 },
    { id: 'b', durationMs: 5000, transition: { type: 'slide' as const, durationMs: 1200 } },
  ], 30);
  assert.equal(layout[1].transitionInFrames, 12);
  assert.equal(layout[0].transitionOutFrames, 12);
});

test('legacy fade and cut layouts are unchanged and carry no slide config', () => {
  const layout = getSceneSequenceLayout([
    { id: 'a', durationMs: 3000 },
    { id: 'b', durationMs: 3000, transition: { type: 'fade' as const, durationMs: 500 } },
  ], 30);
  assert.equal(layout[1].transitionInFrames, 15);
  assert.equal(layout[1].transitionIn, null);
  assert.equal(layout[0].transitionOut, null);
});

import { getElementMotion } from './transitions';

test('element motion is null when nothing is configured', () => {
  assert.equal(getElementMotion(undefined, 100, 0, 1000), null);
  assert.equal(getElementMotion({ enter: { type: 'none' }, exit: { type: 'none' } }, 100, 0, 1000), null);
});

test('element slide-in starts a full frame away and settles at 0', () => {
  const cfg = { enter: { type: 'slide' as const, direction: 'left' as const, durationMs: 500 } };
  assert.deepEqual(getElementMotion(cfg, 0, 0, 4000), { opacity: 1, xPct: 100, yPct: 0 });
  assert.deepEqual(getElementMotion(cfg, 500, 0, 4000), { opacity: 1, xPct: 0, yPct: 0 });
  assert.deepEqual(getElementMotion(cfg, 3000, 0, 4000), { opacity: 1, xPct: 0, yPct: 0 });
});

test('element slide-out ends a full frame away at the end of its window', () => {
  const cfg = { exit: { type: 'slide' as const, direction: 'down' as const, durationMs: 400 } };
  assert.deepEqual(getElementMotion(cfg, 1000, 0, 4000), { opacity: 1, xPct: 0, yPct: 0 });
  assert.deepEqual(getElementMotion(cfg, 4000, 0, 4000), { opacity: 1, xPct: 0, yPct: 100 });
});

test('element enter delay keeps a sliding element hidden until it starts moving', () => {
  const cfg = { enter: { type: 'slide' as const, durationMs: 400, delayMs: 300 } };
  assert.equal(getElementMotion(cfg, 200, 0, 4000)!.opacity, 0);
  const moving = getElementMotion(cfg, 500, 0, 4000)!;
  assert.equal(moving.opacity, 1);
  assert.ok(moving.xPct > 0 && moving.xPct < 100);
});

test('element fade-in and fade-out change opacity only', () => {
  const cfg = { enter: { type: 'fade' as const, durationMs: 500 }, exit: { type: 'fade' as const, durationMs: 500 } };
  assert.deepEqual(getElementMotion(cfg, 0, 0, 4000), { opacity: 0, xPct: 0, yPct: 0 });
  assert.deepEqual(getElementMotion(cfg, 2000, 0, 4000), { opacity: 1, xPct: 0, yPct: 0 });
  assert.deepEqual(getElementMotion(cfg, 4000, 0, 4000), { opacity: 0, xPct: 0, yPct: 0 });
});
