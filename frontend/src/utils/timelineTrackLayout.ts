import type { SceneDialogue } from '../types/animation';

const NARRATOR_ALIASES = new Set([
  'narrator',
  'narration',
  'voiceover',
  'voice over',
  'vo',
  'v.o.',
  'सूत्रधार',
  'कथावाचक',
  'वॉइसओवर',
  'वॉयस ओवर',
  'वाचन',
]);

function normalizeSpeakerName(value: string | undefined): string {
  return (value || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s*\((?:v\.?\s*o\.?|voice\s*over|voiceover)\)\s*$/i, '')
    .trim();
}

/**
 * Narrator speech uses the Narration lane. Explicit speakerType is authoritative;
 * the name aliases are only a compatibility fallback for older saved scenes.
 */
export function isNarratorDialogue(
  dialogue: Pick<SceneDialogue, 'speakerType' | 'characterName'>,
): boolean {
  if (dialogue.speakerType === 'narrator') return true;
  if (dialogue.speakerType === 'character') return false;
  return NARRATOR_ALIASES.has(normalizeSpeakerName(dialogue.characterName));
}

export function partitionDialogueLines<T extends Pick<SceneDialogue, 'speakerType' | 'characterName'>>(
  dialogueLines: readonly T[],
): { characterLines: T[]; narratorLines: T[] } {
  const characterLines: T[] = [];
  const narratorLines: T[] = [];

  for (const line of dialogueLines) {
    (isNarratorDialogue(line) ? narratorLines : characterLines).push(line);
  }

  return { characterLines, narratorLines };
}

export interface ClampedSceneTimelineInterval {
  startMs: number;
  durationMs: number;
  isOverflow: boolean;
}

/**
 * Keeps legacy dialogue clips visually inside their owning scene boundary.
 * The full source duration is retained in the dialogue object and is flagged
 * as overflow until the backend expands the scene timeline.
 */
export function clampIntervalToScene(
  sceneStartMs: number,
  sceneEndMs: number,
  startOffsetMs: number,
  durationMs: number,
  minimumMarkerMs = 180,
): ClampedSceneTimelineInterval {
  const sceneDuration = Math.max(0, sceneEndMs - sceneStartMs);
  const rawStart = Number.isFinite(startOffsetMs) ? startOffsetMs : 0;
  const rawDuration = Number.isFinite(durationMs) ? Math.max(0, durationMs) : 0;
  if (sceneDuration <= 0) {
    return { startMs: sceneStartMs, durationMs: 0, isOverflow: rawStart < 0 || rawDuration > 0 };
  }
  const overflow = rawStart < 0 || rawStart + rawDuration > sceneDuration;
  const marker = Math.min(Math.max(1, minimumMarkerMs), sceneDuration);
  const start = Math.min(Math.max(0, rawStart), Math.max(0, sceneDuration - marker));
  const visibleDuration = Math.min(
    sceneDuration - start,
    Math.max(marker, Math.min(rawDuration, sceneDuration - start)),
  );
  return {
    startMs: sceneStartMs + start,
    durationMs: visibleDuration,
    isOverflow: overflow,
  };
}

/**
 * Keep dense timeline tracks compact by showing a limited number of lanes until
 * the user expands the track. Invalid or empty lane counts always resolve to one.
 */
export function getVisibleLaneCount(
  totalLanes: number,
  isExpanded: boolean,
  collapsedLaneLimit = 2,
): number {
  const safeTotal = Number.isFinite(totalLanes)
    ? Math.max(1, Math.floor(totalLanes))
    : 1;
  if (isExpanded) return safeTotal;

  const safeLimit = Number.isFinite(collapsedLaneLimit)
    ? Math.max(1, Math.floor(collapsedLaneLimit))
    : 2;
  return Math.min(safeTotal, safeLimit);
}
