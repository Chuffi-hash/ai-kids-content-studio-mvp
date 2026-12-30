import { Router } from 'express';
import { BackgroundStudioService } from '../services/background-studio/background-studio.service.js';
import {
  buildSceneBackgroundPrompt,
  PROMPT_STYLE_MODIFIERS,
} from '../services/character-studio/prompt-templates.js';
import { VisualStylesService, VISUAL_STYLE_PRESETS } from '../services/visual-styles/visual-styles.service.js';
import { ProviderCapabilitiesService } from '../services/image-generation/provider-capabilities.js';
import { AssetRightsService } from '../services/asset-rights/asset-rights.service.js';
import { GoogleFlowAssetImportService } from '../services/google-flow/google-flow-asset-import.service.js';
import { attachSecondImage, clearFlowPair, normalizePairSlot } from '../services/google-flow/flow-image-pair.js';
import { getSceneBySceneId, updateScene } from '../services/database/database.service.js';

export const backgroundStudioRouter = Router();
const backgroundStudioService = new BackgroundStudioService();

// GET all reusable background assets
backgroundStudioRouter.get('/', async (_req, res) => {
  try {
    const backgrounds = await backgroundStudioService.getAllBackgrounds();
    res.json(backgrounds);
  } catch (err: any) {
    console.error('[BackgroundStudio] Fetch failed:', err);
    res.status(500).json({ message: 'Failed to fetch backgrounds' });
  }
});

// GET prompt templates & visual styles
backgroundStudioRouter.get('/templates', (_req, res) => {
  res.json({
    styles: PROMPT_STYLE_MODIFIERS,
    stylePresets: VisualStylesService.getAllPresets(),
    stylePresetsMap: VISUAL_STYLE_PRESETS,
    styleIntensityOptions: ['subtle', 'balanced', 'strong'],
    colorPalettePresets: ['warm', 'cool', 'vibrant', 'pastel', 'natural', 'muted', 'dark_dramatic', 'custom'],
    sceneMoodPresets: ['happy', 'peaceful', 'magical', 'mysterious', 'suspenseful', 'dramatic', 'emotional', 'adventurous', 'custom'],
    lightingPresets: ['soft_daylight', 'bright_daytime', 'golden_hour', 'sunset', 'night', 'moonlight', 'dramatic_cinematic', 'diffused', 'custom'],
    complexityOptions: ['simple', 'balanced', 'detailed'],
    characterSafeAreaOptions: ['open_center', 'open_left', 'open_right', 'open_foreground', 'open_background', 'custom'],
    providerCapabilities: ProviderCapabilitiesService.getAllCapabilities(),
    environmentPresets: [
      { id: 'forest', name: 'Lush Storybook Forest', description: 'a vibrant sunny forest path with giant ancient trees, blooming wildflowers, mossy rocks, and soft sunbeams' },
      { id: 'village', name: 'Cheerful Storybook Village', description: 'a quaint friendly village square with colorful stone houses, cobblestone paths, and flower boxes' },
      { id: 'cottage', name: 'Cozy Cottage Room', description: 'a warm cozy cottage room with a stone fireplace, bookshelf, wooden floor, and sunlit window' },
      { id: 'meadow', name: 'Sunny Rolling Meadow', description: 'rolling bright green hills under a clear blue sky with fluffy white clouds and colorful butterflies' },
      { id: 'castle', name: 'Fairytale Kingdom Castle', description: 'a magical castle courtyard with tall banners, marble archways, and distant mountains' },
      { id: 'ocean', name: 'Gentle Sandy Beach', description: 'a sparkling turquoise ocean beach with golden sand, seashells, and palm trees' },
      { id: 'mountains', name: 'Snowy Mountain Valley', description: 'majestic snow-capped mountain peaks rising over a lush alpine valley with a clear stream' },
      { id: 'space', name: 'Playful Space Orbit', description: 'a colorful playful space background with friendly glowing stars, gentle nebulae, and soft planets' },
    ],
    samplePrompt: buildSceneBackgroundPrompt({
      environmentType: 'lush green forest',
      details: 'a dirt path through large trees, flowers, sunlight, and a clear sky',
      artStyle: 'storybook_illustrated',
    }),
  });
});

