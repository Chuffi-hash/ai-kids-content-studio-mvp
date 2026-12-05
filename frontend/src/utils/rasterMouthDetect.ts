import { resolveAssetUrl } from './urlHelper';
import {
  RasterMouthAnchorInput,
  clampRasterMouthPoint,
  estimateMouthFromSilhouette,
  imagePixelToRasterBox,
  resolveRasterMouthAnchor,
  sampleSkinColor,
  withPlacedRasterMouth,
} from '../../../remotion/src/characters/raster-mouth';

/** Views whose face is hidden: no mouth to place. */
const HIDDEN_FACE_VIEWS = new Set(['back', 'back-left', 'back-right']);
const ANALYSIS_MAX_SIDE = 420;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${src}`));
    image.src = src;
  });
}

/**
 * Mouth position (character-box coordinates) for one character image, estimated from its
 * transparent silhouette. Null when the image has no transparent background.
 */
export async function detectRasterMouthForImage(
  imageUrl: string,
  facing: string,
): Promise<{ x: number; y: number; size: number; skin?: string } | null> {
  const image = await loadImage(resolveAssetUrl(imageUrl));
  const ratio = Math.min(1, ANALYSIS_MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * ratio));
  const height = Math.max(1, Math.round(image.naturalHeight * ratio));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  const estimate = estimateMouthFromSilhouette(width, height, (x, y) => data[(y * width + x) * 4 + 3], facing);
  if (!estimate) return null;
  const box = imagePixelToRasterBox(width, height, estimate.x, estimate.y);
  const skin = sampleSkinColor(
    width,
    height,
    (x, y) => {
      const i = (y * width + x) * 4;
      return [data[i], data[i + 1], data[i + 2], data[i + 3]];
    },
    estimate,
    estimate.size,
  );
  return clampRasterMouthPoint({ x: box.x, y: box.y, size: estimate.size * box.scale, skin });
}

export interface RasterMouthDetection {
  anchor: RasterMouthAnchorInput & { x: number; y: number };
  detected: string[];
  /** Views whose image has no transparent background (or failed to load). */
  failed: string[];
}

/** Detects the mouth for the front image and every visible-face directional view. */
export async function detectRasterMouthAnchor(instance: {
  imageUrl?: string;
  directionalViews?: Partial<Record<string, string>>;
  mouthAnchor?: RasterMouthAnchorInput | null;
}): Promise<RasterMouthDetection> {
  const views = instance.directionalViews || {};
  const targets: Array<[string, string]> = [];
  const front = views.front || instance.imageUrl;
  if (front) targets.push(['front', front]);
  for (const [facing, url] of Object.entries(views)) {
    if (facing === 'front' || !url || HIDDEN_FACE_VIEWS.has(facing)) continue;
    targets.push([facing, url]);
  }

  let anchor: RasterMouthAnchorInput & { x: number; y: number } = {
    ...(instance.mouthAnchor || {}),
    ...resolveRasterMouthAnchor(instance.mouthAnchor),
  };
  const detected: string[] = [];
  const failed: string[] = [];
  const results = await Promise.all(targets.map(async ([facing, url]) => {
    try {
      return [facing, await detectRasterMouthForImage(url, facing)] as const;
    } catch {
      return [facing, null] as const;
    }
  }));
  for (const [facing, point] of results) {
    if (!point) {
      failed.push(facing);
      continue;
    }
    anchor = withPlacedRasterMouth(anchor, point, facing, facing !== 'front');
    detected.push(facing);
  }
  return { anchor, detected, failed };
}
