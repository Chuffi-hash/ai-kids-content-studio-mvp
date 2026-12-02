import test from "node:test";
import assert from "node:assert/strict";
import {
  GenerationPromptService,
  extractCanonicalCharacterIdentity,
  formatCanonicalIdentitySection,
  normalizeCharacterFacingDirection,
  DIRECTIONAL_CAMERA_ORIENTATIONS,
} from "../src/services/google-flow/generation-prompt.service.js";
import { GoogleFlowAssetImportService } from "../src/services/google-flow/google-flow-asset-import.service.js";

const ALL_8_DIRECTIONS = [
  "front",
  "front-left",
  "front-right",
  "left",
  "right",
  "back-left",
  "back-right",
  "back",
] as const;

const SAMPLE_CHARACTER = {
  id: "char-mohan-1",
  name: "Mohan",
  species: "human",
  visualDescription: "8-year-old Indian boy with warm brown skin, round friendly face, dark brown eyes, and messy black hair",
  distinctiveFeatures: "small mole on left cheek, bright curious smile",
  clothing: "bright yellow kurta, blue denim shorts, brown leather sandals",
  referenceImageUrl: "/storage/mohan-master.png",
  canonicalAppearance: {
    age: "8 years old",
    gender: "boy",
    skinColor: "warm medium brown",
    eyeShape: "round",
    eyeColor: "dark brown",
    hairColor: "jet black",
    hairstyle: "short tousled hair",
    footwear: "brown leather sandals",
    accessories: "woven red friendship bracelet",
    artStyle: "2D storybook cartoon illustration",
    colourPalette: "warm yellow, cobalt blue, earthy brown",
    references: {
      mainUrl: "/storage/mohan-master.png",
    },
  },
};

