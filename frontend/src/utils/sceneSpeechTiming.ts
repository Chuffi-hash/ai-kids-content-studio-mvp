import type { EditorScene } from '../types/editor';
import {
  calculateAuthoritativeSpeechSchedule,
  INITIAL_PAUSE_MS,
  SPEECH_GAP_MS,
  type SceneSpeechSchedule,
} from './speechScheduleEngine';

/**
 * One source of truth for when narration and dialogue play inside a scene.
 *
 * Mirrors the export (backend remotion-manifest.adapter.ts): use the stored
 * speech schedule when the scene has one, otherwise compute it with the same
 * engine and inputs. The timeline, the editor's preview audio and the timing
 * engine all read speech timing from here, so what you see is what you hear and
 * what exports.
 */
const scheduleCache = new WeakMap<EditorScene, SceneSpeechSchedule>();

export function resolveSceneSpeechSchedule(scene: EditorScene): SceneSpeechSchedule {
  // Scenes are updated immutably, so a scene object always maps to the same
  // schedule. Playback calls this every animation frame.
  const cached = scheduleCache.get(scene);
  if (cached) return cached;
  const schedule = computeSceneSpeechSchedule(scene);
  scheduleCache.set(scene, schedule);
  return schedule;
}

function computeSceneSpeechSchedule(scene: EditorScene): SceneSpeechSchedule {
  const animationData = (scene.animationData || {}) as any;
  const stored = animationData.speechSchedule;
  if (stored && Array.isArray(stored.items)) {
    return {
      ...stored,
      narrationStartMs: Number.isFinite(stored.narrationStartMs) ? stored.narrationStartMs : INITIAL_PAUSE_MS,
    };
  }

  const narrationText = (scene.narration || '').trim();
  const narrationAudioUrl = scene.audioUrl || undefined;
  const narrationDurationMs =
    scene.actualAudioDurationMs && scene.actualAudioDurationMs > 0
      ? scene.actualAudioDurationMs
      : narrationText
        ? Math.max(1500, Math.round(narrationText.length * 75))
        : 2500;
  const narrationStartOverride = (scene as any).narrationStartMs;
  const dialogueLines: any[] = Array.isArray(animationData.dialogueLines) ? animationData.dialogueLines : [];

  return calculateAuthoritativeSpeechSchedule({
    narration:
      narrationAudioUrl || narrationText
        ? {
            text: narrationText,
            audioUrl: narrationAudioUrl,
            durationMs: narrationDurationMs,
            startMs: typeof narrationStartOverride === 'number' ? narrationStartOverride : INITIAL_PAUSE_MS,
          }
        : null,
    dialogues: dialogueLines.map((line, index) => ({
      id: line.id || `dlg-${scene.order ?? 0}-${index + 1}`,
      characterId: line.characterId,
      characterName: line.characterName,
      text: line.text,
      audioUrl: line.audioUrl || line.url,
      durationMs:
        line.durationMs && line.durationMs > 0
          ? line.durationMs
          : line.text
            ? Math.max(1200, Math.round(line.text.length * 70))
            : 2000,
      startMs: typeof line.startMs === 'number' ? line.startMs : undefined,
      allowSimultaneous: line.allowSimultaneous,
    })),
    initialPauseMs: INITIAL_PAUSE_MS,
    speechGapMs: SPEECH_GAP_MS,
  });
}

/** Scene-relative start and length of the scene narration, as export plays it. */
export function getNarrationTiming(scene: EditorScene, schedule = resolveSceneSpeechSchedule(scene)) {
  const fallbackDuration = scene.actualAudioDurationMs || scene.estimatedDurationMs || 4000;
  return {
    startMs: schedule.narrationStartMs ?? INITIAL_PAUSE_MS,
    durationMs: schedule.narrationDurationMs || fallbackDuration,
  };
}

/** Scene-relative start and length of one dialogue line, as export plays it. */
export function getDialogueTiming(
  schedule: SceneSpeechSchedule,
  line: { id: string; startMs?: number; durationMs?: number }
) {
  const scheduled = schedule.items.find((item) => item.id === line.id);
  if (scheduled) return { startMs: scheduled.startMs, durationMs: scheduled.durationMs };
  return { startMs: line.startMs || 0, durationMs: line.durationMs || 3000 };
}

/**
 * Moves or resizes one dialogue item in a stored speech schedule (timeline drag or
 * trim), so the stored schedule, which export trusts, follows the edit.
 * Returns undefined when the scene has no stored schedule (export computes one).
 */
export function updateScheduledDialogue(
  speechSchedule: SceneSpeechSchedule | undefined | null,
  dialogueId: string,
  change: { startMs?: number; durationMs?: number }
): SceneSpeechSchedule | undefined {
  if (!speechSchedule || !Array.isArray(speechSchedule.items)) return undefined;
  const items = speechSchedule.items.map((item) => {
    if (item.id !== dialogueId) return item;
    const startMs = change.startMs ?? item.startMs;
    const durationMs = change.durationMs ?? item.durationMs;
    return { ...item, startMs, durationMs, endMs: startMs + durationMs };
  });
  const totalSpeechDurationMs = items.reduce((latest, item) => Math.max(latest, item.endMs), 0);
  return { ...speechSchedule, items, totalSpeechDurationMs };
}

/** Drops a deleted line from the stored schedule, so it no longer holds time in the scene. */
export function removeScheduledDialogue(
  speechSchedule: SceneSpeechSchedule | undefined | null,
  dialogueId: string
): SceneSpeechSchedule | undefined {
  if (!speechSchedule || !Array.isArray(speechSchedule.items)) return undefined;
  const items = speechSchedule.items.filter((item) => item.id !== dialogueId);
  const overlaps = (speechSchedule.overlaps || []).filter((o) => o.item1Id !== dialogueId && o.item2Id !== dialogueId);
  const totalSpeechDurationMs = items.reduce((latest, item) => Math.max(latest, item.endMs), 0);
  return { ...speechSchedule, items, overlaps, hasUnintendedOverlap: overlaps.some((o) => !o.isIntentional), totalSpeechDurationMs };
}
