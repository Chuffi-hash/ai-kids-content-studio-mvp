/**
 * Mouth position for image-based (raster) characters, in the 280×360 character box
 * centred on the character's position (y grows downwards).
 *
 * Generated characters are full-body portraits, so the mouth sits near the top of the
 * box. The old default (0, -28, 11) put the talking mouth on the chest; it was only ever
 * auto-assigned, so it is treated as "not adjusted yet" unless the user placed it.
 *
 * Side and back views frame the face differently, so an anchor can hold its own
 * position per facing direction in `views`.
 */
export const RASTER_BOX_WIDTH = 280;
export const RASTER_BOX_HEIGHT = 360;
export const DEFAULT_RASTER_MOUTH_ANCHOR = { x: 0, y: -100, size: 9 } as const;
const LEGACY_AUTO_MOUTH_ANCHOR = { x: 0, y: -28, size: 11 };

export interface RasterMouthPoint {
  x: number;
  y: number;
  size?: number;
  /** Set when the user (or auto-detect) placed the mouth, so it is never treated as a legacy default. */
  placed?: boolean;
  /** Skin colour around the mouth (#rrggbb): a patch of it hides the mouth painted in the image. */
  skin?: string;
}

export interface RasterMouthAnchorInput extends Partial<RasterMouthPoint> {
  views?: Partial<Record<string, RasterMouthPoint>>;
}

export interface ResolvedRasterMouth {
  x: number;
  y: number;
  size: number;
  skin?: string;
}

export const RASTER_MOUTH_MAX_SIZE = 40;

const MOUTH_X_LIMIT = RASTER_BOX_WIDTH / 2;
const MOUTH_Y_LIMIT = RASTER_BOX_HEIGHT / 2;

