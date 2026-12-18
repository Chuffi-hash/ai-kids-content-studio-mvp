/**
 * Browser-independent pixel utilities for removing a flat matte around a character.
 * Only edge-connected pixels close to the estimated uniform matte are selected.
 */
function colorDistance(
  data: Uint8ClampedArray,
  index: number,
  color: { r: number; g: number; b: number },
): number {
  const dr = data[index] - color.r;
  const dg = data[index + 1] - color.g;
  const db = data[index + 2] - color.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function saturation(r: number, g: number, b: number): number {
  const high = Math.max(r, g, b);
  const low = Math.min(r, g, b);
  return high === 0 ? 0 : (high - low) / high;
}

function getCornerSamples(data: Uint8ClampedArray, width: number, height: number) {
  const points = [
    [2, 2], [Math.min(width - 3, 12), 2], [2, Math.min(height - 3, 12)],
    [Math.min(width - 3, 12), Math.min(height - 3, 12)],
    [Math.floor(width * 0.5), 1], [Math.floor(width * 0.5), height - 2],
    [1, Math.floor(height * 0.5)], [width - 2, Math.floor(height * 0.5)],
  ];
  return points.map(([x, y]) => {
    const index = (y * width + x) * 4;
    return { r: data[index], g: data[index + 1], b: data[index + 2] };
  });
}

function estimateBackgroundColor(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): { r: number; g: number; b: number } {
  const samples = getCornerSamples(data, width, height);
  const average = samples.reduce(
    (sum, sample) => ({ r: sum.r + sample.r / samples.length, g: sum.g + sample.g / samples.length, b: sum.b + sample.b / samples.length }),
    { r: 0, g: 0, b: 0 },
  );
  const spread = Math.max(...samples.map((sample) => Math.sqrt(
    (sample.r - average.r) ** 2 + (sample.g - average.g) ** 2 + (sample.b - average.b) ** 2,
  )));
  const luma = (average.r * 0.299 + average.g * 0.587 + average.b * 0.114);
  const sat = saturation(average.r, average.g, average.b);

  if (spread > 58 || luma < 72 || sat > 0.36) {
    throw new Error(
      'The image does not have a consistent plain background around its edges. Regenerate this character on a simple white, light grey or solid-colour background, then try again.',
    );
  }
  return average;
}

export interface EdgeBackgroundMask {
  mask: Uint8Array;
  removedPixels: number;
  totalPixels: number;
}

/**
 * Pure, deterministic edge-connected matte detection. Kept separate from the
 * browser canvas/storage code so the background-selection logic can be tested.
 */
export function createEdgeConnectedBackgroundMask(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): EdgeBackgroundMask {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 3 || height < 3) {
    throw new Error('The source image is too small for background removal.');
  }
  const totalPixels = width * height;
  if (pixels.length !== totalPixels * 4) {
    throw new Error('The image pixel buffer does not match its dimensions.');
  }

  const corners = [0, width - 1, (height - 1) * width, totalPixels - 1];
  if (corners.every((pixel) => pixels[pixel * 4 + 3] < 12)) {
    throw new Error('This picture is already transparent, so there is no background to remove.');
  }

  const background = estimateBackgroundColor(pixels, width, height);
  const visited = new Uint8Array(totalPixels);
  const backgroundMask = new Uint8Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  let read = 0;
  let write = 0;

  const isConnectedBackground = (pixel: number) => {
    const index = pixel * 4;
    if (pixels[index + 3] < 12) return true;
    const r = pixels[index], g = pixels[index + 1], b = pixels[index + 2];
    const luma = r * 0.299 + g * 0.587 + b * 0.114;
    const sat = saturation(r, g, b);
    return luma > 58 && sat < 0.48 && colorDistance(pixels, index, background) <= 86;
  };

  const enqueue = (pixel: number) => {
    if (visited[pixel]) return;
    visited[pixel] = 1;
    if (isConnectedBackground(pixel)) {
      backgroundMask[pixel] = 1;
      queue[write++] = pixel;
    }
  };

  for (let x = 0; x < width; x++) {
    enqueue(x);
    enqueue((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y++) {
    enqueue(y * width);
    enqueue(y * width + width - 1);
  }

  while (read < write) {
    const pixel = queue[read++];
    const x = pixel % width;
    const y = Math.floor(pixel / width);
    if (x > 0) enqueue(pixel - 1);
    if (x + 1 < width) enqueue(pixel + 1);
    if (y > 0) enqueue(pixel - width);
    if (y + 1 < height) enqueue(pixel + width);
  }

  if (write < totalPixels * 0.005) {
    throw new Error('No removable edge-connected background was found. Use a simple, uniform background and try again.');
  }
  // A large uniform matte is normal for full-body character references.
  // Stop only if the remaining subject would be almost completely erased.
  const remainingSubjectPixels = totalPixels - write;
  if (remainingSubjectPixels < Math.max(64, Math.ceil(totalPixels * 0.005))) {
    throw new Error('The cutout would leave too little visible subject. No image was saved; the original remains unchanged.');
  }

  return { mask: backgroundMask, removedPixels: write, totalPixels };
}

