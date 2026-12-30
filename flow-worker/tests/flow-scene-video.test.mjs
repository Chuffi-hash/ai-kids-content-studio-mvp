import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  FlowBrowserWorker,
  validateStartFramePath,
  buildSceneVideoImportPayload,
} from "../src/flow-browser.mjs";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flow-scene-video-"));
const framePath = path.join(tmpDir, "scene-1.png");
fs.writeFileSync(framePath, Buffer.from("89504e470d0a1a0a", "hex"));

test("scene image-to-video job carries Videos mode and the start frame", () => {
  const worker = new FlowBrowserWorker();
  const job = worker.createJob({
    targetType: "background",
    sceneId: "scene-4",
    storyId: "story-1",
    prompt: "the herb glow pulses, camera slowly zooms in, slow and smooth, keep the character's face and outfit unchanged, no new characters, no text",
    aspectRatio: "9:16",
    mediaType: "video",
    startFramePath: framePath,
    flowCharacterNames: ["Hanuman"],
  });
  assert.equal(job.targetType, "background");
  assert.equal(job.mediaType, "video");
  assert.equal(job.startFramePath, framePath);
  assert.deepEqual(job.flowCharacterNames, ["Hanuman"]);
  assert.equal(job.aspectRatio, "9:16");
});

test("plain background jobs stay still-image jobs", () => {
  const worker = new FlowBrowserWorker();
  const job = worker.createJob({ targetType: "background", sceneId: "s1", prompt: "a valley" });
  assert.equal(job.mediaType, "still");
  assert.equal(job.startFramePath, undefined);
});

test("validateStartFramePath rejects missing, relative and non-image paths", () => {
  assert.throws(() => validateStartFramePath(""), /required/);
  assert.throws(() => validateStartFramePath("images/a.png"), /absolute/);
  assert.throws(() => validateStartFramePath(path.join(tmpDir, "a.mp4")), /PNG, JPEG or WebP/);
  assert.throws(() => validateStartFramePath(path.join(tmpDir, "missing.png")), /does not exist/);
  assert.equal(validateStartFramePath(framePath), framePath);
});

test("video job without a start frame is refused", () => {
  const worker = new FlowBrowserWorker();
  assert.throws(
    () => worker.createJob({ targetType: "background", sceneId: "s1", prompt: "x", mediaType: "video" }),
    /startFramePath is required/,
  );
});

test("scene video import payload targets the scene", () => {
  const payload = buildSceneVideoImportPayload(
    { id: "job-1", sceneId: "scene-4", storyId: "story-1", prompt: "p", googleFlowProjectId: "proj" },
    "data:video/mp4;base64,AAAA",
    { mimeType: "video/mp4", extension: "mp4" },
  );
  assert.equal(payload.sceneId, "scene-4");
  assert.equal(payload.mimeType, "video/mp4");
  assert.equal(payload.filename, "flow-scene-video-scene-4.mp4");
  assert.equal(payload.mediaData, "data:video/mp4;base64,AAAA");
  assert.equal(payload.provider, "google_flow");
});
