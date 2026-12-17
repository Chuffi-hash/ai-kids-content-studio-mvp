import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findClausePauses, insertClausePauses, joinWithPauses, trimSilence } from '../src/services/audio-generation/speech-pauses.js';

const RATE = 24000;
const tone = (sec: number) => Int16Array.from({ length: Math.round(sec * RATE) }, (_, i) => Math.round(8000 * Math.sin(i / 5)));
const silence = (sec: number) => new Int16Array(Math.round(sec * RATE));
const concat = (...parts: Int16Array[]) => Int16Array.from(parts.flatMap((p) => Array.from(p)));

function longestSilenceSec(samples: Int16Array): number {
  let longest = 0;
  let run = 0;
  for (const value of samples) {
    run = Math.abs(value) < 100 ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  return longest / RATE;
}

test('Pauses are found after commas and ellipses, not inside numbers', () => {
  const words = ['भैया', 'मुझे', '1,000', 'दो'].map((text, i) => ({ text, startSec: i, endSec: i + 0.5 }));
  assert.deepEqual(findClausePauses('भैया, मुझे… 1,000 दो', words), [
    { afterWord: 0, pauseSec: 0.3 },
    { afterWord: 1, pauseSec: 0.5 },
  ]);
});

test('A short comma gap is lengthened to 0.3s, a longer natural pause is left alone', () => {
  const words = [{ text: 'भैया', startSec: 0, endSec: 0.5 }, { text: 'सुनो', startSec: 0.6, endSec: 1.1 }];
  const short = insertClausePauses(concat(tone(0.5), silence(0.1), tone(0.5)), RATE, 'भैया, सुनो', words);
  assert.ok(Math.abs(longestSilenceSec(short) - 0.3) < 0.03, `got ${longestSilenceSec(short)}`);

  const long = concat(tone(0.5), silence(0.45), tone(0.5));
  const longWords = [words[0], { text: 'सुनो', startSec: 0.95, endSec: 1.45 }];
  assert.equal(insertClausePauses(long, RATE, 'भैया, सुनो', longWords).length, long.length);
});

test('Line edges are trimmed and joined sentences are separated by the requested pause', () => {
  const part = trimSilence(concat(silence(0.4), tone(0.5), silence(0.9)), RATE);
  assert.ok(part.length / RATE < 0.62, `got ${part.length / RATE}`);
  const joined = joinWithPauses([part, part], [0.45, 0.45], RATE);
  assert.ok(Math.abs(longestSilenceSec(joined) - 0.45) < 0.03, `got ${longestSilenceSec(joined)}`);
});
