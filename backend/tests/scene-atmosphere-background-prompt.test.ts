import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveSceneAtmosphere,
  describeAtmosphere,
  stripConflictingAtmosphere,
  tidyPromptText,
} from '../src/services/story-generation/scene-atmosphere.js';
import { GenerationPromptService } from '../src/services/google-flow/generation-prompt.service.js';
import { PromptSynthesizer } from '../src/services/story-generation/parser/prompt-synthesizer.js';
import {
  callChat,
  currentDescription,
  describerProviders,
  normalizeDescription,
  sceneDescriptionSourceHash,
  sceneDescriptionTextFromScene,
} from '../src/services/google-flow/scene-visual-describer.service.js';

const RAIN_NARRATION =
  'उसी शाम जंगल में अचानक तेज़ बारिश होने लगी। चारों तरफ़ अफ़रा-तफ़री मच गई और अँधेरा छा गया।';
const STALE_PROMPT =
  'Create a cinematic 3D storybook illustration of जंगल में मुसीबत. Cinematic 3D storybook animation, Pixar / Disney render style. Cinematic eye-level backdrop. 35mm storybook prime lens, soft depth of field. bright cheerful daylight, Rich natural colors, vibrant cheerful hues. Vertical 9:16 composition, open central foreground for character animation.';

function rainScene(overrides: Record<string, unknown> = {}) {
  return {
    sceneId: 'scene-rain',
    id: 'scene-rain',
    number: 1,
    order: 0,
    title: 'जंगल में मुसीबत',
    narration: RAIN_NARRATION,
    visualPrompt: STALE_PROMPT,
    cameraDirection: 'Eye-level wide shot',
    aspectRatio: '16:9',
    hasBackground: false,
    backgroundUrl: null,
    backgroundImageId: null,
    location: 'Scenic Outdoor Environment',
    timeOfDay: 'Bright Daytime',
    lighting: 'Soft Natural Ambient Light',
    weather: 'Clear & Sunny',
    environmentDescription: STALE_PROMPT,
    characterIds: [],
    charactersInScene: [{ id: 'c1', name: 'चिंटू' }],
    animationData: null,
    ...overrides,
  } as any;
}

test('Hindi narration gives evening, rain, darkness, a tense mood and a forest', () => {
  const atmosphere = deriveSceneAtmosphere({ primaryText: RAIN_NARRATION, secondaryText: STALE_PROMPT });
  assert.equal(atmosphere.timeOfDay, 'evening');
  assert.equal(atmosphere.weather, 'rain');
  assert.equal(atmosphere.dark, true);
  assert.equal(atmosphere.mood, 'tense');
  assert.equal(atmosphere.location, 'lush storybook forest');
  const text = describeAtmosphere(atmosphere);
  assert.match(text.sky, /no sun, no blue sky/);
  assert.ok(text.avoid.includes('clear blue sky'));
});

test('an older prompt\'s sunny boilerplate never outvotes the story; it only fills gaps', () => {
  const fromStaleOnly = deriveSceneAtmosphere({ primaryText: 'कहानी का दृश्य', secondaryText: 'A sunny meadow at night' });
  assert.equal(fromStaleOnly.weather, 'sunny');
  const story = deriveSceneAtmosphere({ primaryText: 'रात को तूफ़ान आया', secondaryText: 'bright cheerful daylight, sunny' });
  assert.equal(story.timeOfDay, 'night');
  assert.equal(story.weather, 'storm');
  const unknown = deriveSceneAtmosphere({ primaryText: 'भोलू और दादाजी बातें करते हैं' });
  assert.equal(unknown.weather, undefined, 'no weather is invented');
  assert.notEqual(describeAtmosphere(unknown).weather, 'Clear sunny weather');
});

test('a rain overlay on the scene means rain', () => {
  const atmosphere = deriveSceneAtmosphere({ primaryText: 'जंगल', overlays: ['rain'] });
  assert.equal(atmosphere.weather, 'rain');
});

test('conflicting sunny clauses are dropped and punctuation tidied', () => {
  const atmosphere = deriveSceneAtmosphere({ primaryText: RAIN_NARRATION });
  const cleaned = stripConflictingAtmosphere('Tall trees. bright cheerful daylight, Rich natural colors, vibrant cheerful hues. Mossy path.', atmosphere);
  assert.doesNotMatch(cleaned, /daylight|cheerful|vibrant/i);
  assert.match(cleaned, /Tall trees\. Rich natural colors\. Mossy path\./);
  assert.equal(tidyPromptText('A forest. . Wet ground , , mud .'), 'A forest. Wet ground, mud.');
});

