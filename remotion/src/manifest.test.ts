import assert from 'node:assert/strict';
import test from 'node:test';
import { frames, getSceneSequenceLayout, getVideoDurationInFrames, validateManifest, type VideoManifest } from './manifest.js';
import {
  getSubtitleDisplayChunk,
  resolveActiveSubtitleForScene,
  resolveSubtitleLayoutBox,
} from './composition.js';
import { evaluateEasing, evaluateCharacterPose } from './characters/animation-evaluator.js';
import { getHeadShapesForPose } from './characters/face-renderer.js';
import { getVectorRig } from './characters/rigs.js';
import { getVideoTemplate } from './templates.js';

const validManifest = (): VideoManifest => ({
  version: 1,
  fps: 30,
  width: 1280,
  height: 720,
  silentAudioSrc: 'silent.wav',
  scenes: [{
    id: 'scene-1',
    title: 'Opening',
    durationMs: 3000,
    frames: ['assets/scene-1/frame-000000.png'],
    audioTracks: [{
      src: 'assets/scene-1/narration.wav',
      startMs: 0,
      durationMs: 3000,
      volume: 1,
    }],
  }],
});

test('accepts a valid local-asset timeline manifest', () => {
  assert.equal(validateManifest(validManifest()).scenes.length, 1);
});

test('rejects paths that escape the Remotion public directory', () => {
  const manifest = validManifest();
  manifest.scenes[0].frames = ['../outside.png'];
  assert.throws(() => validateManifest(manifest), /Invalid image sequence/);
});

test('rejects absolute and remote media URLs', () => {
  const manifest = validManifest();
  manifest.scenes[0].audioTracks![0].src = 'https://example.com/audio.wav';
  assert.throws(() => validateManifest(manifest), /Invalid audio asset/);
});

test('rejects duplicate scene ids', () => {
  const manifest = validManifest();
  manifest.scenes.push({ ...manifest.scenes[0] });
  assert.throws(() => validateManifest(manifest), /unique/);
});

test('rejects invalid audio gain and frame rates', () => {
  const manifest = validManifest();
  manifest.scenes[0].audioTracks![0].volume = 1.5;
  assert.throws(() => validateManifest(manifest), /Invalid audio timing or volume/);
  manifest.scenes[0].audioTracks![0].volume = 1;
  manifest.fps = 120;
  assert.throws(() => validateManifest(manifest), /fps must be 1-60/);
});

test('converts millisecond durations to at least one frame', () => {
  assert.equal(frames(0, 30), 1);
  assert.equal(frames(1000, 30), 30);
});

test('evaluates motion path easing functions accurately', () => {
  assert.equal(evaluateEasing('linear', 0.5), 0.5);
  assert.equal(evaluateEasing('easeIn', 0.5), 0.25);
  assert.equal(evaluateEasing('ease-in', 0.5), 0.25);
  assert.equal(evaluateEasing('easeOut', 0.5), 0.75);
  assert.equal(evaluateEasing('ease-out', 0.5), 0.75);
  assert.equal(evaluateEasing('easeInOut', 0.5), 0.5);
  assert.equal(evaluateEasing('ease-in-out', 0.5), 0.5);
  assert.equal(evaluateEasing('smoothStep', 0.5), 0.5);
  assert.equal(evaluateEasing('smooth-step', 0.5), 0.5);
  assert.equal(evaluateEasing('unknown-bezier', 0.5), 0.5); // safe fallback
});

test('character pose evaluator preserves rotation and speaker state', () => {
  const pose = evaluateCharacterPose({
    instanceId: 'char-1',
    characterId: 'char-bear',
    name: 'Pip',
    x: 640,
    y: 360,
    scale: 1.2,
    rotation: 15,
    flipX: false,
    zIndex: 1,
    isSpeaker: true,
  });

  assert.equal(pose.rotation, 15);
  assert.equal(pose.scale, 1.2);
  assert.equal(pose.isSpeaker, true);
});

