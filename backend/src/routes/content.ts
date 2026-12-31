import express, { Router } from "express";
import fs from "fs";
import path from "path";
import { generateStory } from "../services/story.service.js";
import { generateScenes } from "../services/scene.service.js";
import {
  getRendererCapabilityReport,
  mergeVideoProductionConfig,
  outputFormatToAspectRatio,
  resolveVideoProductionConfig,
  VISUAL_STYLE_PROFILES,
} from "../services/production-config/video-production-config.service.js";
import { StoryGenerationService } from "../services/story-generation/story-generation.service.js";
import { StoryImporterService } from "../services/story-generation/story-importer.service.js";
import { normalizeScriptWithAI } from "../services/story-generation/parser/ai-script-normalizer.js";
import { bindCharacterAssets } from "../services/animation/character-binding.js";
import { withWalkCutouts } from "../services/animation/walk-cutouts.js";
import { applyScriptStaging } from "../services/story-generation/script-staging.js";
import { generateHookVariants, generateSocialMetadata } from "../services/story-generation/story-metadata.service.js";
import {
  getStoryByStoryId,
  getScenesByStoryId,
  getImagesBySceneId,
  getImagesBySceneIds,
  createScene,
  createImage,
  getSceneBySceneId,
  createStory,
  createCharacter,
  getCharacterByName,
  getCharacterById,
  getCharactersByStoryId,
  linkStoryCharacter,
  getAllStories,
  deleteStory,
  updateScene,
  deleteScene,
  deleteScenesForStory,
  restoreScene,
  updateCharacter,
  updateStoryMetadata,
  batchUpdateSceneTimelines,
  createSceneVersion,
  getSceneVersions,
  restoreSceneVersion,
  unlinkStoryCharacter,
  setStoryCharacters,
  updateStoryFlowProject,
  createBackgroundImageVersion,
  getBackgroundImageVersions,
  getBackgroundImageVersion,
  restoreBackgroundImageVersion,
  prisma,
} from "../services/database/database.service.js";
import { normalizeVoiceEngine, voiceForEngine, assignStoryVoices, inferVoiceProvider, castFromOriginalScript } from "../services/audio-generation/character-voice.js";
import { resolveCanonicalVoiceForCharacter } from "../services/audio-generation/language-resolver.service.js";
import { validateAndExtractFlowProjectId } from "../services/google-flow/google-flow.validator.js";
import { ImageGenerationService } from "../services/image-generation/image-generation.service.js";
import { getImageGenerationProvider } from "../services/image-generation/provider.factory.js";
import { LocalStorageService } from "../services/storage/local-storage.service.js";
import { buildSceneImagePrompt } from "../services/image-generation/prompt-builder.js";
import { PromptSynthesizer } from "../services/story-generation/parser/prompt-synthesizer.js";
import { VisualBibleService } from "../services/story-generation/visual-bible.service.js";
import { ScenePromptV2Service } from "../services/story-generation/scene-prompt-v2.service.js";
import { PromptSynthesizerService } from "../services/google-flow/prompt-synthesizer.service.js";
import { StoryContextService } from "../services/google-flow/story-context.service.js";
import { GoogleFlowCredentialService } from "../services/google-flow/google-flow-credential.service.js";
import { buildFlowSceneVideoRequest, saveFlowSceneVideoFile } from "../services/google-flow/flow-scene-video.service.js";
import {
  detectClipFormat,
  planClipAssignment,
  validateClipAssignInput,
  MAX_CLIP_BYTES,
} from "../services/clip-import/clip-import.service.js";
import { allowsPeopleInScene } from "../services/google-flow/generation-prompt.service.js";
import {
  attachPairVideo,
  isFlowPairUse,
  normalizePairSlot,
  pairSlotImageUrl,
  readFlowPair,
  selectFlowPairUse,
  slotIsSelectedSingle,
} from "../services/google-flow/flow-image-pair.js";
import { VisualStylesService } from "../services/visual-styles/visual-styles.service.js";
import { AudioGenerationService } from "../services/audio-generation/audio-generation.service.js";
import { WhisperXForcedAlignmentProvider } from "../services/audio-generation/audio-alignment.provider.js";
import { VideoAssemblyService } from "../services/video-assembly/video-assembly.service.js";
import { suggestEmotionForText } from "../services/audio-generation/emotion-suggester.service.js";
import { estimateSpeechDurationMs, formatTimeMs } from "../services/timing/timing.service.js";
import { createHash, randomUUID } from "crypto";
import { buildStoryQualityReport, applyAudioFix } from "../services/quality-check/story-quality.service.js";

export const contentRouter = Router();
const audioGenerationService = new AudioGenerationService();

contentRouter.get("/modules", (_req, res) => {
  res.json([
    "Story Generator",
    "Character Manager",
    "Scene Generator",
    "Voice Generator",
    "Video Generator",
    "Thumbnail Generator",
    "YouTube Publisher",
  ]);
});

contentRouter.get("/stories", async (_req, res) => {
  try {
    const stories = await getAllStories();
    return res.json(stories);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Failed to fetch stories" });
  }
});

contentRouter.post("/story/generate", async (req, res) => {
  try {
    const {
      topic,
      ageGroup,
      lesson,
      audience,
      genre,
      visualStyle,
      characterIds,
      newCharacters,
      desiredDurationSeconds,
      targetDuration,
      language,
      title,
      sceneCount,
      tone,
      contentRestrictions,
      idempotencyKey,
      templateId,
    } = req.body;

    if (!topic || typeof topic !== "string" || !topic.trim()) {
      return res.status(400).json({
        message: "topic is required",
      });
    }

    const duration = desiredDurationSeconds || targetDuration || 60;

    const result = await StoryGenerationService.generateAndPersistStory({
      topic: topic.trim(),
      ageGroup: ageGroup || audience || "All ages",
      desiredDurationSeconds: duration,
      language: language || "Hindi",
      title,
      genre: genre || "Adventure",
      lesson,
      characterIds: Array.isArray(characterIds) ? characterIds : [],
      newCharacters: Array.isArray(newCharacters) ? newCharacters : [],
      sceneCount: typeof sceneCount === "number" ? sceneCount : undefined,
      tone,
      contentRestrictions,
      idempotencyKey,
      visualStyle,
      audience,
      templateId: typeof templateId === "string" ? templateId : undefined,
    });

    return res.json({
      id: result.story.id,
      storyId: result.storyId,
      title: result.story.title,
      logline: result.story.logline,
      lesson: result.story.lesson,
      topic: result.story.topic,
      ageGroup: result.story.ageGroup,
      audience: result.story.audience,
      genre: result.story.genre,
      visualStyle: result.story.visualStyle,
      targetDuration: result.story.targetDuration,
      characters: result.characters,
      scenes: result.scenes,
    });
  } catch (error: any) {
    console.error("[Content] Error generating structured story:", error);
    return res.status(500).json({ message: error?.message || "Failed to generate story" });
  }
});

// Import or Write Story Route (instant parsing, no paid AI required)
contentRouter.post("/story/import", async (req, res) => {
  try {
    const { rawText, title, language, genre, visualStyle, topic, ageGroup, format, platform, aspectRatio, targetAudience, templateId, voiceEngine } = req.body;
    if (!rawText || typeof rawText !== "string" || !rawText.trim()) {
      return res.status(400).json({ message: "rawText (script or markdown) is required" });
    }

    const result = await StoryImporterService.importAndPersistStory({
      rawText: rawText.trim(),
      title,
      language: language || "Hindi",
      genre: genre || "Educational",
      visualStyle: visualStyle || "Storybook",
      topic,
      ageGroup,
      format,
      platform,
      aspectRatio,
      targetAudience: targetAudience || ageGroup,
      templateId,
      voiceEngine,
    });

    return res.json({
      id: result.story.id,
      storyId: result.storyId,
      title: result.story.title,
      logline: result.story.logline,
      lesson: result.story.lesson,
      topic: result.story.topic,
      ageGroup: result.story.ageGroup,
      audience: result.story.audience,
      genre: result.story.genre,
      visualStyle: result.story.visualStyle,
      targetDuration: result.story.targetDuration,
      characters: result.characters,
      scenes: result.scenes,
    });
  } catch (error: any) {
    console.error("[Content] Error importing story:", error);
    return res.status(500).json({ message: error?.message || "Failed to import story" });
  }
});

// Parse unstructured script into draft storyboard scenes for user review
contentRouter.post("/story/parse-script", async (req, res) => {
  try {
    const {
      rawText,
      language,
      title,
      genre,
      visualStyle,
      templateId,
      backgroundMode,
      targetDuration,
      targetDurationSeconds,
      desiredDurationSeconds,
      platform,
      aspectRatio,
      targetAudience,
      storyId,
      existingCharacters: explicitCharacters,
      aiAssist = 'auto',
    } = req.body;

    if (!rawText || typeof rawText !== "string" || !rawText.trim()) {
      return res.status(400).json({ message: "rawText (script or markdown) is required" });
    }

    const effectiveDuration = [targetDurationSeconds, desiredDurationSeconds, targetDuration].find(
      (d) => typeof d === "number" && Number.isFinite(d) && d > 0
    );

    // Collect existing characters from payload and/or database if storyId is provided
    const charactersToPass: Array<{ id: string; name: string; species?: string }> = Array.isArray(explicitCharacters)
      ? [...explicitCharacters]
      : [];

    if (storyId && typeof storyId === "string") {
      try {
        const dbChars = await getCharactersByStoryId(storyId);
        if (Array.isArray(dbChars)) {
          for (const c of dbChars) {
            if (
              c?.id &&
              c?.name &&
              !charactersToPass.some(
                (p) => p.id === c.id || p.name.toLowerCase() === c.name.toLowerCase()
              )
            ) {
              charactersToPass.push({
                id: c.id,
                name: c.name,
                species: c.species || undefined,
              });
            }
          }
        }
      } catch (dbErr) {
        console.warn(`[Content] Could not fetch existing characters for storyId ${storyId}:`, dbErr);
      }
    }

    const parseOpts = {
      language: language || "Hindi",
      defaultTitle: title,
      targetDuration: effectiveDuration,
      genre: genre || undefined,
      visualStyle: typeof visualStyle === 'string' && visualStyle.trim() ? visualStyle.trim() : undefined,
      templateId: typeof templateId === 'string' && templateId.trim() ? templateId.trim() : undefined,
      backgroundMode: typeof backgroundMode === 'string' && backgroundMode.trim() ? backgroundMode.trim() : undefined,
      platform: platform || undefined,
      aspectRatio: aspectRatio || undefined,
      targetAudience: targetAudience || undefined,
      existingCharacters: charactersToPass.length > 0 ? charactersToPass : undefined,
    };

    // Try the rule-based parser first (unless aiAssist === 'always')
    let draftResult = aiAssist !== 'always'
      ? StoryImporterService.parseScriptForDraft(rawText.trim(), parseOpts)
      : null;

    // Determine whether the parser produced usable scenes
    const hasScenes = (r: any) =>
      Array.isArray(r?.scenes) && r.scenes.length > 0 &&
      r.scenes.some((s: any) => s.narration || s.dialogue?.length || s.backgroundPrompt);

    // Run AI fallback when: 'always' mode, or 'auto' and parser found nothing usable
    let aiNormalized: { provider: string; model: string } | undefined;
    if (aiAssist !== 'off' && (aiAssist === 'always' || !hasScenes(draftResult))) {
      try {
        const aiResult = await normalizeScriptWithAI(rawText.trim(), {
          language: language || undefined,
          targetDurationSeconds: effectiveDuration,
          backgroundMode: typeof backgroundMode === 'string' ? backgroundMode : undefined,
          templateId: typeof templateId === 'string' ? templateId : undefined,
          visualStyle: typeof visualStyle === 'string' ? visualStyle : undefined,
        });
        const aiDraft = StoryImporterService.parseScriptForDraft(aiResult.json, parseOpts);
        if (hasScenes(aiDraft)) {
          draftResult = aiDraft;
          aiNormalized = { provider: aiResult.provider, model: aiResult.model };
          // Add an info warning so the frontend can surface it
          if (!Array.isArray(draftResult.warnings)) (draftResult as any).warnings = [];
          (draftResult as any).warnings.unshift({
            code: 'AI_NORMALIZED',
            message: `This script was converted by AI (${aiResult.provider}). Please review the scenes before saving.`,
            line: 0,
            severity: 'info',
          });
        }
      } catch (aiErr) {
        console.warn('[Content] AI normalizer failed:', (aiErr as any)?.message);
        // Fall through: return whatever the rule-based parser produced (may be empty)
        if (!draftResult) {
          draftResult = StoryImporterService.parseScriptForDraft(rawText.trim(), parseOpts);
        }
      }
    }

    return res.json({ ...draftResult, ...(aiNormalized ? { aiNormalized } : {}) });
  } catch (error: any) {
    console.error("[Content] Failed to parse story script:", error);
    return res.status(500).json({ message: error?.message || "Failed to parse script" });
  }
});

// Generate structured draft storyboard for user review (Create Story with AI flow)
contentRouter.post("/story/generate-draft", async (req, res) => {
  try {
    const {
      topic,
      ageGroup,
      lesson,
      audience,
      genre,
      visualStyle,
      characterIds,
      newCharacters,
      desiredDurationSeconds,
      targetDuration,
      language,
      title,
      sceneCount,
      tone,
      contentRestrictions,
      templateId,
      backgroundMode,
    } = req.body;

    if (!topic || typeof topic !== "string" || !topic.trim()) {
      return res.status(400).json({ message: "topic is required" });
    }

    const duration = desiredDurationSeconds || targetDuration || 60;
    const draftResult = await StoryGenerationService.generateDraftStory({
      topic: topic.trim(),
      ageGroup: ageGroup || audience || "All ages",
      desiredDurationSeconds: duration,
      language: language || "Hindi",
      title,
      genre: genre || "Adventure",
      visualStyle,
      templateId,
      backgroundMode,
      lesson,
      characterIds: Array.isArray(characterIds) ? characterIds : [],
      newCharacters: Array.isArray(newCharacters) ? newCharacters : [],
      sceneCount: typeof sceneCount === "number" ? sceneCount : undefined,
      tone,
      contentRestrictions,
      audience,
    });

    return res.json(draftResult);
  } catch (error: any) {
    console.error("[Content] Failed to generate draft story:", error);
    return res.status(500).json({ message: error?.message || "Failed to generate draft story" });
  }
});

// Create new story and scenes from reviewed/edited draft storyboard (both AI and Import flows)
contentRouter.post("/story/create-from-draft", async (req, res) => {
  try {
    const {
      title,
      targetDurationSeconds,
      targetDuration,
      desiredDurationSeconds,
      language,
      logline,
      lesson,
      genre,
      visualStyle,
      audience,
      topic,
      characters,
      scenes,
      voiceEngine,
      templateId,
      backgroundMode,
      platform,
      aspectRatio,
      targetAudience,
      hook,
      callToAction,
      originalScript,
      look,
      bibles,
      globalContinuity,
      endScreen,
    } = req.body;

    if (!Array.isArray(scenes) || scenes.length === 0) {
      return res.status(400).json({ message: "scenes array cannot be empty" });
    }

    const totalScenesDurationSec = Array.isArray(scenes)
      ? Math.round(scenes.reduce((sum: number, sc: any) => sum + (sc.durationMs || (sc.durationSeconds ? sc.durationSeconds * 1000 : 0) || sc.estimatedDurationMs || 5000), 0) / 1000)
      : 60;

    const effectiveDuration = [targetDurationSeconds, desiredDurationSeconds, targetDuration].find(
      (d) => typeof d === "number" && Number.isFinite(d) && d > 0
    ) || totalScenesDurationSec || 60;

    const result = await StoryImporterService.createStoryFromDraft({
      title: title || "Untitled Story",
      targetDurationSeconds: effectiveDuration,
      language: language || "Hindi",
      logline,
      lesson,
      genre,
      visualStyle,
      audience,
      topic,
      characters,
      scenes,
      voiceEngine,
      templateId: typeof templateId === 'string' ? templateId : undefined,
      backgroundMode: typeof backgroundMode === 'string' ? backgroundMode : undefined,
      platform,
      aspectRatio,
      targetAudience,
      hook,
      callToAction,
      originalScript,
      look,
      bibles,
      globalContinuity,
      endScreen,
      referenceCharacters: Array.isArray(req.body?.referenceCharacters) ? req.body.referenceCharacters : undefined,
    });

    return res.json({
      success: true,
      storyId: result.storyId,
      story: result.story,
      scenes: result.scenes,
    });
  } catch (error: any) {
    console.error("[Content] Failed to create story from draft:", error);
    return res.status(500).json({ message: error?.message || "Failed to create story from draft" });
  }
});

// Commit reviewed/edited draft storyboard scenes into existing story without auto-generating media
contentRouter.post("/story/:storyId/scenes/import-draft", async (req, res) => {
  try {
    const { storyId } = req.params;
    const {
      scenes,
      characters,
      importMode = "replace",
      updateStoryMetadata,
      title,
      targetDurationSeconds,
      targetDuration,
      desiredDurationSeconds,
      language,
      platform,
      aspectRatio,
      targetAudience,
      hook,
      callToAction,
      logline,
      lesson,
      genre,
      visualStyle,
      ageGroup,
      originalScript,
      look,
      bibles,
      globalContinuity,
      endScreen,
      voiceEngine,
      templateId,
      backgroundMode,
    } = req.body;

    if (!Array.isArray(scenes) || scenes.length === 0) {
      return res.status(400).json({ message: "scenes array cannot be empty" });
    }

    const effectiveDuration = [targetDurationSeconds, desiredDurationSeconds, targetDuration].find(
      (d) => typeof d === "number" && Number.isFinite(d) && d > 0
    );

    const savedScenes = await StoryImporterService.importDraftScenesToStory({
      storyId,
      scenes,
      referenceCharacters: Array.isArray(req.body?.referenceCharacters) ? req.body.referenceCharacters : undefined,
      characters: Array.isArray(characters) ? characters : undefined,
      importMode: importMode === "append" ? "append" : "replace",
      updateStoryMetadata: Boolean(updateStoryMetadata),
      title,
      targetDurationSeconds: effectiveDuration,
      language: language || "Hindi",
      platform,
      aspectRatio,
      targetAudience,
      hook,
      callToAction,
      logline,
      lesson,
      genre,
      visualStyle,
      ageGroup,
      originalScript,
      look,
      bibles,
      globalContinuity,
      endScreen,
      voiceEngine,
      templateId: typeof templateId === 'string' ? templateId : undefined,
      backgroundMode: typeof backgroundMode === 'string' ? backgroundMode : undefined,
    });

    return res.json({
      success: true,
      scenes: savedScenes,
    });
  } catch (error: any) {
    console.error("[Content] Failed to import draft scenes:", error);
    return res.status(500).json({ message: error?.message || "Failed to import draft scenes" });
  }
});

