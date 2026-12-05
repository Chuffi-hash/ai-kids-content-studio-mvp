import { RasterMouthAnchorInput, rasterViewKeyFor, resolveRasterMouthAnchor } from './characters/raster-mouth';

/**
 * Places a dialogue subtitle as a speech bubble above the speaking character, with
 * its tail pointing at the character's mouth.
 *
 * Characters are drawn in stage coordinates (the composition's width × height),
 * inside the camera container. Raster characters use a 280×360 box centred on
 * (pose.x, pose.y); the mouth comes from the instance's mouthAnchor. Vector rigs
 * use the same box with a fixed face estimate.
 */

export interface SpeakerBubbleCamera {
  dx: number;
  dy: number;
  scale: number;
  rotationDeg: number;
}

export interface SpeakerBubblePose {
  x: number;
  y: number;
  scale?: number;
  flipX?: boolean;
  facingDirection?: string;
}

export interface SpeakerBubblePlacement {
  /** Screen x of the bubble's centre line. */
  left: number;
  /** Screen y of the bubble's anchor edge (bottom edge when above, top edge when below the top margin). */
  top: number;
  /** 'above': bubble sits above the head; 'top': head is near the frame top, bubble pinned to the margin. */
  mode: 'above' | 'top';
  /** Horizontal offset of the tail tip from the bubble centre, in px (points at the mouth). */
  tailOffsetX: number;
  maxWidth: number;
  mouth: { x: number; y: number };
}

const CHARACTER_HALF_HEIGHT = 180;
const VECTOR_MOUTH_Y = -110;

function toScreen(point: { x: number; y: number }, width: number, height: number, camera: SpeakerBubbleCamera) {
  const cx = width / 2;
  const cy = height / 2;
  const theta = (camera.rotationDeg * Math.PI) / 180;
  const px = (point.x - cx) * camera.scale;
  const py = (point.y - cy) * camera.scale;
  return {
    x: cx + camera.dx + px * Math.cos(theta) - py * Math.sin(theta),
    y: cy + camera.dy + px * Math.sin(theta) + py * Math.cos(theta),
  };
}

export function resolveSpeakerBubblePlacement(opts: {
  pose: SpeakerBubblePose;
  mouthAnchor?: RasterMouthAnchorInput | null;
  /** The raster character's directional view images, to pick that view's mouth. */
  directionalViews?: Partial<Record<string, string>> | null;
  isRaster: boolean;
  width: number;
  height: number;
  camera: SpeakerBubbleCamera;
  maxWidth: number;
}): SpeakerBubblePlacement | null {
  const { pose, width, height, camera } = opts;
  if (!Number.isFinite(pose.x) || !Number.isFinite(pose.y) || width <= 0 || height <= 0) return null;
  const poseScale = Number.isFinite(pose.scale) && (pose.scale as number) > 0 ? (pose.scale as number) : 1;
  const mirror = pose.flipX ? -1 : 1;
  const localMouth = opts.isRaster
    ? resolveRasterMouthAnchor(opts.mouthAnchor, rasterViewKeyFor(opts.directionalViews, pose.facingDirection))
    : { x: 0, y: VECTOR_MOUTH_Y };

  const mouth = toScreen(
    { x: pose.x + localMouth.x * poseScale * mirror, y: pose.y + localMouth.y * poseScale },
    width, height, camera,
  );
  const headTop = toScreen({ x: pose.x, y: pose.y - CHARACTER_HALF_HEIGHT * poseScale }, width, height, camera);

  // A speaker outside the frame gets the normal caption instead of a bubble pointing nowhere.
  if (mouth.x < 0 || mouth.x > width || mouth.y < 0 || mouth.y > height) return null;

  const margin = Math.round(width * 0.03);
  const maxWidth = Math.max(160, Math.min(opts.maxWidth, width - margin * 2));
  const halfWidth = maxWidth / 2;
  const left = Math.min(Math.max(mouth.x, margin + halfWidth), width - margin - halfWidth);
  const gap = Math.round(height * 0.02);
  const minBubbleRoom = Math.round(height * 0.2);
  const aboveY = Math.min(headTop.y, mouth.y) - gap;

  if (aboveY >= minBubbleRoom) {
    return { left, top: aboveY, mode: 'above', tailOffsetX: mouth.x - left, maxWidth, mouth };
  }
  return { left, top: margin, mode: 'top', tailOffsetX: mouth.x - left, maxWidth, mouth };
}