test('character pose evaluator preserves and clips facing direction', () => {
  const defaultPose = evaluateCharacterPose({
    instanceId: 'char-1',
    characterId: 'char-bear',
    name: 'Pip',
    x: 640,
    y: 360,
    scale: 1.0,
    zIndex: 1,
    facingDirection: 'back',
  });
  assert.equal(defaultPose.facingDirection, 'back');

  // Clip overrides instance facing direction
  const clipPose = evaluateCharacterPose(
    {
      instanceId: 'char-1',
      characterId: 'char-bear',
      name: 'Pip',
      x: 640,
      y: 360,
      scale: 1.0,
      zIndex: 1,
      facingDirection: 'front',
    },
    [
      {
        clipId: 'clip-1',
        instanceId: 'char-1',
        action: 'idle',
        loop: true,
        startMs: 0,
        durationMs: 2000,
        facingDirection: 'right',
      },
    ],
    500
  );
  assert.equal(clipPose.facingDirection, 'right');
});

test('back-facing characters NEVER render eyes, eyebrows, or mouth', () => {
  const rig = getVectorRig('char-bear');
  const frontPose = evaluateCharacterPose({
    instanceId: 'c1',
    characterId: 'char-bear',
    name: 'Pip',
    x: 640,
    y: 360,
    scale: 1.0,
    zIndex: 1,
    facingDirection: 'front',
  });
  const frontShapes = getHeadShapesForPose(rig, frontPose);
  const frontHasEyesOrMouth = frontShapes.some((s) => s.tag === 'eyes' || s.tag === 'mouth');
  assert.ok(frontHasEyesOrMouth, 'Front-facing character must render eyes or mouth');

  // Back facing
  const backPose = evaluateCharacterPose({
    instanceId: 'c1',
    characterId: 'char-bear',
    name: 'Pip',
    x: 640,
    y: 360,
    scale: 1.0,
    zIndex: 1,
    facingDirection: 'back',
  });
  const backShapes = getHeadShapesForPose(rig, backPose);
  const backHasForbiddenShapes = backShapes.some(
    (s) => s.tag === 'eyes' || s.tag === 'eyebrows' || s.tag === 'mouth' || s.tag === 'nose' || s.tag === 'pupils' || s.tag === 'viseme'
  );
  assert.strictEqual(backHasForbiddenShapes, false, 'Back-facing character must NEVER have front eyes, eyebrows, nose or mouth');

  // Side profile view (left)
  const leftPose = evaluateCharacterPose({
    instanceId: 'c1',
    characterId: 'char-bear',
    name: 'Pip',
    x: 640,
    y: 360,
    scale: 1.0,
    zIndex: 1,
    facingDirection: 'left',
  });
  const leftShapes = getHeadShapesForPose(rig, leftPose);
  const profileEye = leftShapes.find((s) => s.tag === 'eyes');
  assert.ok(profileEye, 'Profile view must include a profile eye shape');
});

test('validates timeline manifest multi-format resolutions', () => {
  const base = validManifest();
  // 16:9 Landscape
  base.width = 1920;
  base.height = 1080;
  base.format = '16:9';
  assert.doesNotThrow(() => validateManifest(base));

  // 9:16 Shorts / Reels
  const vertical = validManifest();
  vertical.width = 1080;
  vertical.height = 1920;
  vertical.format = '9:16';
  assert.doesNotThrow(() => validateManifest(vertical));

  // 1:1 Square
  const square = validManifest();
  square.width = 1080;
  square.height = 1080;
  square.format = '1:1';
  assert.doesNotThrow(() => validateManifest(square));

  // 4:5 Portrait
  const portrait = validManifest();
  portrait.width = 1080;
  portrait.height = 1350;
  portrait.format = '4:5';
  assert.doesNotThrow(() => validateManifest(portrait));
});

