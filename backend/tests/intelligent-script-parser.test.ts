import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  StoryImporterService,
  isReservedMetadataKey,
  cleanSpeakerName,
  normalizeOverlayType,
  normalizeCharacterAction,
  matchSceneHeader,
  mapEmotionToDirectionAndExpression,
  resolveDefaultVoiceForCharacter,
} from '../src/services/story-generation/story-importer.service.js';
import {
  prisma,
  createStory,
  getStoryByStoryId,
  getScenesByStoryId,
  getCharacterByName,
} from '../src/services/database/database.service.js';
import { randomUUID } from 'crypto';

const HINDI_WEATHER_TEST_SCRIPT = `# धरती के मौसम के चार रंग
Language: Hindi
Target Duration: 90s
Logline: हमारी प्यारी धरती बच्चों को चारों ऋतुओं के रंग और रहस्य सिखाती है।
Lesson: हर मौसम का अपना विशेष महत्व और सौंदर्य होता है।

## Scene 1: गर्मी का कमाल!
Duration: 22 seconds
Background Prompt: Create a cinematic 3D storybook summer meadow with green hills, distant mountains, golden sunlight, lush trees near the sides and a clear blue sky. Keep the central foreground open for a separately animated Earth character. Environment only. No characters, text, captions, logos or watermarks. Vertical 9:16 composition.
Opening Caption: कभी गर्मी, कभी बारिश… ऐसा क्यों?
Narration: बच्चों, क्या तुमने सोचा है कि मौसम क्यों बदलते रहते हैं? चलो, हमारी प्यारी धरती से इसका रहस्य सुनते हैं!
Earth dialogue — surprised, playful: "नमस्ते नन्हे दोस्तों! मैं तुम्हारी प्यारी धरती हूँ। देखो, सूरज की सुनहरी किरणें कितनी तेज़ी से चमक रही हैं!"
Earth Speaking Emotion: Surprised, playful, then curious.
Earth Facial Expression: Raised eyebrows at the beginning, friendly smile at the end.
Character Action: Earth floats gently, looks toward the sun and gestures toward the landscape.
Effects: sunshine_rays, heat_shimmer

## Scene 2: मानसून की मस्ती!
Duration: 23 seconds
Background Prompt: Create a cinematic 3D storybook illustration of a lush Indian countryside valley, a flowing river, deep green hills, dramatic monsoon clouds, wet ground and distant mist. Leave the central foreground open for a separately animated Earth character. Environment only, no characters, text, captions, logos or watermarks. Vertical 9:16 composition. Do not include dense animated rain particles in the image.
Narration: भारत के कई हिस्सों में मानसून बारिश लेकर आता है। यह बारिश खेती, नदियों और पेड़-पौधों के लिए बहुत जरूरी है।
Earth dialogue — amazed, enthusiastic: "अरे वाह! देखो काले-काले बादल घिर आए और झमाझम बारिश शुरू हो गई! पेड़-पौधे कितने खुश हैं!"
Earth Speaking Emotion: Amazed, enthusiastic, then concerned.
Earth Facial Expression: Excited smile changes to a worried expression during the flood warning.
Character Action: Earth looks up at the clouds, gestures toward the river and then raises a hand as a warning.
Effects: rain, moving_clouds, water_splashes

## Scene 3: पतझड़ के रंग!
Duration: 20 seconds
Background Prompt: Create a cinematic 3D storybook autumn forest with orange, yellow and golden trees, a winding path, warm sunlight and distant hills. Place larger trees near the edges and leave the central foreground open for a separately animated Earth character. Fallen leaves may appear on the ground, but do not show flying leaves. No characters, text, captions, logos or watermarks. Vertical 9:16 composition.
Narration: कुछ जगहों पर शरद ऋतु में पेड़ों के पत्ते रंग बदलते हैं और धीरे-धीरे गिरने लगते हैं।
Earth dialogue — curious, delighted: "देखो दोस्तों! चारों तरफ सुनहरे और लाल पत्ते उड़ रहे हैं। प्रकृति अपने पुराने कपड़े बदल रही है!"
Earth Speaking Emotion: Curious, delighted and warm.
Earth Facial Expression: Amazed eyes, a gentle smile and a happy expression at the end.
Character Action: Earth follows a falling leaf with her eyes and points toward the colorful trees.
Effects: sunshine_rays, heat_shimmer, falling_leaves, flying_birds

## Scene 4: सर्दी का रहस्य!
Duration: 23 seconds
Background Prompt: Create a peaceful cinematic 3D storybook winter landscape with snow-covered mountain peaks, evergreen pine trees, a pale-blue sky and soft sunlight reflecting on the snow. Keep the central foreground open for a separately animated Earth character. Do not include dense snowfall particles, characters, text, captions, logos or watermarks. Vertical 9:16 composition.
Narration: सर्दियों में कई जगह तापमान गिरता है। बहुत ठंडे इलाकों में बर्फ भी गिर सकती है।
Earth dialogue — playful, excited: "ब्र्र्र! कितनी ठंडी हवा है! पर बर्फ की सफेद चादर में पहाड़ कितने खूबसूरत लग रहे हैं ना?"
Closing Dialogue: "तो प्यारे दोस्तों, चारों मौसम मिलकर हमारी धरती को जीवन और खुशियां देते हैं!"
Earth Speaking Emotion: Playful, curious, then excited and happy.
Earth Facial Expression: Playful shiver, thoughtful expression, followed by a broad smile.
Character Action: Earth shivers playfully, points toward the snowy mountains and looks toward the viewer at the end.
Effects: snowfall, fog_mist
`;