contentRouter.post("/story/:storyId/scenes/generate", async (req, res) => {
  try {
    const { storyId } = req.params;

    // Fetch the story to get title/logline/lesson
    const story = await getStoryByStoryId(storyId);
    if (!story) {
      return res.status(404).json({ message: "Story not found" });
    }

    // Fetch characters linked to this story through StoryCharacter
    const linkedCharacters = await getCharactersByStoryId(storyId);

    if (!linkedCharacters || linkedCharacters.length === 0) {
      return res.status(400).json({
        message:
          "No characters linked to this story. Please add characters first.",
      });
    }

    // Transform character data for the scene generation service
    // Include canonical appearance and reference image if available
    const charactersForService = linkedCharacters.map((c) => ({
      name: c.name,
      species: c.species,
      personality: c.personality,
      description: c.visualDescription,
      canonicalAppearance: c.canonicalAppearance,
      referenceImageUrl: c.referenceImageUrl,
    }));

    const scenes = await generateScenes({
      story: {
        title: story.title,
        logline: story.logline,
        lesson: story.lesson,
      },
      characters: charactersForService,
      sceneCount: 5,
    });

    // Save scenes to PostgreSQL immediately with realistic calculated timings
    let runningTimeMs = 0;
    const savedScenes = await Promise.all(
      scenes.map((scene, index) => {
        const estimatedDurationMs = estimateSpeechDurationMs(scene.narration);
        const startMs = runningTimeMs;
        const endMs = startMs + estimatedDurationMs;
        runningTimeMs = endMs;

        const sceneData = {
          id: randomUUID(),
          sceneId: `${storyId}-scene-${scene.sceneNumber}`,
          storyId,
          title: `Scene ${scene.sceneNumber}`,
          number: scene.sceneNumber ?? index + 1,
          order: index + 1,
          startMs,
          endMs,
          narration: scene.narration,
          visualPrompt: scene.description,
          cameraDirection: "Eye level wide establishing shot",
          characterIds: JSON.stringify(linkedCharacters.map((c) => c.id)),
          estimatedDurationMs,
          generationStatus: "draft",
        };
        return createScene(sceneData);
      }),
    );

    return res.json({
      scenes: savedScenes,
    });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Failed to generate scenes",
    });
  }
});

