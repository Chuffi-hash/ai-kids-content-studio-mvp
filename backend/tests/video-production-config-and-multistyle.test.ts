import test from "node:test";
import assert from "node:assert/strict";
import {
  getCapabilitiesForAnimationPreset,
  getRendererCapabilityReport,
  mergeVideoProductionConfig,
  outputFormatToAspectRatio,
  resolveVideoProductionConfig,
  VISUAL_STYLE_PROFILES,
} from "../src/services/production-config/video-production-config.service.js";
import { GenerationPromptService, formatStructuredMetadataValue } from "../src/services/google-flow/generation-prompt.service.js";
import { RemotionManifestAdapter } from "../src/services/video-assembly/remotion-manifest.adapter.js";
import { calculateResponsiveCharacterPlacement } from "../../remotion/src/characters/placement-engine.js";

test("Multi-Style, Multi-Format, Multi-Animation Production System Suite", async (t) => {
  await t.test("1. Legacy stories without productionConfig receive safe backward-compatible defaults", () => {
    const legacy3d = resolveVideoProductionConfig({
      visualStyle: "3d_animated",
      visualBible: { projectVisualSettings: { aspectRatio: "9:16" } },
    });
    assert.equal(legacy3d.visualStyle, "stylized_3d");
    assert.equal(legacy3d.activeOutputFormat, "portrait_9_16");
    assert.equal(legacy3d.animationPreset, "standard");
    assert.equal(legacy3d.renderSettings.width, 1080);
    assert.equal(legacy3d.renderSettings.height, 1920);
    assert.equal(legacy3d.characterConsistency.identityLock, true);

    const emptyLegacy = resolveVideoProductionConfig(undefined);
    assert.equal(emptyLegacy.visualStyle, "illustrated_2d");
    assert.equal(emptyLegacy.activeOutputFormat, "landscape_16_9");
    assert.equal(emptyLegacy.renderSettings.width, 1920);
    assert.equal(emptyLegacy.renderSettings.height, 1080);
  });

  await t.test("2. Animation presets (full, standard, cinematic_limited, custom) and custom capability toggles", () => {
    const full = getCapabilitiesForAnimationPreset("full");
    assert.equal(full.characterBodyAnimation, true);
    assert.equal(full.lipSync, true);
    assert.equal(full.environmentalAnimation, true);

    const standard = getCapabilitiesForAnimationPreset("standard");
    assert.equal(standard.characterBodyAnimation, true);
    assert.equal(standard.lipSync, true);
    assert.equal(standard.environmentalAnimation, false);

    const limited = getCapabilitiesForAnimationPreset("cinematic_limited");
    assert.equal(limited.lipSync, false);
    assert.equal(limited.cameraMovement, true);
    assert.equal(limited.environmentalAnimation, true);

    const base = resolveVideoProductionConfig({});
    const mergedCustom = mergeVideoProductionConfig(base, {
      animationPreset: "custom",
      animationCapabilities: {
        ...base.animationCapabilities,
        lipSync: false,
        environmentalAnimation: true,
      },
      activeOutputFormat: "portrait_9_16",
      renderSettings: { ...base.renderSettings, quality: "720p" },
    });
    assert.equal(mergedCustom.animationPreset, "custom");
    assert.equal(mergedCustom.animationCapabilities.lipSync, false);
    assert.equal(mergedCustom.animationCapabilities.environmentalAnimation, true);
    assert.equal(mergedCustom.renderSettings.width, 720);
    assert.equal(mergedCustom.renderSettings.height, 1280);
  });

  await t.test("3. All 4 visual styles and both aspect ratios (16:9 & 9:16) propagate into prompts", () => {
    const sampleScene = {
      id: "s1",
      sceneId: "scene-1",
      number: 1,
      title: "Forest Path",
      location: "Sunlit bamboo forest path",
      timeOfDay: "Morning",
      lighting: "Soft golden rays",
      weather: "Clear",
      cameraDirection: "Eye-level wide establishing shot",
      aspectRatio: "9:16",
      visualPrompt: "Winding dirt path between tall green bamboo stalks",
      narration: "",
      environmentDescription: "",
      characterIds: [],
      charactersInScene: [],
      animationData: null,
    } as any;

    const sampleChar = {
      id: "c1",
      name: "Mohan",
      species: "human",
      visualDescription: "8-year-old boy with brown skin and messy black hair",
      clothing: "yellow kurta and blue shorts",
      distinctiveFeatures: "bright smile",
      canonicalAppearance: { species: "human", clothing: "yellow kurta and blue shorts", artStyle: "legacy 2D cartoon illustration" },
      referenceImageUrl: "/storage/mohan-master.png",
    } as any;

    const styles = ["stylized_3d", "illustrated_2d", "cinematic_hybrid", "reference_match"] as const;
    for (const style of styles) {
      assert.ok(VISUAL_STYLE_PROFILES[style]);
      const config = mergeVideoProductionConfig(resolveVideoProductionConfig({}), {
        visualStyle: style,
        activeOutputFormat: "portrait_9_16",
        referenceStyleProfile:
          style === "reference_match"
            ? {
                profileId: "yt-ref-1",
                renderingStyle: "Gouache storybook cel",
                characterStyle: "Expressive rounded silhouette",
                environmentStyle: "Layered painted woodland",
                lightingStyle: "Warm amber rim light",
                colorPalette: "Emerald green and ochre",
                cameraLanguage: "Slow tracking",
                motionCharacteristics: "Gentle",
                textureCharacteristics: "Paper grain",
                depthCharacteristics: "Three-plane parallax",
              }
            : null,
      });

      const bgPortrait = GenerationPromptService.buildSceneBackgroundPrompt(
        { visualStyle: style, aspectRatio: outputFormatToAspectRatio(config.activeOutputFormat), productionConfig: config },
        sampleScene,
      );
      assert.equal(bgPortrait.aspectRatio, "9:16");
      assert.equal(bgPortrait.width, 576);
      assert.equal(bgPortrait.height, 1024);
      assert.ok(bgPortrait.prompt.includes("vertical portrait environment plate"));
      assert.ok(bgPortrait.prompt.includes("never cropped from a landscape image"));
      assert.ok(!bgPortrait.prompt.includes("yellow kurta"), "Background must not inherit character clothing");

      const charPrompt = GenerationPromptService.buildCharacterPrompt(
        { visualStyle: style, productionConfig: config },
        sampleChar,
        "turnaround",
        { variation: "front-right" },
      );
      const flowCharPrompt = GenerationPromptService.buildGoogleFlowCharacterPrompt(
        { visualStyle: style, productionConfig: config },
        sampleChar,
        "master_reference",
      );
      assert.ok(charPrompt.prompt.includes("yellow kurta and blue shorts"), "Canonical character identity must be preserved");
      assert.ok(!charPrompt.prompt.includes("legacy 2D cartoon illustration"), "Legacy canonical artStyle must not override the selected production profile");
      assert.ok(!flowCharPrompt.prompt.includes("legacy 2D cartoon illustration"), "Google Flow must honor the selected production profile too");

      const expectedStyleDirective: Record<typeof style, string> = {
        stylized_3d: "Stylized high-quality 3D animated",
        illustrated_2d: "2D illustrated storybook",
        cinematic_hybrid: "Stylized animated character",
        reference_match: "Gouache storybook cel",
      };
      assert.ok(charPrompt.prompt.includes(expectedStyleDirective[style]), `Gemini prompt must use the selected ${style} profile`);
      assert.ok(flowCharPrompt.prompt.includes(expectedStyleDirective[style]), `Google Flow prompt must use the selected ${style} profile`);
      if (style === "reference_match") {
        assert.ok(charPrompt.prompt.includes("Gouache storybook cel"));
        assert.ok(bgPortrait.prompt.includes("Layered painted woodland"));
      }
    }
  });

  await t.test("4. RemotionManifestAdapter respects VideoProductionConfig format & capability toggles", async () => {
    const adapter = new RemotionManifestAdapter({ storageDir: "storage" });
    const baseConfig = resolveVideoProductionConfig({});
    const customConfig = mergeVideoProductionConfig(baseConfig, {
      activeOutputFormat: "portrait_9_16",
      animationPreset: "custom",
      animationCapabilities: {
        ...baseConfig.animationCapabilities,
        cameraMovement: false,
        environmentalAnimation: false,
        transitions: false,
        facialExpressions: false,
        lipSync: false,
        dialogue: false,
        narration: false,
        backgroundMusic: false,
      },
      renderSettings: { ...baseConfig.renderSettings, quality: "1080p", fps: 24, subtitleTheme: "karaoke" },
    });

    const story = {
      storyId: "story-prod-test",
      title: "Prod Config Story",
      visualBible: { productionConfig: customConfig },
    };
    const scenes = [
      {
        sceneId: "scene-1",
        number: 1,
        title: "Opening",
        narration: "Hello world",
        audioUrl: "/storage/narr.mp3",
        animationData: {
          cameraMovement: "zoom_in",
          transition: { type: "fade", durationMs: 500 },
          overlays: [
            { id: "ov-rain", type: "rain" },
            { id: "ov-title", type: "title_card", title: "Chapter 1" },
          ],
          characterInstances: [
            {
              instanceId: "inst-1",
              characterId: "pip",
              name: "Pip",
              x: 450,
              y: 420,
              expression: "happy",
              isSpeaker: true,
            },
          ],
          dialogueLines: [
            { id: "dl-1", characterId: "pip", text: "Hi!", startMs: 300, durationMs: 1200 },
          ],
        },
      },
    ];

    const manifest = await adapter.buildManifest(story, scenes, {
      backgroundMusic: "/storage/bgm.mp3",
    });

    assert.equal(manifest.format, "9:16");
    assert.equal(manifest.resolution, "1080p");
    assert.equal(manifest.fps, 24);
    assert.equal(manifest.subtitleTheme, "karaoke");
    assert.equal(manifest.backgroundMusic, undefined, "backgroundMusic disabled in config");
    assert.equal(manifest.scenes[0].cameraMovement, "static", "cameraMovement disabled in config");
    assert.equal(manifest.scenes[0].transition?.type, "none", "transitions disabled in config");
    assert.equal(manifest.scenes[0].narration, undefined, "narration disabled in config");
    assert.equal(manifest.scenes[0].dialogues.length, 0, "dialogue disabled in config");
    assert.equal(manifest.scenes[0].characterInstances[0].expression, "neutral", "facialExpressions disabled");
    assert.equal(manifest.scenes[0].characterInstances[0].isSpeaker, false, "lipSync disabled");
    assert.ok(!manifest.scenes[0].overlays?.some((o) => o.type === "rain"), "environmentalAnimation disabled");
    assert.ok(manifest.scenes[0].overlays?.some((o) => o.type === "title_card"), "non-environmental overlay kept");
  });

  await t.test("5. Portrait (9:16) and Landscape (16:9) character placement stay within safe viewport bounds", () => {
    const sampleInstances = [
      {
        instanceId: "inst-1",
        characterId: "pip",
        name: "Pip",
        x: 400,
        y: 450,
        scale: 1,
        rotation: 0,
        flipX: false,
        facingDirection: "front" as const,
        zIndex: 1,
        expression: "neutral" as const,
        isSpeaker: false,
      },
      {
        instanceId: "inst-2",
        characterId: "milo",
        name: "Milo",
        x: 880,
        y: 450,
        scale: 1,
        rotation: 0,
        flipX: true,
        facingDirection: "front" as const,
        zIndex: 2,
        expression: "neutral" as const,
        isSpeaker: false,
      },
    ];

    const portraitPlaced = calculateResponsiveCharacterPlacement({
      instances: sampleInstances,
      format: "9:16",
      canvasWidth: 1080,
      canvasHeight: 1920,
    });
    assert.equal(portraitPlaced.length, 2);
    for (const p of portraitPlaced) {
      assert.ok(p.x > 100 && p.x < 980, `Portrait X (${p.x}) must stay inside safe margins`);
      assert.ok(p.y > 900 && p.y < 1850, `Portrait Y (${p.y}) must anchor safely in lower frame`);
    }

    const landscapePlaced = calculateResponsiveCharacterPlacement({
      instances: sampleInstances,
      format: "16:9",
      canvasWidth: 1920,
      canvasHeight: 1080,
    });
    assert.equal(landscapePlaced.length, 2);
    for (const p of landscapePlaced) {
      assert.ok(p.x > 0 && p.x < 1920);
      assert.ok(p.y > 0 && p.y < 1080);
    }
  });

  await t.test("6. Renderer capability report accurately distinguishes supported, partially_supported, and planned", () => {
    const report = getRendererCapabilityReport();
    const sfx = report.find((c) => c.capability === "soundEffects");
    const transitions = report.find((c) => c.capability === "transitions");
    const lipSync = report.find((c) => c.capability === "lipSync");
    assert.equal(sfx?.status, "planned");
    assert.equal(transitions?.status, "partially_supported");
    assert.equal(lipSync?.status, "supported");
  });
});


