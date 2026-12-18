import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { IntelligentScriptParser, normalizeSpeakingEmotion } from '../src/services/story-generation/parser/intelligent-script-parser.js';

const templateDir = path.resolve('../frontend/public/script-templates');
const backendSchemaPath = path.resolve('src/services/story-generation/script-schema/story-script.schema.json');

const codes = (warnings: Array<{ code: string }>) => warnings.map((warning) => warning.code);

function v2Script(overrides: { characters?: any[]; scenes?: any[] } = {}) {
  return {
    schemaVersion: '2.0',
    story: { title: 'Park Day', language: 'English', estimatedDurationSeconds: 20, aspectRatio: '16:9', visualStyle: '2D cartoon' },
    characters: overrides.characters ?? [
      { characterId: 'char_001', name: 'Devon', species: 'human', appearance: 'Boy with a blue cap', clothing: 'Green shirt', voice: { gender: 'male' } },
      { characterId: 'char_002', name: 'Maya', species: 'human', appearance: 'Girl with two braids', voice: { gender: 'female' } },
    ],
    scenes: overrides.scenes ?? [
      {
        sceneId: 'scene_001',
        sceneNumber: 1,
        title: 'Swings',
        durationSeconds: 20,
        location: 'Park',
        timeOfDay: 'Morning',
        sceneDescription: 'Devon invites Maya to the swings.',
        backgroundPrompt: 'A sunny park with empty swings and green grass, no people, no text',
        charactersPresent: ['char_001', 'char_002'],
        narration: 'It was a bright morning.',
        dialogueLines: [
          { dialogueId: 'dlg_001_01', speakerType: 'character', characterId: 'char_001', characterName: 'Devon', text: 'Let us play!', emotion: 'Joyful' },
          { dialogueId: 'dlg_001_02', speakerType: 'character', characterId: 'char_002', characterName: 'Maya', text: 'Race you there!', emotion: 'excited' },
        ],
        characterActions: [
          { characterId: 'char_002', animation: 'walk', action: 'Runs to the swings', startPosition: 'left', endPosition: 'center', facingDirection: 'right' },
        ],
        camera: { shotType: 'Close-up', movement: 'Slow push in' },
        transition: 'Cut',
      },
    ],
  };
}

test('Schema 2.0 template files are served to the editor and stay in sync with the backend schema', () => {
  const served = fs.readFileSync(path.join(templateDir, 'story-script.schema.json'), 'utf8');
  const canonical = fs.readFileSync(backendSchemaPath, 'utf8');
  assert.equal(served.replace(/\r\n/g, '\n'), canonical.replace(/\r\n/g, '\n'));
  const schema = JSON.parse(canonical);
  assert.deepEqual(schema.properties.schemaVersion.enum, ['2.0']);
  const template = fs.readFileSync(path.join(templateDir, 'ai-story-script-template.md'), 'utf8');
  for (const placeholder of ['{{LANGUAGE}}', '{{TARGET_DURATION_SECONDS}}', '{{SCENE_COUNT_HINT}}', '{{ASPECT_RATIO}}', '{{STORY_IDEA}}']) {
    assert.ok(template.includes(placeholder), `template uses ${placeholder}`);
  }
  // Every enum the template lists must exist in the schema, so agents are never told to use a rejected value.
  for (const value of schema.definitions.emotion.enum) assert.ok(template.includes(value), `emotion ${value} documented`);
  for (const value of schema.definitions.characterAction.properties.animation.enum) assert.ok(template.includes(value));
});

test('The shipped schema 2.0 example imports with every speaker, action and camera field and no warnings', () => {
  const ir = IntelligentScriptParser.parse(fs.readFileSync(path.join(templateDir, 'story-script.example.json'), 'utf8'));
  assert.deepEqual(ir.warnings, []);
  assert.equal(ir.targetDurationSeconds, 60);
  assert.deepEqual(ir.characters.map((character) => character.name), ['चिंटू', 'मिली']);
  const [first, second] = ir.scenes;
  assert.deepEqual(first.charactersPresent, ['चिंटू', 'मिली']);
  assert.deepEqual(first.dialogue.map((line) => [line.speakerType, line.characterName]), [['character', 'मिली'], ['character', 'चिंटू']]);
  assert.deepEqual(first.characterActions.map((action) => [action.characterName, action.action]), [['मिली', 'idle'], ['चिंटू', 'jump']]);
  assert.equal(first.shots[0].size, 'WIDE');
  assert.equal(second.shots[0].size, 'MEDIUM');
  assert.ok(first.summary && first.summary.length > 0);
});

