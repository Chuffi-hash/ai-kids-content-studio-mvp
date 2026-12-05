import { Router } from 'express';
import { randomUUID } from 'crypto';
import { LocalStorageService } from '../services/storage/local-storage.service.js';
import { CharacterGenerationService } from '../services/character-studio/character-generation.service.js';
import {
  CharacterPromptBuilderService,
  DIRECTION_DESCRIPTIONS,
  ACTION_DESCRIPTIONS,
  EXPRESSION_DESCRIPTIONS,
  FRAMING_DESCRIPTIONS,
  ART_STYLE_DESCRIPTIONS,
  DEFAULT_NEGATIVE_PROMPT,
} from '../services/character-studio/character-prompt-builder.service.js';
import { CharacterReferenceService } from '../services/character-studio/character-reference.service.js';
import {
  CharacterGenerationPrompt,
  GenerationCategory,
  isLocomotionAction,
} from '../services/character-studio/character-studio.types.js';
import {
  createCharacter,
  getCharacterById,
  updateCharacter,
} from '../services/database/database.service.js';

export const characterStudioRouter = Router();
const characterGenService = new CharacterGenerationService();
const promptBuilderService = new CharacterPromptBuilderService();
const referenceService = new CharacterReferenceService();
const processedImageStorage = new LocalStorageService();

// GET capabilities & presets
characterStudioRouter.get('/capabilities', (_req, res) => {
  res.json({
    providers: [
      characterGenService.getProviderCapabilities('gemini'),
      characterGenService.getProviderCapabilities('pollinations'),
    ],
    directions: Object.keys(DIRECTION_DESCRIPTIONS).map((key) => ({
      key,
      label: key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      description: DIRECTION_DESCRIPTIONS[key as keyof typeof DIRECTION_DESCRIPTIONS],
    })),
    actions: Object.keys(ACTION_DESCRIPTIONS).map((key) => ({
      key,
      label: key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      description: ACTION_DESCRIPTIONS[key as keyof typeof ACTION_DESCRIPTIONS],
    })),
    expressions: Object.keys(EXPRESSION_DESCRIPTIONS).map((key) => ({
      key,
      label: key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      description: EXPRESSION_DESCRIPTIONS[key as keyof typeof EXPRESSION_DESCRIPTIONS],
    })),
    framings: Object.keys(FRAMING_DESCRIPTIONS).map((key) => ({
      key,
      label: key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      description: FRAMING_DESCRIPTIONS[key as keyof typeof FRAMING_DESCRIPTIONS],
    })),
    styles: Object.keys(ART_STYLE_DESCRIPTIONS).map((key) => ({
      key,
      label: key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      description: ART_STYLE_DESCRIPTIONS[key],
    })),
    defaultNegativePrompt: DEFAULT_NEGATIVE_PROMPT,
  });
});

// GET prompt templates and presets (backward compatibility)
characterStudioRouter.get('/templates', (_req, res) => {
  res.json({
    styles: ART_STYLE_DESCRIPTIONS,
    directions: DIRECTION_DESCRIPTIONS,
    actions: ACTION_DESCRIPTIONS,
    expressions: EXPRESSION_DESCRIPTIONS,
    framings: FRAMING_DESCRIPTIONS,
    defaultNegativePrompt: DEFAULT_NEGATIVE_PROMPT,
  });
});

// POST build prompt from structured inputs
characterStudioRouter.post('/build-prompt', (req, res) => {
  try {
    const promptInput: CharacterGenerationPrompt = req.body;
    if (!promptInput.characterName) {
      return res.status(400).json({ message: 'characterName is required' });
    }
    const built = promptBuilderService.buildPrompt(promptInput);
    res.json({
      success: true,
      ...built,
    });
  } catch (err: any) {
    console.error('[CharacterStudio] build-prompt failed:', err);
    res.status(500).json({ message: err.message || 'Failed to construct character prompt' });
  }
});

