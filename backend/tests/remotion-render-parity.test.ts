import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getExpectedRemotionDimensions,
  getExpectedRemotionDurationFrames,
  parseFrameRate,
  verifyRemotionRenderParity,
} from '../src/services/video-assembly/remotion-render-parity.js';

test('expected output dimensions match all supported Remotion formats', () => {
  assert.deepEqual(getExpectedRemotionDimensions('16:9', '1080p'), { width: 1920, height: 1080 });
  assert.deepEqual(getExpectedRemotionDimensions('9:16', '1080p'), { width: 1080, height: 1920 });
  assert.deepEqual(getExpectedRemotionDimensions('1:1', '720p'), { width: 720, height: 720 });
  assert.deepEqual(getExpectedRemotionDimensions('4:5', '1080p'), { width: 1080, height: 1350 });
});

test('expected duration preserves the complete scene timeline when fades overlap visually', () => {
  const scenes = [
    { durationMs: 5000 },
    { durationMs: 4000, transition: { type: 'fade', durationMs: 500 } },
  ];
  assert.equal(getExpectedRemotionDurationFrames(scenes, 30), 270);
});

test('parses ffprobe frame-rate fractions safely', () => {
  assert.equal(parseFrameRate('30000/1001'), 30000 / 1001);
  assert.equal(parseFrameRate('30/1'), 30);
  assert.equal(parseFrameRate('0/0'), 0);
  assert.equal(parseFrameRate(undefined), 0);
});

test('accepts an MP4 whose measured metadata matches the composition', () => {
  const result = verifyRemotionRenderParity({
    format: '16:9',
    resolution: '720p',
    fps: 30,
    scenes: [{ durationMs: 5000 }, { durationMs: 5000, transition: { type: 'fade', durationMs: 500 } }],
    actualWidth: 1280,
    actualHeight: 720,
    actualFrameRate: 30,
    actualDurationSec: 10,
  });
  assert.equal(result.passed, true);
  assert.deepEqual(result.checks, { dimensions: true, frameRate: true, duration: true });
});

test('reports frame-rate, dimensions and duration parity failures', () => {
  const result = verifyRemotionRenderParity({
    format: '9:16',
    resolution: '1080p',
    fps: 30,
    scenes: [{ durationMs: 5000 }],
    actualWidth: 1920,
    actualHeight: 1080,
    actualFrameRate: 25,
    actualDurationSec: 7,
  });
  assert.equal(result.passed, false);
  assert.equal(result.checks.dimensions, false);
  assert.equal(result.checks.frameRate, false);
  assert.equal(result.checks.duration, false);
  assert.equal(result.warnings.length, 3);
});
