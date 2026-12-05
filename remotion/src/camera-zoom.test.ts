import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateCameraZoom } from './manifest';

test('camera zoom eases from the start size to the end size', () => {
  const zoom = { from: 1, to: 1.5, focusX: 0.3, focusY: 0.4 };
  assert.equal(evaluateCameraZoom(zoom, 0).scale, 1);
  assert.equal(evaluateCameraZoom(zoom, 1).scale, 1.5);
  assert.equal(evaluateCameraZoom(zoom, 0.5).scale, 1.25);
  assert.ok(evaluateCameraZoom(zoom, 0.1).scale - 1 < 0.05, 'starts gently');
  assert.deepEqual([evaluateCameraZoom(zoom, 0.5).originX, evaluateCameraZoom(zoom, 0.5).originY], [0.3, 0.4]);
});

test('camera zoom never shrinks the picture below the frame and keeps the focus inside it', () => {
  const zoom = evaluateCameraZoom({ from: 0.5, to: 9, focusX: 4, focusY: -1 }, 1);
  assert.equal(zoom.scale, 2.5);
  assert.equal(evaluateCameraZoom({ from: 0.5, to: 1 }, 0).scale, 1);
  assert.deepEqual([zoom.originX, zoom.originY], [1, 0]);
});

test('a pan never uncovers the edge of the frame', async () => {
  const { clampCameraPan } = await import('./manifest');
  // No zoom: no room to pan at all.
  assert.deepEqual(clampCameraPan(51, 0, 1, 0.5, 0.5, 1280, 720), { dx: 0, dy: 0 });
  // 112% about the centre: up to 6% of the width either way.
  assert.ok(Math.abs(clampCameraPan(100, 0, 1.12, 0.5, 0.5, 1280, 720).dx - 76.8) < 1e-6);
  assert.equal(clampCameraPan(-20, 0, 1.12, 0.5, 0.5, 1280, 720).dx, -20);
});
