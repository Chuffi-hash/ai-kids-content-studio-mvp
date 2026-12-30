import { test } from "node:test";
import assert from "node:assert";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  EMOTION_EFFECT_TYPES,
  EMOTION_EFFECT_META,
  renderEmotionEffectXml,
  isEmotionEffectType,
  EmotionOverlayLike,
} from "../src/services/animation/emotion-effects.js";
import { normalizeOverlayType } from "../src/services/story-generation/story-importer.service.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test("Emotion Effects - the backend copy is byte-identical to the shared remotion module", () => {
  const backendPath = path.resolve(__dirname, "../src/services/animation/emotion-effects.ts");
  const remotionPath = path.resolve(__dirname, "../../remotion/src/overlays/emotion-effects.ts");
  const backendSrc = fs.readFileSync(backendPath, "utf8");
  const remotionSrc = fs.readFileSync(remotionPath, "utf8");
  assert.strictEqual(backendSrc, remotionSrc, "backend/src/services/animation/emotion-effects.ts must be copied verbatim from remotion/src/overlays/emotion-effects.ts");
});

function baseOverlay(type: string, extra: Partial<EmotionOverlayLike> = {}): EmotionOverlayLike {
  return {
    id: `overlay-${type}-test`,
    type,
    x: 400,
    y: 300,
    targetX: 700,
    targetY: 320,
    radius: 60,
    startMs: 0,
    durationMs: 4000,
    color: "#f43f5e",
    ...extra,
  };
}

const FORMATS: Array<{ width: number; height: number; name: string }> = [
  { width: 1280, height: 720, name: "16:9" },
  { width: 720, height: 1280, name: "9:16" },
  { width: 1080, height: 1080, name: "1:1" },
  { width: 864, height: 1080, name: "4:5" },
];

test("Emotion Effects - every type renders valid, finite, deterministic SVG in every format", () => {
  for (const type of EMOTION_EFFECT_TYPES) {
    for (const fmt of FORMATS) {
      const overlay = baseOverlay(type);
      for (const t of [0, 500, 1200, 2200, 3200, 3900, 4100]) {
        const xml = renderEmotionEffectXml(overlay, t, fmt.width, fmt.height);
        if (t > (overlay.durationMs as number)) {
          assert.strictEqual(xml, "", `${type} should be empty past its duration at ${fmt.name}`);
          continue;
        }
        assert.ok(typeof xml === "string", `${type} must return a string at t=${t} (${fmt.name})`);
        if (xml) {
          assert.ok(!/NaN|undefined|Infinity/.test(xml), `${type} produced invalid markup at t=${t} (${fmt.name}): ${xml.slice(0, 200)}`);
        }
      }
      // Determinism: same input, same output.
      const a = renderEmotionEffectXml(overlay, 1500, fmt.width, fmt.height);
      const b = renderEmotionEffectXml(overlay, 1500, fmt.width, fmt.height);
      assert.strictEqual(a, b, `${type} must render deterministically at ${fmt.name}`);
    }
  }
});

test("Emotion Effects - nothing renders outside the overlay's startMs..durationMs window", () => {
  const overlay = baseOverlay("heartbreak", { startMs: 1000, durationMs: 2000 });
  assert.strictEqual(renderEmotionEffectXml(overlay, 500), "", "before start");
  assert.strictEqual(renderEmotionEffectXml(overlay, 3200), "", "after end");
  assert.notStrictEqual(renderEmotionEffectXml(overlay, 1500), "", "inside window");
});