test('Intelligent Script Parser - Parse 4-Scene Hindi Weather Script with 100% Precision', () => {
  const parsed = StoryImporterService.parseScriptForDraft(HINDI_WEATHER_TEST_SCRIPT, {
    language: 'Hindi',
  });

  assert.equal(parsed.title, 'धरती के मौसम के चार रंग');
  assert.equal(parsed.language, 'Hindi');
  assert.equal(parsed.scenes.length, 4, 'Must have exactly 4 scenes');

  // Verify Scene 1: गर्मी का कमाल!
  const sc1 = parsed.scenes[0];
  assert.equal(sc1.title, 'गर्मी का कमाल!');
  assert.equal(sc1.durationSeconds, 22);
  assert.ok(sc1.visualPrompt.includes('summer meadow'));
  assert.equal(sc1.narration, 'बच्चों, क्या तुमने सोचा है कि मौसम क्यों बदलते रहते हैं? चलो, हमारी प्यारी धरती से इसका रहस्य सुनते हैं!');
  assert.equal(sc1.dialogue.length, 1);
  assert.equal(sc1.dialogue[0].characterName, 'Earth');
  assert.equal(sc1.dialogue[0].text, 'नमस्ते नन्हे दोस्तों! मैं तुम्हारी प्यारी धरती हूँ। देखो, सूरज की सुनहरी किरणें कितनी तेज़ी से चमक रही हैं!');
  assert.equal(sc1.dialogue[0].emotion, 'Surprised, playful, then curious.');
  assert.equal(sc1.dialogue[0].voice, 'hf_alpha', 'Earth must use female Hindi voice hf_alpha');
  assert.equal(sc1.characterActions[0].action, 'point');
  const sc1Effects = sc1.suggestedOverlays.map((o) => o.type);
  assert.ok(sc1Effects.includes('sunshine_rays'));
  assert.ok(sc1Effects.includes('heat_shimmer'));

  // Verify Scene 2: मानसून की मस्ती!
  const sc2 = parsed.scenes[1];
  assert.equal(sc2.title, 'मानसून की मस्ती!');
  assert.equal(sc2.durationSeconds, 23);
  assert.ok(sc2.visualPrompt.includes('countryside valley'));
  assert.ok(sc2.narration.includes('मानसून बारिश लेकर आता है'));
  assert.equal(sc2.dialogue.length, 1);
  assert.equal(sc2.dialogue[0].characterName, 'Earth');
  assert.ok(sc2.dialogue[0].text.includes('काले-काले बादल घिर आए'));
  assert.equal(sc2.dialogue[0].voice, 'hf_alpha');
  const sc2Effects = sc2.suggestedOverlays.map((o) => o.type);
  assert.ok(sc2Effects.includes('rain'));
  assert.ok(sc2Effects.includes('moving_clouds'));
  assert.ok(sc2Effects.includes('water_splashes'));

  // Verify Scene 3: पतझड़ के रंग!
  const sc3 = parsed.scenes[2];
  assert.equal(sc3.title, 'पतझड़ के रंग!');
  assert.equal(sc3.durationSeconds, 20);
  assert.ok(sc3.visualPrompt.includes('autumn forest'));
  assert.ok(sc3.narration.includes('पेड़ों के पत्ते रंग बदलते हैं'));
  assert.equal(sc3.dialogue.length, 1);
  assert.equal(sc3.dialogue[0].characterName, 'Earth');
  assert.ok(sc3.dialogue[0].text.includes('सुनहरे और लाल पत्ते उड़ रहे हैं'));
  assert.equal(sc3.dialogue[0].voice, 'hf_alpha');
  assert.equal(sc3.characterActions[0].action, 'point');
  const sc3Effects = sc3.suggestedOverlays.map((o) => o.type);
  assert.ok(sc3Effects.includes('falling_leaves'));
  assert.ok(sc3Effects.includes('flying_birds'));

  // Verify Scene 4: सर्दी का रहस्य!
  const sc4 = parsed.scenes[3];
  assert.equal(sc4.title, 'सर्दी का रहस्य!');
  assert.equal(sc4.durationSeconds, 23);
  assert.ok(sc4.visualPrompt.includes('winter landscape'));
  assert.ok(sc4.narration.includes('सर्दियों में कई जगह तापमान गिरता है'));
  assert.equal(sc4.dialogue.length, 2, 'Scene 4 has Earth dialogue and Closing Dialogue');
  assert.equal(sc4.dialogue[0].characterName, 'Earth');
  assert.ok(sc4.dialogue[0].text.includes('कितनी ठंडी हवा है'));
  assert.equal(sc4.dialogue[1].characterName, 'Earth', 'Closing dialogue must also map to Earth');
  assert.ok(sc4.dialogue[1].text.includes('चारों मौसम मिलकर हमारी धरती को जीवन और खुशियां देते हैं!'));
  assert.equal(sc4.characterActions[0].action, 'point');
  const sc4Effects = sc4.suggestedOverlays.map((o) => o.type);
  assert.ok(sc4Effects.includes('snowfall'));
  assert.ok(sc4Effects.includes('fog_mist'));

  // Verify character list contains only real characters, no ghost metadata
  for (const char of parsed.characters) {
    assert.equal(isReservedMetadataKey(char.name), false, `Ghost character detected: ${char.name}`);
  }
  const earthInChars = parsed.characters.find((c) => c.name === 'Earth');
  assert.ok(earthInChars, 'Earth must be present in parsed characters');
  assert.equal(earthInChars.voice, 'hf_alpha');
});

