/**
 * Walk/run/tiptoe/march cycles from a character's saved references, in the shape scene
 * instances use. Every gait and direction is copied (not only the front walk), so a
 * character running left plays its left-facing run cycle. Mirrors remotion/src/characters/walk-direction.ts.
 */
export interface InstanceWalkSequence {
  frames: string[];
  frameDurationMs: number;
  loop: boolean;
  validationStatus: string;
}

const LOCOMOTION_GAITS = ['walk', 'run', 'tiptoe', 'march'] as const;

export function walkSequencesFromReferences(
  references: { animationSequences?: Record<string, any> } | null | undefined,
): Partial<Record<(typeof LOCOMOTION_GAITS)[number], Record<string, InstanceWalkSequence>>> | undefined {
  const all = references?.animationSequences;
  if (!all || typeof all !== 'object') return undefined;
  const result: Partial<Record<(typeof LOCOMOTION_GAITS)[number], Record<string, InstanceWalkSequence>>> = {};
  for (const gait of LOCOMOTION_GAITS) {
    const raw = all[gait];
    if (!raw || typeof raw !== 'object') continue;
    const byDirection: Record<string, InstanceWalkSequence> = {};
    for (const [direction, sequence] of Object.entries(raw)) {
      if (!sequence || typeof sequence !== 'object') continue;
      const records = Array.isArray((sequence as any).frames) ? (sequence as any).frames : [];
      byDirection[direction] = {
        frames: records.map((frame: any) => (typeof frame === 'string' ? frame : frame?.url)).filter(Boolean),
        frameDurationMs: Number((sequence as any).frameDurationMs) || 125,
        loop: (sequence as any).loop !== false,
        validationStatus: (sequence as any).validationStatus || 'needs_review',
      };
    }
    if (Object.keys(byDirection).length) result[gait] = byDirection;
  }
  return Object.keys(result).length ? result : undefined;
}