test("Emotion Effects - heartbreak's two halves are together early and clearly apart late", () => {
  const overlay = baseOverlay("heartbreak", { startMs: 0, durationMs: 4000, radius: 80 });
  const early = renderEmotionEffectXml(overlay, 300, 1280, 720);
  const late = renderEmotionEffectXml(overlay, 3500, 1280, 720);
  // Early: one combined heart, no translate-apart groups yet (split hasn't started before 35% of duration).
  assert.ok(!/translate\(-?\d/.test(early), "heart halves should not have drifted apart yet early on");
  // Late: two halves, each inside its own translated/rotated <g>, moving apart.
  const translateMatches = late.match(/<g transform="translate\(/g) || [];
  assert.ok(translateMatches.length >= 2, "heart halves should be in their own translated groups once broken");
});

test("Emotion Effects - isEmotionEffectType recognizes exactly the declared types", () => {
  for (const type of EMOTION_EFFECT_TYPES) {
    assert.ok(isEmotionEffectType(type), `${type} should be recognized`);
  }
  assert.ok(!isEmotionEffectType("rain"), "an existing weather type must not be treated as an emotion effect");
  assert.ok(!isEmotionEffectType("not_a_real_type"), "unknown strings must not be treated as emotion effects");
});

test("Emotion Effects - metadata covers every type with a usable placement", () => {
  for (const type of EMOTION_EFFECT_TYPES) {
    const meta = EMOTION_EFFECT_META[type];
    assert.ok(meta, `${type} needs metadata`);
    assert.ok(["full_frame", "placed", "two_point"].includes(meta.placement), `${type} has a valid placement`);
    assert.ok(["below_characters", "above_characters"].includes(meta.layerPosition), `${type} has a valid layerPosition`);
    assert.ok(meta.label && meta.icon && meta.color, `${type} has label/icon/color`);
  }
});

test("Emotion Effects - script Effects: words map to the right overlay type", () => {
  assert.strictEqual(normalizeOverlayType("heartbreak"), "heartbreak");
  assert.strictEqual(normalizeOverlayType("Heart Break"), "heartbreak");
  assert.strictEqual(normalizeOverlayType("heartbeat"), "heartbeat");
  assert.strictEqual(normalizeOverlayType("floating_hearts"), "floating_hearts");
  assert.strictEqual(normalizeOverlayType("love"), "floating_hearts");
  assert.strictEqual(normalizeOverlayType("rose_petals"), "rose_petals");
  assert.strictEqual(normalizeOverlayType("breakup"), "broken_bond");
  assert.strictEqual(normalizeOverlayType("teardrops"), "teardrops");
  assert.strictEqual(normalizeOverlayType("crying"), "teardrops");
  assert.strictEqual(normalizeOverlayType("gloom"), "gloom");
  assert.strictEqual(normalizeOverlayType("memories"), "memory_glow");
  assert.strictEqual(normalizeOverlayType("anger"), "anger_burst");
  assert.strictEqual(normalizeOverlayType("shock"), "shock_lines");
  assert.strictEqual(normalizeOverlayType("doubt"), "doubt_marks");
  assert.strictEqual(normalizeOverlayType("joy"), "joy_confetti");
  // Hindi phrases (checked against the raw tag, since the cleaning step strips Devanagari).
  assert.strictEqual(normalizeOverlayType("दिल टूटना"), "heartbreak");
  assert.strictEqual(normalizeOverlayType("आँसू"), "teardrops");
  assert.strictEqual(normalizeOverlayType("गुस्सा"), "anger_burst");
  // Existing weather types still work (regression check).
  assert.strictEqual(normalizeOverlayType("Sunshine Rays"), "sunshine_rays");
  assert.strictEqual(normalizeOverlayType("falling_leaves"), "falling_leaves");
});

test("Emotion Effects - full-frame types ignore x/y and placed types use them", () => {
  const fullFrameTypes = EMOTION_EFFECT_TYPES.filter((t) => EMOTION_EFFECT_META[t].placement === "full_frame");
  const placedTypes = EMOTION_EFFECT_TYPES.filter((t) => EMOTION_EFFECT_META[t].placement === "placed");
  assert.ok(fullFrameTypes.length > 0 && placedTypes.length > 0, "both placements should exist");

  for (const type of fullFrameTypes) {
    const a = renderEmotionEffectXml(baseOverlay(type, { x: 100, y: 100 }), 1000, 1280, 720);
    const b = renderEmotionEffectXml(baseOverlay(type, { x: 900, y: 500 }), 1000, 1280, 720);
    assert.strictEqual(a, b, `${type} is full-frame and must ignore x/y`);
  }
  for (const type of placedTypes) {
    const a = renderEmotionEffectXml(baseOverlay(type, { x: 100, y: 100 }), 1000, 1280, 720);
    const b = renderEmotionEffectXml(baseOverlay(type, { x: 900, y: 500 }), 1000, 1280, 720);
    assert.notStrictEqual(a, b, `${type} is placed and must respond to x/y`);
  }
});
