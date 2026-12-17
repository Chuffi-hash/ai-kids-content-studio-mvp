import type { AspectRatio, AssetOverlayMedia, EducationalOverlay, OverlayAttachment, VectorRigDefinition } from '../manifest';
import type { EvaluatedCharacterPose } from '../characters/animation-evaluator';
import { getCanvasDimensions } from '../characters/placement-engine';
import { rasterViewKeyFor, RasterMouthAnchorInput, resolveRasterMouthAnchor } from '../characters/raster-mouth';

/** Overlay positions are saved on the editor's 1280x720 stage; sizes are in the same units. */
const STAGE_WIDTH = 1280;
const STAGE_HEIGHT = 720;
const DEFAULT_LONGEST_SIDE = 300;
const RASTER_HALF_HEIGHT = 180;

export interface OverlayBox {
  /** Where the overlay's anchor point lands, in video pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** The point that x/y refers to and that rotation turns around, 0-1 inside the overlay. */
  anchor: { x: number; y: number };
}

export interface AttachedCharacter {
  pose: EvaluatedCharacterPose;
  /** The character's own size before walking towards or away from the camera. */
  restScale: number;
  isRaster: boolean;
  rig?: VectorRigDefinition;
  mouthAnchor?: RasterMouthAnchorInput | null;
  directionalViews?: Partial<Record<string, string>> | null;
}

export function resolveAssetOverlayBox(options: {
  overlay: EducationalOverlay & { asset: AssetOverlayMedia };
  format: AspectRatio;
  width: number;
  height: number;
  override?: { x?: number; y?: number; scale?: number };
  attachedTo?: AttachedCharacter | null;
}): OverlayBox {
  const { overlay, format, width, height, override, attachedTo } = options;
  const unit = Math.min(width, height) / STAGE_HEIGHT;
  const follow = attachedTo && attachedTo.restScale > 0 ? attachedTo.pose.scale / attachedTo.restScale : 1;
  const scale = (override?.scale ?? overlay.scale ?? 1) * unit * follow;
  const natural = naturalSize(overlay);
  const size = { width: natural.width * scale, height: natural.height * scale };

  if (attachedTo && overlay.attach) {
    const anchorName = overlay.attach.anchor;
    const point = characterAnchorPoint(attachedTo, anchorName);
    return {
      x: point.x + (overlay.attach.offsetX ?? 0) * unit * follow,
      y: point.y + (overlay.attach.offsetY ?? 0) * unit * follow,
      ...size,
      anchor: anchorName === 'above_head' ? { x: 0.5, y: 1 } : { x: 0.5, y: 0.5 },
    };
  }

  const canvas = getCanvasDimensions(format);
  return {
    x: override?.x !== undefined
      ? (override.x * width) / canvas.width
      : width / 2 + ((overlay.x ?? STAGE_WIDTH / 2) - STAGE_WIDTH / 2) * (width / STAGE_WIDTH),
    y: override?.y !== undefined
      ? (override.y * height) / canvas.height
      : ((overlay.y ?? STAGE_HEIGHT / 2) / STAGE_HEIGHT) * height,
    ...size,
    anchor: overlay.asset.anchorPoint ?? { x: 0.5, y: 0.5 },
  };
}

function naturalSize(overlay: EducationalOverlay & { asset: AssetOverlayMedia }): { width: number; height: number } {
  const ratio = overlay.asset.width > 0 && overlay.asset.height > 0 ? overlay.asset.width / overlay.asset.height : 1;
  if (overlay.width && overlay.height) return { width: overlay.width, height: overlay.height };
  if (overlay.width) return { width: overlay.width, height: overlay.width / ratio };
  if (overlay.height) return { width: overlay.height * ratio, height: overlay.height };
  return ratio >= 1
    ? { width: DEFAULT_LONGEST_SIDE, height: DEFAULT_LONGEST_SIDE / ratio }
    : { width: DEFAULT_LONGEST_SIDE * ratio, height: DEFAULT_LONGEST_SIDE };
}

