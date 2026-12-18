import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GenerationPromptService, allowsPeopleInScene } from '../src/services/google-flow/generation-prompt.service.js';
import {
  composePainterlyEaselPrompt,
  extractPainterlySpecFromText,
  isAlreadyEaselOilPrompt,
} from '../src/services/google-flow/painterly-prompt.js';
import { PromptSynthesizer } from '../src/services/story-generation/parser/prompt-synthesizer.js';
import { ScenePromptV2Service } from '../src/services/story-generation/scene-prompt-v2.service.js';

function nostalgiaScene(): any {
  return {
    sceneId: 'scene-doordarshan',
    id: 'scene-doordarshan',
    number: 1,
    order: 0,
    title: 'दूरदर्शन की शाम',
    narration: 'दूरदर्शन की आवाज़ पूरे मोहल्ले में गूंजती थी। हम सब ज़मीन पर बैठ जाते थे।',
    visualPrompt: 'A 1990s Indian living room with an old CRT television, evening light',
    cameraDirection: 'Eye-level wide shot',
    aspectRatio: '9:16',
    hasBackground: false,
    backgroundUrl: null,
    backgroundImageId: null,
    location: 'Living room',
    characterIds: [],
    charactersInScene: [],
    animationData: {},
  };
}

test('people are allowed only for character-free stories in illustration formats', () => {
  assert.equal(allowsPeopleInScene('nostalgia-montage', 0, {}), true);
  assert.equal(allowsPeopleInScene('devotional', 0, undefined), true);
  assert.equal(allowsPeopleInScene('kids-story', 0, {}), false, 'kids stories composite characters');
  assert.equal(allowsPeopleInScene('moral-story', 0, {}), true, 'a narrated folk tale is painted');
  assert.equal(allowsPeopleInScene('moral-story', 3, {}), false, 'a folk tale with characters keeps empty plates');
  assert.equal(allowsPeopleInScene(undefined, 0, {}), false);
  assert.equal(allowsPeopleInScene('nostalgia-montage', 2, {}), false, 'story has characters');
  assert.equal(allowsPeopleInScene('motivation', 0, { characterInstances: [{ id: 'x' }] }), false, 'scene has characters');
});

test('with allowPeople the prompt asks for a complete moment and stops forbidding people', () => {
  const r = GenerationPromptService.buildSceneBackgroundPrompt({ aspectRatio: '9:16' }, nostalgiaScene(), undefined, undefined, { allowPeople: true });
  assert.match(r.prompt, /storybook scene illustration/);
  assert.match(r.prompt, /People \(and animals where natural\) may appear/);
  assert.match(r.prompt, /NO text, NO captions, NO logos, NO watermarks/);
  assert.doesNotMatch(r.prompt, /Environment only!|NO humans|character staging|independently animated characters/);
  assert.doesNotMatch(r.negativePrompt, /\bpeople\b|\bhumans\b|\bcharacters\b|\bperson\b/);
  assert.match(r.negativePrompt, /watermark/);
  assert.match(r.prompt, /9:16/);
});

test('without allowPeople the prompt is the unchanged empty background plate', () => {
  const r = GenerationPromptService.buildSceneBackgroundPrompt({ aspectRatio: '16:9' }, nostalgiaScene());
  assert.match(r.prompt, /storybook environment illustration/);
  assert.match(r.prompt, /Environment only! Empty scenic background plate/);
  assert.match(r.negativePrompt, /people, humans/);
});

test('a prompt rendered with people is recognised as provider output, not a user override', () => {
  const rendered = GenerationPromptService.buildSceneBackgroundPrompt({ aspectRatio: '9:16' }, nostalgiaScene(), undefined, undefined, { allowPeople: true }).prompt;
  const again = GenerationPromptService.buildSceneBackgroundPrompt({ aspectRatio: '9:16' }, nostalgiaScene(), rendered, undefined, { allowPeople: true }).prompt;
  assert.equal(again, rendered);
});

