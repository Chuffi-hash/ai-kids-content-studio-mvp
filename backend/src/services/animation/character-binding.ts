/**
 * Keeps character instances in every scene in sync with the character's current pictures.
 *
 * The scene importer bakes a snapshot of the character's images at import time.
 * When new pictures are generated later (walks, side views, background removal),
 * the snapshot goes stale.  This module re-applies the latest images at read time
 * so the editor and export always show the current character — without touching
 * positions, mouth anchors, zIndex, or animation clips.
 */

import { stageMasterImageUrl } from './stage-image.js';
import { walkSequencesFromReferences } from './walk-sequences.js';

export interface BindableCharacter {
  id: string;
  referenceImageUrl?: string | null;
  canonicalAppearance?: any;
}

/**
 * Mutates the characterInstances inside `animationData` so each one carries the
 * character's latest images.  Returns the same animationData object.
 *
 * Safe to call repeatedly — raster characters get updated images; characters
 * that have no image (vector-rig-only) are left as-is.
 */
export function bindCharacterAssets(
  animationData: any,
  characters: BindableCharacter[],
): any {
  if (!animationData || !Array.isArray(animationData.characterInstances)) return animationData;

  const byId = new Map<string, BindableCharacter>(characters.map((c) => [c.id, c]));

  for (const inst of animationData.characterInstances) {
    const char = byId.get(inst.characterId);
    if (!char) continue;

    const masterImageUrl = stageMasterImageUrl(char);
    if (!masterImageUrl) {
      // No raster image at all — keep the existing rig-based instance unchanged.
      continue;
    }

    const references = (char.canonicalAppearance as any)?.references || {};

    // Build directional views: front from the master cutout, then any extra named views.
    const directionalViews: Record<string, string> = {};
    directionalViews.front = masterImageUrl;

    for (const [direction, value] of Object.entries(references.directionalViews || {})) {
      if (direction === 'front') continue;
      const url = typeof value === 'string' ? value : (value as any)?.url;
      if (url) directionalViews[direction] = String(url);
    }

    // Side views from walk frames were removed — opaque walk frames showed white boxes.
    // The renderer mirrors the opposite side view when one is missing.

    const animationSequences = walkSequencesFromReferences(references);

    // Update the instance — keep everything else the user might have set.
    inst.characterType = 'raster';
    inst.assetType = 'image';
    inst.imageUrl = masterImageUrl;
    inst.directionalViews = directionalViews;
    inst.animationSequences = animationSequences;
    // Clear a stale vector rig when we now have a real picture.
    if (inst.customRig !== undefined && masterImageUrl) {
      inst.customRig = undefined;
    }
  }

  return animationData;
}