test('Intelligent Script Parser - Reserved Metadata and Speaker Normalization', () => {
  assert.equal(isReservedMetadataKey('Duration'), true);
  assert.equal(isReservedMetadataKey('Background Prompt'), true);
  assert.equal(isReservedMetadataKey('Earth Speaking Emotion'), true);
  assert.equal(isReservedMetadataKey('Character Action'), true);
  assert.equal(isReservedMetadataKey('Opening Caption'), true);
  assert.equal(isReservedMetadataKey('Closing Dialogue'), true);
  assert.equal(isReservedMetadataKey('Earth'), false);
  assert.equal(isReservedMetadataKey('Pip'), false);

  assert.equal(cleanSpeakerName('**Earth dialogue — surprised:**'), 'Earth');
  assert.equal(cleanSpeakerName('Earth dialogue'), 'Earth');
  assert.equal(cleanSpeakerName('धरती संवाद'), 'Earth');
  assert.equal(cleanSpeakerName('Pip the bear'), 'Pip');

  assert.equal(normalizeOverlayType('Sunshine Rays'), 'sunshine_rays');
  assert.equal(normalizeOverlayType('falling_leaves'), 'falling_leaves');
  assert.equal(normalizeOverlayType('snowfall'), 'snowfall');
  assert.equal(normalizeOverlayType('heat_shimmer'), 'heat_shimmer');
  assert.equal(normalizeOverlayType('moving_clouds'), 'moving_clouds');

  assert.equal(normalizeCharacterAction('Earth points toward the colorful trees').action, 'point');
  assert.equal(normalizeCharacterAction('Earth floats gently, gestures toward the landscape').action, 'point');
  assert.equal(normalizeCharacterAction('Earth raises a hand as a warning').action, 'wave');
  assert.equal(normalizeCharacterAction('Earth walks across the meadow').action, 'walk');
});

test('Intelligent Script Parser - Import Draft Scenes into Database in Replace Mode', async () => {
  const testStoryId = `story-test-${Date.now()}`;
  await createStory({
    id: randomUUID(),
    storyId: testStoryId,
    title: 'धरती के मौसम के चार रंग',
    topic: 'Seasons',
    ageGroup: '4-7 years',
    audience: '4-7 years',
    genre: 'Educational',
    targetDuration: 90,
  });

  const parsed = StoryImporterService.parseScriptForDraft(HINDI_WEATHER_TEST_SCRIPT, {
    language: 'Hindi',
  });

  const savedScenes = await StoryImporterService.importDraftScenesToStory({
    storyId: testStoryId,
    scenes: parsed.scenes,
    importMode: 'replace',
    updateStoryMetadata: true,
    title: parsed.title,
    targetDurationSeconds: parsed.targetDurationSeconds,
    language: 'Hindi',
  });

  assert.equal(savedScenes.length, 4, 'Must save 4 scenes in DB');

  // Verify Scene 1
  const sc1 = savedScenes[0];
  assert.equal(sc1.title, 'गर्मी का कमाल!');
  assert.equal(sc1.narration, 'बच्चों, क्या तुमने सोचा है कि मौसम क्यों बदलते रहते हैं? चलो, हमारी प्यारी धरती से इसका रहस्य सुनते हैं!');
  assert.ok(sc1.animationData);
  assert.equal(sc1.animationData.dialogueLines.length, 1);
  assert.equal(sc1.animationData.dialogueLines[0].characterName, 'Earth');
  assert.equal(sc1.animationData.dialogueLines[0].voice, 'hf_alpha', 'Earth dialogue must have hf_alpha voice');
  assert.equal(sc1.animationData.animationClips[0].action, 'point');

  // Verify Scene 4
  const sc4 = savedScenes[3];
  assert.equal(sc4.title, 'सर्दी का रहस्य!');
  assert.equal(sc4.animationData.dialogueLines.length, 2);
  assert.equal(sc4.animationData.dialogueLines[0].characterName, 'Earth');
  assert.equal(sc4.animationData.dialogueLines[1].characterName, 'Earth');
  assert.equal(sc4.animationData.dialogueLines[0].voice, 'hf_alpha');
  assert.equal(sc4.animationData.dialogueLines[1].voice, 'hf_alpha');

  // Verify no ghost characters were created in DB
  const ghostChars = await (prisma as any).character.findMany({
    where: {
      name: {
        in: [
          'Duration',
          'Background Prompt',
          'Opening Caption',
          'Earth Speaking Emotion',
          'Earth Facial Expression',
          'Character Action',
          'Closing Dialogue',
        ],
      },
    },
  });
  assert.equal(ghostChars.length, 0, 'No ghost characters should exist in the database');

  // Cleanup test story
  const createdScenes = await (prisma as any).scene.findMany({ where: { storyId: testStoryId }, select: { sceneId: true } });
  const ids = createdScenes.map((s: any) => s.sceneId);
  await (prisma as any).scene.deleteMany({ where: { sceneId: { in: ids } } });
  await (prisma as any).storyCharacter.deleteMany({ where: { storyId: testStoryId } });
  await (prisma as any).story.deleteMany({ where: { storyId: testStoryId } });
});

