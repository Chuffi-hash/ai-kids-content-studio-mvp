import type { CharacterInstance } from '../types/animation';
import type { EditorScene } from '../types/editor';

const frontImageOf = (instance: CharacterInstance) =>
  ((instance as any).directionalViews?.front as string | undefined) || (instance as any).imageUrl || '';

/**
 * The mouth sits at the same spot on a character's images in every scene, so placing it
 * once applies to every instance of that character that uses the same images. It is
 * stored relative to the character, so it also follows moves, walks, scaling and flips.
 */
export function shareMouthAnchorAcrossScenes(
  scenes: EditorScene[],
  source: CharacterInstance,
  mouthAnchor: NonNullable<CharacterInstance['mouthAnchor']>,
): EditorScene[] {
  if (!source.characterId) return scenes;
  const image = frontImageOf(source);
  let changed = false;
  const next = scenes.map((scene) => {
    const instances = scene.animationData?.characterInstances;
    if (!Array.isArray(instances)) return scene;
    let sceneChanged = false;
    const updated = instances.map((instance) => {
      if (instance.instanceId === source.instanceId) return instance;
      if (instance.characterId !== source.characterId || frontImageOf(instance) !== image) return instance;
      if (instance.mouthAnchor === mouthAnchor) return instance;
      sceneChanged = true;
      return { ...instance, mouthAnchor };
    });
    if (!sceneChanged) return scene;
    changed = true;
    return { ...scene, animationData: { ...scene.animationData!, characterInstances: updated } };
  });
  return changed ? next : scenes;
}
