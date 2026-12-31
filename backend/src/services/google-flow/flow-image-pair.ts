/**
 * Google Flow returns two images per prompt. A scene keeps both in
 * animationData.background.flowPair and uses image 1, image 2 or both
 * (back-to-back: first half image 1, a slow ~1 s dissolve, second half image 2).
 *
 * background.imageUrl (and scene.imageUrl) always holds "the" still that the
 * editor and Flow image-to-video use: image 2 when use is 'second', else image 1.
 */

export type FlowPairUse = 'first' | 'second' | 'both';
export type FlowPairSlot = 1 | 2;

export interface FlowPairImage {
  imageUrl: string;
  versionId?: string | null;
  videoUrl?: string | null;
}

export interface FlowPair {
  use: FlowPairUse;
  first: FlowPairImage;
  second: FlowPairImage;
}

// Flow's two images are different compositions, so a slow dissolve hides the pose change.
export const FLOW_PAIR_CROSSFADE_MS = 1000;

export function isFlowPairUse(value: unknown): value is FlowPairUse {
  return value === 'first' || value === 'second' || value === 'both';
}

export function normalizePairSlot(value: unknown): FlowPairSlot | undefined {
  const n = Number(value);
  return n === 1 || n === 2 ? n : undefined;
}

/** The scene's pair, or null when it has none or it is incomplete. */
export function readFlowPair(animationData: any): FlowPair | null {
  const pair = animationData?.background?.flowPair;
  if (!pair || typeof pair !== 'object') return null;
  if (!pair.first?.imageUrl || !pair.second?.imageUrl) return null;
  return { ...pair, use: isFlowPairUse(pair.use) ? pair.use : 'both' };
}

/** Image 2 arrived: pair it with the scene's current image (image 1) and use both. */
export function attachSecondImage(animationData: any, second: FlowPairImage): any {
  const anim = animationData && typeof animationData === 'object' ? animationData : {};
  const bg = anim.background || {};
  if (!bg.imageUrl) {
    // No image 1 on the scene: image 2 becomes the only image.
    return { ...anim, background: { ...bg, imageUrl: second.imageUrl, flowPair: undefined } };
  }
  const flowPair: FlowPair = {
    use: 'both',
    first: { imageUrl: bg.imageUrl, versionId: bg.versionId ?? null, videoUrl: null },
    second: { imageUrl: second.imageUrl, versionId: second.versionId ?? null, videoUrl: null },
  };
  return { ...anim, background: { ...bg, flowPair } };
}

/** A new single image replaced the scene's background: an older pair no longer applies. */
export function clearFlowPair(animationData: any): any {
  if (!animationData?.background?.flowPair) return animationData;
  const { flowPair: _dropped, ...background } = animationData.background;
  return { ...animationData, background };
}

/**
 * Switch a scene to image 1, image 2 or both. Returns what to save:
 * animationData, the scene's still (imageUrl) and its single clip (videoUrl).
 */
export function selectFlowPairUse(
  scene: { animationData?: any },
  use: FlowPairUse,
): { animationData: any; imageUrl: string; videoUrl: string | null } {
  const pair = readFlowPair(scene.animationData);
  if (!pair) {
    throw Object.assign(new Error('This scene has only one Google Flow image.'), { code: 'NO_FLOW_PAIR', status: 400 });
  }
  const chosen = use === 'second' ? pair.second : pair.first;
  const animationData = {
    ...scene.animationData,
    background: {
      ...scene.animationData.background,
      imageUrl: chosen.imageUrl,
      ...(chosen.versionId ? { versionId: chosen.versionId } : {}),
      flowPair: { ...pair, use },
    },
  };
  // With both, each half carries its own clip; the scene has no single clip.
  const videoUrl = use === 'both' ? null : chosen.videoUrl || null;
  return { animationData, imageUrl: chosen.imageUrl, videoUrl };
}

/** Store a Flow image-to-video clip on image 1 or image 2. */
export function attachPairVideo(animationData: any, slot: FlowPairSlot, videoUrl: string): any {
  const pair = readFlowPair(animationData);
  if (!pair) return animationData;
  const key = slot === 2 ? 'second' : 'first';
  return {
    ...animationData,
    background: {
      ...animationData.background,
      flowPair: { ...pair, [key]: { ...pair[key], videoUrl } },
    },
  };
}

/** True when this slot is the scene's single selected image, so its clip is the scene clip. */
export function slotIsSelectedSingle(animationData: any, slot: FlowPairSlot): boolean {
  const pair = readFlowPair(animationData);
  if (!pair) return slot === 1;
  return (pair.use === 'second' && slot === 2) || (pair.use === 'first' && slot === 1);
}

/** The local image a pair slot uses as its Flow video start frame. */
export function pairSlotImageUrl(scene: { imageUrl?: string | null; animationData?: any }, slot?: FlowPairSlot): string | null {
  const pair = readFlowPair(scene.animationData);
  if (!pair || !slot) return scene.imageUrl || null;
  return slot === 2 ? pair.second.imageUrl : pair.first.imageUrl;
}

/** A Google Flow image-to-video clip (saved by saveFlowSceneVideoFile as storage/videos/flow-scene-*). */
export function isFlowSceneClip(url: unknown): url is string {
  return typeof url === 'string' && /(^|\/)flow-scene-[^/]+\.(mp4|webm)(\?.*)?$/i.test(url);
}

/**
 * A clip that plays over the whole scene in export: a Flow image-to-video
 * clip, or an externally generated clip imported via the clip-import upload
 * (storage/videos/imported-clip-*).
 */
export function isSceneClip(url: unknown): url is string {
  return (
    isFlowSceneClip(url) ||
    (typeof url === 'string' && /(^|\/)imported-clip-[^/]+\.(mp4|mov|webm)(\?.*)?$/i.test(url))
  );
}

export interface FlowPairShot {
  id: string;
  shotNumber: number;
  durationMs: number;
  startMs: number;
  endMs: number;
  backgroundUrl: string;
  videoUrl?: string;
  transition?: { type: 'fade'; durationMs: number };
}

/** Two back-to-back half shots for a scene set to "both"; null otherwise. */
export function flowPairShots(
  scene: { sceneId?: string; id?: string; animationData?: any },
  durationMs: number,
): FlowPairShot[] | null {
  const pair = readFlowPair(scene.animationData);
  if (!pair || pair.use !== 'both' || !(durationMs > 0)) return null;
  const id = scene.sceneId || scene.id || 'scene';
  const half = Math.round(durationMs / 2);
  const shot = (n: 1 | 2, img: FlowPairImage, startMs: number, endMs: number): FlowPairShot => ({
    id: `${id}-flow-${n}`,
    shotNumber: n,
    durationMs: endMs - startMs,
    startMs,
    endMs,
    backgroundUrl: img.imageUrl,
    ...(img.videoUrl ? { videoUrl: img.videoUrl } : {}),
    ...(n === 2 ? { transition: { type: 'fade' as const, durationMs: Math.min(FLOW_PAIR_CROSSFADE_MS, Math.floor(half / 2)) } } : {}),
  });
  return [shot(1, pair.first, 0, half), shot(2, pair.second, half, durationMs)];
}
