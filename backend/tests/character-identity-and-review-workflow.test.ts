import test from "node:test";
import assert from "node:assert/strict";
import {
  GenerationPromptService,
  extractCanonicalCharacterIdentity,
  formatStructuredMetadataValue,
} from "../src/services/google-flow/generation-prompt.service.js";
import { resolveMasterReferenceApproval } from "../src/services/google-flow/story-context.service.js";
import { CharacterReferenceService } from "../src/services/character-studio/character-reference.service.js";
import { prisma } from "../src/services/database/database.service.js";

test("Character Identity, Metadata, Prompt Integrity & Review Workflow Regression Suite", async (t) => {
  await t.test("1. Human character named उल्लू दादाजी with explicit human species remains human (no owl locks)", () => {
    const ulluDadaji = {
      id: "char-ullu-dadaji",
      name: "उल्लू दादाजी",
      species: "human",
      visualDescription: "Kind elderly village storyteller with white beard and spectacles",
      distinctiveFeatures: "Round glasses and wooden walking stick",
      canonicalAppearance: {
        species: "human",
        clothing: "white cotton kurta and beige shawl",
      },
    };

    const identity = extractCanonicalCharacterIdentity(ulluDadaji as any);
    assert.equal(identity.speciesCategory, "human");
    assert.equal(identity.genderPresentation, "male");
    assert.ok(identity.age && /elderly/i.test(identity.age));

    const flowPrompt = GenerationPromptService.buildGoogleFlowCharacterPrompt(
      { visualStyle: "2D storybook" },
      ulluDadaji as any,
      "master_reference",
    );
    assert.ok(!/SPECIES LOCK:.*owl/i.test(flowPrompt.prompt), "Human character must not get owl species lock");
    assert.ok(!/owl beak|owl eyes|wings and owl feet/i.test(flowPrompt.prompt), "Human character must not get owl anatomy");
    assert.ok(flowPrompt.prompt.includes("white cotton kurta"));
  });

  await t.test("2. Actual owl with explicit owl species remains an owl and gets owl species lock", () => {
    const actualOwl = {
      id: "char-real-owl",
      name: "Ullu",
      species: "owl",
      visualDescription: "Wise brown feathered owl with golden eyes",
      canonicalAppearance: {
        species: "owl",
        featherColor: "warm brown",
        beakDescription: "small curved amber beak",
      },
    };

    const identity = extractCanonicalCharacterIdentity(actualOwl as any);
    assert.ok(identity.speciesCategory.toLowerCase().includes("owl"));

    const flowPrompt = GenerationPromptService.buildGoogleFlowCharacterPrompt(
      { visualStyle: "2D storybook" },
      actualOwl as any,
      "master_reference",
    );
    assert.ok(/SPECIES LOCK:.*owl/i.test(flowPrompt.prompt));
    assert.ok(flowPrompt.prompt.includes("warm brown"));
  });

  await t.test("3. Human character named भोलू की माँ resolves to adult woman and overrides stale 'boy' gender", () => {
    const bholuMom = {
      id: "char-bholu-mom",
      name: "भोलू की माँ",
      species: "human",
      gender: "boy",
      canonicalAppearance: {
        species: "human",
        gender: "boy",
        age: "8 years old",
        clothing: "teal cotton saree with yellow border",
      },
    };

    const identity = extractCanonicalCharacterIdentity(bholuMom as any);
    assert.equal(identity.speciesCategory, "human");
    assert.equal(identity.genderPresentation, "female");
    assert.equal(identity.age, "adult woman");
    assert.ok(!/elderly/i.test(identity.age || ""), "Mother must not be made elderly merely for being a mother");

    const flowPrompt = GenerationPromptService.buildGoogleFlowCharacterPrompt(
      { visualStyle: "2D storybook" },
      bholuMom as any,
      "master_reference",
    );
    assert.ok(flowPrompt.prompt.includes("Presentation: female"));
    assert.ok(flowPrompt.prompt.includes("Age: adult woman"));
    assert.ok(!/\bPresentation:\s*boy\b/i.test(flowPrompt.prompt));
  });

  await t.test("4. Missing age or appearance is not fabricated for generic characters", () => {
    const genericChar = {
      id: "char-plain",
      name: "Raju",
      species: "human",
      visualDescription: "Storybook character",
      distinctiveFeatures: "Character - Raju",
      canonicalAppearance: {
        species: "human",
      },
    };

    const identity = extractCanonicalCharacterIdentity(genericChar as any);
    assert.equal(identity.age, undefined, "Missing age must not be fabricated");
    assert.ok(!identity.visualDescription.includes("Storybook character"));
    assert.ok(!identity.distinctiveFeatures.includes("Character - Raju"));
  });

  await t.test("5. Structured & nested accessories format cleanly without [object Object]", () => {
    const formatted = formatStructuredMetadataValue([
      { name: "glasses", colour: "gold", material: "metal" },
      { type: "bangles", color: "red", details: { pattern: "dotted", count: 2 } },
      null,
      "woven satchel",
    ]);
    assert.ok(!formatted.includes("[object Object]"));
    assert.ok(formatted.includes("gold metal glasses"));
    assert.ok(formatted.includes("red bangles"));
    assert.ok(formatted.includes("woven satchel"));

    const charWithObjects = {
      id: "char-obj",
      name: "Meera",
      species: "human",
      canonicalAppearance: {
        species: "human",
        clothing: { top: "yellow tunic", bottom: "blue skirt" },
        accessories: [{ name: "ribbon", color: "red", material: "silk" }],
        footwear: { color: "brown", name: "sandals" },
      },
    };
    const identity = extractCanonicalCharacterIdentity(charWithObjects as any);
    assert.ok(!identity.clothing.includes("[object Object]"));
    assert.ok(identity.clothing.includes("yellow tunic"));
    assert.ok(!String(identity.accessories).includes("[object Object]"));
    assert.ok(String(identity.accessories).includes("red silk ribbon"));
    assert.ok(String(identity.footwear).includes("brown sandals"));
  });

  await t.test("6. Background prompts preserve environment details, exclude characters, and ignore stale provider wrappers", () => {
    const scene = {
      id: "sc-1",
      sceneId: "scene-1",
      number: 1,
      title: "Village Courtyard",
      location: "Sunlit rural courtyard with mango tree and clay pots",
      timeOfDay: "Morning",
      lighting: "Warm golden sunlight",
      weather: "Clear",
      cameraDirection: "Eye-level wide establishing shot",
      aspectRatio: "16:9",
      visualPrompt: "Mud-plastered courtyard, wooden bench under a leafy mango tree, terracotta water pots",
      narration: 'Mohan shouted, "Come look at this!" as Bholu ran across the yard.',
      environmentDescription: "",
      characterIds: [],
      charactersInScene: [],
      animationData: null,
    };

    const bgPrompt = GenerationPromptService.buildSceneBackgroundPrompt(
      { visualStyle: "illustrated_2d", aspectRatio: "16:9" },
      scene as any,
      "Create one premium cinematic storybook environment illustration of Old Wrapper. STRICT INSTRUCTION: Environment only!",
    );

    assert.equal(bgPrompt.aspectRatio, "16:9");
    assert.equal(bgPrompt.width, 1024);
    assert.equal(bgPrompt.height, 576);
    assert.ok(bgPrompt.prompt.includes("terracotta water pots"));
    assert.ok(!bgPrompt.prompt.includes("Old Wrapper"), "Must not re-wrap previous rendered provider prompt");
    assert.ok(!bgPrompt.prompt.includes("Mohan shouted"), "Must not inject character dialogue");
    assert.ok(bgPrompt.prompt.includes("Absolutely NO characters"));
  });

  await t.test("7. Master review workflow: approval validation, stale asset protection, and rejection", async () => {
    // 7a. resolveMasterReferenceApproval rejects unapproved / rejected / mismatched URLs
    const needsReview = resolveMasterReferenceApproval(
      {
        references: { mainUrl: "/storage/m1.png", masterAssetId: "a1" },
        assets: [{ id: "a1", url: "/storage/m1.png", isMasterReference: true, validationStatus: "needs_review" }],
      },
      "/storage/m1.png",
    );
    assert.equal(needsReview.approved, false);
    assert.equal(needsReview.status, "needs_review");

    const rejected = resolveMasterReferenceApproval(
      {
        references: { mainUrl: "/storage/m1.png", masterAssetId: "a1", masterValidationStatus: "rejected" },
        assets: [{ id: "a1", url: "/storage/m1.png", isMasterReference: true, validationStatus: "rejected" }],
      },
      "/storage/m1.png",
    );
    assert.equal(rejected.approved, false);
    assert.equal(rejected.status, "rejected");

    // 7b. CharacterReferenceService.approveMasterReference blocks stale assetId / referenceUrl
    const origFindUnique = prisma.character.findUnique;
    const origUpdate = prisma.character.update;
    let savedCharacterState: any = {
      id: "char-review-test",
      name: "ReviewChar",
      referenceImageUrl: "/storage/new-master.png",
      canonicalAppearance: {
        references: {
          mainUrl: "/storage/new-master.png",
          masterAssetId: "asset-new",
          masterValidationStatus: "needs_review",
        },
        assets: [
          {
            id: "asset-new",
            characterId: "char-review-test",
            assetType: "main",
            url: "/storage/new-master.png",
            isMasterReference: true,
            validationStatus: "needs_review",
            prompt: "test",
            provider: "google_flow",
            model: "google_flow",
            createdAt: new Date().toISOString(),
          },
        ],
      },
    };

    (prisma.character as any).findUnique = async () => savedCharacterState;
    (prisma.character as any).update = async ({ data }: any) => {
      savedCharacterState = { ...savedCharacterState, ...data };
      return savedCharacterState;
    };

    try {
      const service = new CharacterReferenceService();

      // Stale referenceUrl must fail
      await assert.rejects(
        () =>
          service.approveMasterReference("char-review-test", {
            assetId: "asset-new",
            referenceUrl: "/storage/old-master.png",
          }),
        /STALE_MASTER_REFERENCE/,
      );

      // Stale assetId must fail
      await assert.rejects(
        () =>
          service.approveMasterReference("char-review-test", {
            assetId: "asset-old",
            referenceUrl: "/storage/new-master.png",
          }),
        /STALE_MASTER_REFERENCE/,
      );

      // Valid current assetId + referenceUrl approves cleanly
      const approved = await service.approveMasterReference("char-review-test", {
        assetId: "asset-new",
        referenceUrl: "/storage/new-master.png",
      });
      assert.equal(approved.masterAsset.validationStatus, "validated");
      assert.equal(
        approved.character.canonicalAppearance.references.masterApprovedReferenceUrl,
        "/storage/new-master.png",
      );

      // Rejecting clears approval and keeps asset in assets[]
      const rejectedRes = await service.rejectMasterReference("char-review-test", {
        assetId: "asset-new",
        referenceUrl: "/storage/new-master.png",
        reason: "Wrong outfit color",
      });
      assert.equal(rejectedRes.masterAsset?.validationStatus, "rejected");
      assert.equal(
        rejectedRes.character.canonicalAppearance.references.masterApprovedReferenceUrl,
        null,
      );
      assert.equal(rejectedRes.character.canonicalAppearance.assets.length, 1);
    } finally {
      (prisma.character as any).findUnique = origFindUnique;
      (prisma.character as any).update = origUpdate;
    }
  });
});
