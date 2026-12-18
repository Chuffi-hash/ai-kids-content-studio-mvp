import { test } from "node:test";
import assert from "node:assert";
import { walkSequencesFromReferences } from "../src/services/animation/walk-sequences.js";
import {
  VectorAnimationEngine,
  VectorSceneData,
  CharacterInstance,
} from "../src/services/animation/vector-animation.engine.js";

const frameUrls = [0, 1, 2, 3].map((i) => `data:image/png;base64,FRAME${i}`);

function refs(status: string, masterValidationStatus: string, frames: any[] = frameUrls.map((url) => ({ url }))) {
  return {
    masterValidationStatus,
    animationSequences: {
      walk: { right: { frameCount: 4, frames, validationStatus: status } },
    },
  };
}

test("complete needs_review cycle is usable once the master is approved", () => {
  const out = walkSequencesFromReferences(refs("needs_review", "validated"));
  assert.equal(out?.walk?.right.validationStatus, "validated");
  assert.deepEqual(out?.walk?.right.frames, frameUrls);
});

test("complete cycle stays needs_review while the master is unapproved", () => {
  const out = walkSequencesFromReferences(refs("needs_review", "needs_review"));
  assert.equal(out?.walk?.right.validationStatus, "needs_review");
});

test("cycle with a missing frame is not promoted", () => {
  const frames = [{ url: frameUrls[0] }, null, { url: frameUrls[2] }, { url: frameUrls[3] }];
  const out = walkSequencesFromReferences(refs("needs_review", "validated", frames));
  assert.equal(out?.walk?.right.validationStatus, "needs_review");
});

test("rejected cycle is never promoted", () => {
  const out = walkSequencesFromReferences(refs("rejected", "validated"));
  assert.equal(out?.walk?.right.validationStatus, "rejected");
});

test("FFmpeg engine cycles Flow walk frames and moves the image character", () => {
  const instance: CharacterInstance = {
    instanceId: "inst-1",
    characterId: "char-1",
    name: "Meera",
    x: 200,
    y: 400,
    scale: 1,
    rotation: 0,
    flipX: false,
    zIndex: 1,
    characterType: "raster",
    imageUrl: "data:image/png;base64,MASTER",
    directionalViews: { front: "data:image/png;base64,MASTER" },
    animationSequences: walkSequencesFromReferences(refs("needs_review", "validated")) as any,
  } as CharacterInstance;

  const scene: VectorSceneData = {
    version: 1,
    viewport: { width: 1280, height: 720 },
    characterInstances: [instance],
    animationClips: [{
      clipId: "walk-1",
      instanceId: "inst-1",
      action: "walk",
      startMs: 0,
      durationMs: 1000,
      loop: false,
      motionMode: "motion_path",
      motionPath: { startX: 200, startY: 400, endX: 800, endY: 400 },
      facingDirection: "right",
    }],
  } as VectorSceneData;

  const engine = new VectorAnimationEngine();
  const frameAt = (ms: number) => engine.generateSvgFrame({ animationData: scene, timestampSec: ms / 1000 });
  const hrefOf = (svg: string) => svg.match(/id="char-inst-1"[\s\S]*?<image href="([^"]+)"/)?.[1];
  const xOf = (svg: string) => Number(svg.match(/id="char-inst-1"[^>]*translate\(([-\d.]+)/)?.[1]);

  const svgs = [0, 130, 260].map(frameAt);
  const hrefs = svgs.map(hrefOf);
  assert.deepEqual(hrefs, frameUrls.slice(0, 3));
  assert.ok(xOf(svgs[2]) > xOf(svgs[0]), "character should move along the walk path");
});
