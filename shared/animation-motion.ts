/**
 * Shared deterministic motion math used by the editor preview and Remotion renderer.
 * Keep this module free of React and runtime-specific dependencies so both render paths
 * evaluate the same gait and directional turn at any timestamp.
 */

export type MotionFacingDirection =
  | 'front'
  | 'front-left'
  | 'front-right'
  | 'left'
  | 'right'
  | 'back-left'
  | 'back-right'
  | 'back';

export type MotionTurnDirection = 'shortest' | 'clockwise' | 'counterclockwise';

const FACING_RING: readonly MotionFacingDirection[] = [
  'front',
  'front-right',
  'right',
  'back-right',
  'back',
  'back-left',
  'left',
  'front-left',
];

/** Safe easing shared by editor and export. */
export function evaluateMotionEasing(rawEasing: string | undefined, rawProgress: number): number {
  const progress = Number.isFinite(rawProgress)
    ? Math.max(0, Math.min(1, rawProgress))
    : 0;
  const easing = (rawEasing || 'linear').toLowerCase().trim().replace(/[-_]+/g, '');

  if (easing === 'easein') return progress * progress;
  if (easing === 'easeout') return 1 - (1 - progress) * (1 - progress);
  if (easing === 'easeinout') {
    return progress < 0.5
      ? 2 * progress * progress
      : 1 - Math.pow(-2 * progress + 2, 2) / 2;
  }
  if (easing === 'smoothstep') return progress * progress * (3 - 2 * progress);
  return progress;
}

/**
 * Converts a movement vector into the nearest one of the eight authored orientations.
 * Screen coordinates are used: positive Y points down, so downward travel faces front.
 */
export function resolveFacingDirectionFromVector(
  deltaX: number,
  deltaY: number,
): MotionFacingDirection | undefined {
  if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return undefined;
  if (Math.hypot(deltaX, deltaY) < 0.001) return undefined;

  const degrees = ((Math.atan2(deltaY, deltaX) * 180 / Math.PI) + 360) % 360;
  const directions: readonly MotionFacingDirection[] = [
    'right',
    'front-right',
    'front',
    'front-left',
    'left',
    'back-left',
    'back',
    'back-right',
  ];
  const index = Math.round(degrees / 45) % directions.length;
  return directions[index];
}

/**
 * Resolves a turn through the eight available directional poses.
 * Direction changes occur at evenly spaced pose boundaries; a smooth timing curve
 * prevents the turn from accelerating abruptly at its beginning or end.
 */
export function evaluateTurnFacingDirection(
  fromDirection: MotionFacingDirection,
  toDirection: MotionFacingDirection,
  rawProgress: number,
  turnDirection: MotionTurnDirection = 'shortest',
): MotionFacingDirection {
  const fromIndex = FACING_RING.indexOf(fromDirection);
  const toIndex = FACING_RING.indexOf(toDirection);
  if (fromIndex < 0 || toIndex < 0) return toDirection || fromDirection;

  const progress = Math.max(0, Math.min(1, Number.isFinite(rawProgress) ? rawProgress : 0));
  if (progress <= 0) return fromDirection;
  if (progress >= 1) return toDirection;

  const clockwiseSteps = (toIndex - fromIndex + FACING_RING.length) % FACING_RING.length;
  const counterClockwiseSteps = clockwiseSteps - FACING_RING.length;
  let delta = clockwiseSteps;

  if (turnDirection === 'counterclockwise') {
    delta = counterClockwiseSteps;
  } else if (turnDirection === 'shortest') {
    // On a 180-degree tie, choose clockwise for deterministic repeatability.
    delta = clockwiseSteps <= Math.abs(counterClockwiseSteps)
      ? clockwiseSteps
      : counterClockwiseSteps;
  }

  if (delta === 0) return toDirection;
  const eased = progress * progress * (3 - 2 * progress);
  const completedSteps = Math.round(eased * Math.abs(delta));
  const directionIndex = (fromIndex + Math.sign(delta) * completedSteps + FACING_RING.length) % FACING_RING.length;
  return FACING_RING[directionIndex];
}

export interface WalkCyclePhaseOptions {
  elapsedMs: number;
  speedMultiplier?: number;
  motionPath?: {
    startX: number;
    startY: number;
    endX: number;
    endY: number;
  };
  easedProgress?: number;
  characterHeight?: number;
  scale?: number;
}

/**
 * In-place gait is time-driven. Path walking is distance-driven so foot cadence follows
 * actual travel distance rather than an unrelated fixed timer (the main cause of sliding).
 * One full cycle is calibrated to roughly 0.62 character heights of travel.
 */
export function evaluateWalkCyclePhase(options: WalkCyclePhaseOptions): number {
  const elapsedMs = Number.isFinite(options.elapsedMs) ? Math.max(0, options.elapsedMs) : 0;
  const speed = Number.isFinite(options.speedMultiplier)
    ? Math.max(0.1, Math.min(4, options.speedMultiplier as number))
    : 1;

  if (options.motionPath) {
    const { startX, startY, endX, endY } = options.motionPath;
    const distance = Math.hypot(endX - startX, endY - startY);
    if (distance > 0.001) {
      const progress = Number.isFinite(options.easedProgress)
        ? Math.max(0, Math.min(1, options.easedProgress as number))
        : 0;
      const scale = Number.isFinite(options.scale) && (options.scale as number) > 0
        ? Math.max(0.1, Math.min(10, options.scale as number))
        : 1;
      const height = Number.isFinite(options.characterHeight) && (options.characterHeight as number) > 0
        ? options.characterHeight as number
        : 360;
      const strideLength = Math.max(32, height * scale * 0.62);
      return (distance * progress / strideLength) * Math.PI * 2;
    }
  }

  return (elapsedMs / 1000) * Math.PI * 2 * 1.6 * speed;
}
