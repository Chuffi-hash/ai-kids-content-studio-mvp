export interface ExportTimelineScene {
  id?: string | null;
  sceneId?: string | null;
  startMs?: number | null;
  endMs?: number | null;
  estimatedDurationMs?: number | null;
  actualAudioDurationMs?: number | null;
  animationData?: { dialogueLines?: Array<{ startMs?: number | null; durationMs?: number | null }> | null } | null;
}

export function selectExportScenes<T extends { id?: string | null; sceneId?: string | null }>(allScenes: T[], selectedSceneIds?: string[]): T[] {
  if (!Array.isArray(selectedSceneIds) || selectedSceneIds.length === 0) return allScenes;
  const requestedIds = [...new Set(selectedSceneIds.map((id) => String(id ?? '').trim()).filter(Boolean))];
  if (requestedIds.length === 0) throw new Error('Scene selection contains no valid scene IDs.');
  const requested = new Set(requestedIds);
  const selected = allScenes.filter((scene) => (scene.sceneId && requested.has(scene.sceneId)) || (scene.id && requested.has(scene.id)));
  if (selected.length === 0) throw new Error('None of the selected scene IDs belong to this story: ' + requestedIds.join(', ') + '.');
  const matchedIds = new Set(selected.flatMap((scene) => [scene.id, scene.sceneId].filter(Boolean) as string[]));
  const unmatched = requestedIds.filter((id) => !matchedIds.has(id));
  if (unmatched.length > 0) throw new Error('Some selected scene IDs do not belong to this story: ' + unmatched.join(', ') + '.');
  return selected;
}

export function calculateExportSceneDurationSeconds(scene: ExportTimelineScene, maxDurationSec = 120): number {
  const startMs = Number.isFinite(scene.startMs) ? Math.max(0, Number(scene.startMs)) : 0;
  const endMs = Number.isFinite(scene.endMs) ? Number(scene.endMs) : 0;
  const estimatedMs = Number.isFinite(scene.estimatedDurationMs) ? Math.max(0, Number(scene.estimatedDurationMs)) : 0;
  let durationMs = endMs > startMs ? endMs - startMs : estimatedMs > 0 ? estimatedMs : 4000;
  const audioDurationMs = Number.isFinite(scene.actualAudioDurationMs) ? Math.max(0, Number(scene.actualAudioDurationMs)) : 0;
  durationMs = Math.max(durationMs, audioDurationMs);
  for (const line of scene.animationData?.dialogueLines ?? []) {
    const lineStartMs = Number.isFinite(line.startMs) ? Math.max(0, Number(line.startMs)) : 0;
    const lineDurationMs = Number.isFinite(line.durationMs) ? Math.max(0, Number(line.durationMs)) : 0;
    durationMs = Math.max(durationMs, lineStartMs + lineDurationMs);
  }
  const durationSec = Math.max(1.5, durationMs / 1000);
  if (durationSec > maxDurationSec) throw new Error('Scene ' + (scene.sceneId || scene.id || '(unknown)') + ' requires ' + durationSec.toFixed(2) + 's, exceeding the ' + maxDurationSec + 's per-scene export limit. Split the scene or shorten its audio before exporting.');
  return durationSec;
}