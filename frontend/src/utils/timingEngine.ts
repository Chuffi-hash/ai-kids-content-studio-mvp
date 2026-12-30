import { EditorScene } from '../types/editor';

export const DEFAULT_WORDS_PER_MINUTE = 130;
// Must match the export pipeline: Remotion renders every scene for at least 2.0s
// (remotion-manifest.adapter.ts) and rejects scenes over 120s (video-export-timeline.ts).
export const MIN_SCENE_DURATION_MS = 2000;
export const MAX_EXPORT_SCENE_DURATION_MS = 120_000;
export const DEFAULT_SCENE_DURATION_MS = 5000;

/**
 * Calculates estimated speech duration in milliseconds from narration text.
 */
export function estimateSpeechDurationMs(
  narration?: string | null,
  wpm = DEFAULT_WORDS_PER_MINUTE
): number {
  if (!narration || narration.trim().length === 0) {
    return DEFAULT_SCENE_DURATION_MS;
  }

  const words = narration.trim().split(/\s+/).filter(Boolean).length;
  if (words === 0) return DEFAULT_SCENE_DURATION_MS;

  const msPerWord = (60 * 1000) / wpm;
  const speechMs = Math.round(words * msPerWord + 1000);

  return Math.max(MIN_SCENE_DURATION_MS, speechMs);
}

/**
 * Repairs legacy scene windows that end before their narration/dialogue clips.
 * Speech offsets are relative to each owning scene and are never rewritten.
 * The following scenes are shifted after the expanded scene, preserving order.
 */
export function extendScenesToFitSpeech(scenes: EditorScene[]): EditorScene[] {
  let cursor = 0;
  return scenes.map((scene, index) => {
    const currentDuration = Math.max(
      MIN_SCENE_DURATION_MS,
      Number.isFinite(scene.endMs - scene.startMs) ? scene.endMs - scene.startMs : 0,
      Number.isFinite(scene.estimatedDurationMs) ? Number(scene.estimatedDurationMs) : 0,
    );
    const animationData = scene.animationData as any;
    const speechSchedule = animationData?.speechSchedule;
    const scheduledItems = Array.isArray(speechSchedule?.items) ? speechSchedule.items : [];
    let requiredSpeechEndMs = 0;

    if (scheduledItems.length > 0) {
      requiredSpeechEndMs = scheduledItems.reduce((latest: number, item: any) => {
        const start = Number.isFinite(item?.startMs) ? Math.max(0, item.startMs) : 0;
        const explicitEnd = Number.isFinite(item?.endMs) ? item.endMs : undefined;
        const duration = Number.isFinite(item?.durationMs) ? Math.max(0, item.durationMs) : 0;
        return Math.max(latest, explicitEnd ?? (start + duration));
      }, 0) + 600;
    } else {
      const hasNarration = Boolean(scene.narration && scene.narration.trim());
      if (hasNarration) {
        const narrationDuration = Number.isFinite(scene.actualAudioDurationMs) && Number(scene.actualAudioDurationMs) > 0
          ? Number(scene.actualAudioDurationMs)
          : estimateSpeechDurationMs(scene.narration);
        // Matches export when the scene has no stored schedule: scene.narrationStartMs or INITIAL_PAUSE_MS.
        const narrationStart = Number.isFinite((scene as any).narrationStartMs)
          ? Math.max(0, (scene as any).narrationStartMs)
          : 250;
        requiredSpeechEndMs = Math.max(requiredSpeechEndMs, narrationStart + narrationDuration + 600);
      }

      const dialogueLines = Array.isArray(animationData?.dialogueLines) ? animationData.dialogueLines : [];
      const latestDialogueEnd = dialogueLines.reduce((latest: number, line: any) => {
        const start = Number.isFinite(line?.startMs) ? Math.max(0, line.startMs) : 0;
        const duration = Number.isFinite(line?.durationMs) ? Math.max(0, line.durationMs) : 0;
        return Math.max(latest, start + duration);
      }, 0);
      requiredSpeechEndMs = Math.max(requiredSpeechEndMs, latestDialogueEnd > 0 ? latestDialogueEnd + 1000 : 0);
    }

    const durationMs = Math.max(currentDuration, requiredSpeechEndMs);
    const startMs = cursor;
    const endMs = startMs + durationMs;
    cursor = endMs;

    return {
      ...scene,
      order: index + 1,
      number: index + 1,
      startMs,
      endMs,
      estimatedDurationMs: durationMs,
    };
  });
}