test("Character accessory metadata is formatted safely for Gemini and Google Flow prompts", () => {
  const accessories = {
    hat: "none",
    blush: true,
    glasses: "none",
    freckles: false,
  };

  const formatted = formatStructuredMetadataValue(accessories);
  assert.match(formatted, /Hat: none/i);
  assert.match(formatted, /Blush: yes/i);
  assert.match(formatted, /Glasses: none/i);
  assert.match(formatted, /Freckles: no/i);
  assert.doesNotMatch(formatted, /\[object Object\]/i);
  assert.equal(formatStructuredMetadataValue("[object Object]"), "");

  const character = {
    id: "bholu-mother",
    name: "भोलू की माँ",
    species: "human",
    visualDescription: "Character - भोलू की माँ",
    clothing: "Storybook character",
    distinctiveFeatures: "Storybook character",
    canonicalAppearance: {
      species: "human",
      age: "adult woman",
      gender: "female",
      accessories,
      clothing: "orange saree",
    },
  } as any;
  const story = {
    visualStyle: "storybook_illustrated",
    productionConfig: resolveVideoProductionConfig({}),
  } as any;

  const geminiPrompt = GenerationPromptService.buildCharacterPrompt(
    story,
    character,
    "master_reference",
  ).prompt;
  const flowPrompt = GenerationPromptService.buildGoogleFlowCharacterPrompt(
    story,
    character,
    "master_reference",
  ).prompt;

  for (const prompt of [geminiPrompt, flowPrompt]) {
    assert.match(prompt, /Hat: none/i);
    assert.match(prompt, /Blush: yes/i);
    assert.match(prompt, /Glasses: none/i);
    assert.match(prompt, /Freckles: no/i);
    assert.doesNotMatch(prompt, /\[object Object\]/i);
    assert.doesNotMatch(prompt, /Appearance: Character - भोलू की माँ/i);
    assert.doesNotMatch(prompt, /Clothing: Storybook character/i);
  }
});