test('the Flow background prompt for a rainy evening scene has no bright sky', () => {
  const scene = rainScene();
  // The editor sends the scene's stored prompt back as the override: it must not win.
  const result = GenerationPromptService.buildSceneBackgroundPrompt({ aspectRatio: '16:9' }, scene, STALE_PROMPT);
  assert.doesNotMatch(result.prompt, /bright cheerful daylight|Bright Daytime|Clear & Sunny|vibrant cheerful|Sunny Meadow/i);
  assert.doesNotMatch(result.prompt, /Vertical 9:16/, 'the stale vertical framing is gone from a 16:9 prompt');
  assert.match(result.prompt, /Weather: Heavy rain falling/);
  assert.match(result.prompt, /Time of day: Evening/);
  assert.match(result.prompt, /no sunshine and no bright blue sky/);
  assert.match(result.prompt, /illustration of Lush storybook forest/);
  assert.doesNotMatch(result.prompt, /\.\s*\.|,\s*,|\s[.,]/, 'no stray punctuation');
  assert.match(result.negativePrompt, /clear blue sky/);
  assert.match(result.prompt, /Environment only!/);
});

test('a prompt typed by a person still leads when the story names no weather', () => {
  const scene = rainScene({ narration: 'भोलू और दादाजी बातें करते हैं', title: 'बातचीत' });
  const result = GenerationPromptService.buildSceneBackgroundPrompt({ aspectRatio: '16:9' }, scene, 'A sunny morning meadow full of flowers');
  assert.match(result.prompt, /sunny morning meadow full of flowers/);
  assert.match(result.prompt, /Time of day: Morning/);
});

test('an AI description is used for the environment, kept consistent with the story', () => {
  const scene = rainScene({
    aiVisualDescription: {
      description: 'A dense jungle clearing with giant ferns and a muddy path. Rain streams down through the canopy.',
      details: ['fallen log', 'puddles'],
      palette: 'deep greens, slate grey',
      provider: 'pollinations',
      model: 'test',
      sourceHash: 'x',
      createdAt: '2026-12-05T00:00:00Z',
    },
  });
  const result = GenerationPromptService.buildSceneBackgroundPrompt({ aspectRatio: '16:9' }, scene, STALE_PROMPT);
  assert.match(result.prompt, /giant ferns and a muddy path/);
  assert.match(result.prompt, /Key details: fallen log, puddles/);
  assert.doesNotMatch(result.prompt, /Pixar|bright cheerful/i);
});

test('AI answers lose sentences about characters and sunshine the story does not have', () => {
  const input = { title: 'जंगल में मुसीबत', narration: RAIN_NARRATION, characterNames: ['चिंटू'] };
  const description = normalizeDescription(
    {
      description: 'A rain-soaked jungle clearing with dripping leaves and a muddy trail. A little boy runs through the rain. Bright sunshine breaks through, clear blue sky.',
      weather: 'sunny',
      details: ['muddy trail', 'चिंटू under a tree', 'dripping ferns'],
    },
    input,
    { provider: 'test', model: 'test', sourceHash: sceneDescriptionSourceHash(input) },
  );
  assert.ok(description);
  assert.match(description.description, /rain-soaked jungle clearing/);
  assert.doesNotMatch(description.description, /boy|sunshine|blue sky/i);
  assert.equal(description.weather, undefined);
  assert.deepEqual(description.details, ['muddy trail', 'dripping ferns']);
});

test('a stored description is reused only while the scene text is unchanged', () => {
  const scene = { title: 'जंगल में मुसीबत', narration: RAIN_NARRATION, visualPrompt: STALE_PROMPT };
  assert.equal(sceneDescriptionTextFromScene(scene).visualDirection, '', 'auto-written prompts are not sent');
  const stored = { description: 'A jungle in the rain at dusk.', sourceHash: sceneDescriptionSourceHash(sceneDescriptionTextFromScene(scene)) };
  assert.ok(currentDescription(stored, scene));
  assert.equal(currentDescription(stored, { ...scene, narration: 'सुबह की धूप' }), null);
});

test('the AI describer is off in unit tests unless configured, and auto order prefers a keyed API', () => {
  assert.deepEqual(describerProviders({ NODE_ENV: 'test' } as any), []);
  assert.deepEqual(describerProviders({ VISUAL_DESCRIBER_PROVIDER: 'off' } as any), []);
  assert.deepEqual(describerProviders({} as any), ['pollinations', 'ollama']);
  assert.deepEqual(
    describerProviders({ VISUAL_DESCRIBER_API_KEY: 'k', VISUAL_DESCRIBER_BASE_URL: 'https://api.groq.com/openai/v1' } as any),
    ['openai', 'pollinations', 'ollama'],
  );
  assert.deepEqual(
    describerProviders({ ANTHROPIC_API_KEY: 'sk-ant-test' } as any),
    ['claude', 'pollinations', 'ollama'],
    'Claude is the fallback when ANTHROPIC_API_KEY alone is set',
  );
  assert.deepEqual(
    describerProviders({ ANTHROPIC_API_KEY: 'sk-ant-test', VISUAL_DESCRIBER_API_KEY: 'k', VISUAL_DESCRIBER_BASE_URL: 'https://api.openai.com/v1' } as any),
    ['openai', 'claude', 'pollinations', 'ollama'],
    'OpenAI first, Claude second when both keys are set',
  );
  assert.deepEqual(describerProviders({ VISUAL_DESCRIBER_PROVIDER: 'claude' } as any), ['claude'], 'explicit claude provider');
});

