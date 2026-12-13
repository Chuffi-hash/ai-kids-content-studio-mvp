import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GenerationPromptService, allowsPeopleInScene } from '../src/services/google-flow/generation-prompt.service.js';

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