test("Soundtrack backgroundMusic & zero musicVolume persistence and Remotion manifest mute behavior", async () => {
  // 1. Legacy stories without saved backgroundMusic / musicVolume receive safe defaults
  const legacyDefault = resolveVideoProductionConfig({
    visualBible: {},
  });
  assert.equal(legacyDefault.renderSettings.backgroundMusic, "gentle-storybook");
  assert.equal(legacyDefault.renderSettings.musicVolume, 0.2);

  // 2. Saving partial renderSettings (as StoryDetailPage sends on mute) preserves existing fields and musicVolume = 0
  const mutedConfig = mergeVideoProductionConfig(legacyDefault, {
    renderSettings: {
      backgroundMusic: "playful-adventure",
      musicVolume: 0,
    } as any,
  });
  assert.equal(mutedConfig.renderSettings.width, legacyDefault.renderSettings.width);
  assert.equal(mutedConfig.renderSettings.height, legacyDefault.renderSettings.height);
  assert.equal(mutedConfig.renderSettings.fps, legacyDefault.renderSettings.fps);
  assert.equal(mutedConfig.renderSettings.backgroundMusic, "playful-adventure");
  assert.equal(mutedConfig.renderSettings.musicVolume, 0);

  const reloadedMuted = resolveVideoProductionConfig({
    visualBible: { productionConfig: mutedConfig },
  });
  assert.equal(reloadedMuted.renderSettings.backgroundMusic, "playful-adventure");
  assert.equal(reloadedMuted.renderSettings.musicVolume, 0);

  // 3. Clearing backgroundMusic to null ("No Background Music") persists as null
  const noMusicConfig = mergeVideoProductionConfig(reloadedMuted, {
    renderSettings: {
      ...reloadedMuted.renderSettings,
      backgroundMusic: null,
      musicVolume: 0.35,
    },
  });
  assert.equal(noMusicConfig.renderSettings.backgroundMusic, null);
  assert.equal(noMusicConfig.renderSettings.musicVolume, 0.35);

  const reloadedNoMusic = resolveVideoProductionConfig({
    visualBible: { productionConfig: noMusicConfig },
  });
  assert.equal(reloadedNoMusic.renderSettings.backgroundMusic, null);
  assert.equal(reloadedNoMusic.renderSettings.musicVolume, 0.35);

  // 4. Out-of-range musicVolume values clamp safely within [0, 1]
  const clampedLow = mergeVideoProductionConfig(legacyDefault, {
    renderSettings: { ...legacyDefault.renderSettings, musicVolume: -0.5 },
  });
  const clampedHigh = mergeVideoProductionConfig(legacyDefault, {
    renderSettings: { ...legacyDefault.renderSettings, musicVolume: 2.4 },
  });
  assert.equal(clampedLow.renderSettings.musicVolume, 0);
  assert.equal(clampedHigh.renderSettings.musicVolume, 1);

  // 5. RemotionManifestAdapter honors persisted musicVolume=0 and skips BGM resolution
  const adapter = new RemotionManifestAdapter({ storageDir: "storage" });
  const scenes = [
    {
      sceneId: "scene-1",
      number: 1,
      title: "Opening",
      narration: "Hello world",
      estimatedDurationMs: 4000,
      animationData: {
        characterInstances: [],
        animationClips: [],
        overlays: [],
        dialogueLines: [],
      },
    },
  ];

  const manifestMutedFromConfig = await adapter.buildManifest(
    {
      storyId: "story-muted-test",
      title: "Muted Soundtrack Story",
      visualBible: { productionConfig: reloadedMuted },
    } as any,
    scenes as any,
    {},
  );
  assert.equal(manifestMutedFromConfig.musicVolume, 0);
  assert.equal(manifestMutedFromConfig.backgroundMusic, undefined);

  // Explicit musicVolume=0 override wins even when saved config had 0.35
  const manifestExplicitMute = await adapter.buildManifest(
    {
      storyId: "story-override-mute",
      title: "Override Mute Story",
      visualBible: {
        productionConfig: mergeVideoProductionConfig(legacyDefault, {
          renderSettings: {
            ...legacyDefault.renderSettings,
            backgroundMusic: "gentle-storybook",
            musicVolume: 0.35,
          },
        }),
      },
    } as any,
    scenes as any,
    { musicVolume: 0 },
  );
  assert.equal(manifestExplicitMute.musicVolume, 0);
  assert.equal(manifestExplicitMute.backgroundMusic, undefined);

  // Explicit backgroundMusic=null clears saved soundtrack even with non-zero volume
  const manifestExplicitNoMusic = await adapter.buildManifest(
    {
      storyId: "story-explicit-none",
      title: "Explicit No Music Story",
      visualBible: { productionConfig: legacyDefault },
    } as any,
    scenes as any,
    { backgroundMusic: null, musicVolume: 0.5 },
  );
  assert.equal(manifestExplicitNoMusic.musicVolume, 0.5);
  assert.equal(manifestExplicitNoMusic.backgroundMusic, undefined);
});