// Speaker-attribution regressions: label filtering must not reject real names,
// and narrator/unknown lines must not be confused with the previous character.
test('Speaker attribution preserves names containing voice-over label fragments', async () => {
  const { IntelligentScriptParser } = await import('../src/services/story-generation/parser/intelligent-script-parser.js');
  const ir = IntelligentScriptParser.parse(`# Title: Devon Voice Test
Language: English

## Characters
- Devon (Protagonist): A curious explorer.
- Maya (Friend): A cheerful friend.

## Scene 1: The Garden
Devon: My voice belongs to me.
Maya: I agree, Devon.
`);

  assert.equal(ir.scenes.length, 1);
  assert.deepEqual(ir.scenes[0].dialogue.map((line) => line.characterName), ['Devon', 'Maya']);
  assert.equal(ir.scenes[0].dialogue[0].text, 'My voice belongs to me.');
  assert.equal(ir.scenes[0].dialogue[1].text, 'I agree, Devon.');
});

test('Explicit narrator voice-over stays a narrator line and is never assigned to a character', async () => {
  const { IntelligentScriptParser } = await import('../src/services/story-generation/parser/intelligent-script-parser.js');
  const ir = IntelligentScriptParser.parse(`# Title: Narrator Voice Test
Language: English

## Characters
- Devon (Protagonist): A curious explorer.

## Scene 1: The Garden
NARRATOR (V.O.)
The garden was quiet before sunrise.
Devon: Then the birds began to sing.
`);

  const narratorLine = ir.scenes[0].dialogue.find((line) => line.speakerType === 'narrator');
  assert.ok(narratorLine);
  assert.match(narratorLine.text, /The garden was quiet before sunrise/);

  const characterLines = ir.scenes[0].dialogue.filter((line) => line.speakerType === 'character');
  assert.deepEqual(characterLines.map((line) => line.characterName), ['Devon']);
  assert.match(characterLines[0].text, /birds began to sing/);
});

test('Unlabelled quoted dialogue does not inherit the preceding character speaker', async () => {
  const { IntelligentScriptParser } = await import('../src/services/story-generation/parser/intelligent-script-parser.js');
  const ir = IntelligentScriptParser.parse(`# Title: Unlabelled Speaker Test
Language: English

## Characters
- Devon (Protagonist): A curious explorer.

## Scene 1: The Garden
Devon: I found something interesting.
"Who is there?"
`);

  assert.equal(ir.scenes[0].dialogue.length, 1);
  assert.equal(ir.scenes[0].dialogue[0].characterName, 'Devon');
  assert.match(ir.scenes[0].narration, /Who is there/);
  assert.ok(ir.warnings.some((warning) => warning.code === 'UNRESOLVED_SPEAKER'));
});

test('Canonical JSON separates explicit narrator and flags missing speaker metadata', async () => {
  const { IntelligentScriptParser } = await import('../src/services/story-generation/parser/intelligent-script-parser.js');
  const ir = IntelligentScriptParser.parse(JSON.stringify({
    schemaVersion: '1.0',
    story: { title: 'Canonical Speaker Test', language: 'English' },
    characters: [{ characterKey: 'devon', name: 'Devon', description: 'Explorer' }],
    scenes: [{
      sceneNumber: 1,
      title: 'The Garden',
      charactersPresent: ['devon'],
      dialogue: [
        { speakerKey: 'devon', text: 'I found something.' },
        { speaker: 'Narrator', text: 'The sun began to rise.' },
        { text: 'An unassigned line must not become Devon.' }
      ]
    }]
  }));

  const characterLines = ir.scenes[0].dialogue.filter((line) => line.speakerType === 'character');
  const narratorLines = ir.scenes[0].dialogue.filter((line) => line.speakerType === 'narrator');
  assert.deepEqual(characterLines.map((line) => line.characterName), ['Devon']);
  assert.ok(narratorLines.some((line) => /The sun began to rise/.test(line.text)));
  assert.match(ir.scenes[0].narration, /An unassigned line must not become Devon/);
  assert.ok(ir.warnings.some((warning) => warning.code === 'UNRESOLVED_SPEAKER'));
});


test('Inline dialogue lines preserve declared character and narrator speaker attribution', async () => {
  const { IntelligentScriptParser } = await import('../src/services/story-generation/parser/intelligent-script-parser.js');
  const ir = IntelligentScriptParser.parse(`# Title: Inline Dialogue Test
Language: English

## Characters
- Pip (Protagonist): A curious bear cub.
- Maya (Companion): A thoughtful explorer.

## Scene 1: The Hidden Door
Pip: I think this door is hiding a secret.
Maya Dialogue — surprised, curious: Look at the tiny golden symbol!
NARRATOR (V.O.)
Behind the old tree, a small door began to glow.
`);

  assert.equal(ir.scenes.length, 1);
  assert.deepEqual(ir.scenes[0].dialogue.map((line) => line.characterName), ['Pip', 'Maya', 'Narrator']);
  assert.deepEqual(ir.scenes[0].dialogue.map((line) => line.speakerType), ['character', 'character', 'narrator']);
  assert.match(ir.scenes[0].dialogue[0].text, /hiding a secret/);
  assert.match(ir.scenes[0].dialogue[1].text, /golden symbol/);
  assert.match(ir.scenes[0].dialogue[2].text, /old tree/);
});

