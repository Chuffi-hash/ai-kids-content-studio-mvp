import { normalizeCameraMovement } from './manifest';

/** Ease-in-out sine curve: starts and ends gently. */
function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

/** Cycle camera movements for nostalgia scenes that have no explicit movement. */
const NOSTALGIA_CYCLE = ['slow_zoom_in', 'pan_left', 'zoom_out', 'pan_right'] as const;

/**
 * Computes deterministic 2D camera transform for pan, tilt, zoom, and 2D roll rotation.
 * Shared by the video and the editor canvas, so both frame a scene the same way.
 * Pass motionScale > 1 (e.g. 2) for a more pronounced Ken Burns effect (nostalgia-montage).
 */
export function computeCameraTransform(opts: {
  movement?: string;
  rotation?: string;
  rotationDegrees?: number;
  cameraAngle?: string;
  shotType?: string;
  progress: number;
  width: number;
  height: number;
  motionScale?: number;
  sceneIndex?: number;
}) {
  const {
    movement = 'static',
    rotation = 'none',
    rotationDegrees = 10,
    cameraAngle = 'eye_level',
    shotType = 'wide_establishing',
    progress: rawProgress,
    width,
    height,
    motionScale = 1,
    sceneIndex = 0,
  } = opts;

  // For motionScale > 1 we ease the progress so motion starts/ends gently.
  const t = motionScale > 1 ? easeInOutSine(rawProgress) : rawProgress;

  // When motionScale > 1 and the scene has no explicit movement, cycle through movements.
  const effectiveMovement =
    motionScale > 1 && (!movement || normalizeCameraMovement(movement) === 'static')
      ? NOSTALGIA_CYCLE[sceneIndex % NOSTALGIA_CYCLE.length]
      : movement;

  const canonicalMove = normalizeCameraMovement(effectiveMovement);
  const rotStr = rotation.toLowerCase().trim();
  const angleStr = (cameraAngle || '').toLowerCase().trim();

  // With motionScale 2: zoom travels 0.30 instead of 0.15; pan travels 18% instead of 8%.
  const zoomRange = 0.15 * motionScale;
  const panRange = 0.08 * motionScale;

  let scale = 1.0;
  let dx = 0;
  let dy = 0;
  let rotationDeg = 0;

  // Zoom, pan, tilt, tracking, dolly
  if (canonicalMove === 'slow_zoom_in') {
    scale = 1.0 + zoomRange * t;
  } else if (canonicalMove === 'zoom_out') {
    scale = (1.0 + zoomRange) - zoomRange * t;
  } else if (canonicalMove === 'pan_left') {
    scale = 1.0 + zoomRange * 0.8;
    dx = (t - 0.5) * (width * panRange);
  } else if (canonicalMove === 'pan_right') {
    scale = 1.0 + zoomRange * 0.8;
    dx = (0.5 - t) * (width * panRange);
  } else if (canonicalMove === 'tilt_up') {
    scale = 1.0 + zoomRange * 0.8;
    dy = (t - 0.5) * (height * panRange);
  } else if (canonicalMove === 'tilt_down') {
    scale = 1.0 + zoomRange * 0.8;
    dy = (0.5 - t) * (height * panRange);
  } else if (canonicalMove === 'tracking') {
    scale = 1.10;
    dx = (t - 0.5) * (width * 0.10);
  } else if (canonicalMove === 'dolly' || canonicalMove === 'push_in') {
    scale = 1.0 + 0.20 * t;
  } else if (canonicalMove === 'pull_out') {
    scale = 1.20 - 0.20 * t;
  }

  // 2D Camera Angle Adjustments (framing viewpoint)
  if (angleStr.includes('low_angle') || angleStr === 'low') {
    // Low Angle: looking up, camera framed lower, slight upward perspective
    dy += Math.round(height * 0.04);
    scale *= 1.04;
  } else if (angleStr.includes('high_angle') || angleStr === 'high') {
    // High Angle: looking down, camera framed higher, looking onto subject
    dy -= Math.round(height * 0.04);
    scale *= 1.04;
  } else if (angleStr.includes('birds_eye') || angleStr.includes('overhead') || angleStr.includes('top_down')) {
    // Bird's Eye: overhead bird view, wider scale, elevated camera
    dy -= Math.round(height * 0.06);
    scale *= 0.94;
  } else if (angleStr.includes('worms_eye')) {
    // Worm's Eye: ground level looking way up
    dy += Math.round(height * 0.07);
    scale *= 1.08;
  } else if (angleStr.includes('dutch')) {
    // Dutch Angle / tilted horizon
    rotationDeg += 4.5;
  }

  // 2D Shot Type Framing Adjustments
  const cleanShotType = (shotType || '').toLowerCase().trim();
  if (cleanShotType.includes('closeup') || cleanShotType.includes('close_up')) {
    scale *= 1.18;
    dy += Math.round(height * 0.02);
  } else if (cleanShotType.includes('extreme_close')) {
    scale *= 1.30;
    dy += Math.round(height * 0.04);
  } else if (cleanShotType.includes('extreme_wide') || cleanShotType.includes('wide_establishing')) {
    scale *= 0.96;
  } else if (cleanShotType.includes('over_the_shoulder') || cleanShotType.includes('over_shoulder')) {
    scale *= 1.08;
    dx += Math.round(width * 0.03);
  }

  // 2D Roll Rotation
  const degAmount = Math.max(0, Math.min(45, rotationDegrees));
  const isClockwise = rotStr.includes('clockwise') && !rotStr.includes('anti') && !rotStr.includes('counter');
  const isAnticlockwise = rotStr.includes('anti') || rotStr.includes('counter');

  if (isClockwise) {
    rotationDeg += t * degAmount;
  } else if (isAnticlockwise) {
    rotationDeg -= t * degAmount;
  }

  // The background fills the frame; any scale below 1 uncovers its edges as a dark border.
  scale = Math.max(1, scale);

  return { scale, dx, dy, rotationDeg };
}