test("backgroundMode, poetic-painting templateId, and top captionPosition persist across productionConfig and Remotion manifest", async () => {
  const poeticConfig = mergeVideoProductionConfig(resolveVideoProductionConfig({}), {
    visualStyle: "oil_painting_easel" as any,
    activeOutputFormat: "portrait_9_16",
    renderSettings: {
      templateId: "poetic-painting",
      backgroundMode: "include_characters",
      captionPosition: "top",
      subtitleTheme: "minimal",
    },
  });
  assert.equal(poeticConfig.visualStyle, "oil_painting_easel");
  assert.equal(poeticConfig.renderSettings.templateId, "poetic-painting");
  assert.equal(poeticConfig.renderSettings.backgroundMode, "include_characters");
  assert.equal(poeticConfig.renderSettings.captionPosition, "top");

  const reloaded = resolveVideoProductionConfig({
    visualStyle: "oil_painting_easel",
    visualBible: { productionConfig: poeticConfig },
  });
  assert.equal(reloaded.renderSettings.backgroundMode, "include_characters");
  assert.equal(reloaded.renderSettings.captionPosition, "top");

  const adapter = new RemotionManifestAdapter({ storageDir: "storage" });
  const manifest = await adapter.buildManifest(
    {
      storyId: "story-poetic-reel",
      title: "Poetic Easel Reel",
      visualStyle: "oil_painting_easel",
      visualBible: { productionConfig: reloaded },
    } as any,
    [
      {
        sceneId: "scene-1",
        number: 1,
        title: "Stanza 1",
        narration: "तो फिर क्यों अकेले खड़े हो",
        imageUrl: "https://example.com/painting.png",
        estimatedDurationMs: 4000,
        animationData: {
          background: { mode: "include_characters", imageUrl: "https://example.com/painting.png" },
          characterInstances: [],
          animationClips: [],
          overlays: [],
          dialogueLines: [],
        },
      },
    ] as any,
    {},
  );
  assert.equal(manifest.templateId, "poetic-painting");
  assert.equal(manifest.backgroundMode, "include_characters");
  assert.equal(manifest.captionPosition, "top");
  assert.equal((manifest.scenes[0]?.background as any)?.mode, "include_characters");
});
