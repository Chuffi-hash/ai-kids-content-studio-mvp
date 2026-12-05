import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { inferVoiceProvider } from '../src/utils/characterVoice';

const read = (rel: string) => fs.readFileSync(path.resolve(rel), 'utf8');

test('Voice ids map to the provider that can speak them (same rule as the server)', () => {
  assert.equal(inferVoiceProvider('hm_omega'), 'kokoro');
  assert.equal(inferVoiceProvider('fish_female_narrator'), 'fish_audio');
  assert.equal(inferVoiceProvider('hi-IN-Standard-A'), 'google');
  assert.equal(inferVoiceProvider('default'), undefined);
});

test('Dialogue lines speak with the character voice unless overridden for that line', () => {
  const source = read('src/components/editor/animation/DialogueInspector.tsx');
  assert.match(source, /voiceOverride: !usesCharacterVoice && selectedDialogue\.voiceOverride === true/);
  assert.match(source, /voiceOverride: editScope === 'line'/);
  assert.doesNotMatch(source, /: 'fish_female_narrator';/, 'switching to Fish Audio no longer forces a female narrator voice');
});

test('Remotion preview does not re-render the editor on every frame', () => {
  const source = read('src/components/editor/RemotionPlayerPreview.tsx');
  assert.match(source, /REMOTION_PLAYBACK_TIME_UPDATE_INTERVAL_MS = 100/);
  assert.match(source, /inputProps=\{inputProps\}/, 'inputProps is memoized');
  assert.match(source, /React\.memo\(/);
  const composition = read('../remotion/src/composition.tsx');
  assert.ok((composition.match(/premountFor=/g) || []).length >= 4, 'scenes and audio clips are premounted');
});

test('Mouth position inputs accept negative numbers typed one key at a time', () => {
  const source = read('src/components/editor/animation/MouthAnchorControls.tsx');
  assert.match(source, /type="text"/);
  assert.ok(source.includes(String.raw`/^-?\d+$/.test(`), 'partial input such as "-" is kept as a draft');
  assert.match(read('src/components/editor/animation/RasterCharacterRenderer.tsx'), /onPointerDown=\{canPlaceMouth/);
});

test('A placed mouth is shared with the same character in every scene', async () => {
  const { shareMouthAnchorAcrossScenes } = await import('../src/utils/mouthAnchorSync');
  const inst = (id: string, characterId: string, image: string) => ({ instanceId: id, characterId, imageUrl: image, x: 0, y: 0 } as any);
  const scenes = [
    { sceneId: 's1', animationData: { characterInstances: [inst('a', 'c1', 'boy.png')] } },
    { sceneId: 's2', animationData: { characterInstances: [inst('b', 'c1', 'boy.png'), inst('c', 'c2', 'girl.png')] } },
    { sceneId: 's3', animationData: { characterInstances: [inst('d', 'c1', 'other-look.png')] } },
  ] as any[];
  const anchor = { x: 1, y: -95, size: 10, placed: true };
  const out = shareMouthAnchorAcrossScenes(scenes, scenes[0].animationData.characterInstances[0], anchor);
  assert.deepEqual(out[1].animationData.characterInstances[0].mouthAnchor, anchor);
  assert.equal(out[1].animationData.characterInstances[1].mouthAnchor, undefined, 'other characters untouched');
  assert.equal(out[2], scenes[2], 'a different image set keeps its own mouth');
});