test('the import synthesizer follows the story\'s weather and the story\'s format', () => {
  const prompt = PromptSynthesizer.synthesizeBackgroundPrompt({
    sceneTitle: 'जंगल में मुसीबत',
    sceneText: RAIN_NARRATION,
    aspectRatio: '16:9',
  });
  assert.doesNotMatch(prompt, /bright cheerful daylight|vibrant cheerful/i);
  assert.match(prompt, /Heavy rain falling/);
  assert.match(prompt, /16:9/);
  assert.doesNotMatch(prompt, /Vertical 9:16/);

  const plain = PromptSynthesizer.synthesizeBackgroundPrompt({ sceneTitle: 'Village square', aspectRatio: '16:9' });
  assert.doesNotMatch(plain, /bright cheerful daylight/);
  assert.match(plain, /soft natural daylight/);
});

test('stock phrases from an older auto-written prompt are removed, leaving the scene content', async () => {
  const { stripAutoPromptBoilerplate } = await import('../src/services/story-generation/scene-atmosphere.js');
  assert.equal(stripAutoPromptBoilerplate(STALE_PROMPT), 'जंगल में मुसीबत. bright cheerful daylight, vibrant cheerful hues.');
});

test('the editor prompt generator lights rain at dusk as a storm, not golden sunlight', async () => {
  const { LocationContinuityService } = await import('../src/services/story-generation/location-continuity.service.js');
  assert.equal(LocationContinuityService.detectTimeOfDay('उसी शाम जंगल में'), 'TWILIGHT');
  assert.equal(LocationContinuityService.detectTimeOfDay('अँधेरा छा गया'), 'NIGHT');
  assert.match(LocationContinuityService.resolveLighting('TWILIGHT', 'RAINY'), /stormy dusk/);
  assert.match(LocationContinuityService.resolveLighting('NIGHT', 'RAINY'), /stormy night/);
  assert.match(LocationContinuityService.resolveLighting('GOLDEN_HOUR', 'CLEAR'), /golden-hour sunlight/);
});

test('"depth of field" in an old prompt is not a place', () => {
  assert.equal(deriveSceneAtmosphere({ primaryText: 'बातचीत', secondaryText: '35mm lens, soft depth of field.' }).location, undefined);
  assert.equal(deriveSceneAtmosphere({ primaryText: 'खेत में' }).location, 'farm field');
});

test('describerProviders accepts GEMINI_API_KEY directly and callChat avoids retired 404 Gemini models and Pollinations temperature rejection', async () => {
  assert.deepEqual(
    describerProviders({ GEMINI_API_KEY: 'AIzaTestKey' } as any),
    ['openai', 'pollinations', 'ollama'],
  );

  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; body: any }> = [];
  try {
    globalThis.fetch = (async (url: any, init: any) => {
      const body = JSON.parse(String(init?.body || '{}'));
      calls.push({ url: String(url), body });
      if (body.model === 'gemini-flash-lite-latest') {
        return new Response(JSON.stringify({ error: { code: 503 } }), { status: 503 });
      }
      return new Response(
        JSON.stringify({
          model: body.model,
          choices: [{ message: { content: '{"finalPrompt":"Sunny clearing with mossy oaks and wildflowers.","setting":"clearing","timeOfDay":"morning","weather":"clear","lighting":"soft morning rays","corrections":[]}' } }],
        }),
        { status: 200 },
      );
    }) as any;

    // Even when VISUAL_DESCRIBER_MODEL is set to retired gemini-1.5-flash, active Gemini models run first.
    const geminiResult = await callChat('openai', 'sys', 'usr', {
      VISUAL_DESCRIBER_BASE_URL: 'https://generativelanguage.googleapis.com/v1beta/openai',
      VISUAL_DESCRIBER_API_KEY: 'test-gemini-key',
      VISUAL_DESCRIBER_MODEL: 'gemini-1.5-flash',
    } as any);
    assert.equal(geminiResult.model, 'gemini-3.5-flash-lite');
    assert.deepEqual(
      calls.map((c) => c.body.model),
      ['gemini-flash-lite-latest', 'gemini-3.5-flash-lite'],
    );
    assert.equal(calls[0].body.temperature, 0.4);

    // Pollinations must omit temperature so text.pollinations.ai does not return HTTP 400.
    calls.length = 0;
    const polliResult = await callChat('pollinations', 'sys', 'usr', {} as any);
    assert.equal(polliResult.model, 'openai');
    assert.equal('temperature' in calls[0].body, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
