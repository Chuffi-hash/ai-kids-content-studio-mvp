/**
 * Cinematic Devotional Reels: the prompt builder follows genre-guide.md for every
 * shot of both example scripts, and each shot's Flow request carries only the
 * characters in that shot.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  STYLE_SUFFIX,
  CHARACTER_LOCK_PREFIX,
  buildShotImagePrompt,
  buildMotionPrompt,
  buildCharacterLock,
  finalizeShotPrompt,
  flowCharacterNamesForShot,
  promptBody,
  validateDevotionalScript,
  effectsForShot,
  displayNameFromLook,
  isLayerScene,
  LAYER_SCENE_DIRECTION,
  DEVOTIONAL_LAYER_NEGATIVE_PROMPT,
  type ReferenceCharacter,
} from '../src/services/story-generation/genres/cinematic-devotional.js';
import { GenerationPromptService } from '../src/services/google-flow/generation-prompt.service.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(here, '../../content/cinematic-devotional-reel/scripts');
const newStoryPath = path.resolve(here, '../../content-scripts/cinematic-devotional/ganga-avataran.devotional.hi.json');
const hybridPath = path.resolve(here, '../../content-scripts/cinematic-devotional/sanjeevani-hybrid.devotional.hi.json');
// Two example scripts + new stories whose prompts hold only the scene part (the builder adds lock/suffix/format).
// The hybrid script mixes painted shots and layer shots (empty scene + animated character layers).
const SCRIPTS = ['sanjeevani-ki-raat.devotional.hi.json', 'bal-hanuman-surya.devotional.hi.json', newStoryPath, hybridPath];

function loadScript(name: string) {
  const file = path.isAbsolute(name) ? name : path.join(scriptsDir, name);
  return JSON.parse(fs.readFileSync(file, 'utf-8'));
}

/** The subject: the first clause of the scene part of the script prompt. */
function subjectOf(prompt: string): string {
  return promptBody(prompt).split(',')[0].trim();
}