test('Fenced canonical JSON is parsed through the same strict speaker validation path', async () => {
  const { IntelligentScriptParser } = await import('../src/services/story-generation/parser/intelligent-script-parser.js');
  const canonical = {
    schemaVersion: '1.0',
    story: { title: 'Fenced JSON Test', language: 'English', platform: 'YouTube Shorts', targetDurationSeconds: 20 },
    characters: [{ characterKey: 'pip', name: 'Pip', description: 'A bear cub' }],
    scenes: [{
      sceneNumber: 1,
      title: 'The Garden',
      charactersPresent: ['pip'],
      dialogue: [{ speakerKey: 'pip', text: 'The flowers are opening.' }],
      cameraDirection: 'Gentle push-in',
    }],
  };
  const ir = IntelligentScriptParser.parse(['```json', JSON.stringify(canonical), '```'].join('\n'));
  assert.equal(ir.title, 'Fenced JSON Test');
  assert.equal(ir.platform, 'YouTube Shorts');
  assert.equal(ir.scenes[0].dialogue[0].characterName, 'Pip');
  assert.equal(ir.scenes[0].cameraDirection, 'Gentle push-in');
});

test('Short-form metadata and scene production instructions survive parse and estimated scene timing fits target', async () => {
  const { IntelligentScriptParser } = await import('../src/services/story-generation/parser/intelligent-script-parser.js');
  const ir = IntelligentScriptParser.parse(`# Title: The Little Light
Language: English
Platform: YouTube Shorts
Aspect Ratio: 9:16
Target Audience: Families and children
Target Duration: 30s
Hook: What would you do if a tiny star fell into your garden?
Call To Action: Share this story with a friend.

## Characters
- Pip (Protagonist): A curious bear cub.

## Scene 1: A Strange Glow
Duration: 5s
Camera Direction: Close-up, slow push-in
Transition: Cut to
Opening Caption: A tiny star just landed!
On-Screen Text: WATCH WHAT HAPPENS NEXT
Sound Effects: magical sparkle, soft whoosh
Music: playful orchestral pizzicato
Lighting: warm golden glow
Weather: calm clear evening
Pacing: fast opening, visual reveal in the first seconds
Narration: One quiet evening, Pip noticed a tiny light in the grass.
Pip: Hello there, little light!

## Scene 2: A New Friend
Visual Prompt: A moonlit storybook garden with a glowing patch of flowers.
Narration: The tiny star was afraid, but Pip gently helped it find its way home.
Pip: You are not alone. I will help you!
`);

  assert.equal(ir.platform, 'YouTube Shorts');
  assert.equal(ir.aspectRatio, '9:16');
  assert.equal(ir.targetAudience, 'Families and children');
  assert.match(ir.hook || '', /tiny star/);
  assert.match(ir.callToAction || '', /Share this story/);
  assert.equal(ir.scenes[0].cameraDirection, 'Close-up, slow push-in');
  assert.equal(ir.scenes[0].transition, 'Cut to');
  assert.deepEqual(ir.scenes[0].soundEffects, ['magical sparkle', 'soft whoosh']);
  assert.deepEqual(ir.scenes[0].musicCues, ['playful orchestral pizzicato']);
  assert.deepEqual(ir.scenes[0].captions, ['A tiny star just landed!']);
  assert.deepEqual(ir.scenes[0].onScreenText, ['WATCH WHAT HAPPENS NEXT']);
  assert.equal(ir.scenes[0].lighting, 'warm golden glow');
  assert.equal(ir.scenes[0].weather, 'calm clear evening');
  assert.equal(ir.scenes[0].pacing, 'fast opening, visual reveal in the first seconds');
  assert.equal(ir.scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0), 30);
  assert.equal(ir.scenes[0].durationSeconds, 5, 'explicit scene duration must not be rewritten');
});

test('Unassigned actions in multi-character scenes are warned and never assigned to an arbitrary speaker', async () => {
  const { IntelligentScriptParser } = await import('../src/services/story-generation/parser/intelligent-script-parser.js');
  const ir = IntelligentScriptParser.parse(`# Title: Ambiguous Action
Language: English

## Characters
- Pip (Protagonist): A bear cub.
- Maya (Companion): An explorer.

## Scene 1: The Garden
Characters Present: Pip, Maya
Character Action: turns around and waves excitedly
Pip: Are you ready?
`);

  assert.ok(ir.warnings.some((warning) => warning.code === 'UNRESOLVED_ACTION_ACTOR'));
  assert.ok(ir.scenes[0].sceneNotes?.some((note) => /Unassigned character action/.test(note)));
  assert.equal(ir.scenes[0].characterActions.some((action) => !action.characterName), false);
  assert.deepEqual(
    ir.scenes[0].characterActions.map((action) => action.characterName).sort(),
    ['Maya', 'Pip'],
  );
});

