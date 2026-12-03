import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEdgeConnectedBackgroundMask } from '../../frontend/src/utils/edgeConnectedBackgroundMask.js';

test('plain background cutout allows small characters on large light 16:9-style mattes', () => {
  const width = 128;
  const height = 128;
  const pixels = new Uint8ClampedArray(width * height * 4);

  // The sample's pale pink-grey matte is similar to the background visible
  // behind the uploaded character. It occupies more than 86% of this image.
  for (let pixel = 0; pixel < width * height; pixel++) {
    const index = pixel * 4;
    pixels[index] = 232;
    pixels[index + 1] = 222;
    pixels[index + 2] = 224;
    pixels[index + 3] = 255;
  }

  const paintRect = (left: number, top: number, right: number, bottom: number, color: [number, number, number]) => {
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const index = (y * width + x) * 4;
        pixels[index] = color[0];
        pixels[index + 1] = color[1];
        pixels[index + 2] = color[2];
      }
    }
  };

  // Simple full-body character silhouette: hair/head, face, dress and legs.
  paintRect(56, 18, 72, 38, [55, 40, 47]);
  paintRect(59, 25, 69, 36, [197, 139, 118]);
  paintRect(51, 42, 77, 83, [219, 126, 43]);
  paintRect(56, 84, 61, 112, [48, 62, 105]);
  paintRect(67, 84, 72, 112, [48, 62, 105]);

  const result = createEdgeConnectedBackgroundMask(pixels, width, height);
  const backgroundPixel = 0;
  const characterPixel = (60 * width + 64);

  assert.ok(result.removedPixels > result.totalPixels * 0.86);
  assert.ok(result.removedPixels < result.totalPixels * 0.995);
  assert.equal(result.mask[backgroundPixel], 1, 'The connected pale matte should be removed.');
  assert.equal(result.mask[characterPixel], 0, 'The character body should be preserved.');
});