test('fade scene transitions overlap adjacent scenes without extending total duration', () => {
  const scenes = [
    { id: 'one', durationMs: 3000 },
    { id: 'two', durationMs: 3000, transition: { type: 'fade' as const, durationMs: 500 } },
    { id: 'three', durationMs: 3000, transition: { type: 'cut' as const } },
  ];
  const layout = getSceneSequenceLayout(scenes, 30);

  assert.equal(layout[0].from, 0);
  assert.equal(layout[0].transitionOutFrames, 15);
  assert.equal(layout[1].from, 75);
  assert.equal(layout[1].transitionInFrames, 15);
  assert.equal(layout[1].transitionOutFrames, 0);
  assert.equal(layout[2].from, 180);
  assert.equal(layout[1].durationInFrames, 105);
  assert.equal(getVideoDurationInFrames(scenes, 30), 270);
});

test('scene fade overlap is capped to half of the shorter adjacent scene', () => {
  const scenes = [
    { id: 'short', durationMs: 500 },
    { id: 'long', durationMs: 5000, transition: { type: 'fade' as const, durationMs: 2000 } },
  ];
  const layout = getSceneSequenceLayout(scenes, 30);

  assert.equal(layout[0].transitionOutFrames, 7);
  assert.equal(layout[1].transitionInFrames, 7);
  assert.equal(layout[1].from, 8);
  assert.equal(layout[1].durationInFrames, 157);
  assert.equal(getVideoDurationInFrames(scenes, 30), 165);
});

test('cut transitions remain contiguous and empty timelines keep one frame', () => {
  const scenes = [
    { id: 'one', durationMs: 1000 },
    { id: 'two', durationMs: 1000, transition: { type: 'cut' as const } },
  ];
  assert.deepEqual(getSceneSequenceLayout(scenes, 30).map(({ from }) => from), [0, 30]);
  assert.equal(getVideoDurationInFrames([], 30), 1);
});

test('Hindi Devanagari and English subtitles hold steadily across pauses and avoid fake karaoke when timings are missing', () => {
  const hindiTimings = [
    { text: 'नमस्ते', startMs: 100, endMs: 450 },
    { text: 'दोस्तों,', startMs: 460, endMs: 850 },
    { text: 'चलो', startMs: 1100, endMs: 1450 },
    { text: 'खेलते', startMs: 1460, endMs: 1900 },
    { text: 'हैं।', startMs: 1910, endMs: 2300 },
  ];

  // Pause at 950ms between two words/chunks must hold existing chunk rather than flashing blank
  const midPauseChunk = getSubtitleDisplayChunk({
    text: 'नमस्ते दोस्तों, चलो खेलते हैं।',
    wordTimings: hindiTimings,
    relativeMs: 950,
    totalDurationMs: 2500,
    activeWordIndex: -1,
  });
  assert.ok(midPauseChunk.words && midPauseChunk.words.length > 0);
  assert.equal(midPauseChunk.words[0].text, 'नमस्ते');

  // Missing wordTimings renders plain sentence-chunked text synced evenly over segment duration with zero per-word .words array
  const firstFallbackChunk = getSubtitleDisplayChunk({
    text: 'Hello friends! Let us explore the magical forest.',
    wordTimings: undefined,
    relativeMs: 400,
    totalDurationMs: 4000,
    activeWordIndex: -1,
  });
  assert.equal(firstFallbackChunk.words, undefined);
  assert.equal(firstFallbackChunk.text, 'Hello friends!');

  const secondFallbackChunk = getSubtitleDisplayChunk({
    text: 'Hello friends! Let us explore the magical forest.',
    wordTimings: undefined,
    relativeMs: 2600,
    totalDurationMs: 4000,
    activeWordIndex: -1,
  });
  assert.equal(secondFallbackChunk.words, undefined);
  assert.equal(secondFallbackChunk.text, 'Let us explore the magical forest.');
});

