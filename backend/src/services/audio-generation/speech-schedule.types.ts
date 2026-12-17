/**
 * Authoritative Speech Schedule Types & Constants
 *
 * Enforces unified speech timing across the Simple Editor, Timeline, and Remotion.
 * Default standard values:
 * - INITIAL_PAUSE_MS = 250 (brief pause before speech starts)
 * - SPEECH_GAP_MS = 500 (gap between character turns)
 * - NARRATOR_TO_DIALOGUE_GAP_MS = 600 (gap from narration to first character line)
 */

export const INITIAL_PAUSE_MS = 250;
export const SPEECH_GAP_MS = 500;
export const NARRATOR_TO_DIALOGUE_GAP_MS = 600;

export interface ScheduledSpeechItem {
  id: string; // 'narration' or dialogue.id
  type: 'narration' | 'dialogue';
  speakerId: string; // 'narrator' or characterId
  speakerName: string;
  characterInstanceId?: string;
  startMs: number;
  durationMs: number;
  endMs: number;
  allowSimultaneous?: boolean;
  audioUrl?: string;
  isEstimate?: boolean;
}

export interface SpeechScheduleOverlap {
  item1Id: string;
  item1Speaker: string;
  item2Id: string;
  item2Speaker: string;
  overlapStartMs: number;
  overlapEndMs: number;
  overlapDurationMs: number;
  isIntentional: boolean;
}

export interface SceneSpeechSchedule {
  version: 1;
  initialPauseMs: number;
  speechGapMs: number;
  narrationStartMs: number;
  narrationDurationMs: number;
  items: ScheduledSpeechItem[];
  totalSpeechDurationMs: number;
  hasUnintendedOverlap: boolean;
  overlaps: SpeechScheduleOverlap[];
}


export interface SpeechTimelineScene {
  sceneId: string;
  order?: number;
  number?: number;
  startMs: number;
  endMs: number;
  estimatedDurationMs?: number;
}

/**
 * Extends the owning scene to contain its complete speech schedule and moves every
 * following scene by the same delta. It never shortens a scene or edits dialogue offsets.
 */
export function extendSceneWindowsForSpeech<T extends SpeechTimelineScene>(
  scenes: readonly T[],
  targetSceneId: string,
  requiredEndOffsetMs: number,
  tailPadMs = 350,
): T[] {
  const ordered = [...scenes].sort((a, b) =>
    (a.order ?? a.number ?? 0) - (b.order ?? b.number ?? 0) || a.startMs - b.startMs,
  );
  const targetIndex = ordered.findIndex((scene) => scene.sceneId === targetSceneId);
  if (targetIndex < 0) return ordered;

  const target = ordered[targetIndex];
  const actualDuration = Number.isFinite(target.endMs - target.startMs)
    ? target.endMs - target.startMs
    : 0;
  const currentDuration = Math.max(1500, actualDuration, target.estimatedDurationMs || 0);
  const safeRequiredEnd = Number.isFinite(requiredEndOffsetMs) ? Math.max(0, requiredEndOffsetMs) : 0;
  const desiredDuration = Math.max(currentDuration, Math.ceil(safeRequiredEnd + Math.max(0, tailPadMs)));
  const delta = desiredDuration - currentDuration;
  if (delta <= 0) return ordered;

  return ordered.map((scene, index) => {
    if (index < targetIndex) return scene;
    if (index === targetIndex) {
      return {
        ...scene,
        endMs: scene.startMs + desiredDuration,
        estimatedDurationMs: desiredDuration,
      };
    }
    return {
      ...scene,
      startMs: scene.startMs + delta,
      endMs: scene.endMs + delta,
    };
  });
}

export interface CalculateScheduleInput {
  narration?: {
    text?: string;
    audioUrl?: string;
    durationMs?: number;
    startMs?: number;
    isEstimate?: boolean;
  } | null;
  dialogues: Array<{
    id?: string;
    characterId?: string;
    characterInstanceId?: string;
    characterName?: string;
    text?: string;
    audioUrl?: string;
    durationMs?: number;
    startMs?: number;
    allowSimultaneous?: boolean;
    isEstimate?: boolean;
  }>;
  initialPauseMs?: number;
  speechGapMs?: number;
  /** Gap between the end of narration and the first character dialogue line. Defaults to NARRATOR_TO_DIALOGUE_GAP_MS. */
  narratorToDialogueGapMs?: number;
}