test('Accented Latin character names are supported in cast rosters and inline dialogue', async () => {
  const { IntelligentScriptParser } = await import('../src/services/story-generation/parser/intelligent-script-parser.js');
  const ir = IntelligentScriptParser.parse(`# Title: The New Friend
Language: English

## Characters
- Élodie (Protagonist): A brave young inventor.

## Scene 1: The Workshop
Élodie: Bonjour, little robot!
`);

  assert.equal(ir.characters.some((character) => character.name === 'Élodie'), true);
  assert.equal(ir.scenes[0].dialogue[0]?.characterName, 'Élodie');
  assert.equal(ir.scenes[0].dialogue[0]?.speakerType, 'character');
});



test('Cast aliases, numbered roster entries, plain CAST header and compound character actions are parsed in order', async () => {
  const { IntelligentScriptParser, parseCharacterActionSequence, parseCharacterRosterEntry } = await import('../src/services/story-generation/parser/intelligent-script-parser.js');
  const rosterEntry = parseCharacterRosterEntry('1. Pip (Protagonist; aka Pippin): A curious bear cub');
  assert.equal(rosterEntry?.name, 'Pip');
  assert.ok(rosterEntry?.aliases.includes('Pippin'));

  const sequence = parseCharacterActionSequence('walks to the gate, turns around and waves goodbye');
  assert.deepEqual(sequence.steps.map((step) => step.action), ['walk', 'turn', 'wave']);

  const hindiSequence = parseCharacterActionSequence('आगे चलता है, फिर मुड़ता है और हाथ हिलाता है');
  assert.deepEqual(hindiSequence.steps.map((step) => step.action), ['walk', 'turn', 'wave']);

  const ir = IntelligentScriptParser.parse([
    '# Title: The Hidden Gate',
    'Language: English',
    'Platform: Instagram',
    'Target Duration: 20s',
    '',
    'CAST:',
    '1. Pip (Protagonist; aka Pippin): A curious bear cub',
    'Maya — a thoughtful fox companion',
    '',
    '## Scene 1: The Garden Gate',
    'Characters Present: Pip, Maya',
    'Character Action (Pip): walks to the gate, turns around and waves.',
    'Pippin: I found a secret!',
    'Maya: What is behind it?',
    'Pip runs across the garden. Maya looks toward the gate.',
    'The garden glows as the gate slowly opens.',
  ].join('\n'));

  assert.equal(ir.aspectRatio, '9:16', 'Instagram defaults to vertical short-form');
  assert.deepEqual(ir.characters.map((character) => character.name).sort(), ['Maya', 'Pip']);
  assert.deepEqual(
    ir.scenes[0].dialogue.map((line) => line.characterName),
    ['Pip', 'Maya'],
    'A declared alias must resolve to the canonical character without creating a duplicate',
  );
  assert.deepEqual(
    ir.scenes[0].characterActions.map((action) => action.action),
    ['walk', 'turn', 'wave', 'walk', 'idle'],
  );
  assert.match(ir.scenes[0].narration, /The garden glows as the gate slowly opens/);
  assert.equal(ir.warnings.some((warning) => warning.code === 'UNRESOLVED_SPEAKER'), false);
});

test('Canonical JSON uses aliases, accepts string charactersPresent and preserves sequential action beats', async () => {
  const { IntelligentScriptParser } = await import('../src/services/story-generation/parser/intelligent-script-parser.js');
  const ir = IntelligentScriptParser.parse(JSON.stringify({
    schemaVersion: '1.0',
    story: {
      title: 'The Forest Shortcut',
      language: 'English',
      platform: 'Instagram Reels',
      targetDurationSeconds: 24,
    },
    characters: [
      { id: 'pip-id', characterKey: 'pip', name: 'Pip', aliases: ['Pippin'], description: 'A curious bear cub' },
      { id: 'maya-id', characterKey: 'maya', name: 'Maya', description: 'A clever fox' },
    ],
    scenes: [
      {
        sceneNumber: '1',
        title: 'The Shortcut',
        durationSeconds: 24,
        charactersPresent: 'Pippin, Maya',
        narration: { text: 'The forest trail was quiet.' },
        dialogue: [
          { speaker: 'Pippin', text: 'This path looks shorter.' },
          { speakerKey: 'maya', text: 'Stay close to me.' },
        ],
        characterActions: [
          { actor: 'pip', action: 'walks forward, turns toward the camera, then waves' },
        ],
      },
    ],
  }));

  assert.equal(ir.aspectRatio, '9:16');
  assert.deepEqual(ir.scenes[0].charactersPresent, ['Pip', 'Maya']);
  assert.deepEqual(ir.scenes[0].dialogue.map((line) => line.characterName), ['Pip', 'Maya']);
  assert.deepEqual(ir.scenes[0].characterActions.map((action) => action.action), ['walk', 'turn', 'wave']);
  assert.equal(ir.scenes[0].narration, 'The forest trail was quiet.');
  assert.equal(ir.warnings.some((warning) => warning.code === 'UNRESOLVED_SPEAKER'), false);
});