// POST generate character asset (Strict provider execution, NO silent fallback)
characterStudioRouter.post('/generate', async (req, res) => {
  try {
    const {
      characterId,
      promptData,
      character,
      type,
      provider,
      width,
      height,
      aspectRatio,
    } = req.body;

    let normalizedPromptData: CharacterGenerationPrompt;

    if (promptData) {
      normalizedPromptData = promptData;
    } else if (character && character.name) {
      // Backward compatibility with older payload shape
      normalizedPromptData = {
        characterId,
        characterName: character.name,
        characterDescription: character.visualDescription || '',
        species: character.species,
        age: character.age,
        gender: character.gender,
        clothingInstructions: character.clothing,
        artStyle: character.artStyle || '2d_cartoon',
        generationType: (type as GenerationCategory) || 'main',
      };
    } else {
      return res.status(400).json({
        message: 'Valid promptData or character object with name is required',
      });
    }

    const result = await characterGenService.generateCharacterAsset({
      characterId,
      promptData: normalizedPromptData,
      provider: provider === 'gemini' ? 'gemini' : 'pollinations',
      width,
      height,
      aspectRatio,
    });

    res.json({
      success: true,
      result,
    });
  } catch (err: any) {
    console.error('[CharacterStudio] Generation failed:', err);
    res.status(500).json({ message: err.message || 'Character asset generation failed' });
  }
});

// POST create character directly from studio
characterStudioRouter.post('/characters', async (req, res) => {
  try {
    const {
      name,
      species,
      personality,
      visualDescription,
      distinctiveFeatures,
      clothing,
      artStyle,
      masterReferenceUrl,
      masterPrompt,
    } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ message: 'Character name is required' });
    }

    const id = `char-${Date.now()}-${randomUUID().slice(0, 6)}`;
    const trimmedName = name.trim();

    const initialCanonical: any = {
      clothing: clothing || '',
      artStyle: artStyle || '2d_cartoon',
      references: {
        mainUrl: masterReferenceUrl || null,
      },
      assets: masterReferenceUrl
        ? [
            {
              id: `asset-${Date.now()}-${randomUUID().slice(0, 6)}`,
              characterId: id,
              assetType: 'main',
              prompt: masterPrompt || `Initial canonical design for ${trimmedName}`,
              provider: 'studio',
              model: 'canonical_master',
              url: masterReferenceUrl,
              isMasterReference: true,
              createdAt: new Date().toISOString(),
            },
          ]
        : [],
    };

    const newChar = await createCharacter({
      id,
      name: trimmedName,
      species: species || 'Human',
      personality: personality || 'Friendly and adventurous',
      visualDescription: visualDescription || `${trimmedName} the character`,
      distinctiveFeatures: distinctiveFeatures || clothing || '',
      canonicalAppearance: initialCanonical,
      referenceImageUrl: masterReferenceUrl || null,
      referenceImagePrompt: masterPrompt || null,
    });

    res.status(201).json({
      success: true,
      character: newChar,
    });
  } catch (err: any) {
    console.error('[CharacterStudio] Character creation failed:', err);
    res.status(500).json({ message: err.message || 'Failed to create character' });
  }
});

// POST a non-destructive transparent cutout derived from a character view.
characterStudioRouter.post('/characters/:id/processed-assets/background-removal', async (req, res) => {
  try {
    const { id } = req.params;
    const { imageData, sourceUrl, sourceAssetId, direction } = req.body || {};

    if (typeof imageData !== 'string' || !imageData.startsWith('data:image/png;base64,')) {
      return res.status(400).json({ message: 'imageData must be a PNG data URL.' });
    }
    if (imageData.length > 22 * 1024 * 1024) {
      return res.status(413).json({ message: 'Processed character image is too large (maximum 16 MB).' });
    }
    if (typeof sourceUrl !== 'string' || !sourceUrl.trim()) {
      return res.status(400).json({ message: 'sourceUrl is required.' });
    }

    const character = await getCharacterById(id);
    if (!character) {
      return res.status(404).json({ message: 'Character not found.' });
    }

    const base64 = imageData.slice('data:image/png;base64,'.length);
    const buffer = Buffer.from(base64, 'base64');
    const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (buffer.length < 64 || !buffer.subarray(0, 8).equals(pngSignature)) {
      return res.status(400).json({ message: 'The processed image is not a valid PNG.' });
    }

    const safeCharacterId = id.replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `character-${safeCharacterId}-cutout-${randomUUID().slice(0, 8)}.png`;
    const stored = await processedImageStorage.saveFile(buffer, filename, 'image/png');
    const processedAssetId = `cutout-${randomUUID().slice(0, 10)}`;
    const saved = await referenceService.saveAssetToCharacter(id, {
      id: processedAssetId,
      assetType: 'custom',
      direction: typeof direction === 'string' ? direction : 'front',
      prompt: 'Transparent PNG cutout derived non-destructively from the original character reference.',
      referenceImageUrl: sourceUrl,
      referenceImageId: typeof sourceAssetId === 'string' ? sourceAssetId : undefined,
      provider: 'local_background_removal',
      model: 'edge-floodfill-v1',
      url: stored.url,
      storagePath: filename,
      createdAt: new Date().toISOString(),
    });
    const updatedCharacter = typeof sourceAssetId === 'string' && sourceAssetId.trim()
      ? await referenceService.replaceProcessedAssetUrl(id, sourceAssetId, stored.url, processedAssetId)
      : saved.character;

    return res.status(201).json({
      success: true,
      imageUrl: stored.url,
      asset: saved.asset,
      character: updatedCharacter,
      message: 'Transparent character cutout saved and linked to its source frame/view. The original source asset was preserved.',
    });
  } catch (err: any) {
    console.error('[CharacterStudio] Raster background removal save failed:', err);
    return res.status(500).json({ message: err.message || 'Failed to save transparent character cutout.' });
  }
});

