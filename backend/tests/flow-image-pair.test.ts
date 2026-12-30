/**
 * Google Flow returns two images per prompt: a scene keeps both and uses
 * image 1, image 2 or both (back-to-back with a slow dissolve).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  attachPairVideo,
  attachSecondImage,
  clearFlowPair,
  flowPairShots,
  isFlowSceneClip,
  pairSlotImageUrl,
  readFlowPair,
  selectFlowPairUse,
  slotIsSelectedSingle,
} from '../src/services/google-flow/flow-image-pair.js';
import { RemotionManifestAdapter } from '../src/services/video-assembly/remotion-manifest.adapter.js';
import { validateManifest } from '../../remotion/src/manifest.js';

const IMG1 = '/storage/backgrounds/flow-bg-scene-1.png';
const IMG2 = '/storage/backgrounds/flow-bg-scene-1-2.png';
const CLIP1 = '/storage/videos/flow-scene-scene_1-100.mp4';
const CLIP2 = '/storage/videos/flow-scene-scene_1-200.mp4';

const withPair = () =>
  attachSecondImage({ background: { imageUrl: IMG1, versionId: 'v1', prompt: 'p' } }, { imageUrl: IMG2, versionId: 'v2' });

test('image 2 pairs with the scene image and the scene uses both', () => {
  const anim = withPair();
  const pair = readFlowPair(anim)!;
  assert.equal(pair.use, 'both');
  assert.equal(pair.first.imageUrl, IMG1);
  assert.equal(pair.first.versionId, 'v1');
  assert.equal(pair.second.imageUrl, IMG2);
  assert.equal(anim.background.imageUrl, IMG1, 'image 1 stays the scene still');
  assert.equal(anim.background.prompt, 'p', 'other background fields kept');
});

test('image 2 with no image 1 on the scene becomes the only image', () => {
  const anim = attachSecondImage({ background: {} }, { imageUrl: IMG2 });
  assert.equal(anim.background.imageUrl, IMG2);
  assert.equal(readFlowPair(anim), null);
});

test('a new single image drops the old pair', () => {
  const cleared = clearFlowPair(withPair());
  assert.equal(readFlowPair(cleared), null);
  assert.equal(cleared.background.imageUrl, IMG1);
  const plain = { background: { imageUrl: IMG1 } };
  assert.equal(clearFlowPair(plain), plain, 'no pair: unchanged object');
});

test('choosing image 1, image 2 or both sets the still and the scene clip', () => {
  let anim = attachPairVideo(withPair(), 1, CLIP1);
  anim = attachPairVideo(anim, 2, CLIP2);

  const second = selectFlowPairUse({ animationData: anim }, 'second');
  assert.equal(second.imageUrl, IMG2);
  assert.equal(second.videoUrl, CLIP2);
  assert.equal(second.animationData.background.imageUrl, IMG2);
  assert.equal(second.animationData.background.versionId, 'v2');
  assert.equal(readFlowPair(second.animationData)!.use, 'second');

  const first = selectFlowPairUse({ animationData: second.animationData }, 'first');
  assert.equal(first.imageUrl, IMG1);
  assert.equal(first.videoUrl, CLIP1);

  const both = selectFlowPairUse({ animationData: first.animationData }, 'both');
  assert.equal(both.imageUrl, IMG1, 'image 1 is the still for both');
  assert.equal(both.videoUrl, null, 'with both, each half has its own clip');
  assert.equal(readFlowPair(both.animationData)!.second.videoUrl, CLIP2, 'clips kept');

  assert.throws(() => selectFlowPairUse({ animationData: { background: { imageUrl: IMG1 } } }, 'both'), /only one/);
});

test('a clip belongs to its image; it is the scene clip only for the single chosen image', () => {
  const anim = withPair();
  assert.equal(slotIsSelectedSingle(anim, 1), false, 'both: no single scene clip');
  const onSecond = selectFlowPairUse({ animationData: anim }, 'second').animationData;
  assert.equal(slotIsSelectedSingle(onSecond, 2), true);
  assert.equal(slotIsSelectedSingle(onSecond, 1), false);
  assert.equal(pairSlotImageUrl({ imageUrl: IMG1, animationData: anim }, 2), IMG2);
  assert.equal(pairSlotImageUrl({ imageUrl: IMG1, animationData: anim }, 1), IMG1);
  assert.equal(pairSlotImageUrl({ imageUrl: IMG1, animationData: { background: {} } }, 2), IMG1, 'no pair: the scene image');
});

test('both: two back-to-back halves, the second dissolves in slowly', () => {
  const anim = attachPairVideo(withPair(), 2, CLIP2);
  const shots = flowPairShots({ sceneId: 'scene-1', animationData: anim }, 3500)!;
  assert.equal(shots.length, 2);
  assert.deepEqual(shots.map((s) => [s.startMs, s.endMs]), [[0, 1750], [1750, 3500]]);
  assert.equal(shots[0].durationMs + shots[1].durationMs, 3500);
  assert.equal(shots[0].backgroundUrl, IMG1);
  assert.equal(shots[1].backgroundUrl, IMG2);
  assert.equal(shots[0].transition, undefined);
  // A slow dissolve, capped at half of a half so short scenes are never mostly blend.
  assert.deepEqual(shots[1].transition, { type: 'fade', durationMs: 875 });
  assert.equal(flowPairShots({ animationData: anim }, 6000)![1].transition!.durationMs, 1000);
  assert.equal(shots[0].videoUrl, undefined);
  assert.equal(shots[1].videoUrl, CLIP2);

  const single = selectFlowPairUse({ animationData: anim }, 'first').animationData;
  assert.equal(flowPairShots({ animationData: single }, 3500), null);
  assert.equal(flowPairShots({ animationData: { background: { imageUrl: IMG1 } } }, 3500), null);
  // A very short scene keeps the crossfade inside each half.
  assert.equal(flowPairShots({ animationData: anim }, 1200)![1].transition!.durationMs, 300);
});

test('only Flow image-to-video clips count as Flow scene clips', () => {
  assert.equal(isFlowSceneClip(CLIP1), true);
  assert.equal(isFlowSceneClip('http://localhost:5001/storage/videos/flow-scene-a-1.webm'), true);
  assert.equal(isFlowSceneClip('/storage/videos/scene-clip-1.mp4'), false);
  assert.equal(isFlowSceneClip(null), false);
});

const baseScene = (n: number, animationData: any, extra: any = {}) => ({
  id: `scene-${n}`,
  sceneId: `scene-${n}`,
  number: n,
  title: `Scene ${n}`,
  narration: '',
  startMs: 0,
  endMs: 3500,
  estimatedDurationMs: 3500,
  imageUrl: animationData.background?.imageUrl,
  shots: [],
  animationData,
  ...extra,
});

test('the reel manifest plays both images back-to-back and Flow clips over their scene', async () => {
  const adapter = new RemotionManifestAdapter({ serverOrigin: 'http://localhost:5001' });
  const bothAnim = attachPairVideo(withPair(), 2, CLIP2);
  const scenes = [
    baseScene(1, bothAnim),
    baseScene(2, { background: { imageUrl: IMG1 } }, { videoUrl: CLIP1 }),
    baseScene(3, { background: { imageUrl: IMG1 } }),
    baseScene(4, { background: { imageUrl: IMG1 } }, { videoUrl: '/storage/videos/ffmpeg-scene-4.mp4' }),
  ];
  const manifest: any = await adapter.buildManifest({ id: 'story-pair', title: 'Pair' } as any, scenes as any, {
    format: '9:16',
    resolution: '1080p',
    embedBase64Images: false,
  } as any);

  const [both, clip, plain, ffmpeg] = manifest.scenes;
  assert.equal(both.shots.length, 2);
  assert.match(both.shots[0].backgroundUrl, /flow-bg-scene-1\.png$/);
  assert.match(both.shots[1].backgroundUrl, /flow-bg-scene-1-2\.png$/);
  assert.equal(both.shots[1].transition?.type, 'fade');
  assert.equal(both.shots[0].videoUrl, undefined);
  assert.match(both.shots[1].videoUrl, /^http:\/\/localhost:5001\/storage\/videos\/flow-scene-scene_1-200\.mp4$/);
  assert.equal(both.shots[1].endMs, both.durationMs, 'the halves cover the whole scene');

  assert.equal(clip.shots.length, 1, 'a Flow clip plays over the whole scene');
  assert.equal(clip.shots[0].startMs, 0);
  assert.equal(clip.shots[0].endMs, clip.durationMs);
  assert.match(clip.shots[0].videoUrl, /flow-scene-scene_1-100\.mp4$/);
  assert.equal(clip.videoSrc, undefined, 'the clip address never goes in videoSrc');

  assert.equal(plain.shots, undefined, 'no pair and no clip: unchanged');
  assert.equal(ffmpeg.shots, undefined, 'other scene clips are not pulled into the reel');

  assert.doesNotThrow(() => validateManifest(manifest));
});
