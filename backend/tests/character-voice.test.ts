import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inferVoiceProvider, resolveCharacterVoiceChoice } from '../src/services/audio-generation/character-voice.js';

test('A character speaks with its saved voice in every scene, whatever the line or scene stored', () => {
  const character = { voiceId: 'hm_omega', provider: 'kokoro' };
  // Stale copies from an importer, a provider switch or a scene performance lose to the character.
  assert.deepEqual(
    resolveCharacterVoiceChoice({ line: { voice: 'fish_female_narrator', provider: 'fish_audio' }, scene: { voiceId: 'fish_default' }, character }),
    { voice: 'hm_omega', provider: 'kokoro', source: 'character' },
  );
  assert.equal(resolveCharacterVoiceChoice({ line: { voice: 'hf_alpha' }, character }).voice, 'hm_omega');
});

test('A voice picked for one line on purpose still wins for that line only', () => {
  const choice = resolveCharacterVoiceChoice({
    line: { voice: 'fish_male_narrator', voiceOverride: true },
    character: { voiceId: 'hm_omega', provider: 'kokoro' },
  });
  assert.deepEqual(choice, { voice: 'fish_male_narrator', provider: 'fish_audio', source: 'line-override' });
});

test('Without a saved character voice, the scene then the line voice is used, and the provider follows the voice', () => {
  assert.deepEqual(resolveCharacterVoiceChoice({ line: { voice: 'af_heart' }, scene: { voiceId: 'hf_beta' }, character: { voiceId: 'default' } }),
    { voice: 'hf_beta', provider: 'kokoro', source: 'scene' });
  assert.deepEqual(resolveCharacterVoiceChoice({ line: { voice: 'af_heart' } }), { voice: 'af_heart', provider: 'kokoro', source: 'line' });
  assert.equal(resolveCharacterVoiceChoice({ line: { provider: 'fish_audio' } }).source, 'none');
  assert.equal(inferVoiceProvider('0de8162a9e384545a0106046b57488a7'), 'fish_audio');
  assert.equal(inferVoiceProvider('hi-IN-Standard-A'), 'google');
  assert.equal(inferVoiceProvider('default'), undefined);
});