// POST approve a complete character animation sequence after visual review.
characterStudioRouter.post('/characters/:id/animation-sequences/:action/:direction/approve', async (req, res) => {
  try {
    const { id, action, direction } = req.params;
    if (!isLocomotionAction(action)) {
      return res.status(400).json({ message: 'Unsupported animation sequence action (walk, run, tiptoe or march).' });
    }
    const result = await referenceService.approveAnimationSequence(
      id,
      action,
      String(direction || 'front'),
    );
    return res.json({
      success: true,
      sequence: result.sequence,
      character: result.character,
      message: `${action.charAt(0).toUpperCase()}${action.slice(1)} cycle approved and ready for the editor.`,
    });
  } catch (err: any) {
    console.error('[CharacterStudio] Animation sequence approval failed:', err);
    return res.status(400).json({ message: err.message || 'Failed to approve animation sequence.' });
  }
});

// GET all asset variations for a character
characterStudioRouter.get('/characters/:id/assets', async (req, res) => {
  try {
    const { id } = req.params;
    const assets = await referenceService.getCharacterAssets(id);
    res.json({
      success: true,
      assets,
    });
  } catch (err: any) {
    console.error('[CharacterStudio] Fetch assets failed:', err);
    res.status(404).json({ message: err.message || 'Character not found' });
  }
});

// POST save generated asset to character
characterStudioRouter.post('/characters/:id/assets', async (req, res) => {
  try {
    const { id } = req.params;
    const asset = req.body;

    if (!asset || !asset.url) {
      return res.status(400).json({ message: 'Valid asset with url is required' });
    }

    const assetId = asset.id || `asset-${Date.now()}-${randomUUID().slice(0, 6)}`;
    const saved = await referenceService.saveAssetToCharacter(id, {
      ...asset,
      id: assetId,
      createdAt: asset.createdAt || new Date().toISOString(),
    });

    res.json({
      success: true,
      character: saved.character,
      asset: saved.asset,
    });
  } catch (err: any) {
    console.error('[CharacterStudio] Save asset failed:', err);
    res.status(500).json({ message: err.message || 'Failed to save character asset' });
  }
});

// PUT set master reference image
characterStudioRouter.put('/characters/:id/master-reference', async (req, res) => {
  try {
    const { id } = req.params;
    const { assetId } = req.body;

    if (!assetId) {
      return res.status(400).json({ message: 'assetId is required' });
    }

    const result = await referenceService.setMasterReference(id, assetId);
    res.json({
      success: true,
      character: result.character,
      masterAsset: result.masterAsset,
    });
  } catch (err: any) {
    console.error('[CharacterStudio] Set master reference failed:', err);
    res.status(500).json({ message: err.message || 'Failed to update master reference' });
  }
});

// POST approve the currently selected canonical master after visual review.
characterStudioRouter.post('/characters/:id/master-reference/approve', async (req, res) => {
  try {
    const { id } = req.params;
    const { assetId, referenceUrl } = req.body || {};
    const result = await referenceService.approveMasterReference(id, {
      assetId,
      referenceUrl,
    });
    res.json({
      success: true,
      character: result.character,
      masterAsset: result.masterAsset,
      message: 'Canonical master reference approved. It can now be synchronized and used for directional generation.',
    });
  } catch (err: any) {
    console.error('[CharacterStudio] Master reference approval failed:', err);
    res.status(400).json({ message: err.message || 'Failed to approve canonical master reference' });
  }
});

