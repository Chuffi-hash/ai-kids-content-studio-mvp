import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeWhisperXWordTimings, resolveRhubarbRecognizer } from '../src/services/audio-generation/audio-alignment.provider.js';

test('WhisperX word timing normalization', async (t) => {
  await t.test('converts seconds to bounded millisecond timestamps and sorts words', () => {
    const words = normalizeWhisperXWordTimings([
      { text: 'world', start: 0.42, end: 0.91 },
      { text: 'Hello', start: -0.2, end: 0.3 },
      { text: 'outside', start: 3.9, end: 4.4 },
    ], 4000);

    assert.deepEqual(words, [
      { text: 'Hello', startMs: 0, endMs: 300 },
      { text: 'world', startMs: 420, endMs: 910 },
      { text: 'outside', startMs: 3900, endMs: 4000 },
    ]);
  });

  await t.test('drops malformed, empty and zero-duration tokens', () => {
    const words = normalizeWhisperXWordTimings([
      { text: '   ', start: 0.1, end: 0.3 },
      { text: 'bad', start: 'not-a-time', end: 0.3 },
      { text: 'same', start: 0.4, end: 0.4 },
      null,
      { text: 'valid', start: 0.5, end: 0.8 },
    ], 1000);

    assert.deepEqual(words, [{ text: 'valid', startMs: 500, endMs: 800 }]);
  });

  await t.test('returns no timings for unusable duration or non-array input', () => {
    assert.deepEqual(normalizeWhisperXWordTimings([], 1000), []);
    assert.deepEqual(normalizeWhisperXWordTimings('not-an-array', 1000), []);
    assert.deepEqual(normalizeWhisperXWordTimings([{ text: 'hello', start: 0, end: 1 }], 0), []);
  });

  await t.test('keeps Rhubarb recognizer language routing independent of word alignment', () => {
    assert.equal(resolveRhubarbRecognizer('en-US'), 'pocketSphinx');
    assert.equal(resolveRhubarbRecognizer('hi-IN'), 'phonetic');
  });
});