/**
 * Returns the minimum scene duration required to contain the full scheduled speech
 * plus a small tail buffer. This is intentionally independent of DB persistence so
 * both initial TTS generation and later voice regeneration use the same rule.
 */
export function calculateRequiredSceneDurationMs(
  currentSceneDurationMs: number,
  schedule: Pick<SceneSpeechSchedule, 'totalSpeechDurationMs'>,
  tailBufferMs = 500,
): { durationMs: number; extensionMs: number } {
  const currentDuration = Number.isFinite(currentSceneDurationMs)
    ? Math.max(0, Math.round(currentSceneDurationMs))
    : 0;
  const speechDuration = Number.isFinite(schedule.totalSpeechDurationMs)
    ? Math.max(0, Math.round(schedule.totalSpeechDurationMs))
    : 0;
  const tailBuffer = Number.isFinite(tailBufferMs)
    ? Math.max(0, Math.round(tailBufferMs))
    : 500;
  const durationMs = Math.max(currentDuration, speechDuration + tailBuffer);

  return {
    durationMs,
    extensionMs: durationMs - currentDuration,
  };
}

export interface SpeechTimelineSceneBounds {
  sceneId: string;
  order: number;
  startMs: number;
  endMs: number;
}

export interface SpeechTimelineSceneUpdate {
  sceneId: string;
  order: number;
  startMs: number;
  endMs: number;
  estimatedDurationMs?: number;
}

/**
 * Build a minimal set of scene-bound updates after speech forces one scene to grow.
 * The target expands in place; every following scene shifts by the same delta.
 */
export function buildSpeechTimelineUpdates(
  scenes: readonly SpeechTimelineSceneBounds[],
  targetSceneId: string,
  requiredSceneDurationMs: number,
  /** Also shorten the scene (and pull later scenes earlier) when speech needs less time. */
  allowShrink = false,
): { extensionMs: number; updates: SpeechTimelineSceneUpdate[] } {
  const targetIndex = scenes.findIndex((scene) => scene.sceneId === targetSceneId);
  if (targetIndex < 0) {
    throw new Error(`Scene not found in speech timeline: ${targetSceneId}`);
  }

  const target = scenes[targetIndex];
  const currentDurationMs = Math.max(0, target.endMs - target.startMs);
  const requestedDurationMs = Number.isFinite(requiredSceneDurationMs)
    ? Math.max(0, Math.round(requiredSceneDurationMs))
    : currentDurationMs;
  const durationMs = allowShrink ? requestedDurationMs : Math.max(currentDurationMs, requestedDurationMs);
  const extensionMs = durationMs - currentDurationMs;

  const updates = scenes.slice(targetIndex).map((scene, index) => {
    if (index === 0) {
      return {
        sceneId: scene.sceneId,
        order: scene.order,
        startMs: scene.startMs,
        endMs: scene.startMs + durationMs,
        estimatedDurationMs: durationMs,
      };
    }

    return {
      sceneId: scene.sceneId,
      order: scene.order,
      startMs: scene.startMs + extensionMs,
      endMs: scene.endMs + extensionMs,
    };
  });

  return { extensionMs, updates };
}

/**
 * Pure calculation function for the authoritative speech schedule.
 * Used identically by backend orchestration, editor audio manager, and Remotion adapter.
 */