// POST reject the currently selected canonical master after visual review.
characterStudioRouter.post('/characters/:id/master-reference/reject', async (req, res) => {
  try {
    const { id } = req.params;
    const { assetId, referenceUrl, reason } = req.body || {};
    const result = await referenceService.rejectMasterReference(id, {
      assetId,
      referenceUrl,
      reason,
    });
    res.json({
      success: true,
      character: result.character,
      masterAsset: result.masterAsset,
      message: 'Canonical master reference marked as rejected. Regenerate or replace it before Flow sync.',
    });
  } catch (err: any) {
    console.error('[CharacterStudio] Master reference rejection failed:', err);
    res.status(400).json({ message: err.message || 'Failed to reject canonical master reference' });
  }
});

// DELETE individual asset variation
characterStudioRouter.delete('/characters/:id/assets/:assetId', async (req, res) => {
  try {
    const { id, assetId } = req.params;
    const force = req.query.force === 'true';

    const result = await referenceService.deleteAsset(id, assetId, force);
    res.json({
      success: true,
      deletedAssetId: result.deletedAssetId,
      character: result.character,
    });
  } catch (err: any) {
    console.error('[CharacterStudio] Delete asset failed:', err);
    res.status(400).json({ message: err.message || 'Failed to delete asset' });
  }
});

// POST import from Google Flow (global endpoint)
characterStudioRouter.post('/import-flow', async (req, res) => {
  try {
    const { characterId, characterName, assetType, imageBufferOrBase64, filename, notes } = req.body;

    if (!characterName || !assetType || !imageBufferOrBase64) {
      return res.status(400).json({ message: 'characterName, assetType, and imageBufferOrBase64 are required' });
    }

    const result = await characterGenService.importFromGoogleFlow({
      characterId,
      characterName,
      assetType,
      imageBufferOrBase64,
      filename,
      notes,
    });

    res.json({
      success: true,
      result,
    });
  } catch (err: any) {
    console.error('[CharacterStudio] Google Flow import failed:', err);
    res.status(500).json({ message: err.message || 'Google Flow asset import failed' });
  }
});

// POST import from Google Flow (character-scoped endpoint alias)
characterStudioRouter.post('/characters/:id/import-flow', async (req, res) => {
  try {
    const characterId = req.params.id;
    const { characterName, assetType, imageBufferOrBase64, filename, notes } = req.body;

    let charName = characterName;
    if (!charName) {
      try {
        const char = await getCharacterById(characterId);
        charName = char?.name || 'Character';
      } catch {
        charName = 'Character';
      }
    }

    if (!assetType || !imageBufferOrBase64) {
      return res.status(400).json({ message: 'assetType and imageBufferOrBase64 are required' });
    }

    const result = await characterGenService.importFromGoogleFlow({
      characterId,
      characterName: charName,
      assetType,
      imageBufferOrBase64,
      filename,
      notes,
    });

    res.json({
      success: true,
      result,
    });
  } catch (err: any) {
    console.error('[CharacterStudio] Google Flow character import failed:', err);
    res.status(500).json({ message: err.message || 'Google Flow asset import failed' });
  }
});

// POST upload character asset
characterStudioRouter.post('/upload', async (req, res) => {
  try {
    const { characterId, assetType, base64Data, filename } = req.body;

    if (!characterId || !assetType || !base64Data) {
      return res.status(400).json({ message: 'characterId, assetType, and base64Data are required' });
    }

    const result = await characterGenService.uploadCharacterAsset({
      characterId,
      assetType,
      base64Data,
      filename,
    });

    res.json({
      success: true,
      result,
    });
  } catch (err: any) {
    console.error('[CharacterStudio] Upload failed:', err);
    res.status(500).json({ message: err.message || 'Upload failed' });
  }
});

// POST sync references to character record (backward compatibility)
characterStudioRouter.post('/sync-to-character/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { references, canonicalAppearance } = req.body;

    let character: any;
    try {
      character = await getCharacterById(id);
    } catch {
      character = null;
    }

    if (!character) {
      return res.status(404).json({ message: 'Character not found' });
    }

    const existingCanonical =
      typeof character.canonicalAppearance === 'object' && character.canonicalAppearance !== null
        ? character.canonicalAppearance
        : {};

    const updatedCanonical = {
      ...existingCanonical,
      ...(canonicalAppearance || {}),
      references: {
        ...(existingCanonical.references || {}),
        ...(references || {}),
      },
    };

    const updated = await updateCharacter(id, {
      canonicalAppearance: updatedCanonical,
      referenceImageUrl: references?.mainUrl || character.referenceImageUrl,
    });

    res.json({
      success: true,
      character: updated,
    });
  } catch (err: any) {
    console.error('[CharacterStudio] Sync failed:', err);
    res.status(500).json({ message: err.message || 'Failed to sync character references' });
  }
});
