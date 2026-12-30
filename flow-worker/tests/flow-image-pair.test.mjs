import test from "node:test";
import assert from "node:assert/strict";
import {
  FlowBrowserWorker,
  acceptsFlowImagePair,
  selectGenerationOutputs,
  buildBackgroundImportBody,
  buildSceneVideoImportPayload,
  isAgentReplyFinished,
  FLOW_PAIR_WAIT_MS,
} from "../src/flow-browser.mjs";

import { fetchOpenedEditorImage } from "../src/flow-download.mjs";

test("the full-size editor fetch only runs when the click opened Flow's image editor", async () => {
  const chatPage = { url: () => "https://flow.google.com/project/p1", waitForURL: async () => { throw new Error("timeout"); } };
  assert.equal(await fetchOpenedEditorImage({ page: chatPage, job: { id: "j" }, downloadDir: "x", logger: null }), null);
});

/** Runs the page-side check against a fake tile inside a Flow reply. */
const tileIn = (replyHasActionBar, insideReply = true) => ({
  imageLocator: {
    evaluate: async (fn) =>
      fn({
        closest: (sel) =>
          insideReply && sel === ".agent-message-content"
            ? { querySelector: (q) => (q === "flow-chat-message-action-bar" && replyHasActionBar ? {} : null) }
            : null,
      }),
  },
});

test("the worker waits for Flow's reply to finish before deciding there is one image", async () => {
  assert.equal(await isAgentReplyFinished(tileIn(false)), false, "still painting image 2");
  assert.equal(await isAgentReplyFinished(tileIn(true)), true, "reply done (action bar shown)");
  assert.equal(await isAgentReplyFinished(tileIn(true, false)), false, "unknown page: keep waiting up to the limit");
  assert.equal(await isAgentReplyFinished({ imageLocator: { evaluate: async () => { throw new Error("detached"); } } }), false);
  assert.equal(await isAgentReplyFinished(null), false);
  assert.ok(FLOW_PAIR_WAIT_MS >= 20000, "long enough for Flow to paint image 2");
});

const out = (n) => ({ sourceUrl: `https://flow.google.com/asb/img-${n}=s1600-rw` });

test("a new scene background image job keeps both Flow images", () => {
  const worker = new FlowBrowserWorker();
  const job = worker.createJob({ targetType: "background", sceneId: "scene-1", storyId: "s", prompt: "temple at dawn" });
  assert.equal(acceptsFlowImagePair(job), true);
  assert.deepEqual(selectGenerationOutputs(job, [out(1), out(2)]), [out(1), out(2)]);
  assert.deepEqual(selectGenerationOutputs(job, [out(1)]), [out(1)]);
  assert.throws(() => selectGenerationOutputs(job, [out(1), out(2), out(3)]), /OUTPUT_COUNT_MISMATCH/);
});

test("every other job still takes exactly one output", () => {
  const cases = [
    { targetType: "background", mediaType: "video", shotId: undefined },
    { targetType: "background", shotId: "shot-1" },
    { targetType: "background", isRegeneration: true },
    { targetType: "character", characterId: "c1" },
    { targetType: "overlay" },
  ];
  for (const job of cases) {
    assert.equal(acceptsFlowImagePair(job), false, JSON.stringify(job));
    assert.throws(() => selectGenerationOutputs(job, [out(1), out(2)]), /exactly 1 generated image/);
    assert.deepEqual(selectGenerationOutputs(job, [out(1)]), [out(1)]);
  }
});

test("the second image is imported with pairSlot 2 and its own Flow ids", () => {
  const job = {
    id: "job-1",
    sceneId: "scene-7",
    storyId: "story-1",
    prompt: "Hanuman lifts the mountain",
    aspectRatio: "9:16",
    googleFlowEditId: "edit-of-image-1",
    googleFlowImageRef: "ref-of-image-1",
    googleFlowVersion: 4,
  };
  const dims = { width: 768, height: 1365 };
  const type = { mimeType: "image/png", extension: "png" };

  const first = buildBackgroundImportBody(job, "data:image/png;base64,AAA", type, dims);
  assert.equal(first.pairSlot, undefined);
  assert.equal(first.googleFlowEditId, "edit-of-image-1");
  assert.equal(first.googleFlowVersion, 4);
  assert.equal(first.filename, "flow-bg-scene-7.png");

  const second = buildBackgroundImportBody(job, "data:image/png;base64,BBB", type, dims, 2, { googleFlowEditId: "edit-of-image-2" });
  assert.equal(second.pairSlot, 2);
  assert.equal(second.googleFlowEditId, "edit-of-image-2");
  assert.equal(second.googleFlowImageRef, null, "never image 1's ref");
  assert.equal(second.googleFlowVersion, undefined, "backend picks the next version");
  assert.equal(second.filename, "flow-bg-scene-7-2.png");
  assert.equal(second.shotId, null);
});

test("a scene video job for image 2 carries pairSlot to the import", () => {
  const payload = buildSceneVideoImportPayload({ id: "j", sceneId: "scene-3", pairSlot: 2 }, "data:video/mp4;base64,AAA", { mimeType: "video/mp4", extension: "mp4" });
  assert.equal(payload.pairSlot, 2);
  const single = buildSceneVideoImportPayload({ id: "j", sceneId: "scene-3" }, "data:video/mp4;base64,AAA", { mimeType: "video/mp4", extension: "mp4" });
  assert.equal(single.pairSlot, undefined);
});

test("second image bytes stay off the job and are dropped when the job ends", () => {
  const worker = new FlowBrowserWorker();
  const job = worker.createJob({ targetType: "background", sceneId: "scene-2", storyId: "s", prompt: "ocean at night" });
  worker.pairSecondImages.set(job.id, { buffer: Buffer.alloc(10), mimeType: "image/png", extension: "png" });
  assert.doesNotThrow(() => JSON.stringify(job));
  worker.setJobTerminal(job, "failed", "x", "y");
  assert.equal(worker.pairSecondImages.has(job.id), false);
});