test('explicit backgroundMode overrides template defaults in both directions', () => {
  // Even kids-story with characters allows characters in scene artwork if user picks include_characters
  assert.equal(allowsPeopleInScene('kids-story', 2, {}, 'include_characters'), true);
  // Even poetic-painting / nostalgia excludes characters if user explicitly enforces environment_only plates
  assert.equal(allowsPeopleInScene('poetic-painting', 0, {}, 'environment_only'), false);
  assert.equal(allowsPeopleInScene('nostalgia-montage', 0, {}, 'environment_only'), false);
  // poetic-painting defaults to allowing characters inside artwork in auto mode
  assert.equal(allowsPeopleInScene('poetic-painting', 0, {}, 'auto'), true);
});

test('oil painting easel prompt preserves exact structure and excludes character bans', () => {
  const prompt = composePainterlyEaselPrompt(
    {
      subject: 'a lone astronaut',
      pose: 'seen from the side, reclining',
      symbolicObject: 'a single red rose',
      foreground: 'a bed of red flowers',
      backgroundColor: 'warm ochre-gold',
      subjectColor: 'charcoal-black',
      accentColor: 'crimson',
      mood: 'Melancholic, poetic, cinematic',
    },
    '9:16',
  );
  assert.match(prompt, /A photograph of a large textured oil painting on a wooden artist's easel in a dim studio/);
  assert.match(prompt, /holding a single red rose toward the empty space above/);
  assert.match(prompt, /Thick impasto oil paint, visible palette-knife strokes, canvas grain, cracked paint texture/);
  assert.match(prompt, /Soft cloudy warm ochre-gold background, dark charcoal-black figure, one saturated accent color crimson/);
  assert.equal(isAlreadyEaselOilPrompt(prompt), true);
  assert.doesNotMatch(prompt, /NO humans|No characters|Environment only/i);

  const built = GenerationPromptService.buildSceneBackgroundPrompt(
    { visualStyle: 'oil_painting_easel', genre: 'PoeticPainting', aspectRatio: '9:16' },
    {
      ...nostalgiaScene(),
      visualPrompt: prompt,
      animationData: { background: { mode: 'include_characters' } },
    },
    undefined,
    undefined,
    { allowPeople: true },
  );
  assert.ok(built.prompt.includes('wooden artist\'s easel'));
  assert.doesNotMatch(built.negativePrompt, /\bpeople\b|\bhumans\b|\bcharacters\b/);

  const parsedSlots = extractPainterlySpecFromText(
    'SUBJECT: a samurai\nPOSE: standing with back turned\nSYMBOLIC OBJECT: a paper lantern\nFOREGROUND: fallen autumn leaves\nBACKGROUND COLOR: dusty blue\nSUBJECT COLOR: obsidian\nACCENT: marigold',
  );
  assert.equal(parsedSlots.subject, 'a samurai');
  assert.equal(parsedSlots.pose, 'standing with back turned');
  assert.equal(parsedSlots.symbolicObject, 'a paper lantern');
  assert.equal(parsedSlots.foreground, 'fallen autumn leaves');
  assert.equal(parsedSlots.accentColor, 'marigold');
});

test('parser synthesizer and V2 service keep character-free plates strict when allowPeople is false and support painted characters when allowPeople is true', () => {
  const charFree = PromptSynthesizer.synthesizeBackgroundPrompt({
    explicitPrompt: 'A sunny forest clearing with a cottage.',
    aspectRatio: '16:9',
    allowPeople: false,
  });
  assert.match(charFree, /NO characters/i);

  const painted = PromptSynthesizer.synthesizeBackgroundPrompt({
    explicitPrompt: 'A lone figure in a weathered cloak standing with a paper lantern.',
    aspectRatio: '9:16',
    visualStyle: 'oil_painting_easel',
    allowPeople: true,
    paintingSpec: {
      subject: 'a girl in a raincoat',
      pose: 'standing in profile',
      symbolicObject: 'a glowing paper lantern',
      foreground: 'wet cobblestone reflections',
      backgroundColor: 'dusty blue',
      subjectColor: 'deep slate',
      accentColor: 'marigold',
    },
  });
  assert.match(painted, /wooden artist's easel/);
  assert.match(painted, /girl in a raincoat/);
  assert.doesNotMatch(painted, /NO characters|Environment only/i);

  const validPainted = ScenePromptV2Service.validatePrompt(painted, { allowPeople: true });
  assert.equal(validPainted.isValid, true, `unexpected V2 validation error: ${validPainted.warnings.join('; ')}`);
});