function rotate(point: { x: number; y: number }, degrees: number, around = { x: 0, y: 0 }) {
  const angle = (degrees * Math.PI) / 180;
  const dx = point.x - around.x;
  const dy = point.y - around.y;
  return { x: around.x + dx * Math.cos(angle) - dy * Math.sin(angle), y: around.y + dx * Math.sin(angle) + dy * Math.cos(angle) };
}

/** A spot on the character as it is drawn at this moment, in video pixels. */
function characterAnchorPoint(character: AttachedCharacter, anchor: OverlayAttachment['anchor']): { x: number; y: number } {
  const { pose } = character;
  const mirror = pose.flipX ? -1 : 1;
  let local = { x: 0, y: 0 };

  if (character.isRaster) {
    const mouth = resolveRasterMouthAnchor(character.mouthAnchor, rasterViewKeyFor(character.directionalViews, pose.facingDirection));
    if (anchor === 'above_head') local = { x: mouth.x, y: -RASTER_HALF_HEIGHT };
    // The mouth is the one facial point known for a picture; the rest of the face sits between it and the hair.
    else if (anchor === 'eyes') local = { x: mouth.x, y: mouth.y - (mouth.y + RASTER_HALF_HEIGHT) * 0.35 };
    else if (anchor === 'face') local = { x: mouth.x, y: mouth.y - (mouth.y + RASTER_HALF_HEIGHT) * 0.2 };
    const turned = rotate({ x: local.x * mirror, y: local.y }, pose.rotation);
    return { x: pose.x + turned.x * pose.scale, y: pose.y + turned.y * pose.scale };
  }

  const head = character.rig?.parts.head;
  if (anchor !== 'around') {
    const shapes = (head?.shapes ?? []).filter((shape) => shape.cy !== undefined);
    const tops = shapes.map((shape) => shape.cy! - (shape.ry ?? shape.r ?? 0));
    const eyes = shapes.filter((shape) => shape.tag === 'eyes').map((shape) => shape.cy!);
    const eyeLine = eyes.length > 0 ? eyes.reduce((sum, y) => sum + y, 0) / eyes.length : -58;
    local.y = anchor === 'above_head' ? (tops.length > 0 ? Math.min(...tops) : -90) : anchor === 'eyes' ? eyeLine : eyeLine + 12;
    local = rotate(local, pose.headAngle, head?.pivot);
  }
  const bobbed = rotate({ x: local.x, y: local.y + pose.torsoBobY }, pose.rotation);
  return { x: pose.x + bobbed.x * pose.scale * mirror, y: pose.y + bobbed.y * pose.scale };
}

export interface OverlayTiming {
  /** First frame, counted from the start of the scene's content. */
  from: number;
  durationInFrames: number;
  /** Length of one play of the clip; null for pictures, which have no length. */
  playFrames: number | null;
  /** Frames of the clip skipped at its start. */
  skipFrames: number;
}

/** Exact frames for an overlay, or null when it never shows in this scene. */
export function resolveAssetOverlayTiming(
  overlay: EducationalOverlay & { asset: AssetOverlayMedia },
  sceneDurationMs: number,
  fps: number,
): OverlayTiming | null {
  const toFrames = (ms: number) => Math.round((ms * fps) / 1000);
  const startMs = Math.max(0, overlay.startMs ?? 0);
  const endMs = Math.min(sceneDurationMs, overlay.durationMs ? startMs + overlay.durationMs : sceneDurationMs);
  const from = toFrames(startMs);
  let durationInFrames = toFrames(endMs) - from;
  if (durationInFrames < 1) return null;

  let playFrames: number | null = null;
  let skipFrames = 0;
  if (overlay.asset.kind !== 'image' && overlay.asset.durationMs) {
    const speed = overlaySpeed(overlay);
    const total = Math.max(1, toFrames(overlay.asset.durationMs / speed));
    skipFrames = Math.min(total - 1, toFrames(Math.max(0, overlay.trimStartMs ?? 0) / speed));
    playFrames = total - skipFrames;
    if (!overlay.loop && overlay.endBehavior === 'hide') durationInFrames = Math.min(durationInFrames, playFrames);
  }
  return { from, durationInFrames, playFrames, skipFrames };
}

export function overlaySpeed(overlay: Pick<EducationalOverlay, 'speed'>): number {
  return Math.min(4, Math.max(0.25, overlay.speed || 1));
}
