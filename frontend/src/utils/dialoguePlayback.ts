import type { EditorScene } from '../types/editor';
import type { CharacterInstance, SceneDialogue } from '../types/animation';
import { getDialogueTiming, resolveSceneSpeechSchedule } from './sceneSpeechTiming';

/**
 * Dialogue lines as the preview should play them: the same timing export uses
 * (the scene speech schedule) and speakers pointing at instances that exist.
 *
 * Mouth movement, the speaker glow and the speech bubble all read these lines,
 * so they start and stop with the audio the editor plays.
 */
const preparedCache = new WeakMap<EditorScene, SceneDialogue[]>();

/**
 * A line keeps a characterInstanceId after its character was removed and added back
 * (the new instance gets a new id). Such an orphaned id targets nobody, so the mouth
 * never moves. Re-point it only when the scene has exactly one instance of that
 * character; with several instances the line stays unassigned rather than guessed.
 */
export function repairDialogueInstanceTargets(
  lines: SceneDialogue[],
  instances: CharacterInstance[],
): SceneDialogue[] {
  if (!lines.length || !instances.length) return lines;
  const instanceIds = new Set(instances.map((instance) => instance.instanceId));
  let changed = false;
  const repaired = lines.map((line) => {
    if (line.speakerType === 'narrator' || !line.characterInstanceId || instanceIds.has(line.characterInstanceId)) {
      return line;
    }
    const byCharacter = line.characterId
      ? instances.filter((instance) => instance.characterId === line.characterId)
      : [];
    const candidates = byCharacter.length > 0
      ? byCharacter
      : instances.filter((instance) =>
        Boolean(line.characterName) &&
        instance.name?.trim().toLowerCase() === line.characterName.trim().toLowerCase());
    if (candidates.length !== 1) return line;
    changed = true;
    return { ...line, characterInstanceId: candidates[0].instanceId };
  });
  return changed ? repaired : lines;
}

export function prepareSceneDialogueForPlayback(scene: EditorScene | null | undefined): SceneDialogue[] {
  if (!scene) return [];
  const cached = preparedCache.get(scene);
  if (cached) return cached;
  const animationData = scene.animationData;
  const lines: SceneDialogue[] = Array.isArray(animationData?.dialogueLines) ? animationData!.dialogueLines : [];
  const instances: CharacterInstance[] = Array.isArray(animationData?.characterInstances) ? animationData!.characterInstances : [];
  const schedule = resolveSceneSpeechSchedule(scene);
  const timed = lines.map((line) => {
    const timing = getDialogueTiming(schedule, line);
    return timing.startMs === line.startMs && timing.durationMs === line.durationMs
      ? line
      : { ...line, startMs: timing.startMs, durationMs: timing.durationMs };
  });
  const prepared = repairDialogueInstanceTargets(timed, instances);
  preparedCache.set(scene, prepared);
  return prepared;
}

/** The instance a character line belongs to (same rules as the pose evaluator). */
export function findDialogueSpeakerInstance(
  line: SceneDialogue | undefined,
  instances: CharacterInstance[],
): CharacterInstance | undefined {
  if (!line || line.speakerType === 'narrator') return undefined;
  if (!line.characterInstanceId && !line.characterId && line.characterName?.trim().toLowerCase() === 'narrator') {
    return undefined;
  }
  if (line.characterInstanceId) return instances.find((instance) => instance.instanceId === line.characterInstanceId);
  if (line.characterId) {
    const matches = instances.filter((instance) => instance.characterId === line.characterId);
    return matches.length === 1 ? matches[0] : undefined;
  }
  const name = line.characterName?.trim().toLowerCase();
  if (!name) return undefined;
  const matches = instances.filter((instance) => instance.name?.trim().toLowerCase() === name);
  return matches.length === 1 ? matches[0] : undefined;
}