export function clampRasterMouthPoint(point: { x: number; y: number; size?: number; skin?: string }): ResolvedRasterMouth {
  const size = Number.isFinite(point.size) && (point.size as number) > 0 ? (point.size as number) : DEFAULT_RASTER_MOUTH_ANCHOR.size;
  const resolved: ResolvedRasterMouth = {
    x: Math.round(Math.max(-MOUTH_X_LIMIT, Math.min(MOUTH_X_LIMIT, point.x))),
    y: Math.round(Math.max(-MOUTH_Y_LIMIT, Math.min(MOUTH_Y_LIMIT, point.y))),
    size: Math.max(4, Math.min(RASTER_MOUTH_MAX_SIZE, Math.round(size))),
  };
  if (typeof point.skin === 'string' && /^#[0-9a-f]{6}$/i.test(point.skin)) resolved.skin = point.skin;
  return resolved;
}

function usablePoint(point?: Partial<RasterMouthPoint> | null): point is RasterMouthPoint {
  return Boolean(point) && Number.isFinite(point!.x) && Number.isFinite(point!.y);
}

function isLegacyAuto(point: RasterMouthPoint): boolean {
  return !point.placed &&
    point.x === LEGACY_AUTO_MOUTH_ANCHOR.x &&
    point.y === LEGACY_AUTO_MOUTH_ANCHOR.y &&
    (point.size === undefined || point.size === LEGACY_AUTO_MOUTH_ANCHOR.size || point.size === 10);
}

/** The mouth for the character's current facing direction (falls back to the main anchor, then the default). */
export function resolveRasterMouthAnchor(
  anchor?: RasterMouthAnchorInput | null,
  facing?: string | null,
): ResolvedRasterMouth {
  const viewPoint = facing && anchor?.views ? anchor.views[facing] : undefined;
  if (usablePoint(viewPoint)) {
    return clampRasterMouthPoint({ ...viewPoint, size: viewPoint.size ?? anchor?.size, skin: viewPoint.skin ?? anchor?.skin });
  }
  if (!usablePoint(anchor) || isLegacyAuto(anchor)) {
    return { ...DEFAULT_RASTER_MOUTH_ANCHOR };
  }
  return clampRasterMouthPoint(anchor);
}

/**
 * A new anchor with the mouth placed at `point` for `facing`. The front view (or a
 * character without directional views) sets the main anchor; other views get their own.
 */
export function withPlacedRasterMouth(
  anchor: RasterMouthAnchorInput | null | undefined,
  point: { x: number; y: number; size?: number; skin?: string },
  facing?: string | null,
  hasDirectionalView = false,
): RasterMouthAnchorInput & { x: number; y: number } {
  const base = resolveRasterMouthAnchor(anchor);
  const placed = clampRasterMouthPoint({ ...point, size: point.size ?? base.size, skin: point.skin ?? base.skin });
  if (facing && facing !== 'front' && hasDirectionalView) {
    return {
      ...(anchor || {}),
      x: anchor?.x ?? base.x,
      y: anchor?.y ?? base.y,
      size: anchor?.size ?? base.size,
      views: { ...(anchor?.views || {}), [facing]: { ...placed, placed: true } },
    };
  }
  return { ...(anchor || {}), ...placed, placed: true };
}

/**
 * Maps a pixel in the source image to the character box. The image is drawn with
 * preserveAspectRatio "xMidYMid meet" inside the 280×360 box.
 */
export function imagePixelToRasterBox(
  imageWidth: number,
  imageHeight: number,
  px: number,
  py: number,
): { x: number; y: number; scale: number } {
  const scale = Math.min(RASTER_BOX_WIDTH / imageWidth, RASTER_BOX_HEIGHT / imageHeight);
  const drawnW = imageWidth * scale;
  const drawnH = imageHeight * scale;
  return {
    x: -drawnW / 2 + px * scale,
    y: -drawnH / 2 + py * scale,
    scale,
  };
}

/**
 * Estimates where the mouth is from the character's silhouette (alpha channel of a
 * background-removed image): the head is the blob above the narrowest row (the neck),
 * and the mouth sits about three quarters of the way from the crown to the neck.
 * It is an estimate: the user can drag the mouth marker to correct it.
 *
 * `alphaAt(x, y)` returns 0–255. Returns null when the image has no usable transparency
 * (background not removed), because the silhouette is then the whole rectangle.
 */
export function estimateMouthFromSilhouette(
  width: number,
  height: number,
  alphaAt: (x: number, y: number) => number,
  facing?: string | null,
  threshold = 40,
): { x: number; y: number; size: number } | null {
  if (width < 8 || height < 8) return null;
  const left: number[] = new Array(height).fill(-1);
  const right: number[] = new Array(height).fill(-1);
  let top = -1;
  let bottom = -1;
  let opaque = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (alphaAt(x, y) > threshold) {
        if (left[y] < 0) left[y] = x;
        right[y] = x;
        opaque++;
      }
    }
    if (left[y] >= 0) {
      if (top < 0) top = y;
      bottom = y;
    }
  }
  if (top < 0 || bottom - top < 16) return null;
  // A cut-out character covers well under the whole frame; a solid rectangle means no transparency.
  if (opaque > width * height * 0.92) return null;

  const span = (y: number) => (left[y] >= 0 ? right[y] - left[y] + 1 : 0);
  const figureHeight = bottom - top;
  // Neck: the narrowest row between the head and the shoulders. Full-body characters
  // (including big-headed cartoon ones) have it within the top half of the figure.
  const neckSearchStart = top + Math.round(figureHeight * 0.1);
  const neckSearchEnd = Math.min(bottom, top + Math.round(figureHeight * 0.45));
  let neckY = -1;
  for (let y = neckSearchStart; y <= neckSearchEnd; y++) {
    if (span(y) <= 0) continue;
    if (neckY < 0 || span(y) < span(neckY)) neckY = y;
  }
  const headBottom = neckY > 0 ? neckY : top + Math.round(figureHeight * 0.3);
  let headWidestY = top;
  for (let y = top; y < headBottom; y++) {
    if (span(y) > span(headWidestY)) headWidestY = y;
  }
  const mouthY = Math.round(top + (headBottom - top) * 0.8);
  const mouthRow = Math.max(top, Math.min(bottom, mouthY));
  const headWidth = Math.max(1, span(headWidestY));
  const rowLeft = left[mouthRow] >= 0 ? left[mouthRow] : left[headWidestY];
  const rowRight = left[mouthRow] >= 0 ? right[mouthRow] : right[headWidestY];
  const faceCentreX = (rowLeft + rowRight) / 2;
  // In a profile the mouth is just behind the front edge of the face; in a three-quarter
  // view it is shifted from the centre towards the side the character faces.
  let mouthX = faceCentreX;
  if (facing === 'left') mouthX = rowLeft + headWidth * 0.1;
  else if (facing === 'right') mouthX = rowRight - headWidth * 0.1;
  else if (facing === 'front-left') mouthX = faceCentreX - headWidth * 0.08;
  else if (facing === 'front-right') mouthX = faceCentreX + headWidth * 0.08;
  // Half-width of the drawn mouth: wide enough to cover the mouth painted in the image.
  return { x: mouthX, y: mouthY, size: headWidth * 0.13 };
}