/**
 * Sets each scene's duration to match its speech length plus a calm tail.
 * Unlike extendScenesToFitSpeech (which only grows scenes), this also shrinks
 * scenes that are longer than their speech needs.
 */
export function fitScenesToSpeech(scenes: EditorScene[], tailMs = 700): EditorScene[] {
  let cursor = 0;
  return scenes.map((scene, index) => {
    const animationData = scene.animationData as any;
    const speechSchedule = animationData?.speechSchedule;
    const scheduledItems = Array.isArray(speechSchedule?.items) ? speechSchedule.items : [];
    let speechEndMs = 0;

    if (scheduledItems.length > 0) {
      speechEndMs = scheduledItems.reduce((latest: number, item: any) => {
        const start = Number.isFinite(item?.startMs) ? Math.max(0, item.startMs) : 0;
        const explicitEnd = Number.isFinite(item?.endMs) ? item.endMs : undefined;
        const duration = Number.isFinite(item?.durationMs) ? Math.max(0, item.durationMs) : 0;
        return Math.max(latest, explicitEnd ?? (start + duration));
      }, 0);
    } else {
      const hasNarration = Boolean(scene.narration && scene.narration.trim());
      if (hasNarration) {
        const narrationDuration = Number.isFinite(scene.actualAudioDurationMs) && Number(scene.actualAudioDurationMs) > 0
          ? Number(scene.actualAudioDurationMs)
          : estimateSpeechDurationMs(scene.narration);
        const narrationStart = Number.isFinite((scene as any).narrationStartMs)
          ? Math.max(0, (scene as any).narrationStartMs)
          : 250;
        speechEndMs = narrationStart + narrationDuration;
      }

      const dialogueLines = Array.isArray(animationData?.dialogueLines) ? animationData.dialogueLines : [];
      const latestDialogueEnd = dialogueLines.reduce((latest: number, line: any) => {
        const start = Number.isFinite(line?.startMs) ? Math.max(0, line.startMs) : 0;
        const duration = Number.isFinite(line?.durationMs) ? Math.max(0, line.durationMs) : 0;
        return Math.max(latest, start + duration);
      }, 0);
      speechEndMs = Math.max(speechEndMs, latestDialogueEnd);
    }

    const durationMs = Math.max(MIN_SCENE_DURATION_MS, Math.round(speechEndMs + tailMs));
    const startMs = cursor;
    const endMs = startMs + durationMs;
    cursor = endMs;

    return {
      ...scene,
      order: index + 1,
      number: index + 1,
      startMs,
      endMs,
      estimatedDurationMs: durationMs,
    };
  });
}

/**
 * Formats milliseconds as MM:SS.mmm
 */
export function formatTimeMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '00:00.000';
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const millis = Math.floor(ms % 1000);

  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  const mmm = String(millis).padStart(3, '0');

  return `${mm}:${ss}.${mmm}`;
}

/**
 * Formats milliseconds as a clean duration, e.g. "5.2s" or "1m 15s"
 */
export function formatDurationHuman(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  const seconds = ms / 1000;
  if (seconds < 60) {
    return `${seconds.toFixed(1)}s`;
  }
  const mins = Math.floor(seconds / 60);
  const remSecs = Math.round(seconds % 60);
  return `${mins}m ${remSecs}s`;
}

/**
 * Validates a scene's duration against its narration audio.
 */
