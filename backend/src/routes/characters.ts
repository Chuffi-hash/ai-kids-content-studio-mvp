import { Router } from "express";
import {
  getAllCharacters,
  getCharacterById,
  createCharacter,
  getCharacterByName,
  deleteCharacter,
  deleteCharacters,
  updateCharacter,
  CharacterConflictError,
} from "../services/database/database.service.js";
import { ImageGenerationService } from "../services/image-generation/image-generation.service.js";
import { getImageGenerationProvider } from "../services/image-generation/provider.factory.js";
import { LocalStorageService } from "../services/storage/local-storage.service.js";
import { randomUUID } from "crypto";
import { normalizeEmotionIntensity } from "../services/audio-generation/emotion-suggester.service.js";
import { resolveCanonicalVoiceForCharacter, isKokoroVoice } from "../services/audio-generation/language-resolver.service.js";

export const characterRouter = Router();

// Initialize image generation services
const imageGenerationProvider = getImageGenerationProvider();
const imageGenerationService = new ImageGenerationService(
  imageGenerationProvider,
);
const storageService = new LocalStorageService();
const providerType = process.env.IMAGE_PROVIDER || "mock";

function enrichCharacterVoice(character: any) {
  if (!character) return character;
  const canonical = character.canonicalAppearance && typeof character.canonicalAppearance === 'object'
    ? character.canonicalAppearance
    : null;
  const voiceConfig = canonical?.voiceConfig || character.voiceConfig || null;
  return {
    ...character,
    voiceConfig,
  };
}

// GET all characters
characterRouter.get("/", async (_req, res) => {
  try {
    const characters = await getAllCharacters();
    return res.json(characters.map(enrichCharacterVoice));
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Failed to fetch characters" });
  }
});

// GET single character by ID
characterRouter.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const character = await getCharacterById(id);

    if (!character) {
      return res.status(404).json({ message: "Character not found" });
    }

    return res.json(enrichCharacterVoice(character));
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Failed to fetch character" });
  }
});

// POST create new character
characterRouter.post("/", async (req, res) => {
  try {
    const { name, species, personality, visualDescription, distinctiveFeatures, canonicalAppearance, voiceConfig } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({
        message: "Character name is required",
      });
    }

    const trimmedName = name.trim();
    const resolvedSpecies = species || (canonicalAppearance?.species ? canonicalAppearance.species.charAt(0).toUpperCase() + canonicalAppearance.species.slice(1) : "Human");
    const resolvedPersonality = personality || "Friendly, curious, and adventurous";
    const resolvedDescription = visualDescription || `Custom 2D vector character (${resolvedSpecies})`;

    // Check if character already exists
    const existing = await getCharacterByName(trimmedName);
    if (existing) {
      return res.status(409).json({ message: "Character with this name already exists" });
    }

    let finalCanonical = canonicalAppearance || null;
    if (voiceConfig) {
      finalCanonical = {
        ...(typeof finalCanonical === 'object' && finalCanonical !== null ? finalCanonical : {}),
        voiceConfig,
      };
    }

    const character = await createCharacter({
      id: randomUUID(),
      name: trimmedName,
      species: resolvedSpecies,
      personality: resolvedPersonality,
      visualDescription: resolvedDescription,
      distinctiveFeatures: distinctiveFeatures || "",
      canonicalAppearance: finalCanonical,
    });

    return res.status(201).json(enrichCharacterVoice(character));
  } catch (error: any) {
    if (error instanceof CharacterConflictError || error?.statusCode === 409) {
      return res.status(409).json({ message: error.message || "Character with this name already exists" });
    }
    console.error(error);
    return res.status(500).json({ message: "Failed to create character" });
  }
});