test('Schema 2.0: characterId references, appearance, voice profile and free-form emotions are resolved', () => {
  const ir = IntelligentScriptParser.parseCanonicalJson(v2Script());
  assert.deepEqual(codes(ir.warnings), []);
  const [devon, maya] = ir.characters;
  assert.match(devon.description || '', /Boy with a blue cap\. Wearing Green shirt/);
  assert.equal((devon.voice || '').charAt(1), 'm');
  assert.equal((maya.voice || '').charAt(1), 'f');
  const scene = ir.scenes[0];
  assert.deepEqual(scene.charactersPresent, ['Devon', 'Maya']);
  assert.deepEqual(scene.dialogue.map((line) => [line.characterName, line.emotion]), [['Devon', 'happy'], ['Maya', 'excited']]);
  // Script-local ids are never persisted as database character ids.
  assert.equal(scene.dialogue[0].characterId, undefined);
  assert.match(scene.characterActions[0].description || '', /from left to center; facing right/);
  assert.equal(scene.shots[0].size, 'CLOSE_UP');
  assert.equal(scene.cameraDirection, 'Close-up, Slow push in');
});

test('Schema 2.0 validation reports duplicate ids, unknown speakers, cast gaps and background leaks with JSON paths', () => {
  const script = v2Script();
  script.characters.push(
    { characterId: 'char_003', name: 'Leo', species: 'dog', appearance: 'Small brown dog', voice: { gender: 'male' } },
    { characterId: 'char_003', name: 'Rex', species: 'dog', appearance: 'Big black dog', voice: { gender: 'male' } },
  );
  const scene = script.scenes[0];
  scene.sceneNumber = 3;
  scene.charactersPresent = ['char_001'];
  scene.backgroundPrompt = 'A sunny park where Maya waits by the swings';
  scene.dialogueLines.push({ dialogueId: 'dlg_001_01', speakerType: 'character', characterId: 'char_099', characterName: 'Ghost', text: 'Boo', emotion: 'happy' });
  const ir = IntelligentScriptParser.parseCanonicalJson(script);
  const found = codes(ir.warnings);
  for (const code of ['DUPLICATE_CHARACTER_ID', 'SCENE_NUMBER_SEQUENCE', 'CHARACTER_NOT_IN_SCENE', 'BACKGROUND_MENTIONS_CHARACTER', 'INVALID_CHARACTER_ID', 'DUPLICATE_DIALOGUE_ID']) {
    assert.ok(found.includes(code), `expected ${code} in ${found.join(', ')}`);
  }
  const unknown = ir.warnings.find((warning) => warning.code === 'INVALID_CHARACTER_ID');
  assert.equal(unknown?.sourceContext, 'scenes[0].dialogueLines[2].characterId');
  assert.equal(unknown?.severity, 'error');
});

test('A speaker name baked into dialogue text is stripped and used as the speaker', () => {
  const script = v2Script();
  script.scenes[0].dialogueLines = [{ dialogueId: 'dlg_001_01', speakerType: 'character', text: 'Maya: Race you there!', emotion: 'excited' } as any];
  const ir = IntelligentScriptParser.parseCanonicalJson(script);
  const [line] = ir.scenes[0].dialogue;
  assert.equal(line.characterName, 'Maya');
  assert.equal(line.text, 'Race you there!');
  assert.ok(codes(ir.warnings).includes('DIALOGUE_TEXT_HAS_SPEAKER_PREFIX'));
});

test('AI replies wrapped in prose with trailing commas still import as JSON', () => {
  const json = JSON.stringify(v2Script(), null, 2).replace('"Cut"', '"Cut",');
  const ir = IntelligentScriptParser.parse('Here is your story script:\n```json\n' + json + '\n```\nEnjoy!');
  assert.equal(ir.scenes[0].dialogue.length, 2);
  assert.equal(ir.scenes[0].transition, 'Cut');
});

test('normalizeSpeakingEmotion maps synonyms (English and Hindi) onto the voice vocabulary', () => {
  assert.equal(normalizeSpeakingEmotion('Joyful'), 'happy');
  assert.equal(normalizeSpeakingEmotion('scared'), 'fearful');
  assert.equal(normalizeSpeakingEmotion('उदास'), 'sad');
  assert.equal(normalizeSpeakingEmotion('whispering'), 'whispering');
  assert.equal(normalizeSpeakingEmotion(''), undefined);
});

