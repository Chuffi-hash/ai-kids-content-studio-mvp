import { getApiUrl } from '../utils/urlHelper';

export interface RemoveCharacterBackgroundOptions {
  characterId: string;
  imageUrl: string;
  direction?: string;
  sourceAssetId?: string;
}

export interface RemoveCharacterBackgroundResult {
  imageUrl: string;
  asset?: { id: string; url: string; direction?: string };
  removedPixels: number;
  totalPixels: number;
}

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

/**
 * Removes only a flat, neutral background that is connected to the image edges.
 * It deliberately does not erase enclosed light areas inside the character.
 * The original image is never overwritten; a new transparent PNG is saved.
 */
export async function removeCharacterImageBackground(
  options: RemoveCharacterBackgroundOptions,
): Promise<RemoveCharacterBackgroundResult> {
  const { characterId, imageUrl, direction = 'front', sourceAssetId } = options;
  if (!characterId || !imageUrl) throw new Error('A character and source image are required.');

  const response = await fetch(imageUrl, { mode: 'cors', credentials: 'omit' });
  if (!response.ok) throw new Error(`Could not load character image (HTTP ${response.status}).`);
  const blob = await response.blob();
  if (!blob.type.startsWith('image/')) throw new Error('The selected character reference is not an image.');

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    throw new Error('This browser could not decode the selected character image.');
  }

  try {
    const maxPixels = 2_500_000;
    const resizeScale = Math.min(1, Math.sqrt(maxPixels / (bitmap.width * bitmap.height)));
    const width = Math.max(1, Math.round(bitmap.width * resizeScale));
    const height = Math.max(1, Math.round(bitmap.height * resizeScale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Canvas image processing is unavailable in this browser.');

    context.drawImage(bitmap, 0, 0, width, height);
    const image = context.getImageData(0, 0, width, height);
    const pixels = image.data;
    const totalPixels = width * height;
    const background = estimateBackgroundColor(pixels, width, height);
    const visited = new Uint8Array(totalPixels);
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
      if (isConnectedBackground(pixel)) queue[write++] = pixel;
    };

    // Seed the entire perimeter so corners with a little antialiasing do not
    // leave isolated strips of the original matte around the character.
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
      throw new Error('No removable edge-connected background was found. Use a simpler background or regenerate the reference.');
    }
    if (write > totalPixels * 0.86) {
      throw new Error('The detected background covers nearly the entire image. The cutout was not saved to avoid damaging the character.');
    }

    // Make the connected matte transparent and soften near-background pixels
    // by reducing alpha only when they are already close to the matte colour.
    for (let pixel = 0; pixel < totalPixels; pixel++) {
      if (!visited[pixel] || isConnectedBackground(pixel)) {
        const index = pixel * 4;
        const distance = colorDistance(pixels, index, background);
        pixels[index + 3] = 0;
        if (distance > 52 && distance < 86) pixels[index + 3] = 0;
      }
    }

    context.putImageData(image, 0, 0);
    const transparentPng = canvas.toDataURL('image/png');
    const saveResponse = await fetch(
      `${getApiUrl()}/api/character-studio/characters/${encodeURIComponent(characterId)}/processed-assets/background-removal`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageData: transparentPng, sourceUrl: imageUrl, sourceAssetId, direction }),
      },
    );
    const saved = await saveResponse.json().catch(() => ({}));
    if (!saveResponse.ok || !saved.imageUrl) {
      throw new Error(saved.message || 'The transparent cutout could not be saved.');
    }

    return {
      imageUrl: saved.imageUrl,
      asset: saved.asset,
      removedPixels: write,
      totalPixels,
    };
  } finally {
    bitmap.close();
  }
}