test('Ambiguous cast aliases are reported and never guessed', async () => {
  const { IntelligentScriptParser } = await import('../src/services/story-generation/parser/intelligent-script-parser.js');
  const ir = IntelligentScriptParser.parse([
    '# Title: Alias Collision',
    'Language: English',
    '',
    '## Characters',
    '- Maya (aka May): A fox',
    '- Mabel (aka May): A rabbit',
    '',
    '## Scene 1: The Clearing',
    'May: I found it.',
  ].join('\n'));
  assert.equal(ir.scenes[0].dialogue.length, 0);
  assert.ok(ir.warnings.some((warning) => warning.code === 'AMBIGUOUS_SPEAKER_ALIAS'));
});




test('One shared action sentence is attributed to every declared character in a coordinated subject', () => {
  const ir = StoryImporterService.parseIntelligentScript([
    '# Title: The Bridge',
    'Language: English',
    '## Characters',
    '- Pip: A bear cub',
    '- Maya: A fox',
    '## Scene 1: The Bridge',
    'Pip and Maya run across the bridge.',
  ].join('\n'));

  assert.deepEqual(
    ir.scenes[0].characterActions.map((action) => action.characterName).sort(),
    ['Maya', 'Pip'],
  );
  assert.deepEqual(ir.scenes[0].characterActions.map((action) => action.action), ['walk', 'walk']);
});

test('Import-and-persist parser route uses the same canonical JSON semantics as draft import', () => {
  const structured = StoryImporterService.parseRawStoryText(JSON.stringify({
    story: { title: 'One Parser Path', language: 'English', platform: 'Instagram Reels', targetDurationSeconds: 18 },
    characters: [
      { name: 'Pip', aliases: ['Pippin'], description: 'A bear cub' },
      { name: 'Maya', description: 'A fox' },
    ],
    scenes: [{
      sceneNumber: '1',
      title: 'The Bridge',
      durationSeconds: 18,
      charactersPresent: 'Pippin, Maya',
      dialogue: [{ speaker: 'Pippin', text: 'This is the way!' }],
      characterActions: [{ actor: 'Pip', action: 'walks forward, turns toward the camera, then waves' }],
    }],
  }), { language: 'English' });

  assert.equal(structured.aspectRatio, '9:16');
  assert.deepEqual(
    structured.scenes[0].characterActions.map((action) => action.action),
    ['walk', 'turn', 'wave'],
  );
  assert.equal(structured.scenes[0].dialogue[0].characterName, 'Pip');
});



test('Cast aliases stay separate from character descriptions and resolve in coordinated scene presence', async () => {
  const { IntelligentScriptParser, parseCharacterRosterEntry } = await import('../src/services/story-generation/parser/intelligent-script-parser.js');
  const entry = parseCharacterRosterEntry('1. Pip (Protagonist; aka Pippin): A curious bear cub');
  assert.equal(entry?.name, 'Pip');
  assert.deepEqual(entry?.aliases, ['Pippin']);
  assert.equal(entry?.description, 'A curious bear cub');

  const ir = IntelligentScriptParser.parse([
    '# Title: The Secret Garden',
    'Language: English',
    'CAST:',
    '- Pip (Protagonist; aka Pippin): A curious bear cub',
    '- Maya (aka May): A clever fox',
    '',
    '## Scene 1: The Garden Gate',
    'Characters Present: Pippin and Maya',
    'Pippin: I found the hidden gate!',
    'May: Let us open it together.',
    'Pip runs to the gate. Maya watches the lock.',
  ].join('\n'));

  assert.deepEqual(ir.characters.map((character) => character.name), ['Pip', 'Maya']);
  assert.deepEqual(ir.scenes[0].charactersPresent, ['Pip', 'Maya']);
  assert.deepEqual(ir.scenes[0].dialogue.map((line) => line.characterName), ['Pip', 'Maya']);
  assert.deepEqual(ir.scenes[0].characterActions.map((action) => action.characterName), ['Pip', 'Maya']);
  assert.equal(ir.warnings.some((warning) => warning.code === 'UNRESOLVED_SPEAKER'), false);
});

test('Eye tracking is not misclassified as walking and gaze verbs remain neutral fallback actions', async () => {
  const { parseCharacterActionSequence, normalizeAnimationAction } = await import('../src/services/story-generation/parser/intelligent-script-parser.js');
  const tracking = parseCharacterActionSequence('Earth follows a falling leaf with her eyes and points toward the colorful trees');
  assert.deepEqual(tracking.steps.map((step) => step.action), ['point']);

  const gaze = parseCharacterActionSequence('looks around, watches the clouds and points toward the river');
  assert.deepEqual(gaze.steps.map((step) => step.action), ['point']);
  assert.equal(normalizeAnimationAction('looks around').action, 'idle');
  assert.equal(normalizeAnimationAction('watches the clouds').action, 'idle');
});