// GET style compatibility check
backgroundStudioRouter.get('/compatibility', (req, res) => {
  const { backgroundStyle, characterStyle } = req.query;
  const result = VisualStylesService.evaluateStyleCompatibility(
    String(backgroundStyle || 'storybook_illustrated'),
    String(characterStyle || '2d_cartoon')
  );
  res.json(result);
});

// GET rights summary
backgroundStudioRouter.get('/rights-summary', async (_req, res) => {
  try {
    const backgrounds = await backgroundStudioService.getAllBackgrounds();
    const records = backgrounds
      .filter((b) => b.provenance)
      .map((b) => b.provenance!);
    const summary = AssetRightsService.generatePublishingRightsSummary(records);
    res.json(summary);
  } catch (err: any) {
    res.status(500).json({ message: 'Failed to generate rights summary' });
  }
});

// POST generate background
backgroundStudioRouter.post('/generate', async (req, res) => {
  try {
    const {
      name,
      environmentType,
      details,
      mood,
      artStyle,
      styleId,
      customStyleInstructions,
      mode,
      characters,
      sceneDescription,
      aspectRatio,
      provider,
    } = req.body;

    if (!environmentType) {
      return res.status(400).json({ message: 'environmentType is required' });
    }

    const asset = await backgroundStudioService.generateBackground({
      name,
      environmentType,
      details,
      mood,
      artStyle,
      styleId: styleId || artStyle,
      customStyleInstructions,
      mode,
      characters,
      sceneDescription,
      aspectRatio,
      provider,
    });

    res.json({
      success: true,
      asset,
    });
  } catch (err: any) {
    console.error('[BackgroundStudio] Generation failed:', err);
    res.status(500).json({ message: err.message || 'Background generation failed' });
  }
});

