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

import { createEdgeConnectedBackgroundMask } from '../utils/edgeConnectedBackgroundMask.js';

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
    const { mask: backgroundMask, removedPixels: write, totalPixels } =
      createEdgeConnectedBackgroundMask(pixels, width, height);

    // Only pixels belonging to the edge-connected background mask are removed.
    // Enclosed light pixels inside clothing, eyes or props remain untouched.
    for (let pixel = 0; pixel < totalPixels; pixel++) {
      if (backgroundMask[pixel]) {
        pixels[pixel * 4 + 3] = 0;
      }
    }

    context.putImageData(image, 0, 0);

    // Tight-crop the remaining opaque subject so a full-body character that
    // was generated in a landscape canvas does not remain tiny in the editor.
    let minX = width, minY = height, maxX = -1, maxY = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const alpha = pixels[(y * width + x) * 4 + 3];
        if (alpha > 12) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX || maxY < minY) {
      throw new Error('No character remained after background removal. The original image has not been changed.');
    }

    const subjectWidth = maxX - minX + 1;
    const subjectHeight = maxY - minY + 1;
    const padX = Math.max(8, Math.round(subjectWidth * 0.1));
    const padY = Math.max(8, Math.round(subjectHeight * 0.08));
    const cropX = Math.max(0, minX - padX);
    const cropY = Math.max(0, minY - padY);
    const cropRight = Math.min(width, maxX + padX + 1);
    const cropBottom = Math.min(height, maxY + padY + 1);
    const cropWidth = cropRight - cropX;
    const cropHeight = cropBottom - cropY;

    const croppedCanvas = document.createElement('canvas');
    croppedCanvas.width = cropWidth;
    croppedCanvas.height = cropHeight;
    const croppedContext = croppedCanvas.getContext('2d');
    if (!croppedContext) throw new Error('Could not prepare the transparent character cutout.');
    croppedContext.putImageData(context.getImageData(cropX, cropY, cropWidth, cropHeight), 0, 0);
    const transparentPng = croppedCanvas.toDataURL('image/png');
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