test('Canonical JSON supports nested casts, speaker objects, text dialogue, string actions, and reel hook/CTA placement', async () => {
  const { IntelligentScriptParser } = await import('../src/services/story-generation/parser/intelligent-script-parser.js');
  const ir = IntelligentScriptParser.parse(JSON.stringify({
    schemaVersion: '1.0',
    story: {
      title: 'The Two Friends',
      language: 'English',
      platform: 'Instagram Reels',
      targetDurationSeconds: 24,
      hook: 'Wait until you see what they find!',
      callToAction: 'Comment which friend was braver.',
      characters: [
        { id: 'pip-id', characterKey: 'pip', name: 'Pip', aliases: ['Pippin'], species: 'bear', description: 'A curious bear cub' },
        { id: 'maya-id', characterKey: 'maya', name: 'Maya', aliases: ['May'], species: 'fox', description: 'A clever fox' },
      ],
    },
    scenes: [{
      sceneNumber: '1',
      title: 'The Hidden Gate',
      durationMs: 9000,
      charactersPresent: 'Pippin and Maya',
      narration: { text: 'The friends discover a tiny gate in the garden.' },
      dialogue: [
        { speaker: { key: 'pippin', type: 'character' }, text: 'Look at this little door!' },
        'May: It must lead somewhere magical.',
      ],
      characterActions: 'Pip walks to the gate, turns toward the camera, then waves.',
      captions: 'A secret is hiding in the garden!',
      soundEffects: ['soft wind', 'magical chime'],
      musicCues: 'gentle adventure music',
      onScreenText: ['A tiny door. A huge mystery.'],
    }],
  }));

  assert.equal(ir.title, 'The Two Friends');
  assert.equal(ir.aspectRatio, '9:16');
  assert.deepEqual(ir.characters.map((character) => character.name), ['Pip', 'Maya']);
  assert.deepEqual(ir.scenes[0].charactersPresent, ['Pip', 'Maya']);
  assert.deepEqual(ir.scenes[0].dialogue.map((line) => line.characterName), ['Pip', 'Maya']);
  assert.deepEqual(ir.scenes[0].characterActions.map((action) => action.action), ['walk', 'turn', 'wave']);
  assert.equal(ir.scenes[0].durationSeconds, 9);
  assert.equal(ir.hook, 'Wait until you see what they find!');
  assert.ok(ir.scenes[0].captions.includes('A secret is hiding in the garden!'));
  assert.equal(ir.callToAction, 'Comment which friend was braver.');
  assert.ok(ir.scenes[0].soundEffects.includes('soft wind'));
  assert.ok(ir.scenes[0].musicCues.includes('gentle adventure music'));
  assert.equal(ir.warnings.some((warning) => warning.code === 'MISSING_SHORT_FORM_HOOK'), false);
  assert.equal(ir.warnings.some((warning) => warning.code === 'MISSING_CALL_TO_ACTION'), false);
});


test('Unsupported interactions inside compound action sentences are preserved and warned about', async () => {
  const { parseCharacterActionSequence, normalizeAnimationAction } = await import('../src/services/story-generation/parser/intelligent-script-parser.js');
  const sequence = parseCharacterActionSequence('Pip walks to Maya, hugs her, then waves goodbye');
  assert.deepEqual(sequence.steps.map((step) => step.action), ['walk', 'wave']);
  assert.ok(sequence.steps[0].description.includes('hugs her'));
  assert.equal(sequence.warning?.code, 'UNSUPPORTED_ACTION');

  const gaze = normalizeAnimationAction('follows a falling leaf with her eyes');
  assert.equal(gaze.action, 'idle');
  assert.equal(gaze.warning, undefined);
});

test('Canonical JSON reports alias collisions instead of resolving to the last cast member', async () => {
  const { IntelligentScriptParser } = await import('../src/services/story-generation/parser/intelligent-script-parser.js');
  const ir = IntelligentScriptParser.parse(JSON.stringify({
    story: {
      title: 'Alias Collision JSON',
      language: 'English',
      characters: [
        { name: 'Maya', aliases: ['May'], description: 'A fox' },
        { name: 'Mabel', aliases: ['May'], description: 'A rabbit' },
      ],
    },
    scenes: [{
      title: 'The Clearing',
      dialogue: [{ speaker: 'May', text: 'I found it.' }],
    }],
  }));

  assert.equal(ir.scenes[0].dialogue.length, 0);
  assert.ok(ir.warnings.some((warning) => warning.code === 'AMBIGUOUS_SPEAKER_ALIAS' && warning.severity === 'error'));
});

// Regression: the action-block sentence splitter was a double-escaped regex
// (/(?<=[.!?।])\s+|\n+/) that never split, so a prose sentence sharing a
// paragraph with character actions was dropped from the narration.
test('Action paragraph keeps prose sentences as narration alongside character actions', async () => {
  const { IntelligentScriptParser } = await import('../src/services/story-generation/parser/intelligent-script-parser.js');
  const ir = IntelligentScriptParser.parse(`# Title: Mixed Action Test
Language: English

## Characters
- Devon (Protagonist): A curious explorer.
- Maya (Friend): A cheerful friend.

## Scene 1: The Garden
Characters Present: - Devon, • Maya
The sun rises over the quiet hill. Devon waves at the sky. Maya jumps happily.
Devon: Hello Maya!
`);

  const scene = ir.scenes[0];
  assert.deepEqual(scene.charactersPresent, ['Devon', 'Maya']);
  assert.deepEqual(
    scene.characterActions.map((action) => `${action.characterName}:${action.action}`),
    ['Devon:wave', 'Maya:jump']
  );
  assert.equal(scene.narration, 'The sun rises over the quiet hill.');
});