test("Character Canonical Identity & Directional Prompt Consistency Suite", async (t) => {
  await t.test("1. Canonical character identity extracts all structured fields and remains unchanged across all 8 directions", () => {
    const identity = extractCanonicalCharacterIdentity(SAMPLE_CHARACTER as any);
    assert.equal(identity.name, "Mohan");
    assert.equal(identity.speciesCategory, "human");
    assert.equal(identity.age, "8 years old");
    assert.equal(identity.skinOrFurColour, "warm medium brown");
    assert.equal(identity.eyeDetails, "round, dark brown");
    assert.equal(identity.hairColour, "jet black");
    assert.equal(identity.hairstyle, "short tousled hair");
    assert.equal(identity.footwear, "brown leather sandals");
    assert.equal(identity.accessories, "woven red friendship bracelet");
    assert.equal(identity.canonicalReferenceUrl, "/storage/mohan-master.png");

    const prompts = ALL_8_DIRECTIONS.map((dir) =>
      GenerationPromptService.buildCharacterPrompt(
        { visualStyle: "2D storybook cartoon illustration" },
        SAMPLE_CHARACTER as any,
        "turnaround",
        { variation: dir }
      )
    );

    // Every directional prompt must preserve the exact same canonical identity fields
    for (const result of prompts) {
      assert.ok(result.prompt.includes("IMMUTABLE CHARACTER IDENTITY:"));
      assert.ok(result.prompt.includes("woven red friendship bracelet"));
      assert.ok(result.prompt.includes("bright yellow kurta"));
      assert.ok(result.prompt.includes("brown leather sandals"));
      assert.equal(result.referenceImageUrl, "/storage/mohan-master.png");
    }
  });

  await t.test("1b. Explicit owl species Dadaji overrides stale human/child metadata while human उल्लू दादाजी stays human", () => {
    const owlDadaji = {
      ...SAMPLE_CHARACTER,
      name: "उल्लू दादाजी",
      species: "owl",
      // Deliberately retain stale Character Studio data with explicit owl species:
      visualDescription: "8-year-old Indian boy with warm brown skin, short black hair and a round human face",
      distinctiveFeatures: "small mole on left cheek, messy black hair",
      clothing: "deep maroon kurta, beige dhoti and a cream wool shawl",
      canonicalAppearance: {
        ...SAMPLE_CHARACTER.canonicalAppearance,
        species: "owl",
        age: "8 years old",
        gender: "female",
        skinColor: undefined,
        furColor: undefined,
      },
    };

    const identity = extractCanonicalCharacterIdentity(owlDadaji as any);
    assert.match(identity.speciesCategory, /owl/i);
    assert.match(identity.age || "", /elderly|70|80/i);
    assert.equal(identity.genderPresentation, "male");
    assert.match(identity.visualDescription, /elderly anthropomorphic owl/i);
    assert.match(identity.distinctiveFeatures, /owl beak|feather/i);
    assert.equal(identity.hairColour, undefined);
    assert.equal(identity.hairstyle, undefined);
    assert.equal(identity.skinOrFurColour, undefined);

    const formattedIdentity = formatCanonicalIdentitySection(identity);
    assert.doesNotMatch(formattedIdentity, /8-year-old|Indian boy|human skin|black hair/i);
    assert.match(formattedIdentity, /owl/i);

    const flowPrompt = GenerationPromptService.buildGoogleFlowCharacterPrompt(
      { visualStyle: "2D storybook illustration" },
      owlDadaji as any,
      "turnaround",
      { variation: "back-left", isExistingFlowCharacter: true },
    );
    assert.match(flowPrompt.prompt, /SPECIES LOCK/i);
    assert.match(flowPrompt.prompt, /AGE LOCK/i);
    assert.match(flowPrompt.prompt, /owl/i);
    assert.match(flowPrompt.prompt, /elderly/i);
    assert.match(flowPrompt.prompt, /135 degrees/i);
    assert.match(flowPrompt.negativePrompt, /human face/i);
    assert.match(flowPrompt.negativePrompt, /childlike proportions/i);
    assert.equal(flowPrompt.requestedDirection, "back-left");
  });

  await t.test("1c. Custom prompt overrides cannot remove canonical identity or the requested back angle", () => {
    const result = GenerationPromptService.buildCharacterPrompt(
      { visualStyle: "2D storybook cartoon illustration" },
      SAMPLE_CHARACTER as any,
      "turnaround",
      {
        variation: "back-left",
        promptOverride: "Add a small brass lantern in the character's left hand.",
      },
    );

    assert.ok(result.prompt.includes("IMMUTABLE CHARACTER IDENTITY:"));
    assert.ok(result.prompt.includes("8 years old"));
    assert.ok(result.prompt.includes("brown leather sandals"));
    assert.ok(result.prompt.includes("Back three-quarter left"));
    assert.ok(result.prompt.includes("small brass lantern"));
    assert.equal(result.requestedDirection, "back-left");
    assert.match(result.negativePrompt, /front face/i);
    assert.match(result.negativePrompt, /both eyes visible/i);
  });

  await t.test("2. Each directional prompt contains exactly one requested camera angle and never mixes angles", () => {
    for (const dir of ALL_8_DIRECTIONS) {
      const result = GenerationPromptService.buildCharacterPrompt(
        { visualStyle: "2D storybook" },
        SAMPLE_CHARACTER as any,
        "turnaround",
        { variation: dir }
      );
      assert.equal(result.requestedDirection, dir);

      const expectedLabel = DIRECTIONAL_CAMERA_ORIENTATIONS[dir].label;
      assert.ok(
        result.prompt.includes(`Generate ONLY the requested [${expectedLabel}] view.`),
        `Prompt for ${dir} must specify [${expectedLabel}]`
      );

      // Ensure no other direction's [Label] is mixed into this prompt
      for (const otherDir of ALL_8_DIRECTIONS) {
        if (otherDir === dir) continue;
        const otherLabel = DIRECTIONAL_CAMERA_ORIENTATIONS[otherDir].label;
        assert.ok(
          !result.prompt.includes(`[${otherLabel}]`),
          `Prompt for ${dir} must NOT contain [${otherLabel}]`
        );
      }
    }
  });

  await t.test("3. Rear views (back, back-left, back-right) suppress front facial features in negative prompt", () => {
    for (const rearDir of ["back", "back-left", "back-right"] as const) {
      const result = GenerationPromptService.buildCharacterPrompt(
        {},
        SAMPLE_CHARACTER as any,
        "turnaround",
        { variation: rearDir }
      );
      assert.ok(result.negativePrompt.includes("front face"));
      assert.ok(result.negativePrompt.includes("both eyes visible"));
    }

    const frontResult = GenerationPromptService.buildCharacterPrompt(
      {},
      SAMPLE_CHARACTER as any,
      "turnaround",
      { variation: "front" }
    );
    assert.ok(!frontResult.negativePrompt.includes("front face"));
  });

  await t.test("4. Underscored directional aliases normalize cleanly to hyphenated 8-direction keys", () => {
    assert.equal(normalizeCharacterFacingDirection("three_quarter_left"), "front-left");
    assert.equal(normalizeCharacterFacingDirection("three_quarter_right"), "front-right");
    assert.equal(normalizeCharacterFacingDirection("left_profile"), "left");
    assert.equal(normalizeCharacterFacingDirection("right_profile"), "right");
    assert.equal(normalizeCharacterFacingDirection("back_three_quarter_left"), "back-left");
    assert.equal(normalizeCharacterFacingDirection("back_three_quarter_right"), "back-right");
    assert.throws(
      () => normalizeCharacterFacingDirection("unknown_angle"),
      /Unsupported character facing direction/,
    );
  });

  await t.test("5. Invalid image responses (empty, invalid MIME, tiny dimensions, extreme aspect ratio) are rejected", async () => {
    await assert.rejects(
      () =>
        GoogleFlowAssetImportService.importAsset({
          target: "character_view",
          characterId: "char-mohan-1",
          imageData: Buffer.alloc(0),
        }),
      /empty/i
    );

    await assert.rejects(
      () =>
        GoogleFlowAssetImportService.importAsset({
          target: "character_view",
          characterId: "char-mohan-1",
          imageData: Buffer.from("not-an-image"),
        }),
      /Unsupported image format/i
    );

    // Valid PNG header with 10x10 dimensions (below 32x32 floor)
    const tinyPng = Buffer.from(
      "89504e470d0a1a0a0000000d494844520000000a0000000a08060000008d32cfbd",
      "hex"
    );
    await assert.rejects(
      () =>
        GoogleFlowAssetImportService.importAsset({
          target: "character_view",
          characterId: "char-mohan-1",
          imageData: tinyPng,
        }),
      /Invalid or unknown dimensions/i
    );
  });

  await t.test("6. Existing Flow character master refresh uses the attached canonical identity and resets camera to front", () => {
    const result = GenerationPromptService.buildGoogleFlowCharacterPrompt(
      { visualStyle: "2D storybook cartoon illustration" },
      SAMPLE_CHARACTER as any,
      "master_reference",
      { isExistingFlowCharacter: true },
    );

    assert.match(result.prompt, /IDENTITY REFRESH/i);
    assert.match(result.prompt, /newly approved canonical master image attached to this request/i);
    assert.match(result.prompt, /saved Google Flow Character is only the update target/i);
    assert.match(result.prompt, /source image defines identity only, NOT camera orientation/i);
    assert.match(result.prompt, /camera yaw 0 degrees/i);
    assert.match(result.prompt, /straight-on full-body FRONT view/i);
    assert.doesNotMatch(result.prompt, /currently selected in this Google Flow editor as the ONLY visual identity source/i);
  });

  await t.test("7. Opposite directional views use explicit, non-overlapping image-edge instructions", () => {
    const flowPrompt = (direction: typeof ALL_8_DIRECTIONS[number]) =>
      GenerationPromptService.buildGoogleFlowCharacterPrompt(
        { visualStyle: "2D storybook cartoon illustration" },
        SAMPLE_CHARACTER as any,
        "turnaround",
        { variation: direction, isExistingFlowCharacter: true },
      ).prompt;

    const left = flowPrompt("left");
    const right = flowPrompt("right");
    const frontLeft = flowPrompt("front-left");
    const frontRight = flowPrompt("front-right");
    const backLeft = flowPrompt("back-left");
    const backRight = flowPrompt("back-right");

    assert.match(left, /LEFT EDGE OF THE IMAGE/i);
    assert.match(right, /RIGHT EDGE OF THE IMAGE/i);
    assert.match(frontLeft, /LEFT EDGE OF THE IMAGE/i);
    assert.match(frontRight, /RIGHT EDGE OF THE IMAGE/i);
    assert.match(backLeft, /LEFT EDGE OF THE IMAGE/i);
    assert.match(backRight, /RIGHT EDGE OF THE IMAGE/i);
    assert.notEqual(left, right);
    assert.notEqual(frontLeft, frontRight);
    assert.notEqual(backLeft, backRight);
  });
});