test('Text scripts: bullet cast lists, Dialogue labels and trailing note sections never leak into scenes', () => {
  const script = `# Title: Park Day
Language: English

## Characters
- Devon: A boy with a blue cap
- Maya: A girl with braids

## Scene 1: The Park (20s)
Characters Present:
- Devon
- Maya (best friend)
Narration: It was a bright day in the park.

**Dialogue:**
Devon: Let's play on the swings!
Maya: Race you there!

---

## End Screen Text
**"Play together, stay together!"**

## Voice Direction
- Devon: Energetic and loud.
- Maya: Calm and clever.

## Character Consistency
Devon always wears the blue cap.
`;
  const ir = IntelligentScriptParser.parse(script, { language: 'English' });
  assert.equal(ir.scenes.length, 1);
  const [scene] = ir.scenes;
  assert.equal(scene.narration, 'It was a bright day in the park.');
  assert.deepEqual(scene.charactersPresent, ['Devon', 'Maya']);
  assert.deepEqual(scene.dialogue.map((line) => `${line.characterName}: ${line.text}`), [
    "Devon: Let's play on the swings!",
    'Maya: Race you there!',
  ]);
  assert.ok(JSON.stringify(ir.endScreen ?? ir.globalContinuity ?? {}).includes('Play together'), 'end screen text captured');
  assert.ok(codes(ir.warnings).includes('APPENDIX_SECTION_SKIPPED'));
});

test('Export repairs a dialogue line whose character instance was replaced, without guessing between twins', async () => {
  const { repairOrphanedDialogueInstanceId } = await import('../src/services/video-assembly/remotion-manifest.adapter.js');
  const line = { characterInstanceId: 'char-1-old', characterId: 'char-1', characterName: 'भोलू' };
  assert.equal(repairOrphanedDialogueInstanceId(line, [{ instanceId: 'char-1-new', characterId: 'char-1', name: 'भोलू' }]), 'char-1-new');
  assert.equal(repairOrphanedDialogueInstanceId(line, [
    { instanceId: 'a', characterId: 'char-1' },
    { instanceId: 'b', characterId: 'char-1' },
  ]), 'char-1-old');
  assert.equal(repairOrphanedDialogueInstanceId({ ...line, characterInstanceId: 'a' }, [{ instanceId: 'a', characterId: 'char-1' }]), 'a');
});

test('Poetic oil-painting Reel Schema 2.0 template parses with characters included in scene art and zero character-exclusion false warnings', () => {
  const poeticExamplePath = path.join(templateDir, 'poetic-oil-painting-reel.example.json');
  assert.ok(fs.existsSync(poeticExamplePath), 'poetic-oil-painting-reel.example.json must exist');
  const script = JSON.parse(fs.readFileSync(poeticExamplePath, 'utf8'));
  const ir = IntelligentScriptParser.parseCanonicalJson(script);

  assert.equal(ir.visualStyle, 'oil_painting_easel');
  assert.equal(ir.templateId, 'poetic-painting');
  assert.equal(ir.backgroundMode, 'include_characters');
  assert.ok(ir.scenes.length >= 2);
  assert.equal(ir.scenes[0].backgroundMode, 'include_characters');
  assert.ok(ir.scenes[0].paintingSpec?.subject, 'paintingSpec.subject must be preserved');
  assert.doesNotMatch(ir.scenes[0].visualPrompt, /NO characters|Environment only/i);
  assert.equal(
    codes(ir.warnings).includes('BACKGROUND_MENTIONS_CHARACTER'),
    false,
    'must not warn when backgroundMode is include_characters',
  );
});

test('Fountain / text script supports Background Mode: include_characters and oil-painting easel metadata slots', () => {
  const textScript = `# Title: Autumn Easel Study
Genre: PoeticPainting
Background Mode: include_characters
Aspect Ratio: 9:16
Visual Style: oil_painting_easel

## Scene 1: The Lantern (5s)
SUBJECT: a samurai
POSE: standing with back turned
SYMBOLIC OBJECT: a glowing paper lantern
FOREGROUND: fallen autumn leaves
BACKGROUND COLOR: dusty blue
SUBJECT COLOR: obsidian
ACCENT: marigold
Visual: A quiet autumn painting on an easel.
Narration: Even the wind paused to listen.
`;
  const ir = IntelligentScriptParser.parse(textScript, { language: 'English' });
  assert.equal(ir.backgroundMode, 'include_characters');
  assert.equal(ir.scenes.length, 1);
  assert.equal(ir.scenes[0].paintingSpec?.subject, 'a samurai');
  assert.equal(ir.scenes[0].paintingSpec?.pose, 'standing with back turned');
  assert.equal(ir.scenes[0].paintingSpec?.symbolicObject, 'a glowing paper lantern');
  assert.equal(ir.scenes[0].paintingSpec?.foreground, 'fallen autumn leaves');
  assert.equal(ir.scenes[0].paintingSpec?.accentColor, 'marigold');
});