contentRouter.get("/story/:storyId", async (req, res) => {
  try {
    const { storyId } = req.params;
    const includeDeleted = req.query.includeDeleted === 'true';

    const story = await getStoryByStoryId(storyId);
    if (!story) {
      return res.status(404).json({ message: "Story not found" });
    }

    const scenes = await getScenesByStoryId(storyId, includeDeleted);
    const characters = await getCharactersByStoryId(storyId);
    const stageCharacters = await withWalkCutouts(characters);

    const imagesByScene = await getImagesBySceneIds(scenes.map((scene: any) => scene.sceneId));
    const scenesWithImages = await Promise.all(
      scenes.map(async (scene: any) => {
        const images = imagesByScene.get(scene.sceneId) ?? [];
        const latestImage = images.length > 0 ? images[0] : null;

        // Parse characterIds if stored as JSON string
        let parsedCharacterIds: string[] = [];
        if (scene.characterIds) {
          try {
            parsedCharacterIds = JSON.parse(scene.characterIds);
          } catch {
            parsedCharacterIds = [scene.characterIds];
          }
        }

        const isBgExplicitlyRemoved = Boolean((scene.animationData as any)?.background?.removed);
        const resolvedImageUrl = isBgExplicitlyRemoved
          ? null
          : (scene.imageUrl || (latestImage ? latestImage.imageUrl : null));

        return {
          id: scene.id,
          sceneId: scene.sceneId,
          storyId: scene.storyId,
          title: scene.title,
          number: scene.number,
          order: scene.order ?? scene.number,
          startMs: scene.startMs ?? 0,
          endMs: scene.endMs ?? 0,
          narration: scene.narration,
          visualPrompt: scene.visualPrompt || null,
          cameraDirection: scene.cameraDirection || "Eye level wide establishing shot",
          characterIds: parsedCharacterIds,
          imageUrl: resolvedImageUrl,
          videoUrl: scene.videoUrl || null,
          audioUrl: scene.audioUrl || null,
          generationStatus: scene.generationStatus || "draft",
          estimatedDurationMs: scene.estimatedDurationMs || 0,
          actualAudioDurationMs: scene.actualAudioDurationMs || null,
          generationError: scene.generationError || null,
          animationData: scene.animationData
            ? applyScriptStaging(
                bindCharacterAssets(JSON.parse(JSON.stringify(scene.animationData)), stageCharacters),
                { storyId, originalScript: story.originalScript, sceneNumber: scene.number, characters },
              )
            : null,
          activeBackgroundVersion: scene.activeBackgroundVersion ?? null,
          backgroundVersions: scene.backgroundVersions || [],
          versions: scene.versions || [],
          deletedAt: scene.deletedAt || null,
          createdAt: scene.createdAt,
          updatedAt: scene.updatedAt,
          image: (!isBgExplicitlyRemoved && latestImage)
            ? {
                id: latestImage.id,
                sceneId: latestImage.sceneId,
                provider: latestImage.provider,
                model: latestImage.model,
                prompt: latestImage.prompt,
                storageKey: latestImage.storageKey,
                imageUrl: latestImage.imageUrl,
                width: latestImage.width,
                height: latestImage.height,
                status: latestImage.status,
              }
            : null,
          images: images.map((image: any) => ({
            id: image.id,
            sceneId: image.sceneId,
            provider: image.provider,
            model: image.model,
            prompt: image.prompt,
            storageKey: image.storageKey,
            imageUrl: image.imageUrl,
            width: image.width,
            height: image.height,
            status: image.status,
            createdAt: image.createdAt,
          })),

        };
      }),
    );

    return res.json({
      id: story.id,
      storyId: story.storyId,
      title: story.title,
      logline: story.logline,
      lesson: story.lesson,
      topic: story.topic,
      ageGroup: story.ageGroup,
      audience: story.audience,
      genre: story.genre,
      visualStyle: story.visualStyle,
      targetDuration: story.targetDuration || null,
      characters: characters.map((character, index) => ({
        id: character.id,
        // References with transparent walk frames, for placing the character on a scene.
        stageReferences: (stageCharacters[index].canonicalAppearance as any)?.references,
        name: character.name,
        species: character.species,
        personality: character.personality,
        description: character.visualDescription,
        referenceImageUrl: character.referenceImageUrl,
        canonicalAppearance: character.canonicalAppearance,
        storyVoice: (story.visualBible as any)?.scriptProduction?.characterVoices?.[character.id],
      })),
      scenes: scenesWithImages,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Failed to fetch story" });
  }
});

contentRouter.put("/story/:storyId", async (req, res) => {
  try {
    const { storyId } = req.params;
    const {
      topic,
      audience,
      ageGroup,
      genre,
      visualStyle,
      lesson,
      characterIds,
      newCharacters,
      desiredDurationSeconds,
      targetDuration,
      language,
      title,
      sceneCount,
      tone,
      contentRestrictions,
    } = req.body;

    if (!topic || typeof topic !== "string" || !topic.trim()) {
      return res.status(400).json({
        message: "topic is required",
      });
    }

    const existingStory = await getStoryByStoryId(storyId);
    if (!existingStory) {
      return res.status(404).json({ message: "Story not found" });
    }

    const duration = desiredDurationSeconds || targetDuration || existingStory.targetDuration || 60;

    const result = await StoryGenerationService.regenerateStory(storyId, {
      topic: topic.trim(),
      ageGroup: ageGroup || audience || existingStory.ageGroup || "All ages",
      desiredDurationSeconds: duration,
      language: language || "Hindi",
      title: title || existingStory.title,
      genre: genre || existingStory.genre || "Adventure",
      lesson: lesson || existingStory.lesson,
      characterIds: Array.isArray(characterIds) ? characterIds : [],
      newCharacters: Array.isArray(newCharacters) ? newCharacters : [],
      sceneCount: typeof sceneCount === "number" ? sceneCount : undefined,
      tone,
      contentRestrictions,
      visualStyle: visualStyle || existingStory.visualStyle || undefined,
      audience: audience || existingStory.audience || undefined,
    });

    return res.json({
      id: result.story.id,
      storyId: result.storyId,
      title: result.story.title,
      logline: result.story.logline,
      lesson: result.story.lesson,
      topic: result.story.topic,
      ageGroup: result.story.ageGroup,
      audience: result.story.audience,
      genre: result.story.genre,
      visualStyle: result.story.visualStyle,
      targetDuration: result.story.targetDuration,
      characters: result.characters,
      scenes: result.scenes,
    });
  } catch (error: any) {
    console.error("[Content] Failed to regenerate story:", error);
    return res.status(500).json({ message: error?.message || "Failed to regenerate story" });
  }
});

contentRouter.post("/scenes/:sceneId/regenerate", async (req, res) => {
  try {
    const { sceneId } = req.params;
    const { prompt } = req.body || {};

    const updatedScene = await StoryGenerationService.regenerateSingleScene(sceneId, prompt);
    return res.json(updatedScene);
  } catch (error: any) {
    console.error("[Content] Failed to regenerate scene:", error);
    return res.status(500).json({ message: error?.message || "Failed to regenerate scene" });
  }
});

contentRouter.delete(["/story/:storyId", "/stories/:storyId"], async (req, res) => {
  try {
    const rawStoryId = req.params.storyId;
    const storyId = Array.isArray(rawStoryId) ? rawStoryId[0] : rawStoryId;

    if (!storyId) {
      return res.status(400).json({ message: "storyId parameter is required" });
    }

    await deleteStory(storyId);

    return res.json({ success: true });
  } catch (error: any) {
    console.error("[Content] Error deleting story:", error);
    return res.status(500).json({ message: error?.message || "Failed to delete story" });
  }
});

// Update story metadata (title, logline, lesson, targetDuration, etc.) without regenerating
contentRouter.patch("/story/:storyId", async (req, res) => {
  try {
    const { storyId } = req.params;
    const { title, logline, lesson, targetDuration, topic, ageGroup, audience, genre, visualStyle } = req.body;

    const existingStory = await getStoryByStoryId(storyId);
    if (!existingStory) {
      return res.status(404).json({ message: "Story not found" });
    }

    const updated = await updateStoryMetadata(storyId, {
      title,
      logline,
      lesson,
      targetDuration: targetDuration !== undefined ? targetDuration : undefined,
      topic,
      ageGroup,
      audience,
      genre,
      visualStyle,
    });

    return res.json(updated);
  } catch (error: any) {
    console.error("[Content] Failed to update story metadata:", error);
    return res.status(500).json({ message: error.message || "Failed to update story metadata" });
  }
});

// GET characters linked to story
contentRouter.get("/story/:storyId/characters", async (req, res) => {
  try {
    const { storyId } = req.params;
    const characters = await getCharactersByStoryId(storyId);
    return res.json(characters);
  } catch (error: any) {
    console.error("[Content] Failed to fetch story characters:", error);
    return res.status(500).json({ message: error.message || "Failed to fetch story characters" });
  }
});

// POST link character to story
contentRouter.post("/story/:storyId/characters", async (req, res) => {
  try {
    const { storyId } = req.params;
    const { characterId } = req.body;
    if (!characterId) {
      return res.status(400).json({ message: "characterId is required" });
    }
    const character = await getCharacterById(characterId);
    if (!character) {
      return res.status(404).json({ message: "Character not found" });
    }
    await linkStoryCharacter({
      id: randomUUID(),
      storyId,
      characterId,
    });
    const updatedCharacters = await getCharactersByStoryId(storyId);
    return res.status(201).json(updatedCharacters);
  } catch (error: any) {
    console.error("[Content] Failed to link character to story:", error);
    return res.status(500).json({ message: error.message || "Failed to link character to story" });
  }
});

// PUT update all characters linked to story
contentRouter.put("/story/:storyId/characters", async (req, res) => {
  try {
    const { storyId } = req.params;
    const { characterIds } = req.body;
    if (!Array.isArray(characterIds)) {
      return res.status(400).json({ message: "characterIds must be an array" });
    }
    await setStoryCharacters(storyId, characterIds);
    const updatedCharacters = await getCharactersByStoryId(storyId);
    return res.json(updatedCharacters);
  } catch (error: any) {
    console.error("[Content] Failed to set story characters:", error);
    return res.status(500).json({ message: error.message || "Failed to set story characters" });
  }
});

// DELETE unlink character from story
contentRouter.delete("/story/:storyId/characters/:characterId", async (req, res) => {
  try {
    const { storyId, characterId } = req.params;
    await unlinkStoryCharacter(storyId, characterId);
    const updatedCharacters = await getCharactersByStoryId(storyId);
    return res.json(updatedCharacters);
  } catch (error: any) {
    console.error("[Content] Failed to unlink character from story:", error);
    return res.status(500).json({ message: error.message || "Failed to unlink character from story" });
  }
});

// Create a new scene in a story
contentRouter.post("/story/:storyId/scenes", async (req, res) => {
  try {
    const { storyId } = req.params;
    const { title, narration, visualPrompt, cameraDirection, durationMs = 5000 } = req.body;

    const story = await getStoryByStoryId(storyId);
    if (!story) return res.status(404).json({ message: "Story not found" });

    const existingScenes = await getScenesByStoryId(storyId, false);
    const lastScene = existingScenes[existingScenes.length - 1];

    const nextNumber = (lastScene?.number ?? 0) + 1;
    const nextOrder = (lastScene?.order ?? 0) + 1;
    const startMs = lastScene?.endMs ?? 0;
    const endMs = startMs + Math.max(1500, durationMs);
    const sceneId = `${storyId}-scene-${randomUUID().slice(0, 8)}`;

    const newScene = await createScene({
      id: randomUUID(),
      sceneId,
      storyId,
      title: title || `Scene ${nextNumber}`,
      number: nextNumber,
      order: nextOrder,
      startMs,
      endMs,
      narration: narration || "",
      visualPrompt: visualPrompt || null,
      cameraDirection: cameraDirection || "Eye level wide establishing shot",
      estimatedDurationMs: durationMs,
      generationStatus: "draft",
    });

    return res.status(201).json(newScene);
  } catch (error: any) {
    console.error("[Content] Failed to create scene:", error);
    return res.status(500).json({ message: error.message || "Failed to create scene" });
  }
});

// Batch update scene timeline timings and orders
contentRouter.put("/story/:storyId/scenes/timeline", async (req, res) => {
  try {
    const { storyId } = req.params;
    const { scenes, reconcileSceneSet } = req.body;

    if (!Array.isArray(scenes)) {
      return res.status(400).json({ message: "scenes array is required" });
    }
    if (reconcileSceneSet === true && scenes.length === 0) {
      return res.status(400).json({ message: "reconcileSceneSet requires at least one scene" });
    }

    await batchUpdateSceneTimelines(storyId, scenes, {
      reconcileSceneSet: reconcileSceneSet === true,
    });
    return res.json({ success: true, count: scenes.length });
  } catch (error: any) {
    console.error("[Content] Failed to update timeline:", error);
    return res.status(500).json({ message: error.message || "Failed to update timeline" });
  }
});

const handleSceneUpdate = async (req: any, res: any) => {
  try {
    const { sceneId } = req.params;
    const {
      title,
      narration,
      number,
      order,
      startMs,
      endMs,
      visualPrompt,
      cameraDirection,
      characterIds,
      imageUrl,
      videoUrl,
      audioUrl,
      generationStatus,
      estimatedDurationMs,
      actualAudioDurationMs,
      generationError,
      animationData,
      dialogue,
      characterActions,
    } = req.body;

    let finalAnimationData = animationData;
    if (dialogue !== undefined || characterActions !== undefined) {
      const currentScene = await getSceneBySceneId(sceneId);
      const existingAnim = ((finalAnimationData !== undefined ? finalAnimationData : currentScene?.animationData) || {}) as any;
      finalAnimationData = {
        ...existingAnim,
        ...(dialogue !== undefined ? { dialogue } : {}),
        ...(characterActions !== undefined ? { characterActions } : {}),
      };
    }

    if (finalAnimationData && finalAnimationData.background) {
      if (imageUrl && !finalAnimationData.background.imageUrl) {
        finalAnimationData.background.imageUrl = imageUrl;
        finalAnimationData.background.removed = false;
      } else if (finalAnimationData.background.imageUrl && finalAnimationData.background.removed === undefined) {
        finalAnimationData.background.removed = false;
      }
    }

    const updatedScene = await updateScene(sceneId, {
      title,
      narration,
      number,
      order,
      startMs,
      endMs,
      visualPrompt,
      cameraDirection,
      characterIds: Array.isArray(characterIds) ? JSON.stringify(characterIds) : characterIds,
      imageUrl,
      videoUrl,
      audioUrl,
      generationStatus,
      estimatedDurationMs,
      actualAudioDurationMs,
      generationError,
      animationData: finalAnimationData !== undefined ? finalAnimationData : undefined,
    });

    return res.json(updatedScene);
  } catch (error: any) {
    console.error("[Content] Failed to update scene:", error);
    return res.status(500).json({ message: error.message || "Failed to update scene" });
  }
};

contentRouter.put("/scenes/:sceneId", handleSceneUpdate);
contentRouter.patch("/scenes/:sceneId", handleSceneUpdate);

// Duplicate a scene
contentRouter.post("/scenes/:sceneId/duplicate", async (req, res) => {
  try {
    const { sceneId } = req.params;
    const scene = await getSceneBySceneId(sceneId);
    if (!scene) return res.status(404).json({ message: "Scene not found" });

    const allScenes = await getScenesByStoryId(scene.storyId, false);
    const sceneDuration = scene.endMs - scene.startMs > 0 ? scene.endMs - scene.startMs : (scene.estimatedDurationMs || 5000);
    const newSceneId = `${scene.storyId}-scene-${randomUUID().slice(0, 8)}`;

    const duplicatedScene = await createScene({
      id: randomUUID(),
      sceneId: newSceneId,
      storyId: scene.storyId,
      title: `${scene.title} (Copy)`,
      number: scene.number + 1,
      order: scene.order + 1,
      startMs: scene.endMs,
      endMs: scene.endMs + sceneDuration,
      narration: scene.narration,
      visualPrompt: scene.visualPrompt,
      cameraDirection: scene.cameraDirection,
      characterIds: scene.characterIds,
      imageUrl: scene.imageUrl,
      videoUrl: scene.videoUrl,
      audioUrl: scene.audioUrl,
      estimatedDurationMs: sceneDuration,
      actualAudioDurationMs: scene.actualAudioDurationMs,
      generationStatus: scene.generationStatus,
      animationData: (scene as any).animationData || null,
    });

    // Ripple subsequent scenes
    const subsequent = allScenes.filter((s) => s.order > scene.order && s.sceneId !== sceneId);
    if (subsequent.length > 0) {
      const updates = subsequent.map((s) => ({
        sceneId: s.sceneId,
        order: s.order + 1,
        startMs: s.startMs + sceneDuration,
        endMs: s.endMs + sceneDuration,
        estimatedDurationMs: s.estimatedDurationMs,
        actualAudioDurationMs: s.actualAudioDurationMs,
      }));
      await batchUpdateSceneTimelines(scene.storyId, updates);
    }

    return res.status(201).json(duplicatedScene);
  } catch (error: any) {
    console.error("[Content] Failed to duplicate scene:", error);
    return res.status(500).json({ message: error.message || "Failed to duplicate scene" });
  }
});

// Split a scene at playhead position splitMs
contentRouter.post("/scenes/:sceneId/split", async (req, res) => {
  try {
    const { sceneId } = req.params;
    const { splitMs } = req.body;

    if (!splitMs || typeof splitMs !== "number") {
      return res.status(400).json({ message: "Valid splitMs (number) is required" });
    }

    const scene = await getSceneBySceneId(sceneId);
    if (!scene) return res.status(404).json({ message: "Scene not found" });

    if (splitMs <= scene.startMs + 500 || splitMs >= scene.endMs - 500) {
      return res.status(400).json({
        message: `Split position must be at least 500ms away from scene edges (${scene.startMs + 500}ms - ${scene.endMs - 500}ms)`,
      });
    }

    const originalEndMs = scene.endMs;
    // Update Scene A
    await updateScene(sceneId, {
      endMs: splitMs,
      estimatedDurationMs: splitMs - scene.startMs,
    });

    // Create Scene B
    const newSceneId = `${scene.storyId}-scene-${randomUUID().slice(0, 8)}`;
    const newScene = await createScene({
      id: randomUUID(),
      sceneId: newSceneId,
      storyId: scene.storyId,
      title: `${scene.title} (Part 2)`,
      number: scene.number + 1,
      order: scene.order + 1,
      startMs: splitMs,
      endMs: originalEndMs,
      narration: "",
      visualPrompt: scene.visualPrompt,
      cameraDirection: scene.cameraDirection,
      characterIds: scene.characterIds,
      imageUrl: scene.imageUrl,
      estimatedDurationMs: originalEndMs - splitMs,
      generationStatus: "draft",
      // Part 2 continues the same moment as Part 1, so it is entered by a hard cut.
      // Part 1 keeps its own entry transition; the following scene's entry is unchanged.
      animationData: { transition: { type: "cut", durationMs: 0, source: "user" } } as any,
    });

    // Increment orders of all subsequent scenes
    const allScenes = await getScenesByStoryId(scene.storyId, false);
    const subsequent = allScenes.filter((s) => s.order > scene.order && s.sceneId !== sceneId && s.sceneId !== newSceneId);
    if (subsequent.length > 0) {
      const updates = subsequent.map((s) => ({
        sceneId: s.sceneId,
        order: s.order + 1,
        startMs: s.startMs,
        endMs: s.endMs,
        estimatedDurationMs: s.estimatedDurationMs,
        actualAudioDurationMs: s.actualAudioDurationMs,
      }));
      await batchUpdateSceneTimelines(scene.storyId, updates);
    }

    return res.json({ success: true, sceneAId: sceneId, sceneB: newScene });
  } catch (error: any) {
    console.error("[Content] Failed to split scene:", error);
    return res.status(500).json({ message: error.message || "Failed to split scene" });
  }
});

// Merge scene with next adjacent scene
contentRouter.post("/scenes/:sceneId/merge", async (req, res) => {
  try {
    const { sceneId } = req.params;
    const { targetSceneId } = req.body;

    const sceneA = await getSceneBySceneId(sceneId);
    if (!sceneA) return res.status(404).json({ message: "First scene not found" });

    let sceneB;
    if (targetSceneId) {
      sceneB = await getSceneBySceneId(targetSceneId);
    } else {
      const allScenes = await getScenesByStoryId(sceneA.storyId, false);
      const nextIndex = allScenes.findIndex((s) => s.sceneId === sceneId) + 1;
      sceneB = allScenes[nextIndex];
    }

    if (!sceneB) {
      return res.status(400).json({ message: "No adjacent scene found to merge with" });
    }

    // Combine narration and expand duration
    const mergedNarration = [sceneA.narration, sceneB.narration].filter(Boolean).join(" ");
    const mergedEndMs = Math.max(sceneA.endMs, sceneB.endMs);
    const mergedDuration = mergedEndMs - sceneA.startMs;

    await updateScene(sceneA.sceneId, {
      narration: mergedNarration,
      endMs: mergedEndMs,
      estimatedDurationMs: mergedDuration,
    });

    // Scene A keeps its own entry transition; Scene B's entry is dropped with Scene B,
    // and the scene after B keeps its own entry transition (stored on that scene).
    // Soft delete Scene B
    await deleteScene(sceneB.sceneId);

    // Reindex remaining scenes
    const remainingScenes = await getScenesByStoryId(sceneA.storyId, false);
    const updates = remainingScenes.map((s, idx) => ({
      sceneId: s.sceneId,
      order: idx + 1,
      startMs: s.startMs,
      endMs: s.endMs,
      estimatedDurationMs: s.estimatedDurationMs,
      actualAudioDurationMs: s.actualAudioDurationMs,
    }));
    await batchUpdateSceneTimelines(sceneA.storyId, updates);

    return res.json({ success: true, mergedSceneId: sceneA.sceneId });
  } catch (error: any) {
    console.error("[Content] Failed to merge scenes:", error);
    return res.status(500).json({ message: error.message || "Failed to merge scenes" });
  }
});

// Scene versioning endpoints
contentRouter.get("/scenes/:sceneId/versions", async (req, res) => {
  try {
    const { sceneId } = req.params;
    const versions = await getSceneVersions(sceneId);
    return res.json(versions);
  } catch (error: any) {
    console.error("[Content] Failed to get scene versions:", error);
    return res.status(500).json({ message: "Failed to get scene versions" });
  }
});

contentRouter.post("/scenes/:sceneId/versions/:versionId/restore", async (req, res) => {
  try {
    const { sceneId, versionId } = req.params;
    const restored = await restoreSceneVersion(sceneId, versionId);
    return res.json({ success: true, scene: restored });
  } catch (error: any) {
    console.error("[Content] Failed to restore scene version:", error);
    return res.status(500).json({ message: error.message || "Failed to restore scene version" });
  }
});

// Report whether optional local forced word alignment is actually available.
// ?deep=1 starts the worker and pings it; ?warmup=hi,en also loads those alignment models.
contentRouter.get("/audio/alignment/status", async (req, res) => {
  try {
    const enabled = process.env.WHISPERX_ENABLED?.trim().toLowerCase() === 'true';
    const provider = WhisperXForcedAlignmentProvider.getInstance();
    const available = await provider.isAvailable();
    const warmupLanguages = String(req.query.warmup || '')
      .split(',')
      .map((value) => value.trim().toLowerCase())
      .filter((value) => value === 'hi' || value === 'en');
    const deep = req.query.deep === '1' || req.query.deep === 'true' || warmupLanguages.length > 0;
    const health = deep && enabled ? await provider.healthCheck({ warmupLanguages }) : undefined;
    return res.json({
      success: true,
      wordAlignment: {
        provider: 'whisperx',
        enabled,
        available,
        status: available ? 'ready' : (enabled ? 'unavailable' : 'disabled'),
        languages: ['en', 'hi'],
        timingSource: 'forced_aligner',
        pythonExecutable: provider.getPythonExecutable(),
        workerScript: provider.getWorkerScript() || null,
        health: health || null,
        message: available
          ? 'Word-level forced alignment is ready for supported English and Hindi Devanagari transcripts.'
          : (enabled
              ? 'WhisperX is enabled but its Python worker or model dependencies are unavailable.'
              : 'Forced word alignment is disabled. Current subtitle timing will be marked as estimated.'),
      },
      visemeAlignment: {
        provider: 'rhubarb_or_wav_energy_fallback',
        separateFromWordAlignment: true,
        message: 'Mouth-shape visemes are a separate alignment stream and are not word timestamps.',
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || 'Failed to inspect word-alignment availability',
    });
  }
});

// Get available TTS voices, provider status, and effects
contentRouter.get("/tts/voices", async (req, res) => {
  try {
    const provider = req.query.provider as string | undefined;
    const info = await audioGenerationService.getVoices(provider);
    return res.json(info);
  } catch (err: any) {
    console.error("[Content] Failed to fetch voices catalogue:", err);
    return res.status(500).json({ message: err.message || "Failed to fetch voices" });
  }
});

// Preview voice with sample speech and effect
contentRouter.post("/tts/preview", async (req, res) => {
  try {
    const { voice, provider, speed, effect, sampleText, lang, emotion, emotionIntensity } = req.body;
    const result = await audioGenerationService.previewVoice({
      voice,
      provider,
      speed: speed ? parseFloat(speed) : undefined,
      effect,
      sampleText,
      lang,
      emotion,
      emotionIntensity: emotionIntensity !== undefined ? Number(emotionIntensity) : undefined,
    });
    return res.json({ success: true, ...result });
  } catch (error: any) {
    console.error("[Content] Voice preview failed:", error);
    return res.status(500).json({ message: error.message || "Failed to generate voice preview" });
  }
});

// Suggest speaking emotion and facial expression from text
contentRouter.post("/suggest-emotion", async (req, res) => {
  try {
    const { text } = req.body || {};
    const suggestion = suggestEmotionForText(text || "");
    return res.json({ success: true, suggestion });
  } catch (err: any) {
    return res.status(500).json({ message: err.message || "Failed to suggest emotion" });
  }
});

// Real voice / narration generation endpoint
contentRouter.post("/scenes/:sceneId/voice", async (req, res) => {
  try {
    const { sceneId } = req.params;
    const { narration, lang, provider, voice, speed, effect, emotion, emotionIntensity } = req.body;

    const scene = await getSceneBySceneId(sceneId);
    if (!scene) {
      return res.status(404).json({ message: "Scene not found" });
    }

    const textToSpeak = narration || scene.narration;
    if (!textToSpeak || textToSpeak.trim().length === 0) {
      return res.status(400).json({ message: "Scene has no narration text to speak" });
    }

    const result = await audioGenerationService.generateNarrationAudio({
      sceneId,
      narration: textToSpeak,
      lang: lang || undefined,
      provider,
      voice,
      speed: speed ? parseFloat(speed) : undefined,
      effect,
      emotion: emotion || "neutral",
      emotionIntensity: emotionIntensity !== undefined ? Number(emotionIntensity) : (emotion && emotion !== "neutral" ? 15 : 0),
    });

    return res.json({
      success: true,
      sceneId,
      audioUrl: result.audioUrl,
      durationMs: result.durationMs,
      provider: result.provider,
      voice: result.voice,
      requestedVoice: result.requestedVoice,
      actualVoice: result.actualVoice,
      isFallback: result.isFallback,
      fallbackReason: result.fallbackReason,
      effect: result.effect,
      emotion: result.emotion,
      emotionIntensity: result.emotionIntensity,
    });
  } catch (error: any) {
    console.error(`[Content] Voice generation failed for scene ${req.params.sceneId}:`, error);
    return res.status(500).json({ message: error.message || "Failed to generate voice narration" });
  }
});

// Generate and orchestrate all speech audio (narration + dialogues) for a scene with authoritative scheduling
contentRouter.post("/scenes/:sceneId/speech/generate-all", async (req, res) => {
  try {
    const { sceneId } = req.params;
    const { forceRegenerate, provider } = req.body || {};

    const scene = await getSceneBySceneId(sceneId);
    if (!scene) {
      return res.status(404).json({ message: "Scene not found" });
    }

    const result = await audioGenerationService.generateSceneSpeechAudio(sceneId, {
      forceRegenerate: Boolean(forceRegenerate),
      provider,
    });

    return res.json(result);
  } catch (error: any) {
    console.error(`[Content] Batch speech generation failed for scene ${req.params.sceneId}:`, error);
    return res.status(500).json({ message: error.message || "Failed to generate speech audio" });
  }
});

// Delete / remove narration audio from a scene
contentRouter.delete("/scenes/:sceneId/voice", async (req, res) => {
  try {
    const { sceneId } = req.params;
    await audioGenerationService.removeSceneAudio(sceneId);
    return res.json({ success: true, sceneId });
  } catch (error: any) {
    console.error(`[Content] Failed to remove narration audio for scene ${req.params.sceneId}:`, error);
    return res.status(500).json({ message: error.message || "Failed to remove narration audio" });
  }
});

// Generate dialogue audio with Kokoro-82M TTS and lip-sync viseme cues
contentRouter.post("/scenes/:sceneId/dialogue/generate", async (req, res) => {
  try {
    const { sceneId } = req.params;
    const {
      characterId,
      characterInstanceId,
      speakerType,
      characterName,
      text,
      voice,
      speakingDirection,
      emotion,
      emotionIntensity,
      facialExpression,
      speed,
      startMs,
      effect,
      volume,
      provider,
      lang,
      allowSimultaneous,
    } = req.body;

    if (!text || !text.trim()) {
      return res.status(400).json({ message: "Dialogue text is required" });
    }

    const scene = await getSceneBySceneId(sceneId);
    if (!scene) {
      return res.status(404).json({ message: "Scene not found" });
    }

    const currentAnimationData = (scene as any).animationData;
    const currentDialogueLines = Array.isArray(currentAnimationData?.dialogueLines)
      ? currentAnimationData.dialogueLines
      : [];
    const requestedLineId = req.body.id || req.body.dialogueId;
    const previousDialogue = currentDialogueLines.find((line: any) =>
      (requestedLineId && line.id === requestedLineId) ||
      (line.characterName === (characterName || "Character") && line.text === text)
    );

    const dialogue = await audioGenerationService.generateCharacterDialogueAudio({
      id: req.body.id || req.body.dialogueId,
      sceneId,
      speakerType,
      characterId,
      characterInstanceId,
      characterName: characterName || "Character",
      text,
      voice,
      speakingDirection,
      emotion: emotion || "neutral",
      emotionIntensity: emotionIntensity !== undefined ? Number(emotionIntensity) : (emotion && emotion !== "neutral" ? 15 : 0),
      facialExpression,
      speed: speed ? parseFloat(speed) : undefined,
      startMs: typeof startMs === "number" ? startMs : (previousDialogue?.startMs ?? 0),
      effect,
      volume: volume !== undefined ? parseFloat(volume) : undefined,
      provider,
      lang,
      allowSimultaneous: typeof allowSimultaneous === "boolean" ? allowSimultaneous : Boolean(previousDialogue?.allowSimultaneous),
      voiceOverride: typeof req.body.voiceOverride === "boolean" ? req.body.voiceOverride : previousDialogue?.voiceOverride === true,
    });

    const lineId = req.body.id || req.body.dialogueId || previousDialogue?.id;
    if (lineId) dialogue.id = lineId;

    const persisted = await audioGenerationService.upsertAndAlignSceneDialogue(sceneId, dialogue);

    return res.json({
      success: true,
      sceneId,
      dialogue: persisted.dialogue,
      dialogueLines: persisted.dialogueLines,
      scene: persisted.scene,
      scenes: persisted.scenes,
      speechSchedule: persisted.speechSchedule,
    });
  } catch (error: any) {
    console.error(`[Content] Failed to generate dialogue audio for scene ${req.params.sceneId}:`, error);
    return res.status(500).json({ message: error.message || "Failed to generate dialogue audio" });
  }
});

// Batch generate dialogue audio for all dialogue lines in a scene
contentRouter.post("/scenes/:sceneId/dialogue/generate-all", async (req, res) => {
  try {
    const { sceneId } = req.params;
    const { provider, effect, forceRegenerate } = req.body || {};
    const scene = await getSceneBySceneId(sceneId);
    if (!scene) {
      return res.status(404).json({ message: "Scene not found" });
    }

    const dialogueLines = await audioGenerationService.generateAllSceneDialogues(sceneId, {
      provider,
      effect,
      forceRegenerate: Boolean(forceRegenerate),
    });

    return res.json({
      success: (dialogueLines.failedDialogueIds || []).length === 0,
      sceneId,
      dialogueLines,
      failedDialogueIds: dialogueLines.failedDialogueIds || [],
      failures: dialogueLines.failures || [],
    });
  } catch (error: any) {
    console.error(`[Content] Failed to batch generate dialogue audio for scene ${req.params.sceneId}:`, error);
    return res.status(500).json({ message: error.message || "Failed to batch generate dialogue audio" });
  }
});

// Batch generate dialogue audio for all scenes across an entire story
contentRouter.post("/stories/:storyId/dialogue/generate-all", async (req, res) => {
  try {
    const { storyId } = req.params;
    const { provider, effect, forceRegenerate } = req.body || {};

    const results = await audioGenerationService.generateAllStoryDialogues(storyId, {
      provider,
      effect,
      forceRegenerate: Boolean(forceRegenerate),
    });

    return res.json({
      success: true,
      storyId,
      results,
    });
  } catch (error: any) {
    console.error(`[Content] Failed to batch generate dialogue audio for story ${req.params.storyId}:`, error);
    return res.status(500).json({ message: error.message || "Failed to batch generate story dialogue audio" });
  }
});

// In-memory job store for story-wide speech generation (avoids HTTP timeout on slow CPU TTS)
interface SpeechGenJob {
  jobId: string;
  storyId: string;
  status: 'running' | 'done' | 'failed';
  sceneIndex: number;
  scenesTotal: number;
  scenesProcessed: number;
  errors: Array<{ sceneId: string; error: string }>;
  createdAt: Date;
  updatedAt: Date;
}
const speechGenJobs = new Map<string, SpeechGenJob>();

// Generate ALL speech (narration + dialogues) for every scene in a story — async job
contentRouter.post("/stories/:storyId/speech/generate-all", async (req, res) => {
  try {
    const { storyId } = req.params;
    const { forceRegenerate } = req.body || {};

    // Verify story exists
    const story = await prisma.story.findUnique({ where: { storyId } });
    if (!story) {
      return res.status(404).json({ message: "Story not found" });
    }

    // Fetch only non-deleted scenes ordered
    const scenes = await prisma.scene.findMany({
      where: { storyId, deletedAt: null },
      orderBy: { order: 'asc' },
      select: { sceneId: true },
    });

    // Two runs at once overwrite each other's audio and timings, so a second click joins the first.
    const running = Array.from(speechGenJobs.values()).find((j) => j.storyId === storyId && j.status === 'running');
    if (running) {
      return res.json({ jobId: running.jobId, storyId, scenesTotal: running.scenesTotal, status: 'running', alreadyRunning: true });
    }

    const jobId = randomUUID();
    const job: SpeechGenJob = {
      jobId,
      storyId,
      status: 'running',
      sceneIndex: 0,
      scenesTotal: scenes.length,
      scenesProcessed: 0,
      errors: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    speechGenJobs.set(jobId, job);

    // Run generation in background (non-blocking)
    (async () => {
      for (let i = 0; i < scenes.length; i++) {
        const scene = scenes[i];
        job.sceneIndex = i;
        job.updatedAt = new Date();
        try {
          const result = await audioGenerationService.generateSceneSpeechAudio(scene.sceneId, {
            forceRegenerate: Boolean(forceRegenerate),
          });
          // Count as processed only when no partial failures occurred
          const partialFails = (result as any)?.partialFailures;
          if (partialFails && partialFails.length > 0) {
            job.errors.push({ sceneId: scene.sceneId, error: `Partial failure: ${partialFails.map((f: any) => f.error || f).join('; ')}` });
          } else {
            job.scenesProcessed++;
          }
        } catch (err: any) {
          job.errors.push({ sceneId: scene.sceneId, error: err?.message || 'Unknown error' });
        }
        job.updatedAt = new Date();
      }
      job.status = 'done';
      job.updatedAt = new Date();
      // Auto-evict after 30 minutes
      setTimeout(() => speechGenJobs.delete(jobId), 30 * 60 * 1000);
    })().catch((err) => {
      job.status = 'failed';
      job.errors.push({ sceneId: 'all', error: err?.message || 'Fatal error' });
      job.updatedAt = new Date();
    });

    return res.json({
      jobId,
      storyId,
      scenesTotal: scenes.length,
      status: 'running',
    });
  } catch (error: any) {
    console.error(`[Content] Failed to start generate-all speech for story ${req.params.storyId}:`, error);
    return res.status(500).json({ message: error.message || "Failed to start story speech generation" });
  }
});

// Poll status of a speech generation job
contentRouter.get("/stories/:storyId/speech/generate-all/:jobId", (req, res) => {
  const job = speechGenJobs.get(req.params.jobId);
  if (!job || job.storyId !== req.params.storyId) {
    return res.status(404).json({ message: "Job not found" });
  }
  return res.json({
    jobId: job.jobId,
    storyId: job.storyId,
    status: job.status,
    sceneIndex: job.sceneIndex,
    scenesTotal: job.scenesTotal,
    scenesProcessed: job.scenesProcessed,
    errors: job.errors,
  });
});

// Regenerate dialogue audio for a specific character in a scene
contentRouter.post("/scenes/:sceneId/characters/:characterId/regenerate-dialogue", async (req, res) => {
  try {
    const { sceneId, characterId } = req.params;
    const { provider } = req.body || {};
    const scene = await getSceneBySceneId(sceneId);
    if (!scene) {
      return res.status(404).json({ message: "Scene not found" });
    }

    const dialogueLines = await audioGenerationService.regenerateCharacterDialogueInScene(
      sceneId,
      characterId,
      { provider }
    );

    return res.json({
      success: (dialogueLines.failedDialogueIds || []).length === 0,
      sceneId,
      characterId,
      dialogueLines,
      failedDialogueIds: dialogueLines.failedDialogueIds || [],
      failures: dialogueLines.failures || [],
    });
  } catch (error: any) {
    console.error(`[Content] Failed to regenerate dialogue audio for character ${req.params.characterId} in scene ${req.params.sceneId}:`, error);
    return res.status(500).json({ message: error.message || "Failed to regenerate character dialogue audio" });
  }
});

// Delete a dialogue line from a scene
contentRouter.delete("/scenes/:sceneId/dialogue/:dialogueId", async (req, res) => {
  try {
    const { sceneId, dialogueId } = req.params;
    const scene = await getSceneBySceneId(sceneId);
    if (!scene) {
      return res.status(404).json({ message: "Scene not found" });
    }

    if ((scene as any).animationData?.dialogueLines) {
      const animData = (scene as any).animationData;
      const filtered = animData.dialogueLines.filter((d: any) => d.id !== dialogueId);
      await updateScene(scene.sceneId, {
        animationData: {
          ...animData,
          dialogueLines: filtered,
          ...(Array.isArray(animData.speechSchedule?.items)
            ? { speechSchedule: { ...animData.speechSchedule, items: animData.speechSchedule.items.filter((i: any) => i.id !== dialogueId) } }
            : {}),
        },
      });
    }

    return res.json({ success: true, sceneId, dialogueId });
  } catch (error: any) {
    console.error(`[Content] Failed to delete dialogue line for scene ${req.params.sceneId}:`, error);
    return res.status(500).json({ message: error.message || "Failed to delete dialogue line" });
  }
});

// Upload audio endpoint (music soundtrack, narration, sound effect)
contentRouter.post("/audio/upload", async (req, res) => {
  try {
    const { filename, fileData, category = 'music' } = req.body;
    if (!filename || !fileData) {
      return res.status(400).json({ message: "filename and fileData (base64) are required" });
    }

    const result = await audioGenerationService.saveUploadedAudio({
      filename,
      base64Data: fileData,
      category,
    });

    return res.json({
      success: true,
      audio: result,
    });
  } catch (error: any) {
    console.error("[Content] Failed to upload audio:", error);
    return res.status(500).json({ message: error.message || "Failed to upload audio" });
  }
});

// List available soundtrack music presets and uploaded tracks
contentRouter.get("/music/tracks", async (req, res) => {
  try {
    const musicDir = path.join(process.cwd(), process.env.STORAGE_DIR || "./storage", "music");
    const tracks: Array<{ id: string; label: string; url?: string; durationMs?: number; isCustom?: boolean }> = [
      { id: "gentle-storybook", label: "Gentle Storybook (Calm & Warm)", url: "/storage/music/gentle-storybook.mp3" },
      { id: "playful-adventure", label: "Playful Adventure (Upbeat & Cheerful)", url: "/storage/music/playful-adventure.mp3" },
      { id: "whimsical-forest", label: "Whimsical Forest (Magical & Light)", url: "/storage/music/whimsical-forest.mp3" },
      { id: "soft-piano-calm", label: "Soft Piano (Calm & Cinematic)", url: "/storage/music/soft-piano-calm.mp3" },
      { id: "none", label: "No Background Music (Voice Only)" },
    ];

    if (fs.existsSync(musicDir)) {
      const files = await fs.promises.readdir(musicDir);
      for (const file of files) {
        if (file.startsWith("upload-") && (file.endsWith(".mp3") || file.endsWith(".wav") || file.endsWith(".m4a"))) {
          const trackUrl = `/storage/music/${file}`;
          const cleanName = file.replace(/^upload-\d+-/, "").replace(/\.[^.]+$/, "");
          tracks.push({
            id: trackUrl,
            label: `Custom: ${cleanName}`,
            url: trackUrl,
            isCustom: true,
          });
        }
      }
    }

    return res.json(tracks);
  } catch (error: any) {
    console.error("[Content] Failed to list music tracks:", error);
    return res.status(500).json({ message: "Failed to list music tracks" });
  }
});

contentRouter.delete("/story/:storyId/scenes/bulk-delete", async (req, res) => {
  try {
    const { storyId } = req.params;
    const sceneIds = req.body?.sceneIds;
    if (!Array.isArray(sceneIds) || sceneIds.length === 0 || sceneIds.length > 200) {
      return res.status(400).json({ message: "sceneIds must contain between 1 and 200 scene IDs" });
    }
    if (sceneIds.some((sceneId: unknown) => typeof sceneId !== "string" || !sceneId.trim())) {
      return res.status(400).json({ message: "Every scene ID must be a non-empty string" });
    }

    const result = await deleteScenesForStory(storyId, sceneIds);
    return res.json({ success: true, ...result });
  } catch (error: any) {
    console.error("[Content] Bulk scene deletion failed:", error);
    return res.status(400).json({ message: error.message || "Failed to delete selected scenes" });
  }
});

contentRouter.delete("/scenes/:sceneId", async (req, res) => {
  try {
    const { sceneId } = req.params;

    await deleteScene(sceneId);

    return res.json({ success: true });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Failed to delete scene" });
  }
});

contentRouter.post("/scenes/:sceneId/restore", async (req, res) => {
  try {
    const { sceneId } = req.params;

    const restoredScene = await restoreScene(sceneId);

    return res.json(restoredScene);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Failed to restore scene" });
  }
});

function getExtensionFromMimeType(mimeType: string): string {
  switch (mimeType) {
    case "image/jpeg":
    case "image/jpg":
      return "jpg";
    case "image/gif":
      return "gif";
    case "image/webp":
      return "webp";
    case "image/png":
    default:
      return "png";
  }
}

// Initialize services
const imageGenerationProvider = getImageGenerationProvider();
const imageGenerationService = new ImageGenerationService(
  imageGenerationProvider,
);
const storageService = new LocalStorageService();
const providerType = process.env.IMAGE_PROVIDER || "mock";

const videoAssemblyService = new VideoAssemblyService();

export interface DirectorServices {
  storyGenerationService?: any;
  imageGenerationService?: any;
  audioGenerationService?: any;
  videoAssemblyService?: any;
  getScenesByStoryId?: any;
}
let directorServiceOverrides: DirectorServices | null = null;
export function setDirectorServiceOverrides(overrides: DirectorServices | null) {
  directorServiceOverrides = overrides;
}

export type DirectorLifecycleState =
  | 'QUEUED'
  | 'GENERATING_STORY'
  | 'GENERATING_BACKGROUNDS'
  | 'GENERATING_AUDIO'
  | 'RENDER_QUEUED'
  | 'RENDERING'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'FAILED';

export interface DirectorJob {
  id: string;
  status: DirectorLifecycleState | 'processing' | 'completed' | 'failed' | 'cancelled';
  lifecycleState: DirectorLifecycleState;
  stage: string;
  progress: number;
  storyId?: string;
  exportJobId?: string;
  downloadUrl?: string;
  error?: string;
  request?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const directorJobs = new Map<string, DirectorJob>();
const directorAbortControllers = new Map<string, AbortController>();
const directorGenerationJobModel = (prisma as any).generationJob;
const directorInstanceId = randomUUID();
const terminalDirectorStates = ['COMPLETED', 'FAILED', 'CANCELLED'];
let directorRecoveryPromise: Promise<void> | null = null;

export function getDirectorJobs() {
  return directorJobs;
}

function directorJobFromRecord(record: any): DirectorJob {
  const metadata = record?.metadata && typeof record.metadata === 'object'
    ? record.metadata as Record<string, unknown>
    : {};
  const state = String(metadata.lifecycleState || record?.status || 'FAILED') as DirectorLifecycleState;
  return {
    id: String(record.id),
    status: state,
    lifecycleState: state,
    stage: String(metadata.stage || 'Restored AI Director job'),
    progress: Number.isFinite(Number(record.progress)) ? Number(record.progress) : 0,
    storyId: (metadata.storyId || record.storyId || undefined) as string | undefined,
    exportJobId: (metadata.exportJobId || undefined) as string | undefined,
    downloadUrl: (record.resultUrl || metadata.downloadUrl || undefined) as string | undefined,
    error: (record.error || metadata.error || undefined) as string | undefined,
    request: (metadata.request && typeof metadata.request === 'object' ? metadata.request : undefined) as Record<string, unknown> | undefined,
    createdAt: record.createdAt instanceof Date ? record.createdAt : new Date(record.createdAt || Date.now()),
    updatedAt: record.updatedAt instanceof Date ? record.updatedAt : new Date(record.updatedAt || Date.now()),
  };
}

function directorJobMetadata(job: DirectorJob) {
  return {
    lifecycleState: job.lifecycleState,
    stage: job.stage,
    storyId: job.storyId || null,
    exportJobId: job.exportJobId || null,
    downloadUrl: job.downloadUrl || null,
    ownerInstanceId: directorInstanceId,
    error: job.error || null,
    request: job.request || null,
  };
}

/**
 * A backend restart cannot resume an in-flight generation/render process.
 * Mark jobs owned by the previous process as failed, keeping their story/job IDs
 * so the UI can offer a safe retry instead of polling forever.
 *
 * This service currently runs AI Director work inside the API process; it must
 * be deployed as a single active worker instance until a distributed queue is
 * introduced. The owner ID prevents this process from recovering its own jobs.
 */
async function ensureDirectorJobRecovery(): Promise<void> {
  if (!directorRecoveryPromise) {
    directorRecoveryPromise = (async () => {
      const interrupted = await directorGenerationJobModel.findMany({
        where: {
          targetType: 'ai_director',
          status: { notIn: terminalDirectorStates },
        },
        orderBy: { createdAt: 'asc' },
      });

      for (const record of interrupted) {
        const metadata = record.metadata && typeof record.metadata === 'object'
          ? record.metadata as Record<string, unknown>
          : {};
        if (metadata.ownerInstanceId === directorInstanceId) continue;

        const error = 'AI Director was interrupted by a backend restart. Retry this job to continue.';
        const updatedMetadata = {
          ...metadata,
          lifecycleState: 'FAILED',
          stage: 'Interrupted by backend restart',
          error,
          ownerInstanceId: directorInstanceId,
        };
        await directorGenerationJobModel.updateMany({
          where: { id: record.id, status: { notIn: terminalDirectorStates } },
          data: {
            status: 'FAILED',
            error,
            completedAt: new Date(),
            metadata: updatedMetadata,
          },
        });
        const recoveredRecord = await directorGenerationJobModel.findUnique({ where: { id: record.id } });
        if (recoveredRecord) directorJobs.set(record.id, directorJobFromRecord(recoveredRecord));
      }
    })().catch((error) => {
      directorRecoveryPromise = null;
      throw error;
    });
  }
  await directorRecoveryPromise;
}

/**
 * Persist lifecycle transitions with a conditional update so a terminal job
 * cannot be overwritten by a late worker continuation or cancellation race.
 */
/**
 * Refreshes a cached job from its database record. Identifiers the in-process
 * worker has already attached (story, export job, download) but not yet persisted
 * are kept: a status poll must never erase the export id the cancel route needs.
 */
function mergePersistedDirectorJob(job: DirectorJob, persisted: DirectorJob): void {
  const keep = {
    storyId: job.storyId,
    exportJobId: job.exportJobId,
    downloadUrl: job.downloadUrl,
  };
  Object.assign(job, persisted);
  job.storyId = persisted.storyId || keep.storyId;
  job.exportJobId = persisted.exportJobId || keep.exportJobId;
  job.downloadUrl = persisted.downloadUrl || keep.downloadUrl;
}

async function transitionDirectorState(
  job: DirectorJob,
  newState: DirectorLifecycleState,
  meta?: { stage?: string; progress?: number; downloadUrl?: string; error?: string; exportJobId?: string }
): Promise<boolean> {
  if (job.status === 'COMPLETED' || job.status === 'FAILED' || job.status === 'CANCELLED') {
    return false;
  }

  job.status = newState;
  job.lifecycleState = newState;
  if (meta?.stage !== undefined) job.stage = meta.stage;
  if (meta?.progress !== undefined) job.progress = meta.progress;
  if (meta?.downloadUrl !== undefined) job.downloadUrl = meta.downloadUrl;
  if (meta?.error !== undefined) job.error = meta.error;
  if (meta?.exportJobId !== undefined) job.exportJobId = meta.exportJobId;
  job.updatedAt = new Date();

  const result = await directorGenerationJobModel.updateMany({
    where: { id: job.id, status: { notIn: terminalDirectorStates } },
    data: {
      storyId: job.storyId || null,
      status: newState,
      progress: job.progress,
      error: job.error || null,
      resultUrl: job.downloadUrl || null,
      metadata: directorJobMetadata(job),
      ...(terminalDirectorStates.includes(newState) ? { completedAt: new Date() } : {}),
    },
  });

  if (result.count === 0) {
    const persisted = await directorGenerationJobModel.findUnique({ where: { id: job.id } });
    if (persisted) mergePersistedDirectorJob(job, directorJobFromRecord(persisted));
    return false;
  }
  return true;
}

/**
 * AI Director: one prompt -> structured story -> generated scene backgrounds ->
 * existing dialogue generation -> Remotion export job.
 * Lifecycle states: QUEUED -> GENERATING_STORY -> GENERATING_BACKGROUNDS -> GENERATING_AUDIO -> RENDER_QUEUED -> RENDERING -> COMPLETED (or FAILED).
 */
contentRouter.post("/story/director", async (req, res) => {
  const { topic, language = 'Hindi', format = '16:9', resolution = '720p', fps = 30 } = req.body || {};
  if (!topic || typeof topic !== 'string' || !topic.trim()) {
    return res.status(400).json({ message: 'topic is required' });
  }
  if (!['16:9', '9:16', '1:1', '4:5'].includes(format)) {
    return res.status(400).json({ message: 'Unsupported video format' });
  }
  if (!['720p', '1080p'].includes(resolution) || !Number.isInteger(fps) || fps < 1 || fps > 60) {
    return res.status(400).json({ message: 'Invalid resolution or FPS' });
  }
  const rawDuration = req.body?.desiredDurationSeconds ?? req.body?.targetDuration ?? 60;
  const desiredDurationSeconds = Number(rawDuration);
  if (!Number.isFinite(desiredDurationSeconds) || desiredDurationSeconds < 0) {
    return res.status(400).json({ message: 'desiredDurationSeconds must be zero (adaptive) or a positive number' });
  }

  const effectiveStoryGeneration = directorServiceOverrides?.storyGenerationService || StoryGenerationService;
  const effectiveImageGeneration = directorServiceOverrides?.imageGenerationService || imageGenerationService;
  const effectiveAudioGeneration = directorServiceOverrides?.audioGenerationService || audioGenerationService;
  const effectiveVideoAssembly = directorServiceOverrides?.videoAssemblyService || videoAssemblyService;
  const effectiveGetScenes = directorServiceOverrides?.getScenesByStoryId || getScenesByStoryId;

  await ensureDirectorJobRecovery();

  const idempotencyKey = typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
    ? req.body.idempotencyKey.trim()
    : undefined;
  const idempotencyKeyHash = idempotencyKey
    ? createHash('sha256').update(idempotencyKey).digest('hex')
    : undefined;

  if (idempotencyKeyHash) {
    const existingRecord = await directorGenerationJobModel.findUnique({
      where: { idempotencyKey: idempotencyKeyHash },
    });
    if (existingRecord) {
      const existingJob = directorJobFromRecord(existingRecord);
      directorJobs.set(existingJob.id, existingJob);
      return res.status(200).json({
        success: true,
        directorJobId: existingJob.id,
        status: existingJob.status,
        statusUrl: `/api/content/story/director/${existingJob.id}`,
      });
    }
  }

  const directorRequest: Record<string, unknown> = {
    topic: topic.trim(),
    ageGroup: req.body.ageGroup || req.body.audience || '4-7 years',
    desiredDurationSeconds,
    language,
    format,
    resolution,
    fps,
    title: req.body.title,
    genre: req.body.genre || 'Adventure',
    lesson: req.body.lesson,
    characterIds: Array.isArray(req.body.characterIds) ? req.body.characterIds : [],
    newCharacters: Array.isArray(req.body.newCharacters) ? req.body.newCharacters : [],
    sceneCount: Number.isInteger(req.body.sceneCount) ? req.body.sceneCount : undefined,
    tone: req.body.tone,
    contentRestrictions: req.body.contentRestrictions,
    visualStyle: req.body.visualStyle,
    audience: req.body.audience,
    templateId: req.body.templateId || 'kids-story',
    backgroundMode: req.body.backgroundMode,
    subtitleTheme: req.body.subtitleTheme || 'speech-bubble',
    backgroundMusic: req.body.backgroundMusic,
    musicVolume: req.body.musicVolume,
    ttsProvider: req.body.ttsProvider,
  };

  const directorJobId = randomUUID();
  const job: DirectorJob = {
    id: directorJobId,
    status: 'QUEUED',
    lifecycleState: 'QUEUED',
    stage: 'Job queued for AI Director...',
    progress: 0,
    request: directorRequest,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  // The GenerationJob table is shared with the other production pipelines.
  // AI Director uses its own targetType and a unique, hashed idempotency key.
  try {
    await directorGenerationJobModel.create({
      data: {
        id: directorJobId,
        provider: 'ai_director',
        model: 'ai-director-v1',
        targetType: 'ai_director',
        prompt: topic.trim(),
        idempotencyKey: idempotencyKeyHash || null,
        status: 'QUEUED',
        progress: 0,
        metadata: directorJobMetadata(job),
      },
    });
  } catch (error: any) {
    // Concurrent requests with the same key race at the unique DB constraint.
    if (error?.code === 'P2002' && idempotencyKeyHash) {
      const existingRecord = await directorGenerationJobModel.findUnique({
        where: { idempotencyKey: idempotencyKeyHash },
      });
      if (existingRecord) {
        const existingJob = directorJobFromRecord(existingRecord);
        directorJobs.set(existingJob.id, existingJob);
        return res.status(200).json({
          success: true,
          directorJobId: existingJob.id,
          status: existingJob.status,
          statusUrl: `/api/content/story/director/${existingJob.id}`,
        });
      }
    }
    throw error;
  }

  const abortController = new AbortController();
  directorAbortControllers.set(directorJobId, abortController);
  directorJobs.set(directorJobId, job);

  const isTerminated = () =>
    (job.status as string) === 'CANCELLED' ||
    (job.lifecycleState as string) === 'CANCELLED' ||
    (job.status as string) === 'COMPLETED' ||
    (job.status as string) === 'FAILED' ||
    abortController.signal.aborted;

  void (async () => {
    try {
      if (isTerminated()) return;
      await transitionDirectorState(job, 'GENERATING_STORY', {
        stage: 'Generating structured story...',
        progress: 5,
      });

      const generated = await effectiveStoryGeneration.generateAndPersistStory({
        topic: String(directorRequest.topic),
        ageGroup: directorRequest.ageGroup,
        desiredDurationSeconds: directorRequest.desiredDurationSeconds,
        language: String(directorRequest.language),
        title: directorRequest.title,
        genre: directorRequest.genre,
        lesson: directorRequest.lesson,
        characterIds: directorRequest.characterIds,
        newCharacters: directorRequest.newCharacters,
        sceneCount: directorRequest.sceneCount,
        tone: directorRequest.tone,
        contentRestrictions: directorRequest.contentRestrictions,
        visualStyle: directorRequest.visualStyle,
        templateId: directorRequest.templateId,
        backgroundMode: directorRequest.backgroundMode,
        audience: directorRequest.audience,
        idempotencyKey,
      });

      if (isTerminated()) return;
      job.storyId = generated.storyId;

      await transitionDirectorState(job, 'GENERATING_BACKGROUNDS', {
        stage: 'Generating scene backgrounds...',
        progress: 25,
      });

      const scenes = generated.scenes || [];
      const generationFailures: string[] = [];
      for (let index = 0; index < scenes.length; index += 1) {
        if (isTerminated()) return;
        const scene = scenes[index];
        await transitionDirectorState(job, 'GENERATING_BACKGROUNDS', {
          stage: `Generating background ${index + 1} of ${scenes.length}...`,
          progress: 25 + Math.round((index / Math.max(1, scenes.length)) * 25),
        });

        if (scene.imageUrl || scene.animationData?.background?.imageUrl) continue;

        const rawPrompt = String(scene.visualPrompt || scene.narration || scene.title || '').trim();
        if (!rawPrompt) continue;
        const sceneAllowPeople = allowsPeopleInScene(
          typeof directorRequest.templateId === 'string' ? directorRequest.templateId : 'kids-story',
          (scene as any).characterInstances?.length ??
            (Array.isArray(directorRequest.characterIds) ? directorRequest.characterIds.length : 0),
          (scene as any).animationData,
          typeof directorRequest.backgroundMode === 'string' ? directorRequest.backgroundMode : undefined,
        );
        const prompt = PromptSynthesizer.synthesizeBackgroundPrompt({
          explicitPrompt: rawPrompt,
          sceneTitle: scene.title || `Scene ${index + 1}`,
          cameraDirection: scene.cameraDirection || 'Eye-level wide shot',
          aspectRatio: format,
          visualStyle: generated.story?.visualStyle || req.body.visualStyle,
          allowPeople: sceneAllowPeople,
          paintingSpec: (scene as any).animationData?.background?.paintingSpec,
        });
        const size = format === '9:16' ? { width: 576, height: 1024 }
          : format === '1:1' ? { width: 1024, height: 1024 }
          : format === '4:5' ? { width: 819, height: 1024 }
          : { width: 1024, height: 576 };
        try {
          const imageResult = await effectiveImageGeneration.generateSceneImage({ prompt, ...size });
          if (isTerminated()) return;
          const extension = getExtensionFromMimeType(imageResult.mimeType);
          const filename = `scene-${scene.sceneId}-director-${Date.now()}.${extension}`;
          const saved = await storageService.saveFile(imageResult.imageBuffer, filename, imageResult.mimeType);
          if (isTerminated()) return;
          await createImage({
            id: randomUUID(),
            sceneId: scene.sceneId,
            provider: providerType,
            model: 'default',
            prompt,
            storageKey: filename,
            imageUrl: saved.url,
            width: size.width,
            height: size.height,
            status: 'completed',
          });
          await updateScene(scene.sceneId, {
            imageUrl: saved.url,
            visualPrompt: prompt,
            generationStatus: 'completed',
          });
        } catch (imgErr: any) {
          if (isTerminated()) return;
          const message = imgErr?.message || String(imgErr);
          generationFailures.push(`Scene ${scene.number || index + 1} background failed: ${message}`);
          console.warn(`[AIDirector] Background generation failed for scene ${scene.sceneId}:`, imgErr);
        }
      }

      if (isTerminated()) return;

      await transitionDirectorState(job, 'GENERATING_AUDIO', {
        stage: 'Generating scene narration and character dialogues...',
        progress: 55,
      });

      // Generate narration and dialogue through the authoritative scene speech service
      // where available so measured durations and all word/viseme metadata are persisted.
      const currentScenes = await effectiveGetScenes(generated.storyId, false);
      if (isTerminated()) return;

      for (let i = 0; i < currentScenes.length; i++) {
        if (isTerminated()) return;
        const sc = currentScenes[i];
        await transitionDirectorState(job, 'GENERATING_AUDIO', {
          stage: `Generating audio for scene ${i + 1} of ${currentScenes.length}...`,
          progress: 55 + Math.round((i / Math.max(1, currentScenes.length)) * 15),
        });

        const dialogueLines = Array.isArray((sc as any).animationData?.dialogueLines)
          ? (sc as any).animationData.dialogueLines
          : [];
        const needsNarration = Boolean(sc.narration && sc.narration.trim() && !sc.audioUrl);
        const needsDialogue = dialogueLines.some((line: any) =>
          Boolean(line.text?.trim()) && (!line.audioUrl || line.audioStatus === 'failed')
        );

        if (typeof effectiveAudioGeneration.generateSceneSpeechAudio === 'function' && (needsNarration || needsDialogue)) {
          try {
            const speechResult = await effectiveAudioGeneration.generateSceneSpeechAudio(sc.sceneId || sc.id, {
              provider: directorRequest.ttsProvider,
            });
            for (const failure of speechResult?.partialFailures || []) {
              generationFailures.push(
                `Scene ${sc.number || i + 1} ${failure.type} ${failure.id}: ${failure.error}`
              );
            }
          } catch (speechErr: any) {
            if (isTerminated()) return;
            generationFailures.push(
              `Scene ${sc.number || i + 1} speech generation failed: ${speechErr?.message || String(speechErr)}`
            );
          }
        } else if (needsNarration || needsDialogue) {
          // Compatibility fallback for injected service adapters that expose the
          // two lower-level methods instead of generateSceneSpeechAudio.
          if (needsNarration && typeof effectiveAudioGeneration.generateNarrationAudio === 'function') {
            try {
              await effectiveAudioGeneration.generateNarrationAudio({
                sceneId: sc.sceneId || sc.id,
                narration: sc.narration,
                lang: language,
              });
            } catch (narrErr: any) {
              if (isTerminated()) return;
              generationFailures.push(
                `Scene ${sc.number || i + 1} narration failed: ${narrErr?.message || String(narrErr)}`
              );
            }
          }
          if (needsDialogue && typeof effectiveAudioGeneration.generateSceneSpeechAudio === 'function') {
            try {
              const speechResult = await effectiveAudioGeneration.generateSceneSpeechAudio(sc.sceneId || sc.id);
              for (const failure of speechResult?.partialFailures || []) {
                generationFailures.push(`Scene ${sc.number || i + 1} dialogue ${failure.id}: ${failure.error}`);
              }
            } catch (dlgErr: any) {
              if (isTerminated()) return;
              generationFailures.push(
                `Scene ${sc.number || i + 1} dialogue generation failed: ${dlgErr?.message || String(dlgErr)}`
              );
            }
          } else if (needsDialogue) {
            generationFailures.push(`Scene ${sc.number || i + 1} has dialogue but no dialogue-generation service is available.`);
          }
        }
      }

      if (isTerminated()) return;

      // Re-read persisted rows: a successful provider call is not enough. Export
      // only when every expected scene image and speech asset actually exists.
      const verifiedScenes = await effectiveGetScenes(generated.storyId, false);
      const missingAssets: string[] = [];
      if (!verifiedScenes?.length) {
        missingAssets.push('The generated story has no persisted scenes.');
      }
      for (let i = 0; i < (verifiedScenes || []).length; i += 1) {
        const sc = verifiedScenes[i];
        const label = `Scene ${sc.number || i + 1}`;
        const hasVisualAsset = Boolean(
          sc.imageUrl || sc.videoUrl || (sc.animationData as any)?.background?.imageUrl
        );
        if (!hasVisualAsset) missingAssets.push(`${label} is missing its background image or video.`);

        if (sc.narration?.trim() && !sc.audioUrl) {
          missingAssets.push(`${label} is missing narration audio.`);
        }
        const dialogueLines = Array.isArray((sc.animationData as any)?.dialogueLines)
          ? (sc.animationData as any).dialogueLines
          : [];
        for (const line of dialogueLines) {
          if (line.text?.trim() && (!line.audioUrl || line.audioStatus === 'failed')) {
            missingAssets.push(`${label} is missing audio for dialogue "${line.characterName || 'Character'}".`);
          }
        }
      }

      if (generationFailures.length > 0 || missingAssets.length > 0) {
        const summary = [...generationFailures, ...missingAssets].slice(0, 12).join(' | ');
        await transitionDirectorState(job, 'FAILED', {
          stage: 'Generation incomplete — fix or retry the missing scene assets',
          progress: 70,
          error: summary || 'Required scene assets or speech audio could not be verified.',
        });
        return;
      }

      await transitionDirectorState(job, 'RENDER_QUEUED', {
        stage: 'Queued for Remotion video render...',
        progress: 72,
      });

      const exportJob = effectiveVideoAssembly.startExportJob({
        storyId: generated.storyId,
        resolution,
        fps,
        format,
        renderer: 'remotion',
        templateId: req.body.templateId || 'kids-story',
        subtitleTheme: req.body.subtitleTheme || 'speech-bubble',
        backgroundMusic: req.body.backgroundMusic,
        musicVolume: req.body.musicVolume,
      });
      // Persist the export id at once so status polls and cancel can reach the render.
      await transitionDirectorState(job, 'RENDER_QUEUED', { exportJobId: exportJob.id });
      job.exportJobId = exportJob.id;

      if (isTerminated()) {
        if (exportJob?.id) {
          await effectiveVideoAssembly.cancelExportJob(exportJob.id).catch(() => {});
        }
        return;
      }

      // Poll export job until completion or failure with bounded deadline
      const POLL_INTERVAL_MS = 800;
      const MAX_EXPORT_WAIT_MS = Number(process.env.DIRECTOR_EXPORT_TIMEOUT_MS) || 300000; // 5 min default
      const pollStartTime = Date.now();

      while (true) {
        if (isTerminated()) {
          if (exportJob?.id) {
            await effectiveVideoAssembly.cancelExportJob(exportJob.id).catch(() => {});
          }
          break;
        }

        if (Date.now() - pollStartTime > MAX_EXPORT_WAIT_MS) {
          console.error(`[AIDirector] Job ${directorJobId} export timed out after ${MAX_EXPORT_WAIT_MS}ms`);
          if (exportJob?.id) {
            await effectiveVideoAssembly.cancelExportJob(exportJob.id).catch(() => {});
          }
          await transitionDirectorState(job, 'FAILED', {
            stage: 'Render job exceeded maximum timeout',
            error: `Render job timed out after ${Math.round(MAX_EXPORT_WAIT_MS / 1000)}s`,
          });
          break;
        }

        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));

        // Re-check cancellation immediately after sleep
        if (isTerminated()) {
          if (exportJob?.id) {
            await effectiveVideoAssembly.cancelExportJob(exportJob.id).catch(() => {});
          }
          break;
        }

        const currentExportJob = effectiveVideoAssembly.getJob(exportJob.id);
        if (!currentExportJob) {
          await transitionDirectorState(job, 'FAILED', {
            stage: 'Render job lost or terminated unexpectedly',
            error: 'Render job lost or terminated unexpectedly',
          });
          break;
        }

        if (currentExportJob.status === 'processing') {
          await transitionDirectorState(job, 'RENDERING', {
            stage: currentExportJob.stage || 'Rendering frames with Remotion...',
            progress: Math.min(99, Math.round(72 + (currentExportJob.progress || 0) * 0.27)),
          });
        } else if (currentExportJob.status === 'queued') {
          await transitionDirectorState(job, 'RENDER_QUEUED', {
            stage: currentExportJob.stage || 'Waiting in Remotion render queue...',
            progress: 72,
          });
        } else if (currentExportJob.status === 'completed') {
          if (isTerminated()) break;
          await transitionDirectorState(job, 'COMPLETED', {
            stage: 'Video export completed successfully!',
            progress: 100,
            downloadUrl: currentExportJob.downloadUrl,
          });
          break;
        } else if (currentExportJob.status === 'cancelled') {
          await transitionDirectorState(job, 'CANCELLED', {
            stage: 'Render export was cancelled',
          });
          break;
        } else if (currentExportJob.status === 'failed') {
          if (isTerminated()) break;
          await transitionDirectorState(job, 'FAILED', {
            stage: 'Remotion video render failed',
            error: currentExportJob.error || 'Remotion video rendering failed',
          });
          break;
        }
      }
    } catch (error: any) {
      if (isTerminated()) {
        return;
      }
      console.error(`[AIDirector] Job ${directorJobId} failed:`, error);
      await transitionDirectorState(job, 'FAILED', {
        stage: 'AI Director failed',
        error: error?.message || 'AI Director pipeline failed',
      });
    } finally {
      directorAbortControllers.delete(directorJobId);
    }
  })();

  return res.status(202).json({
    success: true,
    directorJobId,
    statusUrl: `/api/content/story/director/${directorJobId}`,
  });
});

contentRouter.get("/story/director/:jobId", async (req, res) => {
  await ensureDirectorJobRecovery();
  const effectiveVideoAssembly = directorServiceOverrides?.videoAssemblyService || videoAssemblyService;
  const record = await directorGenerationJobModel.findFirst({
    where: { id: req.params.jobId, targetType: 'ai_director' },
  });
  if (!record) return res.status(404).json({ message: 'AI Director job not found' });

  // Refresh the cache from durable state without replacing an object still held
  // by the in-process worker that is advancing this job.
  const persistedJob = directorJobFromRecord(record);
  let job = directorJobs.get(req.params.jobId);
  if (job) {
    mergePersistedDirectorJob(job, persistedJob);
  } else {
    job = persistedJob;
    directorJobs.set(job.id, job);
  }

  const exportJob = job.exportJobId ? effectiveVideoAssembly.getJob(job.exportJobId) : undefined;
  return res.json({ ...job, exportJob });
});

contentRouter.post("/story/director/:jobId/cancel", async (req, res) => {
  await ensureDirectorJobRecovery();
  const effectiveVideoAssembly = directorServiceOverrides?.videoAssemblyService || videoAssemblyService;
  const record = await directorGenerationJobModel.findFirst({
    where: { id: req.params.jobId, targetType: 'ai_director' },
  });
  if (!record) return res.status(404).json({ message: 'AI Director job not found' });

  const persistedJob = directorJobFromRecord(record);
  let job = directorJobs.get(req.params.jobId);
  if (job) {
    mergePersistedDirectorJob(job, persistedJob);
  } else {
    job = persistedJob;
    directorJobs.set(job.id, job);
  }
  if (job.status === 'COMPLETED' || job.status === 'FAILED' || job.status === 'CANCELLED') {
    return res.status(400).json({ message: `Cannot cancel job in terminal state: ${job.status}` });
  }

  // Prevent cancelling an export that has already reached terminal completion
  if (job.exportJobId) {
    const exportJob = effectiveVideoAssembly.getJob(job.exportJobId);
    if (exportJob && exportJob.status === 'completed') {
      await transitionDirectorState(job, 'COMPLETED', {
        stage: 'Video export completed successfully!',
        progress: 100,
        downloadUrl: exportJob.downloadUrl,
      });
      return res.status(400).json({ message: 'Cannot cancel job: video export is already completed' });
    }
  }

  const abortController = directorAbortControllers.get(req.params.jobId);
  if (abortController) {
    abortController.abort();
  }

  await transitionDirectorState(job, 'CANCELLED', {
    stage: 'AI Director job cancelled by user',
  });

  if (job.exportJobId) {
    await effectiveVideoAssembly.cancelExportJob(job.exportJobId).catch(() => {});
  }

  return res.json({ success: true, directorJobId: job.id, status: 'CANCELLED' });
});



contentRouter.get("/scenes/:sceneId/image", async (req, res) => {
  const scene = await getSceneBySceneId(req.params.sceneId);
  const isBgExplicitlyRemoved = Boolean((scene?.animationData as any)?.background?.removed);
  if (isBgExplicitlyRemoved) {
    return res
      .status(404)
      .json({ success: false, message: "No active image for this scene (background removed)" });
  }

  const images = await getImagesBySceneId(req.params.sceneId);
  const versions = await getBackgroundImageVersions(req.params.sceneId);
  const latestImage = images[0];

  if (!latestImage && !scene?.imageUrl && versions.length === 0) {
    return res
      .status(404)
      .json({ success: false, message: "No saved image for this scene" });
  }

  const animBg = (scene?.animationData as any)?.background || {};
  const activeVersionNumber = scene?.activeBackgroundVersion ?? animBg.activeVersion ?? latestImage?.googleFlowVersion ?? 1;

  return res.json({
    success: true,
    activeVersion: activeVersionNumber,
    totalVersions: versions.length || (latestImage ? 1 : 0),
    versions,
    image: {
      id: latestImage?.id || animBg.imageId || scene?.sceneId,
      sceneId: scene?.sceneId || req.params.sceneId,
      url: scene?.imageUrl || latestImage?.imageUrl || animBg.imageUrl,
      width: latestImage?.width || 1280,
      height: latestImage?.height || 720,
      provider: animBg.provider || latestImage?.provider || "ai_generated",
      activeVersion: activeVersionNumber,
      googleFlowProjectId: latestImage?.googleFlowProjectId || animBg.googleFlowProjectId,
      googleFlowEditId: latestImage?.googleFlowEditId || animBg.googleFlowEditId,
      googleFlowEditUrl: latestImage?.googleFlowEditUrl || animBg.googleFlowEditUrl,
      googleFlowPrompt: latestImage?.googleFlowPrompt || animBg.prompt,
      googleFlowVersion: latestImage?.googleFlowVersion || activeVersionNumber,
      googleFlowParentAssetId: latestImage?.googleFlowParentAssetId || animBg.googleFlowParentAssetId,
      googleFlowImageId: latestImage?.googleFlowImageId || animBg.googleFlowImageId || null,
      googleFlowImageRef: latestImage?.googleFlowImageRef || animBg.googleFlowImageRef || null,
    },
  });
});

// Background Image Version Endpoints
contentRouter.get("/scenes/:sceneId/background-versions", async (req, res) => {
  try {
    const { sceneId } = req.params;
    const scene = await getSceneBySceneId(sceneId);
    if (!scene) {
      return res.status(404).json({ success: false, message: "Scene not found" });
    }
    const versions = await getBackgroundImageVersions(sceneId);
    return res.json({
      success: true,
      activeVersion: scene.activeBackgroundVersion ?? 1,
      totalVersions: versions.length,
      versions,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

contentRouter.get("/scenes/:sceneId/background-versions/:versionId", async (req, res) => {
  try {
    const { versionId } = req.params;
    const version = await getBackgroundImageVersion(versionId);
    if (!version) {
      return res.status(404).json({ success: false, message: "Background image version not found" });
    }
    return res.json({ success: true, version });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

contentRouter.post("/scenes/:sceneId/background-versions/:versionId/restore", async (req, res) => {
  try {
    const { sceneId, versionId } = req.params;
    const result = await restoreBackgroundImageVersion(sceneId, versionId);
    return res.json({
      success: true,
      scene: result.scene,
      restoredVersion: result.restoredVersion,
      message: `Version ${result.restoredVersion.version} restored as active background.`,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

contentRouter.post("/scenes/:sceneId/image", async (req, res) => {
  // Either the scene's sceneId or its row id is accepted; it is saved under its sceneId.
  let sceneId = req.params.sceneId;
  const {
    description,
    title,
    storyId,
    prompt: customPrompt,
    visualPrompt,
    cameraDirection: reqCameraDirection,
    cameraMovement: reqCameraMovement,
    aspectRatio: reqAspectRatio,
    visualStyle: reqVisualStyle,
    projectLook: reqProjectLook,
    fit: reqFit,
    previewOnly,
  } = req.body;

  console.log(`[Content] Starting background image generation for scene ${sceneId}`);
  console.log(`[Content] Using image provider: ${providerType}`);

  try {
    // Validate sceneId
    if (
      !sceneId ||
      typeof sceneId !== "string" ||
      sceneId.trim().length === 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid sceneId",
      });
    }

    // Find the scene; fall back to request body if not persisted yet
    const scene = await getSceneBySceneId(sceneId);
    if (!scene && !description && !title) {
      return res.status(404).json({
        success: false,
        message: `Scene not found: ${sceneId}`,
      });
    }
    // Images reference Scene.sceneId: a row id would generate the image and then fail to save it.
    if (scene?.sceneId) sceneId = scene.sceneId;

    const sceneTitle = scene ? scene.title : title || `Scene ${sceneId}`;
    const rawScenePrompt = (
      (customPrompt && typeof customPrompt === 'string' && customPrompt.trim().length > 0)
        ? customPrompt
        : (visualPrompt && typeof visualPrompt === 'string' && visualPrompt.trim().length > 0)
          ? visualPrompt
          : scene?.visualPrompt || scene?.narration || description || sceneTitle
    ).trim();

    if (!rawScenePrompt) {
      return res.status(400).json({
        success: false,
        message: "Visual scene description or prompt is required",
      });
    }

    // Resolve camera direction & aspect ratio
    const effectiveCameraDirection =
      (reqCameraDirection && typeof reqCameraDirection === 'string' && reqCameraDirection.trim().length > 0)
        ? reqCameraDirection.trim()
        : (scene?.cameraDirection || 'Eye-level wide shot');

    const effectiveAspectRatio = reqAspectRatio || '16:9';

    // Compose dedicated environment-only background prompt:
    // User visual description + Camera Perspective + Aspect Ratio + Look DNA + Open Central Foreground + Environment Negatives.
    // Notice: Characters are NEVER rendered into the static background image!
    const prompt = PromptSynthesizer.synthesizeBackgroundPrompt({
      explicitPrompt: rawScenePrompt,
      sceneTitle,
      cameraDirection: effectiveCameraDirection,
      aspectRatio: effectiveAspectRatio,
      visualStyle: reqVisualStyle,
      look: reqProjectLook,
    });

    console.log(`[Content] Composed background prompt for scene ${sceneId}:`);
    console.log(prompt);

    // Calculate dimensions based on aspect ratio
    let width = 1024;
    let height = 576; // 16:9 default
    const lowerAspect = effectiveAspectRatio.toLowerCase();
    if (lowerAspect.includes('9:16') || lowerAspect.includes('portrait') || lowerAspect.includes('vertical')) {
      width = 576;
      height = 1024;
    } else if (lowerAspect.includes('1:1') || lowerAspect.includes('square')) {
      width = 1024;
      height = 1024;
    } else if (lowerAspect.includes('4:5')) {
      width = 819;
      height = 1024;
    }

    // Generate image using configured provider
    const { imageBuffer, mimeType } =
      await imageGenerationService.generateSceneImage({
        prompt,
        width,
        height,
      });

    console.log(
      `[Content] Background image generated for scene ${sceneId}, size: ${imageBuffer.length} bytes, mimeType: ${mimeType}`,
    );

    // Save image to local storage with extension matching the actual MIME type
    const timestamp = Date.now();
    const extension = getExtensionFromMimeType(mimeType);
    const filename = `scene-${sceneId}-${timestamp}.${extension}`;
    const { url } = await storageService.saveFile(
      imageBuffer,
      filename,
      mimeType,
    );

    console.log(
      `[Content] Image saved to disk: ${filename}, mimeType: ${mimeType}, browserURL: ${url}`,
    );

    // Create image record in database
    const imageId = randomUUID();
    await createImage({
      id: imageId,
      sceneId,
      provider: providerType,
      model: "default",
      prompt,
      storageKey: filename,
      imageUrl: url,
      width,
      height,
      status: "completed",
    });

    if (previewOnly) {
      console.log(`[Content] Background generated in previewOnly mode, not modifying scene ${sceneId}`);
      return res.json({
        success: true,
        imageUrl: url,
        prompt,
        image: {
          id: imageId,
          sceneId,
          provider: providerType,
          filePath: url,
          url,
          mimeType,
          prompt,
          width,
          height,
        },
      });
    }

    // Update scene record with latest imageUrl, cameraDirection, and animationData background metadata
    const currentAnim = (scene?.animationData || {}) as any;
    const fit = reqFit === 'contain' ? 'contain' : (currentAnim.background?.fit || 'cover');
    const updatedAnimData = {
      ...currentAnim,
      background: {
        imageUrl: url,
        fit,
        source: 'ai_generated',
        prompt,
        cameraDirection: effectiveCameraDirection,
        aspectRatio: effectiveAspectRatio,
        dimensions: { width, height },
        removed: false,
      },
      ...(reqCameraMovement ? { cameraMovement: reqCameraMovement } : {}),
    };

    const updatedScene = await updateScene(sceneId, {
      imageUrl: url,
      visualPrompt: rawScenePrompt, // preserve user's clean prompt in scene record
      cameraDirection: effectiveCameraDirection,
      generationStatus: "completed",
      animationData: updatedAnimData,
    });

    // Record scene version
    await createSceneVersion({
      id: randomUUID(),
      sceneId,
      prompt,
      imageUrl: url,
      cameraDirection: effectiveCameraDirection,
      narration: scene?.narration,
      durationMs: scene && scene.endMs > scene.startMs ? scene.endMs - scene.startMs : undefined,
    });

    console.log(
      `[Content] Background image saved to database with ID: ${imageId}`,
    );

    return res.json({
      success: true,
      imageUrl: url,
      prompt,
      scene: updatedScene,
      image: {
        id: imageId,
        sceneId,
        provider: providerType,
        filePath: url,
        url,
        mimeType,
        width,
        height,
        prompt,
        source: 'ai_generated',
      },
    });
  } catch (error) {
    console.error(`[Content] Image generation failed for scene ${sceneId}`);
    console.error(error);

    return res.status(500).json({
      success: false,
      message: "Failed to generate image",
      // The provider's reason (rate limit, HTTP status, timeout) so the editor can show it.
      reason: error instanceof Error ? error.message.replace(/ for prompt "[\s\S]*"$/, "").slice(0, 300) : undefined,
    });
  }
});

// =========================================================================
// Scene Background Management Routes (Phase 1)
// =========================================================================

/**
 * Validates image buffer using magic bytes and length.
 */
function validateImageBuffer(buffer: Buffer): { valid: boolean; mimeType?: string; ext?: string; error?: string } {
  if (!buffer || buffer.length < 8) {
    return { valid: false, error: 'File is empty or too small to be a valid image' };
  }
  const MAX_SIZE = 15 * 1024 * 1024; // 15MB limit
  if (buffer.length > MAX_SIZE) {
    return { valid: false, error: `Image file exceeds maximum allowed size of 15MB (${(buffer.length / (1024 * 1024)).toFixed(1)}MB)` };
  }

  // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
  const isPng =
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;

  // JPEG magic bytes: FF D8 FF
  const isJpeg =
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff;

  // WebP magic bytes: RIFF at 0..3 and WEBP at 8..11
  const isWebp =
    buffer.length >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50;

  if (isPng) {
    return { valid: true, mimeType: 'image/png', ext: 'png' };
  }
  if (isJpeg) {
    return { valid: true, mimeType: 'image/jpeg', ext: 'jpg' };
  }
  if (isWebp) {
    return { valid: true, mimeType: 'image/webp', ext: 'webp' };
  }

  return { valid: false, error: 'Only valid PNG and JPEG, or WebP image formats are supported' };
}

// 1. Upload a scene background image
contentRouter.post("/scenes/:sceneId/background/upload", async (req, res) => {
  try {
    const { sceneId } = req.params;
    const { data, fileData, image, filename: clientFilename, fit: rawFit, source: reqSource, prompt: reqPrompt } = req.body;

    const base64Input = data || fileData || image;
    if (!base64Input || typeof base64Input !== 'string') {
      return res.status(400).json({ message: "Image data (base64 string or data URI) is required" });
    }

    const scene = await getSceneBySceneId(sceneId);
    if (!scene) {
      return res.status(404).json({ message: `Scene not found: ${sceneId}` });
    }

    // Strip data URI prefix if present
    const cleanBase64 = base64Input.replace(/^data:image\/[a-zA-Z0-9.+_-]+;base64,/, '');
    const buffer = Buffer.from(cleanBase64, 'base64');

    const validation = validateImageBuffer(buffer);
    if (!validation.valid || !validation.mimeType || !validation.ext) {
      return res.status(400).json({ message: validation.error || "Invalid image file" });
    }

    const fit: 'cover' | 'contain' = rawFit === 'contain' ? 'contain' : 'cover';
    const timestamp = Date.now();
    const storageFilename = `bg-${scene.storyId}-${scene.sceneId}-${timestamp}-${randomUUID().slice(0, 6)}.${validation.ext}`;

    const { url } = await storageService.saveFile(buffer, storageFilename, validation.mimeType);

    // Synchronize scene.imageUrl and scene.animationData.background with source metadata
    const currentAnim = (scene.animationData || {}) as any;
    const effectiveSource = (reqSource === 'google_flow_manual') ? 'google_flow_manual' : (reqSource || 'imported');
    const effectivePrompt = reqPrompt || currentAnim.background?.prompt || scene.visualPrompt || (clientFilename ? `User upload: ${clientFilename}` : 'Uploaded scene background');

    const updatedAnimData = {
      ...currentAnim,
      background: {
        ...currentAnim.background,
        imageUrl: url,
        fit,
        source: effectiveSource,
        prompt: effectivePrompt,
        filename: clientFilename || storageFilename,
        sizeBytes: buffer.length,
        removed: false,
      },
    };

    const updatedScene = await updateScene(scene.sceneId, {
      imageUrl: url,
      animationData: updatedAnimData,
    });

    // Create record in Image table so it is tracked in story images
    const imageId = randomUUID();
    await createImage({
      id: imageId,
      sceneId: scene.sceneId,
      provider: effectiveSource === 'google_flow_manual' ? 'google_flow_manual' : 'upload',
      model: effectiveSource === 'google_flow_manual' ? 'google_flow' : 'user',
      prompt: effectivePrompt,
      storageKey: storageFilename,
      imageUrl: url,
      width: 1280,
      height: 720,
      status: 'completed',
    });

    // Create scene version for history tracking
    await createSceneVersion({
      id: randomUUID(),
      sceneId: scene.sceneId,
      prompt: effectiveSource === 'google_flow_manual'
        ? `Google Flow manual background imported: ${effectivePrompt.slice(0, 80)}`
        : `Background uploaded: ${clientFilename || storageFilename} (fit: ${fit})`,
      imageUrl: url,
      cameraDirection: scene.cameraDirection,
      narration: scene.narration,
    });

    return res.json({
      success: true,
      sceneId: scene.sceneId,
      background: {
        imageUrl: url,
        fit,
        source: effectiveSource,
        prompt: effectivePrompt,
        filename: clientFilename || storageFilename,
        sizeBytes: buffer.length,
      },
      scene: updatedScene,
    });
  } catch (error: any) {
    console.error("[Content] Failed to upload scene background:", error);
    return res.status(500).json({ message: error.message || "Failed to upload scene background" });
  }
});

// 2. Assign existing image or update background fit mode
contentRouter.put("/scenes/:sceneId/background", async (req, res) => {
  try {
    const { sceneId } = req.params;
    const {
      imageUrl,
      fit: rawFit,
      source,
      prompt,
      cameraDirection,
      aspectRatio,
      dimensions,
    } = req.body;

    const scene = await getSceneBySceneId(sceneId);
    if (!scene) {
      return res.status(404).json({ message: `Scene not found: ${sceneId}` });
    }

    const currentAnim = (scene.animationData || {}) as any;
    const currentBgUrl = currentAnim.background?.imageUrl || scene.imageUrl;

    const targetUrl = imageUrl || currentBgUrl;
    if (!targetUrl) {
      return res.status(400).json({ message: "imageUrl is required when no existing background is present" });
    }

    // Validate URL format (must be relative /storage/ or absolute http/https)
    if (typeof targetUrl !== 'string' || (!targetUrl.startsWith('/storage/') && !targetUrl.startsWith('http://') && !targetUrl.startsWith('https://'))) {
      return res.status(400).json({ message: "Invalid image URL format" });
    }

    // If local storage URL, ensure file exists on disk
    if (targetUrl.startsWith('/storage/')) {
      const localPath = path.join(process.cwd(), targetUrl.replace(/^\//, ''));
      if (!fs.existsSync(localPath)) {
        return res.status(400).json({ message: "Specified background image does not exist on server storage" });
      }
    }

    const fit: 'cover' | 'contain' = rawFit === 'contain' ? 'contain' : (rawFit === 'cover' ? 'cover' : (currentAnim.background?.fit || 'cover'));

    const updatedAnimData = {
      ...currentAnim,
      background: {
        imageUrl: targetUrl,
        fit,
        source: source || currentAnim.background?.source || (imageUrl ? 'imported' : 'ai_generated'),
        removed: false,
        ...(prompt ? { prompt } : (currentAnim.background?.prompt ? { prompt: currentAnim.background.prompt } : {})),
        ...(cameraDirection ? { cameraDirection } : (currentAnim.background?.cameraDirection ? { cameraDirection: currentAnim.background.cameraDirection } : {})),
        ...(aspectRatio ? { aspectRatio } : (currentAnim.background?.aspectRatio ? { aspectRatio: currentAnim.background.aspectRatio } : {})),
        ...(dimensions ? { dimensions } : (currentAnim.background?.dimensions ? { dimensions: currentAnim.background.dimensions } : {})),
      },
    };

    const updatedScene = await updateScene(scene.sceneId, {
      imageUrl: targetUrl,
      animationData: updatedAnimData,
      ...(cameraDirection ? { cameraDirection } : {}),
    });

    if (imageUrl && imageUrl !== currentBgUrl) {
      await createSceneVersion({
        id: randomUUID(),
        sceneId: scene.sceneId,
        prompt: prompt || scene.visualPrompt || scene.narration,
        imageUrl: targetUrl,
        cameraDirection: cameraDirection || scene.cameraDirection,
        narration: scene.narration,
        durationMs: scene.endMs > scene.startMs ? scene.endMs - scene.startMs : undefined,
      });
    }

    return res.json({
      success: true,
      sceneId: scene.sceneId,
      background: {
        imageUrl: targetUrl,
        fit,
      },
      scene: updatedScene,
    });
  } catch (error: any) {
    console.error("[Content] Failed to update scene background:", error);
    return res.status(500).json({ message: error.message || "Failed to update scene background" });
  }
});

// 3. Remove scene background and restore default stage
contentRouter.delete("/scenes/:sceneId/background", async (req, res) => {
  try {
    const { sceneId } = req.params;

    const scene = await getSceneBySceneId(sceneId);
    if (!scene) {
      return res.status(404).json({ message: `Scene not found: ${sceneId}` });
    }

    const currentAnim = (scene.animationData || {}) as any;
    const updatedAnimData = {
      ...currentAnim,
      background: {
        imageUrl: '',
        fit: 'cover',
        removed: true,
      },
    };

    const updatedScene = await updateScene(scene.sceneId, {
      imageUrl: null,
      animationData: updatedAnimData,
    });

    // Create scene version for historical auditing
    await createSceneVersion({
      id: randomUUID(),
      sceneId: scene.sceneId,
      prompt: 'Background removed (restored to default stage)',
      imageUrl: null,
      cameraDirection: scene.cameraDirection,
      narration: scene.narration,
    });

    return res.json({
      success: true,
      sceneId: scene.sceneId,
      message: "Background removed. Default stage restored.",
      background: {
        imageUrl: '',
        fit: 'cover',
        removed: true,
      },
      scene: updatedScene,
    });
  } catch (error: any) {
    console.error("[Content] Failed to remove scene background:", error);
    return res.status(500).json({ message: error.message || "Failed to remove scene background" });
  }
});

// 4. List all available backgrounds across scenes in a story
contentRouter.get("/story/:storyId/backgrounds", async (req, res) => {
  try {
    const { storyId } = req.params;
    const scenes = await getScenesByStoryId(storyId, false);

    const backgroundsMap = new Map<string, { imageUrl: string; sceneId: string; sceneTitle: string; sceneNumber?: number; prompt?: string; createdAt?: Date }>();

    for (const sc of scenes) {
      // Check animationData background
      const animBg = (sc.animationData as any)?.background?.imageUrl;
      if (animBg && !backgroundsMap.has(animBg)) {
        backgroundsMap.set(animBg, {
          imageUrl: animBg,
          sceneId: sc.sceneId,
          sceneTitle: sc.title || `Scene ${sc.number}`,
          sceneNumber: sc.number,
          prompt: sc.visualPrompt || sc.narration || undefined,
        });
      }

      // Check scene.imageUrl
      if (sc.imageUrl && !backgroundsMap.has(sc.imageUrl)) {
        backgroundsMap.set(sc.imageUrl, {
          imageUrl: sc.imageUrl,
          sceneId: sc.sceneId,
          sceneTitle: sc.title || `Scene ${sc.number}`,
          sceneNumber: sc.number,
          prompt: sc.visualPrompt || sc.narration || undefined,
        });
      }

      // Check scene versions
      if (Array.isArray(sc.versions)) {
        for (const ver of sc.versions) {
          if (ver.imageUrl && !backgroundsMap.has(ver.imageUrl)) {
            backgroundsMap.set(ver.imageUrl, {
              imageUrl: ver.imageUrl,
              sceneId: sc.sceneId,
              sceneTitle: sc.title || `Scene ${sc.number}`,
              sceneNumber: sc.number,
              prompt: ver.prompt || undefined,
              createdAt: ver.createdAt,
            });
          }
        }
      }

      // Check Image table records (historical image assets preserved even after removal)
      const sceneImages = await getImagesBySceneId(sc.sceneId);
      for (const img of sceneImages) {
        if (img.imageUrl && !backgroundsMap.has(img.imageUrl)) {
          backgroundsMap.set(img.imageUrl, {
            imageUrl: img.imageUrl,
            sceneId: sc.sceneId,
            sceneTitle: sc.title || `Scene ${sc.number}`,
            sceneNumber: sc.number,
            prompt: img.prompt || undefined,
            createdAt: img.createdAt,
          });
        }
      }
    }

    return res.json({
      success: true,
      backgrounds: Array.from(backgroundsMap.values()),
    });
  } catch (error: any) {
    console.error("[Content] Failed to list story backgrounds:", error);
    return res.status(500).json({ message: error.message || "Failed to list story backgrounds" });
  }
});

// =========================================================================
// V2 Visual Bible & Scene Background Prompt Endpoints (Google Flow Manual)
// =========================================================================

// 5. Get or initialize Story Visual Bible
contentRouter.get("/stories/:storyId/visual-bible", async (req, res) => {
  try {
    const { storyId } = req.params;
    const visualBible = await VisualBibleService.getOrInitializeVisualBible(storyId);
    return res.json({ success: true, visualBible });
  } catch (error: any) {
    console.error("[Content] Failed to fetch visual bible:", error);
    return res.status(500).json({ message: error.message || "Failed to fetch visual bible" });
  }
});

// 6. Update Story Visual Bible
contentRouter.put("/stories/:storyId/visual-bible", async (req, res) => {
  try {
    const { storyId } = req.params;
    const updated = await VisualBibleService.updateVisualBible(storyId, req.body);
    return res.json({ success: true, visualBible: updated });
  } catch (error: any) {
    console.error("[Content] Failed to update visual bible:", error);
    return res.status(500).json({ message: error.message || "Failed to update visual bible" });
  }
});

// 6a. Get Story Visual Settings (Inheritance Base)
contentRouter.get(["/story/:storyId/visual-settings", "/stories/:storyId/visual-settings"], async (req, res) => {
  try {
    const storyId = String(req.params.storyId);
    const visualBible = await VisualBibleService.getOrInitializeVisualBible(storyId);
    const presets = VisualStylesService.getAllPresets();
    return res.json({
      success: true,
      settings: visualBible.projectVisualSettings,
      presets,
    });
  } catch (error: any) {
    console.error("[Content] Failed to fetch visual settings:", error);
    return res.status(500).json({ message: error.message || "Failed to fetch visual settings" });
  }
});

// 6b. Update Story Visual Settings
contentRouter.all(["/story/:storyId/visual-settings", "/stories/:storyId/visual-settings"], async (req, res, next) => {
  if (req.method !== 'PUT' && req.method !== 'PATCH') return next();
  try {
    const storyId = String(req.params.storyId);
    const updates = req.body;
    const currentBible = await VisualBibleService.getOrInitializeVisualBible(storyId);
    const mergedSettings = {
      ...(currentBible.projectVisualSettings || {
        visualStyle: 'storybook_illustration',
        styleIntensity: 'balanced',
        colorPalette: 'vibrant',
        defaultLighting: 'soft_daylight',
        backgroundComplexity: 'balanced',
        aspectRatio: '16:9',
      }),
      ...updates,
    };

    const updatedBible = await VisualBibleService.updateVisualBible(storyId, {
      projectVisualSettings: mergedSettings,
      artDirection: VisualBibleService.resolveArtDirection(mergedSettings.visualStyle),
    });

    // Also sync story.visualStyle column
    try {
      await updateStoryMetadata(storyId, { visualStyle: mergedSettings.visualStyle });
    } catch {
      // ignore
    }

    return res.json({
      success: true,
      settings: updatedBible.projectVisualSettings,
      visualBible: updatedBible,
    });
  } catch (error: any) {
    console.error("[Content] Failed to update visual settings:", error);
    return res.status(500).json({ message: error.message || "Failed to update visual settings" });
  }
});

// 6c. Get Renderer Capability Report (Supported / Partially Supported / Planned)
contentRouter.get("/production-config/capabilities", (_req, res) => {
  return res.json({
    success: true,
    capabilities: getRendererCapabilityReport(),
    visualStyleProfiles: Object.values(VISUAL_STYLE_PROFILES),
  });
});

// 6d. Get Unified Video Production Config for a Story (backward compatible defaults)
contentRouter.get(["/story/:storyId/production-config", "/stories/:storyId/production-config"], async (req, res) => {
  try {
    const storyId = String(req.params.storyId);
    const story = await getStoryByStoryId(storyId);
    if (!story) {
      return res.status(404).json({ message: `Story ${storyId} not found` });
    }
    const config = resolveVideoProductionConfig({
      visualStyle: story.visualStyle,
      visualBible: (story.visualBible || {}) as Record<string, any>,
    });
    return res.json({
      success: true,
      config,
      capabilities: getRendererCapabilityReport(),
    });
  } catch (error: any) {
    console.error("[Content] Failed to fetch production config:", error);
    return res.status(500).json({ message: error.message || "Failed to fetch production config" });
  }
});

// 6e. Update Unified Video Production Config (syncs Story.visualStyle & projectVisualSettings)
contentRouter.all(["/story/:storyId/production-config", "/stories/:storyId/production-config"], async (req, res, next) => {
  if (req.method !== "PUT" && req.method !== "PATCH") return next();
  try {
    const storyId = String(req.params.storyId);
    const story = await getStoryByStoryId(storyId);
    if (!story) {
      return res.status(404).json({ message: `Story ${storyId} not found` });
    }
    const currentBible = await VisualBibleService.getOrInitializeVisualBible(storyId);
    const currentConfig = resolveVideoProductionConfig({
      visualStyle: story.visualStyle,
      visualBible: currentBible as any,
    });
    const nextConfig = mergeVideoProductionConfig(currentConfig, req.body || {});
    const aspectRatio = outputFormatToAspectRatio(nextConfig.activeOutputFormat);
    const mappedPresetKey =
      VISUAL_STYLE_PROFILES[nextConfig.visualStyle]?.mappedPresetKey || "storybook_illustrated";

    const nextProjectSettings = {
      ...(currentBible.projectVisualSettings || {
        styleIntensity: "balanced" as const,
        colorPalette: "vibrant" as const,
        defaultLighting: "soft_daylight" as const,
        backgroundComplexity: "balanced" as const,
      }),
      visualStyle: mappedPresetKey,
      aspectRatio,
    };

    const updatedBible = await VisualBibleService.updateVisualBible(storyId, {
      productionConfig: nextConfig,
      projectVisualSettings: nextProjectSettings as any,
      compositionRules: {
        ...(currentBible.compositionRules || {}),
        defaultAspectRatio: aspectRatio,
      },
      artDirection: VisualBibleService.resolveArtDirection(mappedPresetKey),
    });

    try {
      await updateStoryMetadata(storyId, { visualStyle: mappedPresetKey });
    } catch {
      // ignore if metadata update fails
    }

    return res.json({
      success: true,
      config: nextConfig,
      visualBible: updatedBible,
    });
  } catch (error: any) {
    console.error("[Content] Failed to update production config:", error);
    return res.status(500).json({ message: error.message || "Failed to update production config" });
  }
});

// 6f. Google Flow image-to-video for one scene: the scene still is the start frame.
// The clip is saved by /video/flow-import (called by the worker); until then the
// scene keeps its still + camera move, so export never blocks on Flow.
contentRouter.post("/scenes/:sceneId/video/flow", async (req, res) => {
  try {
    const sceneId = String(req.params.sceneId);
    const scene = await getSceneBySceneId(sceneId);
    if (!scene) return res.status(404).json({ message: `Scene not found: ${sceneId}` });
    const context = await StoryContextService.resolveStoryContext(scene.storyId);
    const renderSettings = (context.story as any).productionConfig?.renderSettings || {};
    // With two Flow images, pairSlot picks which one is the start frame.
    const pairSlot = readFlowPair((scene as any).animationData) ? normalizePairSlot(req.body?.pairSlot) : undefined;

    let jobBody;
    try {
      jobBody = buildFlowSceneVideoRequest({
        scene: { ...(scene as any), imageUrl: pairSlotImageUrl(scene as any, pairSlot) },
        story: context.story as any,
        storyCharacters: context.characters as any,
        templateId: renderSettings.templateId,
        whatMoves: typeof req.body?.whatMoves === "string" ? req.body.whatMoves.slice(0, 300) : undefined,
        aspectRatio: req.body?.aspectRatio || ((renderSettings.templateId === "devotional" || renderSettings.templateId === "epic-photoreal") ? "9:16" : undefined),
      });
    } catch (buildErr: any) {
      return res.status(400).json({ message: buildErr.message, code: buildErr.code });
    }
    if (!jobBody.projectUrl) {
      return res.status(400).json({ message: "Link a Google Flow project to this story first.", code: "FLOW_PROJECT_REQUIRED" });
    }

    const { token, metadata } = await GoogleFlowCredentialService.getOrCreateWorkerCredential();
    const workerUrl = (metadata?.workerUrl || process.env.FLOW_WORKER_URL || "http://127.0.0.1:4177").replace(/\/+$/, "");
    GoogleFlowCredentialService.syncLocalWorkerTokenFile(token);
    const submitRes = await fetch(`${workerUrl}/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ ...jobBody, ...(pairSlot ? { pairSlot } : {}) }),
    });
    const submitData = (await submitRes.json().catch(() => ({}))) as any;
    if (!submitRes.ok) {
      return res.status(submitRes.status === 409 ? 409 : 502).json({
        message: submitData.message || `Flow worker returned HTTP ${submitRes.status}`,
      });
    }
    return res.status(202).json({
      success: true,
      sceneId,
      workerJobId: submitData.job?.id,
      prompt: jobBody.prompt,
      flowCharacterNames: jobBody.flowCharacterNames || [],
    });
  } catch (error: any) {
    console.error("[Content] Flow scene video failed:", error);
    return res.status(500).json({ message: error.message || "Flow scene video failed" });
  }
});

contentRouter.post("/scenes/:sceneId/video/flow-import", async (req, res) => {
  try {
    const sceneId = String(req.params.sceneId);
    const scene = await getSceneBySceneId(sceneId);
    if (!scene) return res.status(404).json({ message: `Scene not found: ${sceneId}` });
    const saved = await saveFlowSceneVideoFile({ sceneId, mediaData: String(req.body?.mediaData || "") });
    const anim = (scene as any).animationData;
    const pairSlot = readFlowPair(anim) ? normalizePairSlot(req.body?.pairSlot) : undefined;
    if (pairSlot) {
      // The clip belongs to image 1 or 2; it is the scene clip only when that image is the single choice.
      await updateScene(sceneId, {
        animationData: attachPairVideo(anim, pairSlot, saved.url),
        ...(slotIsSelectedSingle(anim, pairSlot) ? { videoUrl: saved.url } : {}),
        generationStatus: "completed",
      } as any);
    } else {
      await updateScene(sceneId, { videoUrl: saved.url, generationStatus: "completed" } as any);
    }
    await createSceneVersion({
      id: randomUUID(),
      sceneId,
      videoUrl: saved.url,
      imageUrl: pairSlotImageUrl(scene as any, pairSlot),
      prompt: typeof req.body?.prompt === "string" ? req.body.prompt : scene.visualPrompt,
      narration: scene.narration,
      cameraDirection: scene.cameraDirection,
    } as any);
    return res.json({ success: true, sceneId, videoUrl: saved.url, bytes: saved.bytes });
  } catch (error: any) {
    console.error("[Content] Flow scene video import failed:", error);
    return res.status(error.status || 500).json({ message: error.message || "Flow scene video import failed" });
  }
});

// ─── Import externally generated video clips ────────────────────────────────
// Upload one clip per request (raw file body, like /api/overlays/import), then
// assign the uploaded clips to scenes in order. The editor uploads each
// selected file in turn so progress is visible and one bad file cannot lose
// the whole batch.
contentRouter.post(
  "/story/:storyId/clips/upload",
  express.raw({ type: "application/octet-stream", limit: MAX_CLIP_BYTES }),
  async (req, res) => {
    try {
      const storyId = String(req.params.storyId);
      const story = await getStoryByStoryId(storyId);
      if (!story) return res.status(404).json({ message: "Story not found" });

      const buffer = req.body as Buffer;
      if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        return res.status(400).json({ message: "Send the clip file as application/octet-stream" });
      }
      if (buffer.length > MAX_CLIP_BYTES) {
        return res.status(413).json({ message: "Clip exceeds the 200 MB limit" });
      }
      const detected = detectClipFormat(buffer);
      if (!detected) {
        return res.status(400).json({ message: "Unsupported clip format. Use MP4, MOV or WebM." });
      }

      const safeStory = storyId.replace(/[^a-zA-Z0-9_-]/g, "_");
      const filename = `imported-clip-${safeStory}-${Date.now()}-${randomUUID().slice(0, 8)}.${detected.ext}`;
      const dir = path.resolve(process.cwd(), process.env.STORAGE_DIR || "./storage", "videos");
      await fs.promises.mkdir(dir, { recursive: true });
      await fs.promises.writeFile(path.join(dir, filename), buffer);

      return res.status(201).json({
        success: true,
        clip: {
          url: `/storage/videos/${filename}`,
          filename: typeof req.query.filename === "string" ? req.query.filename : filename,
          format: detected.format,
          bytes: buffer.length,
        },
      });
    } catch (error: any) {
      console.error("[Content] Clip upload failed:", error);
      return res.status(error.status || 500).json({ message: error.message || "Clip upload failed" });
    }
  },
);

// Assign uploaded clips to scenes in order (clip 1 -> scene 1, ...), creating
// extra scenes when there are more clips than scenes. Existing scenes keep
// their title/text; a scene receiving a clip takes the clip's duration so
// export does not truncate it, and the timeline is reflowed contiguously.
contentRouter.post("/story/:storyId/clips/assign", async (req, res) => {
  try {
    const storyId = String(req.params.storyId);
    const story = await getStoryByStoryId(storyId);
    if (!story) return res.status(404).json({ message: "Story not found" });

    const clips = req.body?.clips;
    const validationError = validateClipAssignInput(clips);
    if (validationError) return res.status(400).json({ message: validationError });

    const scenes = await getScenesByStoryId(storyId, false);
    const plan = planClipAssignment(scenes as any, clips);
    const timelineByKey = new Map(plan.timeline.map((t) => [t.key, t]));
    const sceneById = new Map(scenes.map((s: any) => [s.sceneId, s]));
    const lastScene: any = scenes[scenes.length - 1];
    let nextNumber = (lastScene?.number ?? 0) + 1;
    let nextOrder = (lastScene?.order ?? scenes.length - 1) + 1;

    const results: Array<{ sceneId: string; videoUrl: string; created: boolean }> = [];
    const touched = new Set<string>();

    for (const assignment of plan.assignments) {
      const importedClip = {
        source: "import",
        filename: assignment.clip.filename || null,
        durationMs: assignment.durationMs,
        importedAt: new Date().toISOString(),
      };
      if (assignment.sceneId) {
        const scene: any = sceneById.get(assignment.sceneId);
        const slot = timelineByKey.get(assignment.sceneId)!;
        await updateScene(assignment.sceneId, {
          videoUrl: assignment.clip.url,
          generationStatus: "completed",
          startMs: slot.startMs,
          endMs: slot.endMs,
          estimatedDurationMs: slot.durationMs,
          animationData: { ...(scene?.animationData || {}), importedClip },
        } as any);
        touched.add(assignment.sceneId);
        results.push({ sceneId: assignment.sceneId, videoUrl: assignment.clip.url, created: false });
      } else {
        const slot = timelineByKey.get(`new:${assignment.clipIndex}`)!;
        const sceneId = `${storyId}-scene-${randomUUID().slice(0, 8)}`;
        await createScene({
          id: randomUUID(),
          sceneId,
          storyId,
          title: assignment.title,
          number: nextNumber++,
          order: nextOrder++,
          startMs: slot.startMs,
          endMs: slot.endMs,
          narration: "",
          visualPrompt: null,
          cameraDirection: "Imported clip",
          videoUrl: assignment.clip.url,
          estimatedDurationMs: slot.durationMs,
          generationStatus: "completed",
          animationData: { importedClip },
        } as any);
        touched.add(sceneId);
        results.push({ sceneId, videoUrl: assignment.clip.url, created: true });
      }
    }

    // Scenes after the imported clips keep their content/duration but shift
    // to stay contiguous when an earlier scene changed length.
    for (const scene of scenes as any[]) {
      if (touched.has(scene.sceneId)) continue;
      const slot = timelineByKey.get(scene.sceneId);
      if (slot && (slot.startMs !== scene.startMs || slot.endMs !== scene.endMs)) {
        await updateScene(scene.sceneId, { startMs: slot.startMs, endMs: slot.endMs } as any);
      }
    }

    return res.json({
      success: true,
      assigned: results.length,
      createdScenes: plan.createdCount,
      scenes: results,
    });
  } catch (error: any) {
    console.error("[Content] Clip assignment failed:", error);
    return res.status(error.status || 500).json({ message: error.message || "Clip assignment failed" });
  }
});

// Choose which of the scene's two Google Flow images to use: image 1, image 2 or both (back-to-back).
contentRouter.patch("/scenes/:sceneId/flow-pair", async (req, res) => {
  try {
    const sceneId = String(req.params.sceneId);
    const use = req.body?.use;
    if (!isFlowPairUse(use)) {
      return res.status(400).json({ message: "use must be 'first', 'second' or 'both'" });
    }
    const scene = await getSceneBySceneId(sceneId);
    if (!scene) return res.status(404).json({ message: `Scene not found: ${sceneId}` });
    const next = selectFlowPairUse(scene as any, use);
    const updated = await updateScene(sceneId, {
      animationData: next.animationData,
      imageUrl: next.imageUrl,
      videoUrl: next.videoUrl,
    } as any);
    return res.json({ success: true, sceneId, use, imageUrl: next.imageUrl, videoUrl: next.videoUrl, scene: updated });
  } catch (error: any) {
    return res.status(error.status || 500).json({ message: error.message || "Could not change the Flow images", code: error.code });
  }
});

// 7. Generate V2 Scene Background Prompt (Workflow A - Prompt Only, No Image Credits Consumed)
contentRouter.post("/scenes/:sceneId/background-prompt/generate", async (req, res) => {
  try {
    const { sceneId } = req.params;
    const {
      aspectRatio,
      cameraDirection,
      visualStyle,
      styleIntensity,
      colorPalette,
      customColorPalette,
      mood,
      customMood,
      lighting,
      customLighting,
      backgroundComplexity,
      characterSafeArea,
      customStagingArea,
      customInstructions,
      overrides,
    } = req.body;

    const scene = await getSceneBySceneId(sceneId);
    if (!scene) {
      return res.status(404).json({ message: `Scene not found: ${sceneId}` });
    }

    const visualBible = await VisualBibleService.getOrInitializeVisualBible(scene.storyId);

    const visualOverrides = {
      ...(visualStyle ? { visualStyle } : {}),
      ...(styleIntensity ? { styleIntensity } : {}),
      ...(colorPalette ? { colorPalette } : {}),
      ...(customColorPalette ? { customColorPalette } : {}),
      ...(mood ? { mood } : {}),
      ...(customMood ? { customMood } : {}),
      ...(lighting ? { lighting } : {}),
      ...(customLighting ? { customLighting } : {}),
      ...(backgroundComplexity ? { backgroundComplexity } : {}),
      ...(characterSafeArea ? { characterSafeArea } : {}),
      ...(customStagingArea ? { customStagingArea } : {}),
      ...(customInstructions ? { customInstructions } : {}),
      ...(aspectRatio ? { aspectRatio } : {}),
    };

    const spec = await ScenePromptV2Service.analyzeScene({
      storyId: scene.storyId,
      sceneId: scene.sceneId,
      visualBible,
      overrides: {
        ...(overrides || {}),
        ...(aspectRatio ? { aspectRatio } : {}),
        ...(cameraDirection ? { cameraPerspective: cameraDirection } : {}),
      },
      visualOverrides,
    });

    const prompt = ScenePromptV2Service.composePrompt(spec, visualBible, {
      aspectRatio,
      cameraDirection,
      visualStyle,
      styleIntensity,
      colorPalette,
      customColorPalette,
      mood,
      customMood,
      lighting,
      customLighting,
      backgroundComplexity,
      characterSafeArea,
      customStagingArea,
      customInstructions,
    });

    const validation = ScenePromptV2Service.validatePrompt(prompt, { allowPeople: spec.allowPeople });

    const { promptEntry, totalVersions } = await ScenePromptV2Service.savePromptVersion({
      sceneId: scene.sceneId,
      prompt: validation.cleanPrompt,
      cameraPerspective: spec.cameraPerspective,
      aspectRatio: spec.aspectRatio,
      locationId: spec.locationId,
      isManualEdit: false,
      source: 'google_flow_manual',
      specification: spec,
    });

    const history = await ScenePromptV2Service.getPromptHistory(scene.sceneId);

    return res.json({
      success: true,
      prompt: validation.cleanPrompt,
      specification: spec,
      resolvedSettings: spec.resolvedVisualSettings,
      validation,
      locationId: spec.locationId,
      visualBibleVersion: visualBible.version,
      promptEntry,
      totalVersions,
      history,
    });
  } catch (error: any) {
    console.error("[Content] Failed to generate V2 background prompt:", error);
    return res.status(500).json({ message: error.message || "Failed to generate background prompt" });
  }
});

// 8. Get prompt history for a scene
contentRouter.get("/scenes/:sceneId/background-prompt/history", async (req, res) => {
  try {
    const { sceneId } = req.params;
    const history = await ScenePromptV2Service.getPromptHistory(sceneId);
    return res.json({ success: true, history });
  } catch (error: any) {
    console.error("[Content] Failed to get prompt history:", error);
    return res.status(500).json({ message: error.message || "Failed to get prompt history" });
  }
});

// 9. Save edited prompt version
contentRouter.post("/scenes/:sceneId/background-prompt/save", async (req, res) => {
  try {
    const { sceneId } = req.params;
    const { prompt, cameraPerspective, aspectRatio, locationId } = req.body;

    if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0) {
      return res.status(400).json({ message: "Prompt text is required" });
    }

    const sceneRecord = await getSceneBySceneId(sceneId);
    let allowPeople = false;
    if (sceneRecord?.storyId) {
      try {
        const storyRecord = await getStoryByStoryId(sceneRecord.storyId);
        const prodConfig = resolveVideoProductionConfig({
          visualStyle: storyRecord?.visualStyle,
          visualBible: (storyRecord?.visualBible as Record<string, any>) || null,
        });
        const charCount = await prisma.storyCharacter.count({ where: { storyId: sceneRecord.storyId } });
        allowPeople = allowsPeopleInScene(
          prodConfig.renderSettings?.templateId,
          charCount,
          sceneRecord.animationData,
          prodConfig.renderSettings?.backgroundMode,
        );
      } catch {
        allowPeople = false;
      }
    }

    const validation = ScenePromptV2Service.validatePrompt(prompt, { allowPeople });

    const { promptEntry, totalVersions } = await ScenePromptV2Service.savePromptVersion({
      sceneId,
      prompt: validation.cleanPrompt,
      cameraPerspective,
      aspectRatio,
      locationId,
      isManualEdit: true,
      source: 'user_edit',
    });

    const history = await ScenePromptV2Service.getPromptHistory(sceneId);

    return res.json({
      success: true,
      prompt: validation.cleanPrompt,
      validation,
      promptEntry,
      totalVersions,
      history,
    });
  } catch (error: any) {
    console.error("[Content] Failed to save prompt version:", error);
    return res.status(500).json({ message: error.message || "Failed to save prompt version" });
  }
});

// 10. Restore a previous prompt version
contentRouter.post("/scenes/:sceneId/background-prompt/restore", async (req, res) => {
  try {
    const { sceneId } = req.params;
    const { versionId } = req.body;

    if (!versionId) {
      return res.status(400).json({ message: "versionId is required" });
    }

    const restored = await ScenePromptV2Service.restorePromptVersion(sceneId, String(versionId));
    const history = await ScenePromptV2Service.getPromptHistory(sceneId);

    return res.json({
      success: true,
      prompt: restored.prompt,
      restoredEntry: restored,
      history,
    });
  } catch (error: any) {
    console.error("[Content] Failed to restore prompt version:", error);
    return res.status(500).json({ message: error.message || "Failed to restore prompt version" });
  }
});

// ----------------------------------------------------
// Google Flow Project Association Endpoints
// ----------------------------------------------------

// 8. GET Google Flow project for story
contentRouter.get(["/story/:storyId/flow-project", "/stories/:storyId/flow-project"], async (req, res) => {
  try {
    const rawStoryId = req.params.storyId;
    const storyId = Array.isArray(rawStoryId) ? rawStoryId[0] : rawStoryId;
    const story = await getStoryByStoryId(storyId);
    if (!story) {
      return res.json({
        success: true,
        storyId,
        flowProjectId: null,
        projectUrl: null,
        isConnected: false,
      });
    }

    const flowProjectId = (story as any).flowProjectId || null;
    const projectUrl = flowProjectId ? `https://flow.google.com/project/${flowProjectId}` : null;

    return res.json({
      success: true,
      storyId,
      flowProjectId,
      projectUrl,
      isConnected: Boolean(flowProjectId),
    });
  } catch (error: any) {
    console.error("[Content] Failed to fetch Google Flow project:", error);
    return res.status(500).json({ message: error.message || "Failed to fetch Google Flow project" });
  }
});

// 9. PUT Connect or Update Google Flow project for story
contentRouter.put(["/story/:storyId/flow-project", "/stories/:storyId/flow-project"], async (req, res) => {
  try {
    const rawStoryId = req.params.storyId;
    const storyId = Array.isArray(rawStoryId) ? rawStoryId[0] : rawStoryId;
    const rawInput = req.body.projectUrl || req.body.url || req.body.flowProjectId;

    if (!rawInput) {
      return res.status(400).json({
        message: "Google Flow project URL or project ID is required in the request body.",
      });
    }

    const validation = validateAndExtractFlowProjectId(String(rawInput));
    if (!validation.valid || !validation.flowProjectId) {
      return res.status(400).json({
        message: validation.error || "Invalid Google Flow project URL or ID.",
      });
    }

    let story = await getStoryByStoryId(storyId);
    if (!story) {
      story = await createStory({
        storyId,
        title: "Untitled Story",
        flowProjectId: validation.flowProjectId,
      });
    } else {
      await updateStoryFlowProject(storyId, validation.flowProjectId);
    }

    return res.json({
      success: true,
      storyId,
      flowProjectId: validation.flowProjectId,
      projectUrl: validation.projectUrl,
      isConnected: true,
      message: "Google Flow project connected successfully.",
    });
  } catch (error: any) {
    console.error("[Content] Failed to update Google Flow project:", error);
    return res.status(500).json({ message: error.message || "Failed to update Google Flow project" });
  }
});

// 10. DELETE Disconnect Google Flow project from story
contentRouter.delete(["/story/:storyId/flow-project", "/stories/:storyId/flow-project"], async (req, res) => {
  try {
    const rawStoryId = req.params.storyId;
    const storyId = Array.isArray(rawStoryId) ? rawStoryId[0] : rawStoryId;
    const story = await getStoryByStoryId(storyId);
    if (!story) {
      return res.json({
        success: true,
        storyId,
        flowProjectId: null,
        projectUrl: null,
        isConnected: false,
        message: "Google Flow project disconnected.",
      });
    }

    await updateStoryFlowProject(storyId, null);

    return res.json({
      success: true,
      storyId,
      flowProjectId: null,
      projectUrl: null,
      isConnected: false,
      message: "Google Flow project disconnected successfully.",
    });
  } catch (error: any) {
    console.error("[Content] Failed to disconnect Google Flow project:", error);
    return res.status(500).json({ message: error.message || "Failed to disconnect Google Flow project" });
  }
});

// ─── Audio Prefs ──────────────────────────────────────────────────────────────

contentRouter.patch("/story/:storyId/audio-prefs", async (req, res) => {
  try {
    const { storyId } = req.params;
    const { language, voiceEngine, characterVoice } = req.body;
    const story = await getStoryByStoryId(storyId);
    if (!story) return res.status(404).json({ message: "Story not found" });
    if (characterVoice !== undefined && (typeof characterVoice?.characterId !== "string" || typeof characterVoice?.voiceId !== "string" || !characterVoice.voiceId.trim())) {
      return res.status(400).json({ message: "characterVoice needs a characterId and a voiceId" });
    }

    const normalizedEngine = voiceEngine !== undefined ? normalizeVoiceEngine(voiceEngine) : undefined;

    await prisma.$transaction(async (tx) => {
      // Update story-level visualBible
      const currentBible = story.visualBible && typeof story.visualBible === 'object' && !Array.isArray(story.visualBible)
        ? { ...(story.visualBible as Record<string, any>) }
        : {};
      const currentProduction = currentBible.scriptProduction && typeof currentBible.scriptProduction === 'object'
        ? { ...currentBible.scriptProduction }
        : {};
      if (language !== undefined) currentProduction.language = language;
      if (voiceEngine !== undefined) currentProduction.voiceEngine = voiceEngine;
      if (characterVoice) {
        currentProduction.characterVoices = {
          ...(currentProduction.characterVoices || {}),
          [characterVoice.characterId]: {
            voiceId: characterVoice.voiceId,
            provider: characterVoice.provider || inferVoiceProvider(characterVoice.voiceId),
          },
        };
      }
      currentBible.scriptProduction = currentProduction;
      await tx.story.update({ where: { storyId }, data: { visualBible: currentBible } });

      // When the voice engine changes, remap narrator and all character voices to the new engine.
      if (normalizedEngine) {
        const scenes = await tx.scene.findMany({ where: { storyId, deletedAt: null } });
        // Determine narrator language from first scene narrationConfig
        const firstNC = (scenes[0]?.animationData as any)?.narrationConfig || {};
        const narratorLang: 'hi' | 'en' = (firstNC.lang === 'en' || (firstNC.lang || '').startsWith('en')) ? 'en' : 'hi';
        // Read saved narrator gender and kokoroId; default female narrator
        const savedNarrGender = (currentProduction.narratorGender as 'male' | 'female' | undefined) ?? 'female';
        const narratorKokoro = (currentProduction.narratorKokoroId as string | undefined)
          || resolveCanonicalVoiceForCharacter('Narrator', narratorLang, savedNarrGender);
        // Build character specs from saved cast list
        const savedCast = (currentProduction.characterCast
          || castFromOriginalScript(story.originalScript, await getCharactersByStoryId(storyId), narratorLang)) as Record<string, { kokoroVoiceId: string; age?: string; voiceAge?: string }> | undefined;
        const characterSpecs = savedCast
          ? Object.entries(savedCast).map(([characterId, entry]) => ({
              characterId,
              kokoroVoiceId: entry.kokoroVoiceId,
              age: entry.age,
              voiceAge: entry.voiceAge as 'child' | 'teen' | 'adult' | 'elder' | undefined,
            }))
          : [];
        // Assign narrator and all characters in one call (children/teens first)
        const assigned = assignStoryVoices({
          engine: normalizedEngine,
          lang: narratorLang,
          narratorGender: savedNarrGender,
          narratorKokoroId: narratorKokoro,
          characters: characterSpecs,
        });
        // Save narrator voice and updated character voices to scriptProduction
        currentProduction.narratorVoice = { voiceId: assigned.narratorVoice, provider: assigned.narratorProvider };
        if (Object.keys(assigned.characterVoices).length > 0) {
          currentProduction.characterVoices = assigned.characterVoices;
        }
        currentBible.scriptProduction = currentProduction;
        await tx.story.update({ where: { storyId }, data: { visualBible: currentBible } });
        // Write narrator voice to every scene's narrationConfig
        for (const scene of scenes) {
          const anim = (scene.animationData as any) || {};
          const nc = anim.narrationConfig || {};
          const updatedAnim = {
            ...anim,
            narrationConfig: { ...nc, provider: assigned.narratorProvider, voice: assigned.narratorVoice, lang: narratorLang },
          };
          await tx.scene.update({
            where: { id: scene.id },
            data: { animationData: updatedAnim },
          });
        }
      }
    });

    return res.json({ success: true, language, voiceEngine });
  } catch (error: any) {
    console.error("[Content] Failed to update audio prefs:", error);
    return res.status(500).json({ message: error?.message || "Failed to update audio prefs" });
  }
});

contentRouter.get("/story/:storyId/quality-report", async (req, res) => {
  try {
    const report = await buildStoryQualityReport(req.params.storyId);
    res.json({ success: true, report });
  } catch (err: any) {
    const notFound = /not found/i.test(err.message || "");
    res.status(notFound ? 404 : 500).json({ success: false, message: err.message || "Quality check failed" });
  }
});

contentRouter.post("/story/:storyId/audio/fix", async (req, res) => {
  const { clipRefs, action } = req.body || {};
  if (!Array.isArray(clipRefs) || clipRefs.length === 0 || clipRefs.some((r: unknown) => typeof r !== "string")) {
    return res.status(400).json({ success: false, message: "clipRefs must be a non-empty array of strings" });
  }
  if (!["normalize", "trim", "regenerate"].includes(action)) {
    return res.status(400).json({ success: false, message: "action must be normalize, trim or regenerate" });
  }
  try {
    const results = await applyAudioFix(req.params.storyId, clipRefs, action, audioGenerationService);
    res.json({ success: results.every((r) => r.success), results });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || "Audio fix failed" });
  }
});

contentRouter.get("/story/:storyId/audio-prefs", async (req, res) => {
  try {
    const { storyId } = req.params;
    const story = await getStoryByStoryId(storyId);
    if (!story) return res.status(404).json({ message: "Story not found" });
    const bible = story.visualBible && typeof story.visualBible === 'object' ? story.visualBible as Record<string, any> : {};
    const prod = bible.scriptProduction && typeof bible.scriptProduction === 'object' ? bible.scriptProduction as Record<string, any> : {};
    return res.json({ language: prod.language, voiceEngine: prod.voiceEngine });
  } catch (error: any) {
    return res.status(500).json({ message: error?.message || "Failed to get audio prefs" });
  }
});

// ─── Hook Variants ────────────────────────────────────────────────────────────

contentRouter.post("/story/:storyId/hook-variants", async (req, res) => {
  try {
    const { storyId } = req.params;
    const story = await getStoryByStoryId(storyId);
    if (!story) return res.status(404).json({ message: "Story not found" });

    const variants = await generateHookVariants(
      {
        title: story.title,
        logline: story.logline,
        topic: story.topic,
        genre: story.genre,
        language: (story as any).language,
      },
      process.env,
    );

    // Persist into visualBible so the frontend can retrieve them without regenerating
    const existing = (story.visualBible as any) || {};
    await prisma.story.update({
      where: { storyId },
      data: { visualBible: { ...existing, hookVariants: variants } },
    });

    return res.json({ hookVariants: variants });
  } catch (error: any) {
    console.error("[Content] Failed to generate hook variants:", error);
    return res.status(500).json({ message: error.message || "Failed to generate hook variants" });
  }
});

contentRouter.get("/story/:storyId/hook-variants", async (req, res) => {
  try {
    const { storyId } = req.params;
    const story = await getStoryByStoryId(storyId);
    if (!story) return res.status(404).json({ message: "Story not found" });
    const variants = (story.visualBible as any)?.hookVariants || [];
    return res.json({ hookVariants: variants });
  } catch (error: any) {
    return res.status(500).json({ message: error.message || "Failed to fetch hook variants" });
  }
});

// ─── Social Metadata ──────────────────────────────────────────────────────────

contentRouter.post("/story/:storyId/social-metadata", async (req, res) => {
  try {
    const { storyId } = req.params;
    const story = await getStoryByStoryId(storyId);
    if (!story) return res.status(404).json({ message: "Story not found" });

    const metadata = await generateSocialMetadata(
      {
        title: story.title,
        logline: story.logline,
        lesson: story.lesson,
        genre: story.genre,
        topic: story.topic,
        language: (story as any).language,
      },
      process.env,
    );

    const existing = (story.visualBible as any) || {};
    await prisma.story.update({
      where: { storyId },
      data: { visualBible: { ...existing, socialMetadata: metadata } },
    });

    return res.json({ socialMetadata: metadata });
  } catch (error: any) {
    console.error("[Content] Failed to generate social metadata:", error);
    return res.status(500).json({ message: error.message || "Failed to generate social metadata" });
  }
});

/** Preview the AI-synthesized prompt for a scene without generating an image. */
contentRouter.post("/scenes/:sceneId/prompt/synthesize", async (req, res) => {
  try {
    const { sceneId } = req.params;
    const {
      userInstruction,
      backgroundMode,
      allowPeople: bodyAllowPeople,
      templateId: bodyTemplateId,
      visualStyle: bodyVisualStyle,
      genre: bodyGenre,
    } = req.body;
    const scene = await getSceneBySceneId(sceneId);
    if (!scene) return res.status(404).json({ message: `Scene not found: ${sceneId}` });

    const context = await StoryContextService.resolveStoryContext(scene.storyId, { sceneId });
    const sceneCtx = context.scenes.find((s) => s.sceneId === sceneId || s.id === sceneId);
    if (!sceneCtx) return res.status(404).json({ message: "Scene context not found" });

    const overlayTypes = Array.isArray(sceneCtx.animationData?.overlays)
      ? (sceneCtx.animationData!.overlays as any[]).map((o: any) => String(o?.type || '')).filter(Boolean)
      : [];

    const effectiveTemplateId =
      typeof bodyTemplateId === 'string' && bodyTemplateId.trim()
        ? bodyTemplateId.trim()
        : context.story.productionConfig?.renderSettings?.templateId;
    const effectiveBackgroundMode =
      typeof backgroundMode === 'string' && backgroundMode.trim()
        ? backgroundMode.trim()
        : context.story.productionConfig?.renderSettings?.backgroundMode;
    const effectiveAllowPeople =
      typeof bodyAllowPeople === 'boolean'
        ? bodyAllowPeople
        : allowsPeopleInScene(
            effectiveTemplateId,
            context.characters.length,
            sceneCtx.animationData,
            effectiveBackgroundMode,
          );

    const result = await PromptSynthesizerService.synthesizeBackground({
      storyTitle: context.story.title,
      visualStyle:
        typeof bodyVisualStyle === 'string' && bodyVisualStyle.trim()
          ? bodyVisualStyle.trim()
          : context.story.visualStyle,
      genre:
        typeof bodyGenre === 'string' && bodyGenre.trim()
          ? bodyGenre.trim()
          : context.story.genre,
      logline: context.story.logline,
      sceneNumber: sceneCtx.number,
      sceneTitle: sceneCtx.title,
      narration: sceneCtx.narration,
      scriptVisual: sceneCtx.visualPrompt,
      declaredLocation: sceneCtx.location,
      declaredTimeOfDay: sceneCtx.timeOfDay,
      declaredWeather: sceneCtx.weather,
      declaredVisualEffects: overlayTypes,
      characterNames: context.characters.map((c) => c.name),
      allowPeople: effectiveAllowPeople,
      templateId: effectiveTemplateId,
      backgroundMode: effectiveBackgroundMode,
      userInstruction: typeof userInstruction === 'string' ? userInstruction : undefined,
    });

    if (!result) {
      return res.status(503).json({ message: "No AI provider available to synthesize prompt" });
    }
    return res.json(result);
  } catch (error: any) {
    console.error("[Content] synthesize-prompt error:", error);
    return res.status(500).json({ message: error.message || "Failed to synthesize prompt" });
  }
});

contentRouter.get("/story/:storyId/social-metadata", async (req, res) => {
  try {
    const { storyId } = req.params;
    const story = await getStoryByStoryId(storyId);
    if (!story) return res.status(404).json({ message: "Story not found" });
    const metadata = (story.visualBible as any)?.socialMetadata || null;
    return res.json({ socialMetadata: metadata });
  } catch (error: any) {
    return res.status(500).json({ message: error.message || "Failed to fetch social metadata" });
  }
});