test('resolveActiveSubtitleForScene separates narrator voiceover from character speech and tracks exact word index', () => {
  const narratorDialogue = resolveActiveSubtitleForScene({
    activeDialogue: {
      id: 'dlg-narr',
      speakerType: 'narrator',
      characterName: 'Leo',
      text: 'The morning bell rang.',
      startMs: 0,
      durationMs: 2000,
      wordTimings: [
        { text: 'The', startMs: 0, endMs: 400 },
        { text: 'morning', startMs: 400, endMs: 1000 },
        { text: 'bell', startMs: 1000, endMs: 1500 },
        { text: 'rang.', startMs: 1500, endMs: 2000 },
      ],
    },
    isNarrationSpeaking: false,
    sceneDurationMs: 3000,
    sceneRelativeMs: 650,
  });
  assert.equal(narratorDialogue?.type, 'narrator');
  assert.equal(narratorDialogue?.speaker, 'Narrator');
  assert.equal(narratorDialogue?.activeWordIndex, 1);

  const charDialogue = resolveActiveSubtitleForScene({
    activeDialogue: {
      id: 'dlg-char',
      speakerType: 'character',
      characterName: 'Meera',
      text: 'तैयार हो जाओ!',
      startMs: 500,
      durationMs: 2000,
      wordTimings: [
        { text: 'तैयार', startMs: 0, endMs: 600 },
        { text: 'हो', startMs: 600, endMs: 1100 },
        { text: 'जाओ!', startMs: 1100, endMs: 1900 },
      ],
    },
    isNarrationSpeaking: false,
    sceneDurationMs: 3000,
    sceneRelativeMs: 1700,
  });
  assert.equal(charDialogue?.type, 'dialogue');
  assert.equal(charDialogue?.speaker, 'Meera');
  assert.equal(charDialogue?.activeWordIndex, 2);
});

test('resolveSubtitleLayoutBox enforces 9:16 24% bottom safe-zone clearance, Devanagari fonts, and 720p/1080p scaling', () => {
  const vertical720 = resolveSubtitleLayoutBox({ width: 720, height: 1280, format: '9:16' });
  const vertical1080 = resolveSubtitleLayoutBox({ width: 1080, height: 1920, format: '9:16' });
  assert.ok((vertical720.bottom ?? 0) > Math.round(1280 * 0.24), '9:16 720p subtitle must sit above 24% footer safe area');
  assert.ok((vertical1080.bottom ?? 0) > Math.round(1920 * 0.24), '9:16 1080p subtitle must sit above 24% footer safe area');
  assert.match(vertical720.fontFamily, /Noto Sans Devanagari/);
  assert.ok(vertical720.lineHeight >= 1.4);

  const landscape720 = resolveSubtitleLayoutBox({ width: 1280, height: 720, format: '16:9' });
  const landscape1080 = resolveSubtitleLayoutBox({ width: 1920, height: 1080, format: '16:9' });
  assert.ok((landscape720.bottom ?? 0) >= 24);
  assert.ok(landscape1080.fontSize > landscape720.fontSize);

  const topPositioned = resolveSubtitleLayoutBox({
    width: 1080,
    height: 1920,
    format: '9:16',
    captionPosition: 'top',
  });
  assert.ok((topPositioned.top ?? 0) >= Math.round(1920 * 0.14), '9:16 top caption must sit below 14% header safe zone');

  const poeticTemplate = getVideoTemplate('poetic-painting');
  assert.equal(poeticTemplate.id, 'poetic-painting');
  assert.equal(poeticTemplate.subtitleTheme, 'minimal');
  assert.equal(poeticTemplate.defaultCaptionPosition, 'top');
  assert.equal(poeticTemplate.hideCutoutCharacters, true);
  assert.equal(poeticTemplate.showIntroCard, false);
  assert.equal(poeticTemplate.showOutroCard, false);
});

test('cinematic-reel template: cinematic-serif, middle captions, no cut-outs, no intro/outro', () => {
  const tmpl = getVideoTemplate('cinematic-reel');
  assert.equal(tmpl.id, 'cinematic-reel');
  assert.equal(tmpl.subtitleTheme, 'cinematic-serif');
  assert.equal(tmpl.defaultCaptionPosition, 'middle');
  assert.equal(tmpl.hideCutoutCharacters, true);
  assert.equal(tmpl.showIntroCard, false);
  assert.equal(tmpl.showOutroCard, false);
});
