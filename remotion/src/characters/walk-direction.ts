/**
 * Direction-aware walking for image-based (raster) characters.
 *
 * A raster character is a set of drawings, so walking in a direction needs drawings made
 * from that direction: a walk cycle per travel direction (generated in Google Flow) and
 * the directional views. Mirroring one side view to fake the other side is avoided: a
 * view drawn for the side the character faces is never flipped.
 *
 * Screen convention: x grows to the right, y grows downwards. Moving down the screen is
 * walking towards the camera (front), moving up is walking away (back).
 */
export type WalkFacing =
  | 'front'
  | 'front-left'
  | 'front-right'
  | 'left'
  | 'right'
  | 'back-left'
  | 'back-right'
  | 'back';

/** Compass order, clockwise as seen from above, starting at the camera. */
export const WALK_FACING_RING: WalkFacing[] = [
  'front',
  'front-right',
  'right',
  'back-right',
  'back',
  'back-left',
  'left',
  'front-left',
];

export interface WalkSequenceLike {
  frames?: unknown[];
  frameDurationMs?: number;
  loop?: boolean;
  validationStatus?: string;
}

/** tan(22.5°): the boundary between a straight and a diagonal direction. */
const DIAGONAL_RATIO = Math.tan(Math.PI / 8);

/**
 * The direction a character faces while travelling by (dx, dy) on screen, or null when it
 * hardly moves. A walk with a small vertical drift stays a side walk.
 */
export function walkFacingForTravel(dx: number, dy: number): WalkFacing | null {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax < 1 && ay < 1) return null;
  const towardCamera = dy > 0;
  const side = dx < 0 ? 'left' : 'right';
  if (ay <= ax * DIAGONAL_RATIO) return side;
  if (ax <= ay * DIAGONAL_RATIO) return towardCamera ? 'front' : 'back';
  return `${towardCamera ? 'front' : 'back'}-${side}` as WalkFacing;
}

export function isUsableWalkSequence(sequence?: WalkSequenceLike | null): boolean {
  return Boolean(
    sequence &&
    sequence.validationStatus === 'validated' &&
    Array.isArray(sequence.frames) &&
    sequence.frames.filter(Boolean).length >= 4,
  );
}

/**
 * The approved walk cycle to play for `facing`: the cycle drawn for that direction, else
 * one drawn 45° away (front-left for left, before back-left). A cycle from a further
 * direction would show the legs from the wrong side, so none is returned and the
 * renderer moves the directional view instead.
 */
export function pickWalkSequence<T extends WalkSequenceLike>(
  sequences: Partial<Record<string, T>> | null | undefined,
  facing?: string | null,
): { direction: WalkFacing; sequence: T; mirrored?: boolean } | null {
  if (!sequences) return null;
  const wanted = (WALK_FACING_RING as string[]).includes(facing || '') ? (facing as WalkFacing) : 'front';
  const index = WALK_FACING_RING.indexOf(wanted);
  const n = WALK_FACING_RING.length;
  const neighbours = [WALK_FACING_RING[(index + n - 1) % n], WALK_FACING_RING[(index + 1) % n]]
    // Prefer the neighbour turned towards the camera: more of the face stays visible.
    .sort((a, b) => Number(b.startsWith('front')) - Number(a.startsWith('front')));
  for (const direction of [wanted, ...neighbours]) {
    const sequence = sequences[direction];
    if (sequence && isUsableWalkSequence(sequence)) return { direction, sequence };
  }
  const opposite = mirrorFacing(wanted);
  if (opposite) {
    const mirroredIdx = WALK_FACING_RING.indexOf(opposite);
    const mirroredNeighbours = [WALK_FACING_RING[(mirroredIdx + n - 1) % n], WALK_FACING_RING[(mirroredIdx + 1) % n]]
      .sort((a, b) => Number(b.startsWith('front')) - Number(a.startsWith('front')));
    for (const direction of [opposite, ...mirroredNeighbours]) {
      const sequence = sequences[direction];
      if (sequence && isUsableWalkSequence(sequence)) return { direction, sequence, mirrored: true };
    }
  }
  return null;
}