for (const entry of SCRIPTS) {
  const script = loadScript(entry);
  const file = path.basename(entry);
  const refs: ReferenceCharacter[] = script.referenceCharacters;

  test(`${file}: every shot prompt has subject, style suffix, 9:16, no text and only its own locks`, () => {
    assert.ok(script.scenes.length >= 7);
    for (const scene of script.scenes) {
      const layer = isLayerScene(scene);
      const prompt = buildShotImagePrompt({
        subject: scene.background.prompt,
        charactersInShot: scene.charactersInShot,
        referenceCharacters: refs,
        layerScene: layer,
      });
      const subject = subjectOf(scene.background.prompt);
      assert.ok(subject.length > 5, `${scene.id} has a subject`);
      assert.ok(prompt.includes(subject), `${scene.id} keeps its subject`);
      assert.ok(prompt.includes(STYLE_SUFFIX), `${scene.id} has the style suffix`);
      assert.ok(prompt.includes('vertical 9:16 composition'), `${scene.id} is 9:16`);
      assert.ok(prompt.endsWith('no text'), `${scene.id} ends with no text`);
      if (layer) {
        // Layer shot: empty scene, no lock, no reference looks.
        assert.ok(!prompt.includes(CHARACTER_LOCK_PREFIX), `${scene.id} layer shot has no lock`);
        assert.ok(prompt.includes(LAYER_SCENE_DIRECTION), `${scene.id} layer shot asks for no people`);
        for (const ref of refs) assert.ok(!prompt.includes(ref.look), `${scene.id}: ${ref.id} must not be painted`);
        continue;
      }
      // Recipe order: subject first, then lock, then suffix, then format.
      const lockAt = prompt.indexOf(CHARACTER_LOCK_PREFIX);
      assert.ok(prompt.indexOf(subject) < lockAt, `${scene.id} subject before lock`);
      assert.ok(lockAt < prompt.indexOf(STYLE_SUFFIX), `${scene.id} lock before suffix`);
      // Exactly one lock segment.
      assert.equal(prompt.split(CHARACTER_LOCK_PREFIX).length - 1, 1, `${scene.id} has one lock`);

      for (const ref of refs) {
        const inShot = scene.charactersInShot.includes(ref.id);
        assert.equal(
          prompt.includes(ref.look),
          inShot,
          `${scene.id}: ${ref.id} lock ${inShot ? 'missing' : 'must not appear'}`,
        );
      }
    }
  });

  test(`${file}: the editor/Flow prompt path keeps the same rules (finalizeShotPrompt)`, () => {
    for (const scene of script.scenes) {
      const prompt = finalizeShotPrompt({
        source: scene.background.prompt,
        charactersInShot: scene.charactersInShot,
        referenceCharacters: refs,
        layerScene: isLayerScene(scene),
      });
      assert.ok(prompt.includes(subjectOf(scene.background.prompt)));
      assert.ok(prompt.includes(STYLE_SUFFIX));
      assert.ok(prompt.includes('vertical 9:16 composition, no text'));
      assert.match(prompt, /top 18%/);
      assert.match(prompt, /bottom 22%/);
      for (const ref of refs) {
        assert.equal(prompt.includes(ref.look), scene.charactersInShot.includes(ref.id), `${scene.id}/${ref.id}`);
      }
    }
  });

  test(`${file}: motion prompts follow the motion recipe`, () => {
    for (const scene of script.scenes) {
      const motion = buildMotionPrompt({
        imagePrompt: scene.background.prompt,
        camera: scene.camera,
        characterCount: scene.charactersInShot.length,
      });
      assert.match(motion, /camera/);
      assert.match(motion, /slow and smooth/);
      assert.match(motion, /face and outfit unchanged/);
      assert.match(motion, /no new characters, no text$/);
      if (isLayerScene(scene)) continue;
      if (scene.charactersInShot.length > 1) assert.match(motion, /every character's/);
      // Effect overlay for the still is always picked.
      assert.ok(effectsForShot(scene.background.prompt).length >= 1);
    }
  });

  test(`${file}: passes the genre validator with no errors`, () => {
    const issues = validateDevotionalScript({ scenes: script.scenes, referenceCharacters: refs });
    assert.deepEqual(issues.filter((i) => i.severity === 'error'), []);
  });
}

test('lock lists only the requested characters, in shot order', () => {
  const refs = loadScript(SCRIPTS[0]).referenceCharacters as ReferenceCharacter[];
  const lock = buildCharacterLock(['ram', 'lakshman'], refs);
  assert.ok(lock.startsWith(CHARACTER_LOCK_PREFIX));
  assert.ok(lock.indexOf('Ram:') < lock.indexOf('Lakshman:'));
  assert.ok(!lock.includes('Hanuman'));
  assert.equal(buildCharacterLock([], refs), '');
});

test('a wrong lock in the script is replaced by the shot\'s own characters', () => {
  const refs = loadScript(SCRIPTS[0]).referenceCharacters as ReferenceCharacter[];
  const hanuman = refs.find((r) => r.id === 'hanuman')!;
  const prompt = buildShotImagePrompt({
    subject: `Lakshman lies still on the ground, same character designs as the reference images (${hanuman.look}), ${STYLE_SUFFIX}, vertical 9:16 composition, no text`,
    charactersInShot: ['lakshman'],
    referenceCharacters: refs,
  });
  assert.ok(!prompt.includes(hanuman.look));
  assert.ok(prompt.includes('Lakshman: fair skin'));
});

test('validator flags undeclared characters and wrong lengths', () => {
  const issues = validateDevotionalScript({
    referenceCharacters: [{ id: 'hanuman', look: 'Hanuman: x' }],
    scenes: [
      { durationMs: 3000, camera: 'zoom-in', charactersInShot: ['ravana'] },
      { durationMs: 3000, camera: 'zoom-in', charactersInShot: [] },
    ],
  });
  assert.ok(issues.some((i) => i.severity === 'error' && /ravana/.test(i.message)));
  assert.ok(issues.some((i) => /shots/i.test(i.message)));
});

// ── Flow request: each shot gets only its characters' references ─────────────

const sanjeevani = loadScript(SCRIPTS[0]);
const refsWithIds = (sanjeevani.referenceCharacters as ReferenceCharacter[]).map((r) => ({
  ...r,
  characterId: `char-${r.id}`,
  name: displayNameFromLook(r.look, r.id),
}));
const storyCharacters = refsWithIds.map((r) => ({
  id: r.characterId,
  name: r.name,
  flowMapping: { flowCharacterName: `${r.name} (Flow)` },
}));

test('Sanjeevani shot 2 Flow request includes only Ram, Lakshman and the vanara references', () => {
  const shot2 = sanjeevani.scenes[1];
  const names = flowCharacterNamesForShot(shot2.charactersInShot, refsWithIds, storyCharacters);
  assert.deepEqual([...names].sort(), ['Lakshman (Flow)', 'Ram (Flow)', 'vanara soldiers (Flow)'].sort());
  assert.ok(!names.some((n) => /Hanuman|Sushena/.test(n)));
});

test('Sanjeevani shot 4 Flow request includes only Hanuman\'s reference', () => {
  const shot4 = sanjeevani.scenes[3];
  const names = flowCharacterNamesForShot(shot4.charactersInShot, refsWithIds, storyCharacters);
  assert.deepEqual(names, ['Hanuman (Flow)']);
});

test('scene background prompt for shot 2 / shot 4 carries only those shots\' locks', () => {
  const story = { aspectRatio: '9:16', productionConfig: { renderSettings: { templateId: 'devotional' } } as any };
  const sceneFor = (i: number) => ({
    sceneId: `s${i}`, id: `s${i}`, number: i, order: i, title: sanjeevani.scenes[i - 1].title,
    narration: '', visualPrompt: sanjeevani.scenes[i - 1].background.prompt, cameraDirection: '',
    aspectRatio: '9:16', hasBackground: false, backgroundUrl: null, backgroundImageId: null,
    animationData: { charactersInShot: sanjeevani.scenes[i - 1].charactersInShot },
  }) as any;
  const looks = Object.fromEntries((sanjeevani.referenceCharacters as ReferenceCharacter[]).map((r) => [r.id, r.look]));

  const p2 = GenerationPromptService.buildSceneBackgroundPrompt(story, sceneFor(2), undefined, undefined, {
    referenceCharacters: sanjeevani.referenceCharacters,
  });
  assert.ok(p2.prompt.includes(looks.ram) && p2.prompt.includes(looks.lakshman) && p2.prompt.includes(looks.vanara));
  assert.ok(!p2.prompt.includes(looks.hanuman) && !p2.prompt.includes(looks.sushena));
  assert.equal(p2.aspectRatio, '9:16');

  const p4 = GenerationPromptService.buildSceneBackgroundPrompt(story, sceneFor(4), undefined, undefined, {
    referenceCharacters: sanjeevani.referenceCharacters,
  });
  assert.ok(p4.prompt.includes(looks.hanuman));
  for (const id of ['ram', 'lakshman', 'vanara', 'sushena']) assert.ok(!p4.prompt.includes(looks[id]), id);
});

// ── Hybrid script: painted shots + character-layer shots ─────────────────────

const hybrid = loadScript(hybridPath);

test('hybrid Sanjeevani follows the Ramayana order: Lakshman struck first, healed at the end', () => {
  assert.ok(hybrid.scenes[0].charactersInShot.includes('lakshman'));
  assert.match(hybrid.scenes[0].background.prompt, /shakti/i);
  const last2 = hybrid.scenes.slice(-2);
  assert.ok(last2.every((s: any) => s.charactersInShot.includes('lakshman')));
  const total = hybrid.scenes.reduce((a: number, s: any) => a + s.durationMs, 0);
  assert.ok(total >= 25000 && total <= 35000, `total ${total}`);
  assert.deepEqual(validateDevotionalScript({ scenes: hybrid.scenes, referenceCharacters: hybrid.referenceCharacters }), []);
});

test('hybrid layer shots: empty-scene prompt, layer negative prompt, no Flow references', () => {
  const layerShots = hybrid.scenes.filter((s: any) => isLayerScene(s));
  assert.deepEqual(layerShots.map((s: any) => s.id), ['sanjeevani-hybrid-3', 'sanjeevani-hybrid-4']);
  const refsIds = (hybrid.referenceCharacters as ReferenceCharacter[]).map((r) => ({ ...r, characterId: `c-${r.id}`, name: displayNameFromLook(r.look, r.id) }));
  const storyChars = refsIds.map((r) => ({ id: r.characterId, name: r.name, flowMapping: { flowCharacterName: `${r.name} (Flow)` } }));
  const story = { aspectRatio: '9:16', productionConfig: { renderSettings: { templateId: 'devotional' } } as any };
  for (const shot of layerShots) {
    assert.deepEqual(flowCharacterNamesForShot(shot.charactersInShot, refsIds, storyChars), []);
    const scene = {
      sceneId: shot.id, id: shot.id, number: 1, order: 1, title: shot.title, narration: '',
      visualPrompt: shot.background.prompt, cameraDirection: '', aspectRatio: '9:16',
      hasBackground: false, backgroundUrl: null, backgroundImageId: null,
      animationData: { charactersInShot: [], background: { mode: 'environment_only', includeCharacters: false } },
    } as any;
    const p = GenerationPromptService.buildSceneBackgroundPrompt(story, scene, undefined, undefined, {
      referenceCharacters: hybrid.referenceCharacters,
    });
    assert.ok(p.prompt.includes(LAYER_SCENE_DIRECTION));
    assert.ok(!p.prompt.includes(CHARACTER_LOCK_PREFIX));
    assert.equal(p.negativePrompt, DEVOTIONAL_LAYER_NEGATIVE_PROMPT);
  }
});

test('validator: layer shots need placed characters and supported animations', () => {
  const refs = hybrid.referenceCharacters as ReferenceCharacter[];
  const base = { durationMs: 3500, camera: 'zoom-in', background: { mode: 'environment_only' } };
  const issues = validateDevotionalScript({
    referenceCharacters: refs,
    scenes: [
      { ...base, charactersInShot: [], charactersPresent: [] },
      { ...base, camera: 'pan-left', charactersInShot: ['hanuman'], charactersPresent: ['Ravana'], characterActions: [{ character: 'Hanuman', animation: 'fly' }] },
    ],
  });
  assert.ok(issues.some((i) => i.severity === 'error' && /no charactersPresent/.test(i.message)));
  assert.ok(issues.some((i) => i.severity === 'error' && /Ravana/.test(i.message)));
  assert.ok(issues.some((i) => /charactersInShot should be empty/.test(i.message)));
  assert.ok(issues.some((i) => /"fly" is not a supported/.test(i.message)));
});
