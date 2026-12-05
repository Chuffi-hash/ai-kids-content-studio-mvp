/**
 * Walk cycles from a character's saved references, in the shape scene instances use.
 * Every travel direction is copied (not only the front one), so a character walking left
 * plays its left-facing cycle. Mirrors remotion/src/characters/walk-direction.ts.
 */
export interface InstanceWalkSequence {
  frames: string[];
  frameDurationMs: number;
  loop: boolean;
  validationStatus: string;
}

export function walkSequencesFromReferences(
  references: { animationSequences?: { walk?: Record<string, any> } } | null | undefined,
): { walk: Record<string, InstanceWalkSequence> } | undefined {
  const raw = references?.animationSequences?.walk;
  if (!raw || typeof raw !== 'object') return undefined;
  const walk: Record<string, InstanceWalkSequence> = {};
  for (const [direction, sequence] of Object.entries(raw)) {
    if (!sequence || typeof sequence !== 'object') continue;
    const records = Array.isArray((sequence as any).frames) ? (sequence as any).frames : [];
    walk[direction] = {
      frames: records.map((frame: any) => (typeof frame === 'string' ? frame : frame?.url)).filter(Boolean),
      frameDurationMs: Number((sequence as any).frameDurationMs) || 125,
      loop: (sequence as any).loop !== false,
      validationStatus: (sequence as any).validationStatus || 'needs_review',
    };
  }
  return Object.keys(walk).length ? { walk } : undefined;
}
