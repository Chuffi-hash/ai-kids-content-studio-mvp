/**
 * Photoreal Epic mode (`epic-photoreal`): the live-action VFX sibling of the
 * Cinematic Devotional Reel. Same pipeline, photoreal style suffix, action
 * motion prompts, longer format — and the painting mode is unchanged.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  EPIC_PHOTOREAL_TEMPLATE_ID,
  EPIC_STYLE_SUFFIX,
  EPIC_CHARACTER_STYLE_BLOCK,
  STYLE_SUFFIX,
  buildCharacterMasterPrompt,
  buildMotionPrompt,
  buildShotImagePrompt,
  devotionalScriptHint,
  finalizeShotPrompt,
  isCinematicDevotional,
  isDevotionalShot,
  isDevotionalTemplateId,
  negativePromptFor,
  promptBody,
  resolveDevotionalStyle,
  validateDevotionalScript,
  type ReferenceCharacter,
} from '../src/services/story-generation/genres/cinematic-devotional.js';
import { GenerationPromptService, allowsPeopleInScene } from '../src/services/google-flow/generation-prompt.service.js';
import { buildFlowSceneVideoRequest } from '../src/services/google-flow/flow-scene-video.service.js';
import { isVideoTemplateId } from '../src/services/production-config/video-production-config.types.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const kishkindhaPath = path.resolve(
  here,
  '../../content/cinematic-devotional-reel/scripts/kishkindha.epic-photoreal.hi.json',
);
const kishkindha = JSON.parse(fs.readFileSync(kishkindhaPath, 'utf-8'));
const refs: ReferenceCharacter[] = kishkindha.referenceCharacters;

test('template id resolves to the photoreal style; painting stays the default', () => {
  assert.equal(resolveDevotionalStyle(EPIC_PHOTOREAL_TEMPLATE_ID), 'photoreal-epic');
  assert.equal(resolveDevotionalStyle('devotional'), 'painting');
  assert.equal(resolveDevotionalStyle(undefined), 'painting');
  assert.equal(resolveDevotionalStyle('something-else'), 'painting');
  assert.ok(isDevotionalTemplateId('devotional'));
  assert.ok(isDevotionalTemplateId('epic-photoreal'));
  assert.ok(!isDevotionalTemplateId('kids-story'));
  assert.ok(isVideoTemplateId('epic-photoreal'));
});

test('epic shot prompt uses the photoreal suffix and only its own character locks', () => {
  const scene = kishkindha.scenes[3]; // Hanuman landing
  const prompt = buildShotImagePrompt({
    subject: scene.background.prompt,
    charactersInShot: scene.charactersInShot,
    referenceCharacters: refs,
    templateId: EPIC_PHOTOREAL_TEMPLATE_ID,
  });
  assert.ok(prompt.includes(EPIC_STYLE_SUFFIX));
  assert.ok(!prompt.includes(STYLE_SUFFIX));
  assert.ok(prompt.includes('vertical 9:16 composition, no text'));
  const hanuman = refs.find((r) => r.id === 'hanuman')!;
  assert.ok(prompt.includes(hanuman.look));
  for (const ref of refs.filter((r) => r.id !== 'hanuman')) {
    assert.ok(!prompt.includes(ref.look), `${ref.id} must not be painted`);
  }
});

test('painting mode prompts are unchanged when no style is given', () => {
  const prompt = buildShotImagePrompt({
    subject: 'Hanuman flies over the ocean at dawn',
    charactersInShot: ['hanuman'],
    referenceCharacters: refs,
  });
  assert.ok(prompt.includes(STYLE_SUFFIX));
  assert.ok(!prompt.includes(EPIC_STYLE_SUFFIX));
});

test('a painting suffix in the script is stripped and rebuilt as photoreal', () => {
  const prompt = finalizeShotPrompt({
    source: `Angad climbing a wet cliff, ${STYLE_SUFFIX}, vertical 9:16 composition, no text`,
    charactersInShot: ['angad'],
    referenceCharacters: refs,
    templateId: EPIC_PHOTOREAL_TEMPLATE_ID,
  });
  assert.ok(prompt.includes(EPIC_STYLE_SUFFIX));
  assert.ok(!prompt.includes('devotional painting'));
  assert.match(prompt, /top 18%/);
  // And the reverse: an epic suffix does not leak into painting mode.
  assert.ok(!promptBody(`A cliff, ${EPIC_STYLE_SUFFIX}, no text`).includes('photorealistic'));
});

test('character master prompt is photoreal with anatomy lock', () => {
  const master = buildCharacterMasterPrompt(refs[0], EPIC_PHOTOREAL_TEMPLATE_ID);
  assert.ok(master.includes(EPIC_CHARACTER_STYLE_BLOCK));
  assert.match(master, /anatomically correct/);
  assert.match(master, /no extra limbs/);
  assert.ok(!master.includes('devotional painting'));
});

test('negative prompts ban the opposite look in each mode', () => {
  const epic = negativePromptFor(EPIC_PHOTOREAL_TEMPLATE_ID);
  assert.match(epic, /painting/);
  assert.match(epic, /extra limbs/);
  assert.ok(!/photo-realistic/.test(epic));
  const painting = negativePromptFor('devotional');
  assert.match(painting, /photo-realistic render/);
  assert.match(negativePromptFor(EPIC_PHOTOREAL_TEMPLATE_ID, true), /people/);
});

test('epic motion prompt carries body action, physical camera and anatomy lock', () => {
  const motion = buildMotionPrompt({
    imagePrompt: 'Angad climbing a rain-wet cliff face, mist in the gorge below',
    camera: 'tracking',
    characterCount: 1,
    templateId: EPIC_PHOTOREAL_TEMPLATE_ID,
  });
  assert.match(motion, /climbs with powerful/);
  assert.match(motion, /camera tracks alongside/);
  assert.match(motion, /photorealistic live-action motion/);
  assert.match(motion, /no morphing, no extra limbs/);
  assert.ok(!/slow and smooth/.test(motion));
});

test('painting motion prompt is unchanged', () => {
  const motion = buildMotionPrompt({
    imagePrompt: 'Mist over a temple at dawn',
    camera: 'slow-zoom-in',
    characterCount: 1,
  });
  assert.match(motion, /slow and smooth/);
  assert.match(motion, /face and outfit unchanged/);
});

test('Kishkindha sample script passes the epic validator and fails painting length rules', () => {
  assert.equal(kishkindha.templateId, EPIC_PHOTOREAL_TEMPLATE_ID);
  const issues = validateDevotionalScript({
    scenes: kishkindha.scenes,
    referenceCharacters: refs,
    templateId: kishkindha.templateId,
  });
  assert.deepEqual(issues, []);
  const total = kishkindha.scenes.reduce((a: number, s: any) => a + s.durationMs, 0) / 1000;
  assert.ok(total > 35 && total <= 60, `total ${total}s is an epic-length reel`);
  // The same script under painting rules warns about length — the modes differ.
  const paintingIssues = validateDevotionalScript({
    scenes: kishkindha.scenes,
    referenceCharacters: refs,
    templateId: 'devotional',
  });
  assert.ok(paintingIssues.some((i) => /Total length/.test(i.message)));
});

test('epic stories are recognised as cinematic devotional throughout the pipeline', () => {
  assert.ok(isCinematicDevotional({ templateId: EPIC_PHOTOREAL_TEMPLATE_ID, referenceCharacters: refs }));
  assert.ok(isDevotionalShot(EPIC_PHOTOREAL_TEMPLATE_ID, { charactersInShot: ['hanuman'] }));
  assert.ok(allowsPeopleInScene(EPIC_PHOTOREAL_TEMPLATE_ID, 3, { charactersInShot: ['hanuman'] }));
  assert.match(devotionalScriptHint(EPIC_PHOTOREAL_TEMPLATE_ID), /Photoreal Epic Reel/);
  assert.match(devotionalScriptHint('devotional'), /Cinematic Devotional Reel/);
});

test('Flow background prompt path produces a photoreal prompt and negative', () => {
  const story = {
    aspectRatio: '9:16',
    productionConfig: { renderSettings: { templateId: EPIC_PHOTOREAL_TEMPLATE_ID } } as any,
  };
  const scene = {
    sceneId: 'k4', id: 'k4', number: 4, order: 4, title: kishkindha.scenes[3].title,
    narration: '', visualPrompt: kishkindha.scenes[3].background.prompt, cameraDirection: '',
    aspectRatio: '9:16', hasBackground: false, backgroundUrl: null, backgroundImageId: null,
    animationData: { charactersInShot: kishkindha.scenes[3].charactersInShot },
  } as any;
  const result = GenerationPromptService.buildSceneBackgroundPrompt(story, scene, undefined, undefined, {
    referenceCharacters: refs,
  });
  assert.ok(result.prompt.includes(EPIC_STYLE_SUFFIX));
  assert.match(result.negativePrompt || '', /painting/);
  assert.equal(result.aspectRatio, '9:16');
});

test('Flow scene-video request carries the epic motion prompt', () => {
  const request = buildFlowSceneVideoRequest({
    scene: {
      sceneId: 'k2',
      storyId: 'story-1',
      imageUrl: '/storage/images/k2.png',
      visualPrompt: kishkindha.scenes[1].background.prompt,
      cameraDirection: kishkindha.scenes[1].camera,
      animationData: { charactersInShot: kishkindha.scenes[1].charactersInShot },
    },
    story: { storyId: 'story-1', visualBible: { referenceCharacters: refs } },
    templateId: EPIC_PHOTOREAL_TEMPLATE_ID,
  });
  assert.equal(request.mediaType, 'video');
  assert.equal(request.aspectRatio, '9:16');
  assert.match(request.prompt, /photorealistic live-action motion/);
  assert.match(request.prompt, /climbs with powerful/);
});
