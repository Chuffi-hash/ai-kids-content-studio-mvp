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

function frameUrl(frame: any): string | undefined {
  return typeof frame === 'string' ? frame : frame?.url;
}

/** Every slot up to frameCount has a picture, and there are at least four. */
export function isCompleteWalkSequence(sequence: any): boolean {
  const records: any[] = Array.isArray(sequence?.frames) ? sequence.frames : [];
  const frameCount = Number(sequence?.frameCount) || records.length;
  if (frameCount < 4 || records.length < frameCount) return false;
  return records.slice(0, frameCount).every((frame) => Boolean(frameUrl(frame)));
}

/**
 * A complete cycle counts as approved once the character's master image is approved,
 * even if it was saved before the master approval. Rejected/failed cycles never are.
 */
export function effectiveWalkStatus(sequence: any, masterValidated: boolean): string {
  const stored = sequence?.validationStatus || 'needs_review';
  if (stored === 'validated' || stored === 'rejected' || stored === 'failed') return stored;
  return masterValidated && isCompleteWalkSequence(sequence) ? 'validated' : stored;
}

export function walkSequencesFromReferences(
  references: { animationSequences?: Record<string, any>; masterValidationStatus?: string } | null | undefined,
): Partial<Record<(typeof LOCOMOTION_GAITS)[number], Record<string, InstanceWalkSequence>>> | undefined {
  const all = references?.animationSequences;
  if (!all || typeof all !== 'object') return undefined;
  const masterValidated = references?.masterValidationStatus === 'validated';
  const result: Partial<Record<(typeof LOCOMOTION_GAITS)[number], Record<string, InstanceWalkSequence>>> = {};
  for (const gait of LOCOMOTION_GAITS) {
    const raw = all[gait];
    if (!raw || typeof raw !== 'object') continue;
    const byDirection: Record<string, InstanceWalkSequence> = {};
    for (const [direction, sequence] of Object.entries(raw)) {
      if (!sequence || typeof sequence !== 'object') continue;
      const records = Array.isArray((sequence as any).frames) ? (sequence as any).frames : [];
      byDirection[direction] = {
        frames: records.map(frameUrl).filter(Boolean),
        frameDurationMs: Number((sequence as any).frameDurationMs) || 125,
        loop: (sequence as any).loop !== false,
        validationStatus: effectiveWalkStatus(sequence, masterValidated),
      };
    }
    if (Object.keys(byDirection).length) result[gait] = byDirection;
  }
  return Object.keys(result).length ? result : undefined;
}