// POST duplicate character
characterRouter.post("/:id/duplicate", async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await getCharacterById(id);
    if (!existing) {
      return res.status(404).json({ message: "Character not found" });
    }

    // Generate unique name
    let copyName = `${existing.name} (Copy)`;
    let counter = 2;
    while (await getCharacterByName(copyName)) {
      copyName = `${existing.name} (Copy ${counter})`;
      counter++;
    }

    const duplicated = await createCharacter({
      id: randomUUID(),
      name: copyName,
      species: existing.species,
      personality: existing.personality,
      visualDescription: existing.visualDescription,
      distinctiveFeatures: existing.distinctiveFeatures,
      canonicalAppearance: existing.canonicalAppearance,
      referenceImageUrl: existing.referenceImageUrl || undefined,
      referenceImagePrompt: existing.referenceImagePrompt || undefined,
    });

    return res.status(201).json(enrichCharacterVoice(duplicated));
  } catch (error) {
    console.error("[Characters] Failed to duplicate character:", error);
    return res.status(500).json({ message: "Failed to duplicate character" });
  }
});

// PUT update character
characterRouter.put("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { name, species, personality, visualDescription, distinctiveFeatures, canonicalAppearance, voiceConfig } = req.body;

    const existing = await getCharacterById(id);
    if (!existing) {
      return res.status(404).json({ message: "Character not found" });
    }

    // If name is being changed, check if new name already exists
    if (name && name.trim().toLowerCase() !== existing.name.toLowerCase()) {
      const nameConflict = await getCharacterByName(name.trim());
      if (nameConflict && nameConflict.id !== id) {
        return res.status(409).json({ message: "Character with this name already exists" });
      }
    }

    let updatedCanonical = canonicalAppearance !== undefined ? canonicalAppearance : existing.canonicalAppearance;
    const incomingVoice = voiceConfig || (canonicalAppearance && canonicalAppearance.voiceConfig);
    if (incomingVoice) {
      updatedCanonical = {
        ...(typeof updatedCanonical === 'object' && updatedCanonical !== null ? updatedCanonical : {}),
        voiceConfig: incomingVoice,
      };
    }

    const character = await updateCharacter(id, {
      name: name ? name.trim() : existing.name,
      species: species || existing.species,
      personality: personality || existing.personality,
      visualDescription: visualDescription || existing.visualDescription,
      distinctiveFeatures: distinctiveFeatures !== undefined ? distinctiveFeatures : existing.distinctiveFeatures,
      canonicalAppearance: updatedCanonical,
    });

    return res.json(enrichCharacterVoice(character));
  } catch (error: any) {
    if (error instanceof CharacterConflictError || error?.statusCode === 409) {
      return res.status(409).json({ message: error.message || "Character with this name already exists" });
    }
    console.error(error);
    return res.status(500).json({ message: "Failed to update character" });
  }
});

// GET character default voice configuration
characterRouter.get("/:id/voice", async (req, res) => {
  try {
    const { id } = req.params;
    const character = await getCharacterById(id);
    if (!character) {
      return res.status(404).json({ message: "Character not found" });
    }
    const voiceConfig = (character.canonicalAppearance as any)?.voiceConfig || null;
    return res.json({
      characterId: character.id,
      name: character.name,
      voiceConfig: voiceConfig || {
        provider: 'kokoro',
        model: undefined,
        voiceId: resolveCanonicalVoiceForCharacter(character.id || character.name, 'hi'),
        lang: 'hi',
        speed: 1.0,
        style: 'cheerful',
        effect: 'normal',
        emotion: 'neutral',
        emotionIntensity: 0,
      },
    });
  } catch (error: any) {
    console.error(error);
    return res.status(500).json({ message: "Failed to fetch character voice" });
  }
});