/**
 * The directional view a raster character shows for `facing` (same fallback order as the
 * renderers): the exact view, else the left/right/back profile, else the front image.
 * The mouth anchor for that view is the one to use.
 */
export function rasterViewKeyFor(
  views: Partial<Record<string, string>> | null | undefined,
  facing?: string | null,
): string {
  const dir = facing || 'front';
  if (!views) return 'front';
  if (views[dir]) return dir;
  if (dir.includes('left') && views.left) return 'left';
  if (dir.includes('right') && views.right) return 'right';
  if (dir.includes('back') && views.back) return 'back';
  return 'front';
}

/**
 * Skin colour next to the mouth (the cheeks on the mouth row and just above it), as #rrggbb.
 * Dark pixels (lips, outlines, hair) and transparent pixels are ignored; the median of the
 * rest is robust to blush and highlights.
 */
export function sampleSkinColor(
  width: number,
  height: number,
  rgbaAt: (x: number, y: number) => [number, number, number, number],
  mouth: { x: number; y: number },
  mouthHalfWidth: number,
): string | undefined {
  const reach = Math.max(3, mouthHalfWidth * 2.2);
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const y0 = Math.max(0, Math.round(mouth.y - mouthHalfWidth * 0.6));
  const y1 = Math.min(height - 1, Math.round(mouth.y + mouthHalfWidth * 0.6));
  const x0 = Math.max(0, Math.round(mouth.x - reach));
  const x1 = Math.min(width - 1, Math.round(mouth.x + reach));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (Math.abs(x - mouth.x) < mouthHalfWidth * 1.15 && Math.abs(y - mouth.y) < mouthHalfWidth * 0.6) continue;
      const [r, g, b, a] = rgbaAt(x, y);
      if (a < 200) continue;
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      if (luma < 70) continue;
      rs.push(r); gs.push(g); bs.push(b);
    }
  }
  if (rs.length < 6) return undefined;
  // Blush and shading make the cheeks darker than the skin around the lips: average the
  // brighter half (but not the highlights).
  const order = rs.map((_, i) => i).sort((p, q) =>
    (0.299 * rs[p] + 0.587 * gs[p] + 0.114 * bs[p]) - (0.299 * rs[q] + 0.587 * gs[q] + 0.114 * bs[q]));
  const pick = order.slice(Math.floor(order.length * 0.5), Math.max(Math.floor(order.length * 0.5) + 1, Math.floor(order.length * 0.85)));
  const avg = (values: number[]) => pick.reduce((sum, i) => sum + values[i], 0) / pick.length;
  const hex = (v: number) => Math.round(v).toString(16).padStart(2, '0');
  return `#${hex(avg(rs))}${hex(avg(gs))}${hex(avg(bs))}`;
}
