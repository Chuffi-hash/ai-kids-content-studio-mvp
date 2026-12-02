import test from "node:test";
import assert from "node:assert/strict";
import {
  assertAllowedFlowUrl,
  buildCharacterViewPrompt,
  buildCanonicalCharacterMasterPrompt,
  CHARACTER_VIEW_LABELS,
  CHARACTER_VIEW_ORIENTATION_RULES
} from "../src/prompts.mjs";
import { detectImageType, safeFilename } from "../src/image-validation.mjs";

test("allows the official Flow home URL", () => {
  assert.equal(assertAllowedFlowUrl("https://labs.google/fx/tools/flow"), "https://labs.google/fx/tools/flow");
});

test("allows a Flow project URL on the supported Flow hosts", () => {
  assert.equal(
    assertAllowedFlowUrl("https://flow.google.com/project/example"),
    "https://flow.google.com/project/example"
  );
});

test("rejects non-Flow and non-HTTPS project URLs", () => {
  assert.throws(() => assertAllowedFlowUrl("http://labs.google/fx/tools/flow"));
  assert.throws(() => assertAllowedFlowUrl("https://example.com/"));
});

test("builds a view-specific prompt that protects character identity", () => {
  const prompt = buildCharacterViewPrompt({
    characterName: "Sammy",
    view: "left",
    additionalInstructions: "Keep the scarf visible."
  });

  assert.match(prompt, /@Sammy/);
  assert.match(prompt, /left side profile/);
  assert.match(prompt, /genuine authored view/);
  assert.match(prompt, /Keep the scarf visible/);
});

test("rejects unsupported character views", () => {
  assert.throws(() => buildCharacterViewPrompt({ characterName: "Sammy", view: "top" }));
  assert.ok(CHARACTER_VIEW_LABELS.front);
});

test("recognizes PNG, JPEG and WebP by file signature", () => {
  assert.equal(
    detectImageType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])).mimeType,
    "image/png"
  );
  assert.equal(
    detectImageType(Buffer.from([0xff, 0xd8, 0xff, 0x00])).mimeType,
    "image/jpeg"
  );
  assert.equal(
    detectImageType(Buffer.from("RIFF0000WEBP")).mimeType,
    "image/webp"
  );
});

test("sanitizes downloaded filenames", () => {
  assert.equal(safeFilename("../../my:image.png"), "my-image.png");
});

test("directional view prompts explicitly distinguish image-left and image-right", () => {
  const left = buildCharacterViewPrompt({ characterName: "Mili", view: "left" });
  const right = buildCharacterViewPrompt({ characterName: "Mili", view: "right" });
  const frontLeft = buildCharacterViewPrompt({ characterName: "Mili", view: "front-left" });
  const frontRight = buildCharacterViewPrompt({ characterName: "Mili", view: "front-right" });
  const backLeft = buildCharacterViewPrompt({ characterName: "Mili", view: "back-left" });
  const backRight = buildCharacterViewPrompt({ characterName: "Mili", view: "back-right" });

  assert.match(left, /LEFT EDGE OF THE IMAGE/);
  assert.match(right, /RIGHT EDGE OF THE IMAGE/);
  assert.match(frontLeft, /LEFT EDGE OF THE IMAGE/);
  assert.match(frontRight, /RIGHT EDGE OF THE IMAGE/);
  assert.match(backLeft, /LEFT EDGE OF THE IMAGE/);
  assert.match(backRight, /RIGHT EDGE OF THE IMAGE/);
  assert.notEqual(left, right);
  assert.notEqual(frontLeft, frontRight);
  assert.notEqual(backLeft, backRight);
  assert.ok(CHARACTER_VIEW_ORIENTATION_RULES.front);
});

test("canonical front prompt cannot inherit a profile camera orientation", () => {
  const prompt = buildCharacterViewPrompt({
    characterName: "Mili",
    view: "front",
  });

  assert.match(prompt, /straight-on front view/);
  assert.match(prompt, /Camera yaw 0 degrees/);
  assert.match(prompt, /face, shoulders, chest, hips, knees and feet point straight toward the camera/i);
});

test("canonical Flow master prompt preserves identity but forces a fresh straight-on front view", () => {
  const prompt = buildCanonicalCharacterMasterPrompt({
    description: "Species: human. Presentation: boy. Age: 8 years old. Clothing: yellow kurta and brown sandals.",
    isExistingFlowCharacter: true,
  });

  assert.match(prompt, /existing saved Google Flow Character/i);
  assert.match(prompt, /newly approved canonical master reference image attached to this request/i);
  assert.match(prompt, /old displayed image, pose and camera orientation must not override/i);
  assert.match(prompt, /Species: human/);
  assert.match(prompt, /Age: 8 years old/);
  assert.match(prompt, /CAMERA ORIENTATION LOCK/i);
  assert.match(prompt, /yaw is 0 degrees/i);
  assert.match(prompt, /pitch is 0 degrees/i);
  assert.match(prompt, /reference defines identity only, NOT its camera angle/i);
  assert.match(prompt, /canonical Front master \(view 1 of 8\)/i);
});

test("new canonical Flow character prompt does not claim to update an existing saved character", () => {
  const prompt = buildCanonicalCharacterMasterPrompt({
    description: "A small brown fox with a green scarf.",
    isExistingFlowCharacter: false,
  });

  assert.match(prompt, /Create and save exactly one Google Flow Character/i);
  assert.doesNotMatch(prompt, /existing saved Google Flow Character/i);
  assert.match(prompt, /one straight-on full-body FRONT view/i);
});