// PUT update character default voice configuration
characterRouter.put("/:id/voice", async (req, res) => {
  try {
    const { id } = req.params;
    const { voiceId, speed, style, effect, emotion, emotionIntensity, lang, provider, model } = req.body;

    if (!voiceId) {
      return res.status(400).json({ message: "voiceId is required" });
    }

    const existing = await getCharacterById(id);
    if (!existing) {
      return res.status(404).json({ message: "Character not found" });
    }

    const existingCanonical =
      typeof existing.canonicalAppearance === "object" && existing.canonicalAppearance !== null
        ? existing.canonicalAppearance
        : {};

    const effectiveEmotion = emotion || style || "neutral";
    const effectiveIntensity = emotionIntensity !== undefined
      ? normalizeEmotionIntensity(emotionIntensity, effectiveEmotion)
      : ((existingCanonical as any)?.voiceConfig?.emotionIntensity !== undefined
        ? (existingCanonical as any).voiceConfig.emotionIntensity
        : normalizeEmotionIntensity(undefined, effectiveEmotion));

    const resolvedProvider = provider || (existingCanonical as any)?.voiceConfig?.provider || 'kokoro';

    let resolvedVoiceId = voiceId;
    if (resolvedProvider === 'fish_audio') {
      if (isKokoroVoice(resolvedVoiceId)) {
        resolvedVoiceId = 'fish_default';
      }
    } else if (resolvedProvider === 'kokoro') {
      if (resolvedVoiceId === 'fish_default' || resolvedVoiceId.startsWith('fish_')) {
        resolvedVoiceId = resolveCanonicalVoiceForCharacter(existing.id || existing.name, lang || 'hi');
      }
    }

    const resolvedModel = resolvedProvider === 'fish_audio' ? (model || 's2.1-pro-free') : undefined;

    const newVoiceConfig = {
      provider: resolvedProvider,
      model: resolvedModel,
      lang: lang || (existingCanonical as any)?.voiceConfig?.lang || (resolvedVoiceId.startsWith('h') ? 'hi' : 'en'),
      voiceId: resolvedVoiceId,
      speed: typeof speed === "number" ? speed : 1.0,
      emotion: effectiveEmotion,
      emotionIntensity: effectiveIntensity,
      style: style || effectiveEmotion,
      effect: effect || "normal",
    };

    const updatedCanonical = {
      ...existingCanonical,
      voiceConfig: newVoiceConfig,
    };

    const updated = await updateCharacter(id, {
      canonicalAppearance: updatedCanonical,
    });

    return res.json({
      success: true,
      characterId: updated.id,
      voiceConfig: newVoiceConfig,
      character: updated,
    });
  } catch (error: any) {
    console.error(error);
    return res.status(500).json({ message: "Failed to update character voice" });
  }
});

// DELETE multiple characters in one transaction.
characterRouter.delete("/", async (req, res) => {
  try {
    const ids = req.body?.ids;
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 200) {
      return res.status(400).json({ message: "ids must be an array containing between 1 and 200 character IDs" });
    }
    if (ids.some((id: unknown) => typeof id !== "string" || !id.trim())) {
      return res.status(400).json({ message: "Every character ID must be a non-empty string" });
    }

    const result = await deleteCharacters(ids);
    return res.json({ success: true, ...result });
  } catch (error: any) {
    console.error("[Characters] Bulk deletion failed:", error);
    return res.status(400).json({ message: error.message || "Failed to delete selected characters" });
  }
});

// DELETE character
characterRouter.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params;

    const existing = await getCharacterById(id);
    if (!existing) {
      return res.status(404).json({ message: "Character not found" });
    }

    await deleteCharacter(id);
    return res.status(204).send();
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Failed to delete character" });
  }
});

// POST generate character reference image
characterRouter.post("/:id/reference-image", async (req, res) => {
  try {
    const { id } = req.params;

    const character = await getCharacterById(id);
    if (!character) {
      return res.status(404).json({ message: "Character not found" });
    }

    // Build prompt from character appearance
    const prompt = `Polished 3D animated children's storybook character reference image. ${character.name} is a ${character.species}. ${character.visualDescription}. ${character.distinctiveFeatures}. Bright cheerful lighting, clean background, full body shot, high detail, no text, no watermark.`;

    console.log(`[Character] Generating reference image for character ${id}`);

    // Generate image (1:1 aspect ratio - 512x512 for reference)
    const result = await imageGenerationService.generateSceneImage({
      prompt,
      width: 512,
      height: 512,
    });

    console.log(`[Character] Reference image generated for character ${id}`);

    // Update character with reference image
    await updateCharacter(id, {
      referenceImageUrl: (result as any).url,
      referenceImagePrompt: prompt,
    });

    return res.json({
      success: true,
      referenceImageUrl: (result as any).url,
      referenceImagePrompt: prompt,
    });
  } catch (error) {
    console.error(`[Character] Reference image generation failed for character ${req.params.id}`);
    console.error(error);

    return res.status(500).json({
      success: false,
      message: "Failed to generate reference image",
    });
  }
});
