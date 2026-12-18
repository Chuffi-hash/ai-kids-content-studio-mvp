import { test } from "node:test";
import assert from "node:assert";
import { BackdropError, cutOutCycle, RgbaImage } from "../src/services/animation/walk-cutouts.js";

const W = 160;
const H = 120;

function frame(paint: (x: number, y: number) => number[] | null): RgbaImage {
  const data = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) data.set([...(paint(x, y) || [250, 247, 235]), 255], (y * W + x) * 4);
  }
  return { data, width: W, height: H };
}

const BLUE = [40, 80, 130];
const WHITE = [255, 255, 255];
const inside = (x: number, y: number, l: number, t: number, r: number, b: number) => x >= l && x <= r && y >= t && y <= b;

/** Body 60..99 x 10..109 (shifted by dx), white badge at chest height in every frame. */
function walker(dx: number, limbGap: boolean): RgbaImage {
  return frame((x, y) => {
    if (inside(x, y, 150, 100, 152, 102)) return [200, 60, 60];
    if (inside(x, y, 78 + dx, 50, 83 + dx, 55)) return WHITE;
    if (limbGap && inside(x, y, 76 + dx, 80, 83 + dx, 89)) return null;
    return inside(x, y, 60 + dx, 10, 99 + dx, 109) ? BLUE : null;
  });
}

const alphaAt = (image: RgbaImage, x: number, y: number) => image.data[(y * image.width + x) * 4 + 3];

test("walk frames become transparent and share one tight crop", () => {
  const out = cutOutCycle([walker(0, false), walker(2, true), walker(0, false), walker(2, false)]);
  // x 60..101 plus 4px each side, y 10..109 plus 8px each side; the stray mark is ignored.
  for (const image of out) assert.deepEqual([image.width, image.height], [50, 116]);
  assert.equal(alphaAt(out[0], 0, 0), 0);
  assert.equal(alphaAt(out[0], 24, 30), 255);
});

test("a gap between limbs opens up, but a white detail present in every frame stays", () => {
  const out = cutOutCycle([walker(0, false), walker(0, true), walker(0, false), walker(0, false)]);
  const left = 60 - 4;
  const top = 10 - 8;
  assert.equal(alphaAt(out[1], 79 - left, 84 - top), 0);
  assert.equal(alphaAt(out[1], 80 - left, 52 - top), 255);
});

test("a busy backdrop is refused instead of producing a torn cutout", () => {
  const busy = frame((x, y) => [(x * 37) % 256, (y * 53) % 256, (x * y) % 256]);
  assert.throws(() => cutOutCycle([busy]), BackdropError);
});