/** Gaits with their own generated cycles (stored under animationSequences[gait]). */
export const LOCOMOTION_GAITS = ['walk', 'run', 'tiptoe', 'march'] as const;
export type LocomotionGait = (typeof LOCOMOTION_GAITS)[number];

/**
 * The cycle for a walk clip: the clip's gait drawn for the travel direction (or 45° away),
 * else the walk cycle for that direction. A run without run frames still steps, with walk frames.
 */
export function pickLocomotionSequence<T extends WalkSequenceLike>(
  sequences: Partial<Record<string, Partial<Record<string, T>>>> | null | undefined,
  gait: string | null | undefined,
  facing?: string | null,
): { gait: string; direction: WalkFacing; sequence: T; mirrored?: boolean } | null {
  if (!sequences) return null;
  const order = gait && gait !== 'walk' ? [gait, 'walk'] : ['walk'];
  for (const key of order) {
    const pick = pickWalkSequence(sequences[key], facing);
    if (pick) return { gait: key, ...pick };
  }
  return null;
}

/** True when any gait has an approved cycle in any direction: the character can walk. */
export function hasAnyUsableLocomotionCycle(
  sequences: Partial<Record<string, Partial<Record<string, WalkSequenceLike>>>> | null | undefined,
): boolean {
  return Boolean(sequences && LOCOMOTION_GAITS.some((gait) => hasAnyUsableWalkSequence(sequences[gait])));
}

/** True when the character has at least one approved walk cycle (any direction). */
export function hasAnyUsableWalkSequence(sequences: Partial<Record<string, WalkSequenceLike>> | null | undefined): boolean {
  return Boolean(sequences && Object.values(sequences).some((sequence) => isUsableWalkSequence(sequence)));
}

/** The opposite side for mirroring: left↔right, front-left↔front-right, etc. */
export function mirrorFacing(facing: WalkFacing): WalkFacing | null {
  const map: Partial<Record<WalkFacing, WalkFacing>> = {
    left: 'right',
    right: 'left',
    'front-left': 'front-right',
    'front-right': 'front-left',
    'back-left': 'back-right',
    'back-right': 'back-left',
  };
  return map[facing] || null;
}

/** A view drawn for one side (left, right or a diagonal) already faces the right way: never mirror it. */
export function isSidedView(view?: string | null): boolean {
  return Boolean(view && (view.includes('left') || view.includes('right')));
}

/**
 * Walk/run/tiptoe/march cycles from a character's saved references, in the shape scene
 * instances use: every gait and every direction, not only the front walk.
 */
export function walkSequencesFromReferences(
  references: { animationSequences?: Record<string, Record<string, any> | undefined> } | null | undefined,
): Partial<Record<LocomotionGait, Record<string, { frames: string[]; frameDurationMs: number; loop: boolean; validationStatus: string }>>> | undefined {
  const all = references?.animationSequences;
  if (!all || typeof all !== 'object') return undefined;
  const result: Partial<Record<LocomotionGait, Record<string, { frames: string[]; frameDurationMs: number; loop: boolean; validationStatus: string }>>> = {};
  for (const gait of LOCOMOTION_GAITS) {
    const raw = all[gait];
    if (!raw || typeof raw !== 'object') continue;
    const byDirection: Record<string, { frames: string[]; frameDurationMs: number; loop: boolean; validationStatus: string }> = {};
    for (const [direction, sequence] of Object.entries(raw)) {
      if (!sequence || typeof sequence !== 'object') continue;
      const records = Array.isArray(sequence.frames) ? sequence.frames : [];
      byDirection[direction] = {
        frames: records.map((frame: any) => (typeof frame === 'string' ? frame : frame?.url)).filter(Boolean),
        frameDurationMs: Number(sequence.frameDurationMs) || 125,
        loop: sequence.loop !== false,
        validationStatus: sequence.validationStatus || 'needs_review',
      };
    }
    if (Object.keys(byDirection).length) result[gait] = byDirection;
  }
  return Object.keys(result).length ? result : undefined;
}
