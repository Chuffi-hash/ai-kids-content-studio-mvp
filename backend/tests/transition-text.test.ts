import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTransitionText } from '../src/services/story-generation/parser/transition-text.js';

test('slide keywords and directions', () => {
  assert.deepEqual(
    [parseTransitionText('SLIDE LEFT')?.direction, parseTransitionText('slide right')?.direction, parseTransitionText('Slide up to next')?.direction, parseTransitionText('swipe down')?.direction],
    ['left', 'right', 'up', 'down']
  );
  assert.equal(parseTransitionText('slide to next scene')?.direction, 'left');
  assert.equal(parseTransitionText('push to the right')?.type, 'slide');
});

test('Hindi and Hinglish', () => {
  assert.equal(parseTransitionText('स्लाइड राइट')?.type, 'slide');
  assert.equal(parseTransitionText('स्लाइड दाएं')?.direction, 'right');
  assert.equal(parseTransitionText('slide karke next scene')?.type, 'slide');
});

test('fade, crossfade and cut', () => {
  assert.equal(parseTransitionText('FADE TO')?.type, 'fade');
  assert.equal(parseTransitionText('crossfade')?.type, 'fade');
  assert.equal(parseTransitionText('DISSOLVE TO')?.type, 'fade');
  assert.deepEqual(parseTransitionText('CUT TO'), { type: 'cut', durationMs: 0, source: 'user' });
});

test('durations are read and clamped', () => {
  assert.equal(parseTransitionText('slide left 800ms')?.durationMs, 800);
  assert.equal(parseTransitionText('slide left 0.7s')?.durationMs, 700);
  assert.equal(parseTransitionText('slide left 5s')?.durationMs, 1200);
  assert.equal(parseTransitionText('slide left 50ms')?.durationMs, 200);
});

test('structured transition objects (nostalgia template) map crossfade to fade', () => {
  const t = parseTransitionText({ type: 'crossfade', durationMs: 1200 });
  assert.equal(t?.type, 'fade');
  assert.equal(t?.durationMs, 1200);
});

test('unknown text returns null and everything is marked user', () => {
  assert.equal(parseTransitionText('whatever'), null);
  assert.equal(parseTransitionText(''), null);
  assert.equal(parseTransitionText(undefined), null);
  assert.equal(parseTransitionText('slide left')?.source, 'user');
});
