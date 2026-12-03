import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getRemotionTargetFrame,
  remotionFrameToTimeMs,
  shouldSeekRemotionFrame,
} from '../src/components/editor/remotionPlayer.utils.js';

test('clamps negative and out-of-range external timeline seeks', () => {
  assert.equal(getRemotionTargetFrame(-500, 30, 90), 0);
  assert.equal(getRemotionTargetFrame(0, 30, 90), 0);
  assert.equal(getRemotionTargetFrame(1000, 30, 90), 30);
  assert.equal(getRemotionTargetFrame(999999, 30, 90), 89);
});

test('ignores player callback echoes but seeks genuine external timeline changes', () => {
  assert.equal(shouldSeekRemotionFrame(30, 30, 30), false);
  assert.equal(shouldSeekRemotionFrame(34, 30, 30), false);
  assert.equal(shouldSeekRemotionFrame(34, 30, 34), true);
});

test('converts frame positions back to a stable millisecond playhead', () => {
  assert.equal(remotionFrameToTimeMs(30, 30), 1000);
  assert.equal(remotionFrameToTimeMs(-1, 30), 0);
  assert.equal(remotionFrameToTimeMs(30, 0), 0);
});
