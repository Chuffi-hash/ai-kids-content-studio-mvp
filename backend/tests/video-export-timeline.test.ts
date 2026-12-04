import test from "node:test";
import assert from "node:assert/strict";
import { calculateExportSceneDurationSeconds, selectExportScenes } from "../src/services/video-assembly/video-export-timeline.js";

test("selected scene export never falls back to the full story", () => {
  const scenes = [{ id: "db-1", sceneId: "scene-1" }, { id: "db-2", sceneId: "scene-2" }];
  assert.deepEqual(selectExportScenes(scenes, ["scene-2"]), [scenes[1]]);
  assert.deepEqual(selectExportScenes(scenes, ["db-1"]), [scenes[0]]);
  assert.deepEqual(selectExportScenes(scenes), scenes);
  assert.deepEqual(selectExportScenes(scenes, []), scenes);
  assert.throws(() => selectExportScenes(scenes, ["not-in-this-story"]), /None of the selected scene IDs belong to this story/);
  assert.throws(() => selectExportScenes(scenes, ["scene-1", "not-in-this-story"]), /Some selected scene IDs do not belong to this story/);
});

test("scene duration respects a zero-based timeline span", () => {
  assert.equal(calculateExportSceneDurationSeconds({ sceneId: "scene-zero", startMs: 0, endMs: 15000 }), 15);
});

test("scene duration extends to measured narration and dialogue endpoints", () => {
  assert.equal(calculateExportSceneDurationSeconds({ sceneId: "scene-audio", startMs: 0, endMs: 4000, actualAudioDurationMs: 6200, animationData: { dialogueLines: [{ startMs: 7000, durationMs: 1800 }] } }), 8.8);
});

test("scene duration fails instead of silently truncating speech beyond the limit", () => {
  assert.throws(() => calculateExportSceneDurationSeconds({ sceneId: "scene-too-long", startMs: 0, endMs: 125000 }), /exceeding the 120s per-scene export limit/);
});