export function validateSceneTiming(scene: {
  startMs: number;
  endMs: number;
  actualAudioDurationMs?: number | null;
  narration?: string | null;
}): { isValid: boolean; warning?: string; overflowMs?: number } {
  const durationMs = scene.endMs - scene.startMs;

  if (durationMs < MIN_SCENE_DURATION_MS) {
    return {
      isValid: false,
      warning: `Scene duration (${durationMs}ms) is less than minimum allowed (${MIN_SCENE_DURATION_MS}ms).`,
    };
  }

  if (durationMs > MAX_EXPORT_SCENE_DURATION_MS) {
    return {
      isValid: false,
      warning: `Scene is ${formatTimeMs(durationMs)} long; export allows at most ${formatTimeMs(MAX_EXPORT_SCENE_DURATION_MS)} per scene. Split it before exporting.`,
    };
  }

  if (scene.actualAudioDurationMs && scene.actualAudioDurationMs > durationMs) {
    const overflowMs = scene.actualAudioDurationMs - durationMs;
    return {
      isValid: false,
      warning: `Narration audio (${formatTimeMs(scene.actualAudioDurationMs)}) exceeds scene duration (${formatTimeMs(durationMs)}) by ${overflowMs}ms.`,
      overflowMs,
    };
  }

  return { isValid: true };
}

/**
 * Recalculates contiguous startMs and endMs for all scenes in order.
 */
export function recalculateContiguousTimeline(
  scenes: EditorScene[],
  startOffsetMs = 0
): EditorScene[] {
  let currentTime = startOffsetMs;
  return scenes.map((scene, index) => {
    const duration = Math.max(
      MIN_SCENE_DURATION_MS,
      scene.endMs > scene.startMs ? scene.endMs - scene.startMs : (scene.estimatedDurationMs || DEFAULT_SCENE_DURATION_MS)
    );
    const startMs = currentTime;
    const endMs = startMs + duration;
    currentTime = endMs;

    return {
      ...scene,
      order: index + 1,
      number: index + 1,
      startMs,
      endMs,
      estimatedDurationMs: duration,
    };
  });
}

/**
 * Roll edit (Ripple off): the following scene absorbs the change, so every later
 * scene keeps its position and the story length stays the same. The timeline
 * stays contiguous, which is what reload and export expect. The last scene has
 * no neighbour, so it simply grows or shrinks.
 */
export function calculateRollEdit(
  scenes: EditorScene[],
  targetSceneId: string,
  newDurationMs: number
): EditorScene[] {
  const targetIndex = scenes.findIndex((s) => s.sceneId === targetSceneId);
  if (targetIndex === -1) return scenes;
  const target = scenes[targetIndex];
  const next = scenes[targetIndex + 1];
  const maxDuration = next
    ? Math.max(MIN_SCENE_DURATION_MS, next.endMs - target.startMs - MIN_SCENE_DURATION_MS)
    : Number.POSITIVE_INFINITY;
  const duration = Math.min(maxDuration, Math.max(MIN_SCENE_DURATION_MS, Math.round(newDurationMs)));
  const newEnd = target.startMs + duration;

  return scenes.map((scene, index) => {
    if (index === targetIndex) {
      return { ...scene, endMs: newEnd, estimatedDurationMs: duration };
    }
    if (next && index === targetIndex + 1) {
      return { ...scene, startMs: newEnd, estimatedDurationMs: scene.endMs - newEnd };
    }
    return scene;
  });
}

/**
 * Ripple edit when changing a scene duration.
 */
export function calculateRippleEdit(
  scenes: EditorScene[],
  targetSceneId: string,
  newDurationMs: number
): EditorScene[] {
  const targetIndex = scenes.findIndex((s) => s.sceneId === targetSceneId);
  if (targetIndex === -1) return scenes;

  const validNewDuration = Math.max(MIN_SCENE_DURATION_MS, Math.round(newDurationMs));
  const targetScene = scenes[targetIndex];
  const oldDuration = targetScene.endMs - targetScene.startMs;
  const delta = validNewDuration - oldDuration;

  return scenes.map((scene, index) => {
    if (index < targetIndex) {
      return scene;
    }
    if (index === targetIndex) {
      return {
        ...scene,
        endMs: scene.startMs + validNewDuration,
        estimatedDurationMs: validNewDuration,
      };
    }
    return {
      ...scene,
      startMs: scene.startMs + delta,
      endMs: scene.endMs + delta,
    };
  });
}

