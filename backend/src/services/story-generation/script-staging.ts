/**
 * Applies the script's character staging (walk direction, facing) to scene
 * animationData at read time.  Runs after bindCharacterAssets in GET story,
 * remotion-preview, and export — never writes to the database.
 *
 * Characters the user has manually edited (stagingSource === 'user') are skipped.
 */

import {
  facingFromText,
  normalizeTravelDirection,
  planWalkClip,
  viewportForAspectRatio,
  type TravelDirection,
} from './movement-intent.js';

export interface ScriptCharacterAction {
  characterName?: string;
  animation?: string;
  facingDirection?: string;
  travelDirection?: string;
  startPosition?: string;
  endPosition?: string;
  action?: string;
  description?: string;
  gait?: string;
}

interface ParsedScriptScene {
  sceneNumber: number;
  characterActions: ScriptCharacterAction[];
}

let scriptCache = new Map<string, ParsedScriptScene[]>();

export function clearScriptCache(storyId?: string) {
  if (storyId) scriptCache.delete(storyId);
  else scriptCache.clear();
}

function parseOriginalScript(originalScript: string | null | undefined): ParsedScriptScene[] | null {
  if (!originalScript) return null;
  try {
    const parsed = JSON.parse(originalScript);
    const scenes: any[] = Array.isArray(parsed.scenes) ? parsed.scenes : [];
    return scenes.map((s: any) => ({
      sceneNumber: Number(s.sceneNumber ?? s.number ?? 0),
      characterActions: Array.isArray(s.characterActions)
        ? s.characterActions.map((a: any) => ({
            characterName: String(a.characterName || a.character || a.actor || ''),
            animation: String(a.animation || '').toLowerCase().trim() || undefined,
            facingDirection: String(a.facingDirection || '').toLowerCase().trim() || undefined,
            travelDirection: String(a.travelDirection || '').toLowerCase().trim() || undefined,
            startPosition: String(a.startPosition || '').trim() || undefined,
            endPosition: String(a.endPosition || '').trim() || undefined,
            action: String(a.action || a.actions || ''),
            description: String(a.description || ''),
            gait: String(a.gait || '').toLowerCase().trim() || undefined,
          }))
        : [],
    }));
  } catch {
    return null;
  }
}

function getScriptScenes(storyId: string, originalScript: string | null | undefined): ParsedScriptScene[] | null {
  const cached = scriptCache.get(storyId);
  if (cached) return cached;
  const parsed = parseOriginalScript(originalScript);
  if (parsed) {
    scriptCache.set(storyId, parsed);
    if (scriptCache.size > 50) {
      const first = scriptCache.keys().next().value;
      if (first) scriptCache.delete(first);
    }
  }
  return parsed;
}