export function calculateAuthoritativeSpeechSchedule(
  input: CalculateScheduleInput
): SceneSpeechSchedule {
  const initialPause = typeof input.initialPauseMs === 'number' ? input.initialPauseMs : INITIAL_PAUSE_MS;
  const gap = typeof input.speechGapMs === 'number' ? input.speechGapMs : SPEECH_GAP_MS;
  const narratorGap = typeof input.narratorToDialogueGapMs === 'number' ? input.narratorToDialogueGapMs : NARRATOR_TO_DIALOGUE_GAP_MS;

  const items: ScheduledSpeechItem[] = [];

  let narrStartMs = initialPause;
  let narrDurationMs = 0;
  let narrEndMs = 0;

  const narrText = input.narration?.text;
  if (narrText !== undefined && narrText !== null && typeof narrText !== 'string') {
    throw new TypeError(
      `CalculateScheduleInput.narration.text must be a string if provided, received ${typeof narrText}`
    );
  }

  if (input.narration && (input.narration.audioUrl || (narrText && narrText.trim().length > 0))) {
    narrStartMs = typeof input.narration.startMs === 'number' ? input.narration.startMs : initialPause;
    narrDurationMs = Math.max(0, input.narration.durationMs || 0);
    narrEndMs = narrStartMs + narrDurationMs;

    items.push({
      id: 'narration',
      type: 'narration',
      speakerId: 'narrator',
      speakerName: 'Narrator',
      startMs: narrStartMs,
      durationMs: narrDurationMs,
      endMs: narrEndMs,
      allowSimultaneous: false,
      audioUrl: input.narration.audioUrl,
      isEstimate: Boolean(input.narration.isEstimate),
    });
  }

  // Cursor for sequential dialogue turns — use a longer gap after narration for natural breathing room
  let currentCursorMs = narrEndMs > 0 ? narrEndMs + narratorGap : initialPause;
  let previousEndMs = narrEndMs;

  for (let i = 0; i < input.dialogues.length; i++) {
    const dlg = input.dialogues[i];
    const dlgId = dlg.id || `dlg-${i + 1}`;
    const duration = Math.max(0, dlg.durationMs || 0);

    let startMs: number;
    if (dlg.allowSimultaneous) {
      // Respect explicit simultaneous speech requested start time
      startMs = typeof dlg.startMs === 'number' ? Math.max(0, dlg.startMs) : currentCursorMs;
    } else {
      // Normal sequential dialogue:
      // If user specified a manual start time that does not collide with previous speech, respect it.
      // Otherwise, position sequentially at currentCursorMs.
      if (typeof dlg.startMs === 'number' && dlg.startMs >= previousEndMs) {
        startMs = dlg.startMs;
      } else {
        startMs = currentCursorMs;
      }
      currentCursorMs = Math.max(currentCursorMs, startMs + duration + gap);
    }

    const endMs = startMs + duration;
    previousEndMs = Math.max(previousEndMs, endMs);

    items.push({
      id: dlgId,
      type: 'dialogue',
      speakerId: dlg.characterId || 'unknown',
      speakerName: dlg.characterName || 'Character',
      characterInstanceId: dlg.characterInstanceId,
      startMs,
      durationMs: duration,
      endMs,
      allowSimultaneous: Boolean(dlg.allowSimultaneous),
      audioUrl: dlg.audioUrl,
      isEstimate: Boolean(dlg.isEstimate),
    });
  }

  // Detect and catalog any overlaps
  const overlaps: SpeechScheduleOverlap[] = [];
  for (let a = 0; a < items.length; a++) {
    for (let b = a + 1; b < items.length; b++) {
      const item1 = items[a];
      const item2 = items[b];

      const overlapStart = Math.max(item1.startMs, item2.startMs);
      const overlapEnd = Math.min(item1.endMs, item2.endMs);

      if (overlapEnd > overlapStart) {
        const isIntentional = Boolean(item1.allowSimultaneous || item2.allowSimultaneous);
        overlaps.push({
          item1Id: item1.id,
          item1Speaker: item1.speakerName,
          item2Id: item2.id,
          item2Speaker: item2.speakerName,
          overlapStartMs: overlapStart,
          overlapEndMs: overlapEnd,
          overlapDurationMs: overlapEnd - overlapStart,
          isIntentional,
        });
      }
    }
  }

  const hasUnintendedOverlap = overlaps.some((o) => !o.isIntentional);
  const totalSpeechDurationMs = items.reduce((max, item) => Math.max(max, item.endMs), 0);

  return {
    version: 1,
    initialPauseMs: initialPause,
    speechGapMs: gap,
    narrationStartMs: narrStartMs,
    narrationDurationMs: narrDurationMs,
    items,
    totalSpeechDurationMs,
    hasUnintendedOverlap,
    overlaps,
  };
}
