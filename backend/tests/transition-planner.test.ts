import test from 'node:test';
import assert from 'node:assert/strict';
import { planSceneTransitions, planShotTransition } from '../src/services/scene-director/transition-planner.js';

const sc = (sceneId: string, title: string, extra: Record<string, unknown> = {}) => ({ sceneId, title, ...extra });

test('scene 1 is always a cut', () => {
  const plan = planSceneTransitions([sc('a', 'Forest'), sc('b', 'Village')]);
  assert.equal(plan[0].transition.type, 'cut');
  assert.equal(plan[0].reason, 'first');
});

test('location change becomes a slide, same location a cut', () => {
  const plan = planSceneTransitions([sc('a', 'Forest'), sc('b', 'Village'), sc('c', 'Village')]);
  assert.equal(plan[1].transition.type, 'slide');
  assert.equal(plan[1].reason, 'location-change');
  assert.equal(plan[2].transition.type, 'cut');
  assert.equal(plan[2].reason, 'same-moment');
});

test('time skip phrases and time-of-day change become a crossfade', () => {
  const a = planSceneTransitions([sc('a', 'Forest'), sc('b', 'Forest', { narration: 'Next day, the bear woke up.' })]);
  assert.equal(a[1].transition.type, 'fade');
  const b = planSceneTransitions([sc('a', 'Forest', { visualPrompt: 'morning light' }), sc('b', 'Forest', { visualPrompt: 'night sky' })]);
  assert.equal(b[1].reason, 'time-skip');
  const c = planSceneTransitions([sc('a', 'Forest'), sc('b', 'Forest', { narration: 'अगले दिन वह लौटा।' })]);
  assert.equal(c[1].transition.type, 'fade');
});

test('never more than 2 slides in a row; the third location change fades', () => {
  const plan = planSceneTransitions([sc('a', 'A'), sc('b', 'B'), sc('c', 'C'), sc('d', 'D'), sc('e', 'E')]);
  assert.deepEqual(plan.map((p) => p.transition.type), ['cut', 'slide', 'slide', 'fade', 'slide']);
  assert.equal(plan[3].reason, 'slide-streak-limit');
});

test('slide duration is 400-600ms and shorter on 9:16', () => {
  const land = planSceneTransitions([sc('a', 'A'), sc('b', 'B')], { format: '16:9' })[1].transition.durationMs;
  const port = planSceneTransitions([sc('a', 'A'), sc('b', 'B')], { format: '9:16' })[1].transition.durationMs;
  assert.ok(land >= 400 && land <= 600);
  assert.ok(port >= 400 && port <= 600 && port < land);
});

test('user transitions are preserved, and count towards the slide streak', () => {
  const user = { type: 'slide', direction: 'up', durationMs: 800, source: 'user' } as const;
  const plan = planSceneTransitions([sc('a', 'A'), sc('b', 'B', { existing: user }), sc('c', 'C'), sc('d', 'D')]);
  assert.deepEqual(plan[1].transition, user);
  assert.equal(plan[1].reason, 'user');
  assert.equal(plan[2].transition.type, 'slide');
  assert.equal(plan[3].transition.type, 'fade');
  const userCut = planSceneTransitions([sc('a', 'A'), sc('b', 'B', { existing: { type: 'cut', durationMs: 0, source: 'user' } })]);
  assert.equal(userCut[1].transition.type, 'cut');
  assert.equal(userCut[1].transition.source, 'user');
});

test('an existing non-user (auto) transition is replaced', () => {
  const plan = planSceneTransitions([sc('a', 'A'), sc('b', 'B', { existing: { type: 'fade', durationMs: 250, source: 'auto' } })]);
  assert.equal(plan[1].transition.type, 'slide');
});

test('transitions disabled: everything is a cut, but user choice still wins', () => {
  const plan = planSceneTransitions([sc('a', 'A'), sc('b', 'B')], { transitionsEnabled: false });
  assert.ok(plan.every((p) => p.transition.type === 'cut'));
});

test('deterministic: same input gives identical output', () => {
  const input = [sc('a', 'A'), sc('b', 'B'), sc('c', 'B', { narration: 'later that night' }), sc('d', 'D')];
  assert.deepEqual(planSceneTransitions(input), planSceneTransitions(input));
});

test('shots: slide only for pan_left / pan_right, in the content travel direction', () => {
  assert.equal(planShotTransition(1, 'pan_right', 0).transition.type, 'fade');
  assert.equal(planShotTransition(2, 'zoom_in', 0).transition.type, 'cut');
  assert.equal(planShotTransition(2, 'static', 0).transition.type, 'cut');
  const r = planShotTransition(2, 'pan_right', 0).transition;
  assert.equal(r.type, 'slide');
  assert.equal(r.direction, 'left');
  assert.equal(planShotTransition(2, 'pan_left', 0).transition.direction, 'right');
});

test('shots: slide streak limit and disabled transitions', () => {
  assert.equal(planShotTransition(4, 'pan_right', 2).transition.type, 'cut');
  assert.equal(planShotTransition(2, 'pan_right', 0, { transitionsEnabled: false }).transition.type, 'cut');
});