// POST import from Google Flow
backgroundStudioRouter.post('/import-flow', async (req, res) => {
  try {
    const {
      name,
      environmentType,
      imageBufferOrBase64,
      filename,
      notes,
      aspectRatio,
      storyId,
      sceneId,
      shotId,
      prompt,
      fit,
      cameraDirection,
      generationJobId,
      flowProjectId,
      googleFlowProjectId,
      googleFlowEditId,
      googleFlowEditUrl,
      googleFlowPrompt,
      googleFlowParentAssetId,
      googleFlowVersion,
      googleFlowImageId,
      googleFlowImageRef,
      googleFlowImageSourceUrl,
      provider,
      model,
      mimeType,
      width,
      height,
    } = req.body;

    if (!imageBufferOrBase64) {
      return res.status(400).json({ message: 'imageBufferOrBase64 is required' });
    }

    if (sceneId) {
      // Google Flow makes two images per prompt; the worker sends the second with pairSlot 2.
      const isSecondOfPair = !shotId && normalizePairSlot(req.body?.pairSlot) === 2;
      const result = await GoogleFlowAssetImportService.importAsset({
        target: 'scene_background',
        imageData: imageBufferOrBase64,
        filename,
        aspectRatio,
        storyId,
        sceneId,
        // When shotId is provided, skip updating the scene background (shot-only import)
        ...(shotId ? { skipSceneUpdate: true } : {}),
        // Image 2 is kept next to image 1, not in place of it.
        ...(isSecondOfPair ? { skipSceneUpdate: true, makeActive: false } : {}),
        prompt: prompt || notes,
        fit,
        cameraDirection,
        sourceJobId: generationJobId,
        flowProjectId: flowProjectId || googleFlowProjectId,
        googleFlowProjectId: googleFlowProjectId || flowProjectId,
        googleFlowEditId,
        googleFlowEditUrl,
        googleFlowPrompt,
        googleFlowParentAssetId,
        googleFlowVersion,
        googleFlowImageId,
        googleFlowImageRef,
        googleFlowImageSourceUrl,
        provider: provider || 'google_flow',
        model: model || 'google_flow',
      });

      // When shotId is provided, save the picture to the shot (not the scene background)
      if (shotId && result.imageUrl) {
        try {
          const { updateShot } = await import('../services/database/database.service.js');
          await updateShot(shotId, { backgroundUrl: result.imageUrl, assetStatus: 'approved' }, { isUserAction: false });
        } catch (shotUpdateErr: any) {
          console.warn('[BackgroundStudio] Could not save to shot backgroundUrl:', shotUpdateErr.message);
        }
      }

      if (!shotId && result.imageUrl) {
        // Image 2 pairs with the scene's image 1 (default: use both). A new image 1 drops an older pair.
        const scene: any = await getSceneBySceneId(sceneId);
        if (scene) {
          const anim = scene.animationData || {};
          const next = isSecondOfPair
            ? attachSecondImage(anim, { imageUrl: result.imageUrl, versionId: result.metadata?.versionId ?? null })
            : clearFlowPair(anim);
          if (next !== anim) {
            await updateScene(scene.sceneId, {
              animationData: next,
              ...(isSecondOfPair && !anim.background?.imageUrl ? { imageUrl: result.imageUrl } : {}),
            } as any);
          }
        }
      }

      return res.json({
        success: true,
        asset: {
          id: result.assetId,
          imageUrl: result.imageUrl,
          width: result.width,
          height: result.height,
          aspectRatio: result.aspectRatio,
          metadata: result.metadata,
          version: result.metadata?.version,
          versionId: result.metadata?.versionId,
          activeVersion: result.metadata?.activeVersion,
          googleFlowProjectId: result.metadata?.googleFlowProjectId,
          googleFlowEditId: result.metadata?.googleFlowEditId,
          googleFlowEditUrl: result.metadata?.googleFlowEditUrl,
          googleFlowImageId: result.metadata?.googleFlowImageId,
          googleFlowImageRef: result.metadata?.googleFlowImageRef,
          googleFlowImageSourceUrl: result.metadata?.googleFlowImageSourceUrl,
          googleFlowPrompt: result.metadata?.googleFlowPrompt,
          googleFlowVersion: result.metadata?.googleFlowVersion,
          googleFlowParentAssetId: result.metadata?.googleFlowParentAssetId,
        },
      });
    }

    const asset = await backgroundStudioService.importFromGoogleFlow({
      name,
      environmentType,
      imageBufferOrBase64,
      filename,
      notes,
      aspectRatio,
    });

    res.json({
      success: true,
      asset,
    });
  } catch (err: any) {
    console.error('[BackgroundStudio] Google Flow import failed:', err);
    res.status(500).json({ message: err.message || 'Background import failed' });
  }
});

// POST upload background
backgroundStudioRouter.post('/upload', async (req, res) => {
  try {
    const { name, environmentType, base64Data, filename, aspectRatio } = req.body;

    if (!base64Data) {
      return res.status(400).json({ message: 'base64Data is required' });
    }

    const asset = await backgroundStudioService.uploadBackground({
      name,
      environmentType,
      base64Data,
      filename,
      aspectRatio,
    });

    res.json({
      success: true,
      asset,
    });
  } catch (err: any) {
    console.error('[BackgroundStudio] Upload failed:', err);
    res.status(500).json({ message: err.message || 'Background upload failed' });
  }
});

// POST adapt background for another aspect ratio
backgroundStudioRouter.post('/adapt', async (req, res) => {
  try {
    const { sourceAssetId, targetAspectRatio, adaptationMode, focalPoint, cropOffset } = req.body;
    if (!sourceAssetId || !targetAspectRatio || !adaptationMode) {
      return res.status(400).json({
        message: 'sourceAssetId, targetAspectRatio, and adaptationMode are required',
      });
    }

    const asset = await backgroundStudioService.adaptBackground({
      sourceAssetId,
      targetAspectRatio,
      adaptationMode,
      focalPoint,
      cropOffset,
    });

    res.json({
      success: true,
      asset,
    });
  } catch (err: any) {
    console.error('[BackgroundStudio] Adaptation failed:', err);
    res.status(500).json({ message: err.message || 'Background adaptation failed' });
  }
});
