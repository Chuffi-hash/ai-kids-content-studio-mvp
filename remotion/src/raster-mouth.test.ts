import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_RASTER_MOUTH_ANCHOR,
  estimateMouthFromSilhouette,
  imagePixelToRasterBox,
  rasterViewKeyFor,
  resolveRasterMouthAnchor,
  withPlacedRasterMouth,
} from './characters/raster-mouth';

/** A cartoon figure on a transparent canvas: round head, thin neck, wide body. */
function figure(width: number, height: number, headCx: number) {
  const headTop = 20, headR = 40, neckTop = headTop + headR * 2, neckBottom = neckTop + 12;
  return (x: number, y: number) => {
    if (y >= headTop && y < neckTop && (x - headCx) ** 2 + (y - (headTop + headR)) ** 2 <= headR ** 2) return 255;
    if (y >= neckTop && y < neckBottom && Math.abs(x - headCx) <= 10) return 255;
    if (y >= neckBottom && y < height - 10 && Math.abs(x - headCx) <= 50) return 255;
    return 0;
  };
}

test('Silhouette estimate puts the mouth in the lower head, above the neck', () => {
  const est = estimateMouthFromSilhouette(200, 400, figure(200, 400, 100));
  assert.ok(est);
  assert.ok(est!.y > 20 + 40 && est!.y < 100, `mouth y ${est!.y} is in the lower half of the head`);
  assert.ok(Math.abs(est!.x - 100) < 3);
});

test('In a profile the mouth sits at the front of the face, on the side the character faces', () => {
  const left = estimateMouthFromSilhouette(200, 400, figure(200, 400, 100), 'left')!;
  const right = estimateMouthFromSilhouette(200, 400, figure(200, 400, 100), 'right')!;
  assert.ok(left.x < 80 && right.x > 120, `left ${left.x}, right ${right.x}`);
});

test('An image without a transparent background gives no estimate', () => {
  assert.equal(estimateMouthFromSilhouette(100, 100, () => 255), null);
});

test('Image pixels map into the 280x360 box the image is drawn in (meet fit)', () => {
  // A wide side-view image is letterboxed: its centre stays at the box centre.
  assert.deepEqual(imagePixelToRasterBox(861, 780, 861 / 2, 390), { x: 0, y: 0, scale: 280 / 861 });
  const tall = imagePixelToRasterBox(307, 768, 0, 0);
  assert.equal(tall.y, -180);
});

test('Each facing view keeps its own mouth; others fall back to the main anchor', () => {
  let anchor = withPlacedRasterMouth(undefined, { x: 2, y: -95 }, 'front');
  anchor = withPlacedRasterMouth(anchor, { x: -90, y: -66 }, 'left', true);
  assert.deepEqual(resolveRasterMouthAnchor(anchor, 'left'), { x: -90, y: -66, size: 9 });
  assert.deepEqual(resolveRasterMouthAnchor(anchor, 'front'), { x: 2, y: -95, size: 9 });
  assert.deepEqual(resolveRasterMouthAnchor(anchor, 'right'), { x: 2, y: -95, size: 9 });
  // A placed mouth that happens to equal the old chest default is kept.
  assert.deepEqual(resolveRasterMouthAnchor({ x: 0, y: -28, size: 11, placed: true }), { x: 0, y: -28, size: 11 });
  assert.deepEqual(resolveRasterMouthAnchor({ x: 0, y: -28, size: 11 }), { ...DEFAULT_RASTER_MOUTH_ANCHOR });
});

test('The mouth view follows the image the renderer shows for a facing direction', () => {
  const views = { front: 'f.png', left: 'l.png', right: 'r.png' };
  assert.equal(rasterViewKeyFor(views, 'front-left'), 'left');
  assert.equal(rasterViewKeyFor(views, 'right'), 'right');
  assert.equal(rasterViewKeyFor(views, 'back'), 'front');
  assert.equal(rasterViewKeyFor(undefined, 'left'), 'front');
});

test('Skin colour is sampled beside the mouth, ignoring the dark lips and transparent pixels', async () => {
  const { sampleSkinColor } = await import('./characters/raster-mouth');
  const skin: [number, number, number, number] = [216, 139, 88, 255];
  const rgba = (x: number, y: number): [number, number, number, number] =>
    Math.abs(x - 50) < 8 && Math.abs(y - 50) < 3 ? [60, 20, 30, 255] : x > 90 ? [0, 0, 0, 0] : skin;
  assert.equal(sampleSkinColor(100, 100, rgba, { x: 50, y: 50 }, 10), '#d88b58');
  assert.equal(sampleSkinColor(100, 100, () => [0, 0, 0, 0], { x: 50, y: 50 }, 10), undefined);
  // A stored skin colour survives per-view placement and resolution.
  const anchor = withPlacedRasterMouth(undefined, { x: 0, y: -95, size: 10, skin: '#d88b58' }, 'front');
  assert.equal(resolveRasterMouthAnchor(anchor, 'front').skin, '#d88b58');
  assert.equal(resolveRasterMouthAnchor(anchor, 'left').skin, '#d88b58');
});