function cleanName(name: string): string {
  return name.replace(/["""'']/g, '').trim().toLowerCase();
}

/**
 * Applies the script's character staging to one scene's animationData.
 * Mutates and returns `animationData`.
 */
export function applyScriptStaging(
  animationData: any,
  options: {
    storyId: string;
    originalScript: string | null | undefined;
    sceneNumber: number;
    characters: Array<{ id: string; name: string }>;
    aspectRatio?: string | null;
  },
): any {
  if (!animationData || !Array.isArray(animationData.characterInstances)) return animationData;

  const scriptScenes = getScriptScenes(options.storyId, options.originalScript);
  if (!scriptScenes) return animationData;

  const scriptScene = scriptScenes.find((s) => s.sceneNumber === options.sceneNumber);
  if (!scriptScene || scriptScene.characterActions.length === 0) return animationData;

  const instances: any[] = animationData.characterInstances;
  const clips: any[] = Array.isArray(animationData.animationClips) ? animationData.animationClips : [];

  const charNameToId = new Map<string, string>();
  for (const c of options.characters) {
    charNameToId.set(cleanName(c.name), c.id);
  }

  for (const scriptAction of scriptScene.characterActions) {
    const actionName = cleanName(scriptAction.characterName || '');
    if (!actionName) continue;

    const characterId = charNameToId.get(actionName);
    if (!characterId) continue;

    const instance = instances.find((inst: any) => inst.characterId === characterId);
    if (!instance) continue;

    if (instance.stagingSource === 'user') continue;

    const animation = scriptAction.animation || 'idle';
    const scriptFacing = normalizeTravelDirection(scriptAction.facingDirection) || facingFromText(`facing ${scriptAction.facingDirection || ''}`);

    if (animation === 'walk') {
      applyWalkStaging(animationData, instance, clips, scriptAction, scriptFacing, options.aspectRatio);
    } else {
      if (scriptFacing) {
        instance.facingDirection = scriptFacing;
        instance.flipX = false;
      }
    }
  }

  return animationData;
}

function applyWalkStaging(
  animationData: any,
  instance: any,
  clips: any[],
  scriptAction: ScriptCharacterAction,
  scriptFacing: TravelDirection | undefined,
  aspectRatio?: string | null,
) {
  const existingWalks = clips.filter(
    (c: any) => c.instanceId === instance.instanceId && c.action === 'walk',
  );

  if (existingWalks.length > 0) {
    const walk = existingWalks[0];
    const walkDir = normalizeTravelDirection(walk.facingDirection);
    if (walkDir && scriptFacing && walkDir === scriptFacing) {
      instance.facingDirection = scriptFacing;
      instance.flipX = false;
      return;
    }
  }

  const instanceClips = clips.filter((c: any) => c.instanceId === instance.instanceId);
  const sceneDurationMs = instanceClips.reduce(
    (max: number, c: any) => Math.max(max, (c.startMs || 0) + (c.durationMs || 0)),
    0,
  ) || 5000;

  const beatParts: string[] = [scriptAction.action || 'walk', scriptAction.description || ''].filter(Boolean);
  if (scriptAction.gait) beatParts.push(`gait ${scriptAction.gait}`);
  if (scriptAction.travelDirection) beatParts.push(`travel ${scriptAction.travelDirection}`);
  if (scriptAction.facingDirection) beatParts.push(`facing ${scriptAction.facingDirection}`);
  if (scriptAction.startPosition || scriptAction.endPosition) {
    beatParts.push(`from ${scriptAction.startPosition || 'current position'} to ${scriptAction.endPosition || 'same position'}`);
  }
  const beatText = beatParts.join(' - ');

  const viewport = viewportForAspectRatio(aspectRatio);
  const plan = planWalkClip(
    beatText,
    { x: instance.x ?? viewport.width * 0.5, y: instance.y ?? viewport.height * 0.6 },
    viewport,
    Math.min(Math.max(1800, Math.round(sceneDurationMs * 0.45)), 3000),
    sceneDurationMs,
    scriptFacing,
  );

  for (const existing of existingWalks) {
    const idx = clips.indexOf(existing);
    if (idx >= 0) clips.splice(idx, 1);
  }

  const walkClip: any = {
    clipId: `clip-${instance.instanceId}-script-walk`,
    instanceId: instance.instanceId,
    action: 'walk',
    startMs: 0,
    durationMs: plan.durationMs,
    loop: false,
    speedMultiplier: plan.speedMultiplier,
    motionMode: 'motion_path',
    motionPath: plan.motionPath,
    facingDirection: plan.facingDirection,
    gait: plan.gait,
  };
  clips.push(walkClip);

  const afterWalkStart = plan.durationMs + 100;
  if (sceneDurationMs - afterWalkStart > 300) {
    const hasIdleAfter = clips.some(
      (c: any) =>
        c.instanceId === instance.instanceId &&
        c.action === 'idle' &&
        (c.startMs || 0) >= plan.durationMs,
    );
    if (!hasIdleAfter) {
      clips.push({
        clipId: `clip-${instance.instanceId}-script-idle`,
        instanceId: instance.instanceId,
        action: 'idle',
        startMs: afterWalkStart,
        durationMs: sceneDurationMs - afterWalkStart,
        loop: true,
      });
    }
  }

  instance.facingDirection = plan.facingDirection;
  instance.flipX = false;
  animationData.animationClips = clips;
}
