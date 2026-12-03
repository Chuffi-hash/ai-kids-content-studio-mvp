import {
  StoryGenerationInput,
  StructuredStory,
  PersistedStoryResult,
  StructuredScene,
} from './story-generation.types.js';
import { StoryProviderFactory } from './providers/story-provider.factory.js';
import { validateAndNormalizeStory } from './story-schema.validator.js';
import { CharacterResolutionService } from './character-resolution.service.js';
import { ScenePreparationService } from './scene-preparation.service.js';
import { StoryPersistenceService } from './story-persistence.service.js';
import { prisma } from '../database/database.service.js';
import { estimateSpeechDurationMs } from '../timing/timing.service.js';
import { VectorSceneData } from '../animation/vector-animation.engine.js';
import { AudioGenerationService } from '../audio-generation/audio-generation.service.js';
import {
  DraftStoryboardResult,
  DraftStoryboardScene,
  DraftDialogueLine,
  DraftOverlayItem,
  resolveDefaultVoiceForCharacter,
} from './story-importer.service.js';
import { randomUUID } from 'crypto';

export class StoryGenerationService {
  /**
   * Main entry point: Generates a complete, validated structured story,
   * resolves character consistency, prepares animation scenes, and persists to DB.
   */
  public static async generateAndPersistStory(
    input: StoryGenerationInput
  ): Promise<PersistedStoryResult> {
    // 1. Generate Structured Story
    const structuredStory = await this.generateStructuredStory(input);

    // 2. Resolve Characters & Consistency
    const { resolvedCharacters, characterMapByName } =
      await CharacterResolutionService.resolveStoryCharacters(
        structuredStory.characters,
        input.characterIds
      );

    // Reconcile scene dialogue and action names against resolved characters
    CharacterResolutionService.reconcileSceneCharacters(
      structuredStory.scenes,
      characterMapByName,
      resolvedCharacters[0]
    );

    // 3. Prepare Animation-ready Scenes
    const preparedScenes = ScenePreparationService.prepareScenes(
      structuredStory.scenes,
      characterMapByName,
      resolvedCharacters,
      structuredStory.estimatedDurationSeconds
    );

    // 4. Persist Story, Characters, and Scenes inside an atomic transaction
    const persistedResult = await StoryPersistenceService.persistNewStory(
      structuredStory,
      preparedScenes,
      resolvedCharacters,
      input
    );

    // 5. Best-effort initial generation of dialogue audio for all prepared scenes
    try {
      const audioGen = new AudioGenerationService();
      await audioGen.generateAllStoryDialogues(persistedResult.storyId);
    } catch (err) {
      console.warn(`[StoryGeneration] Initial dialogue audio generation notice:`, err);
    }

    return persistedResult;
  }

  /**
   * Generates a draft storyboard without persisting to the database,
   * returning an editable DraftStoryboardResult for the review screen.
   */
  public static async generateDraftStory(
    input: StoryGenerationInput
  ): Promise<DraftStoryboardResult> {
    const isHindi = (input.language || 'Hindi').toLowerCase().includes('hindi');
    const structuredStory = await this.generateStructuredStory(input);

    const { resolvedCharacters, characterMapByName } =
      await CharacterResolutionService.resolveStoryCharacters(
        structuredStory.characters,
        input.characterIds
      );

    CharacterResolutionService.reconcileSceneCharacters(
      structuredStory.scenes,
      characterMapByName,
      resolvedCharacters[0]
    );

    const draftScenes: DraftStoryboardScene[] = structuredStory.scenes.map((sc, idx) => {
      const dialogueLines: DraftDialogueLine[] = (sc.dialogue || []).map((d) => {
        const charName = d.characterName || resolvedCharacters[0]?.name || 'Character';
        const charRec = characterMapByName.get(charName.toLowerCase());
        const voice = resolveDefaultVoiceForCharacter(charName, isHindi);

        return {
          id: randomUUID(),
          characterName: charName,
          characterId: charRec?.id,
          text: d.text,
          emotion: d.emotion || 'neutral',
          emotionIntensity: d.emotionIntensity !== undefined ? d.emotionIntensity : (d.emotion && d.emotion !== 'neutral' ? 15 : 0),
          voice,
        };
      });

      // Suggest overlays based on visualDescription and narration
      const combinedText = `${sc.visualDescription || ''} ${sc.narration || ''} ${sc.title || ''}`.toLowerCase();
      const overlays: DraftOverlayItem[] = [];

      if (combinedText.includes('sun') || combinedText.includes('summer') || combinedText.includes('धूप') || combinedText.includes('ग्रीष्म')) {
        overlays.push({ id: randomUUID(), type: 'sunshine_rays', label: 'Sunshine Rays', color: '#fef08a' });
        overlays.push({ id: randomUUID(), type: 'heat_shimmer', label: 'Heat Shimmer', color: '#fde047' });
      }
      if (combinedText.includes('rain') || combinedText.includes('monsoon') || combinedText.includes('बारिश') || combinedText.includes('वर्षा') || combinedText.includes('cloud')) {
        overlays.push({ id: randomUUID(), type: 'rain', label: 'Rain', color: '#38bdf8' });
        overlays.push({ id: randomUUID(), type: 'moving_clouds', label: 'Moving Clouds', color: '#e2e8f0' });
        overlays.push({ id: randomUUID(), type: 'water_splashes', label: 'Water Splashes', color: '#7dd3fc' });
      }
      if (combinedText.includes('snow') || combinedText.includes('winter') || combinedText.includes('सर्दी') || combinedText.includes('बर्फ') || combinedText.includes('fog')) {
        overlays.push({ id: randomUUID(), type: 'snowfall', label: 'Snowfall', color: '#f8fafc' });
        overlays.push({ id: randomUUID(), type: 'fog_mist', label: 'Fog & Mist', color: '#f1f5f9' });
      }
      if (combinedText.includes('leaf') || combinedText.includes('leaves') || combinedText.includes('autumn') || combinedText.includes('पतझड़') || combinedText.includes('शरद')) {
        overlays.push({ id: randomUUID(), type: 'falling_leaves', label: 'Falling Leaves', color: '#f97316' });
      }
      if (combinedText.includes('bird') || combinedText.includes('पक्षी') || combinedText.includes('चिड़िया')) {
        overlays.push({ id: randomUUID(), type: 'flying_birds', label: 'Flying Birds', color: '#334155' });
      }
      if (combinedText.includes('butterfly') || combinedText.includes('तितली')) {
        overlays.push({ id: randomUUID(), type: 'butterflies', label: 'Butterflies', color: '#f43f5e' });
      }

      return {
        sceneNumber: sc.sceneNumber || idx + 1,
        title: sc.title || `Scene ${idx + 1}`,
        durationSeconds: sc.durationSeconds || Math.max(5, Math.round((structuredStory.estimatedDurationSeconds || 60) / structuredStory.scenes.length)),
        visualPrompt: sc.visualDescription || '',
        narration: sc.narration || '',
        dialogue: dialogueLines,
        characterActions: (sc.characterActions || []).map((a) => ({
          characterName: a.characterName,
          action: a.action || 'idle',
        })),
        suggestedOverlays: overlays,
      };
    });

    return {
      title: structuredStory.title,
      targetDurationSeconds: structuredStory.estimatedDurationSeconds || input.desiredDurationSeconds || 60,
      language: input.language || 'Hindi',
      logline: structuredStory.logline,
      lesson: structuredStory.lesson,
      characters: resolvedCharacters.map((c) => ({
        id: c.id,
        name: c.name?.toLowerCase() === 'earth' ? 'Earth' : c.name,
        species: c.species,
        role: (c as any).role || 'protagonist',
        voice: resolveDefaultVoiceForCharacter(c.name, isHindi),
        description: (c as any).description || c.visualDescription,
      })),
      scenes: draftScenes,
    };
  }

  /**
   * Regenerates an existing story in place, updating scenes and metadata.
   */
  public static async regenerateStory(
    storyId: string,
    input: StoryGenerationInput
  ): Promise<PersistedStoryResult> {
    const structuredStory = await this.generateStructuredStory(input);

    const { resolvedCharacters, characterMapByName } =
      await CharacterResolutionService.resolveStoryCharacters(
        structuredStory.characters,
        input.characterIds
      );

    CharacterResolutionService.reconcileSceneCharacters(
      structuredStory.scenes,
      characterMapByName,
      resolvedCharacters[0]
    );

    const preparedScenes = ScenePreparationService.prepareScenes(
      structuredStory.scenes,
      characterMapByName,
      resolvedCharacters,
      structuredStory.estimatedDurationSeconds
    );

    return await StoryPersistenceService.regenerateExistingStory(
      storyId,
      structuredStory,
      preparedScenes,
      resolvedCharacters,
      input
    );
  }

  /**
   * Regenerates a single scene within an existing story.
   */
  public static async regenerateSingleScene(
    sceneId: string,
    customPrompt?: string
  ): Promise<any> {
    const existingScene = await (prisma as any).scene.findUnique({
      where: { sceneId },
      include: {
        story: {
          include: {
            storyCharacters: { include: { character: true } },
          },
        },
      },
    });

    if (!existingScene) {
      throw new Error(`Scene not found: ${sceneId}`);
    }

    const characters = existingScene.story.storyCharacters.map((sc: any) => sc.character);
    const mainChar = characters[0] || { id: 'char-hero', name: 'Hero', species: 'human' };

    // Generate new scene content
    const narration = customPrompt
      ? `${mainChar.name} discovers something new: "${customPrompt}".`
      : `With a bright smile, ${mainChar.name} discovered an even more exciting path forward!`;

    const speechMs = estimateSpeechDurationMs(narration);
    const durationMs = Math.max(5000, speechMs + 1500);

    const charInstances = (existingScene.animationData as any)?.characterInstances || [];
    const mainInstId = charInstances[0]?.instanceId || `char-${mainChar.id}-1-0`;

    const updatedAnimationData: VectorSceneData = {
      version: 1,
      viewport: { width: 1280, height: 720 },
      characterInstances: charInstances,
      animationClips: [
        {
          clipId: `clip-${sceneId}-${Date.now()}`,
          instanceId: mainInstId,
          action: 'wave',
          startMs: 0,
          durationMs,
          loop: true,
        },
      ],
    };

    (updatedAnimationData as any).dialogue = [
      {
        speaker: mainChar.name,
        line: `Look what I found! Let's explore together!`,
        emotion: 'neutral',
        emotionIntensity: 0,
      },
    ];
    (updatedAnimationData as any).characterActions = [
      {
        characterName: mainChar.name,
        action: 'wave',
        pose: 'happy',
        description: `${mainChar.name} waves cheerfully.`,
      },
    ];

    return await (prisma as any).scene.update({
      where: { sceneId },
      data: {
        narration,
        visualPrompt: customPrompt || existingScene.visualPrompt,
        estimatedDurationMs: durationMs,
        endMs: existingScene.startMs + durationMs,
        animationData: updatedAnimationData as any,
      },
    });
  }

  /**
   * Generates and validates structured story data from the active provider.
   */
  public static async generateStructuredStory(
    input: StoryGenerationInput
  ): Promise<StructuredStory> {
    const prompt = this.buildPrompt(input);

    // Attempt 1: Call provider
    const { rawJson } = await StoryProviderFactory.generateStoryJson(prompt, input);

    // Validate and normalize
    const valResult = validateAndNormalizeStory(rawJson, input);
    if (valResult.success && valResult.data) {
      return valResult.data;
    }

    console.warn(
      `[StoryGenerationService] Validation failed on primary output (${valResult.errors?.join(', ')}). Attempting bounded repair...`
    );

    // Attempt 2: Bounded repair prompt
    const repairPrompt = `
The previous JSON story output failed validation with the following errors:
${valResult.errors?.map((e) => `- ${e}`).join('\n')}

Original user request:
${input.topic}

Please output a strictly valid JSON object matching this schema exactly.

CRITICAL DIALOGUE SPEAKER RULES:
- The "narration" field is the narrator/voice-over track. Put voice-over text there, not in the "dialogue" array.
- Every object in "dialogue" is a spoken line delivered by a visible character. Its "characterName" MUST exactly match one of the names in the top-level "characters" array.
- Never set a character's dialogue speaker to "Narrator", "Voice-over", "VO", or an unnamed placeholder. Do not invent a Narrator character.
- Include every dialogue speaker in that scene's "charactersPresent" array and include all characters visibly present in the shot.
- If a scene contains only narration and no character speaks, use an empty "dialogue" array.
- Keep separate dialogue lines for different speakers; never combine all character dialogue into narration.

{
  "title": "string",
  "logline": "string",
  "lesson": "string",
  "targetAudience": "${input.ageGroup || '4-7 years'}",
  "genre": "${input.genre || 'Adventure'}",
  "estimatedDurationSeconds": ${input.desiredDurationSeconds || 60},
  "characters": [
    { "name": "string", "role": "protagonist", "species": "string", "description": "string", "personality": ["string"] }
  ],
  "scenes": [
    {
      "sceneNumber": 1,
      "title": "string",
      "summary": "string",
      "visualDescription": "string",
      "location": "string",
      "timeOfDay": "string",
      "narration": "Voice-over text only",
      "charactersPresent": ["Exact Character Name"],
      "dialogue": [{ "characterName": "Exact Character Name from characters array", "text": "Spoken character line", "emotion": "happy" }],
      "characterActions": [{ "characterName": "string", "action": "walk", "pose": "curious", "description": "string" }],
      "durationSeconds": 15
    }
  ]
}
Return ONLY valid JSON.
`;

    try {
      const repaired = await StoryProviderFactory.generateStoryJson(repairPrompt, input);
      const repairVal = validateAndNormalizeStory(repaired.rawJson, input);
      if (repairVal.success && repairVal.data) {
        return repairVal.data;
      }
    } catch (repairErr) {
      console.warn('[StoryGenerationService] Bounded repair call failed:', repairErr);
    }

    // Graceful fallback to deterministic engine to ensure user gets a valid, complete story
    console.warn('[StoryGenerationService] Falling back to deterministic engine for guaranteed story delivery.');
    const { DeterministicStoryProvider } = await import(
      './providers/deterministic-story.provider.js'
    );
    const deterministic = new DeterministicStoryProvider();
    return deterministic.buildStructuredStory(input);
  }

  /**
   * Constructs the structured generation prompt for AI providers.
   */
  private static buildPrompt(input: StoryGenerationInput): string {
    const ageGroup = input.ageGroup || '4-7 years';
    const duration = input.desiredDurationSeconds || 60;
    const sceneCount = input.sceneCount || (duration <= 30 ? 3 : duration <= 60 ? 4 : 5);
    const genre = input.genre || 'Adventure';
    const language = input.language || 'Hindi';
    const tone = input.tone || 'cheerful and encouraging';

    return `
You are an expert children's animation storyteller and screenwriter.
Create a complete, engaging, age-appropriate story for animated video production.

Story Idea:
${input.topic}

Target Age: ${ageGroup}
Total Duration: ~${duration} seconds
Language: ${language}
Genre: ${genre}
Tone: ${tone}
Desired Scene Count: ${sceneCount} scenes
${input.lesson ? `Lesson / Moral: ${input.lesson}` : 'Lesson: Positive, educational, or heartwarming message'}
${input.contentRestrictions ? `Content Restrictions to Avoid: ${input.contentRestrictions}` : 'No violence, no scary content, no inappropriate themes.'}

Story Quality Requirements:
1. Structure: Clear beginning, middle, and satisfying resolution.
2. Central Character: A recognizable main hero with a clear goal.
3. Visual Richness: Each scene must describe vibrant colors, lighting, location, and character positioning for animation.
4. Actions: Use standard animation actions for characters: 'walk', 'wave', 'jump', or 'idle'.
5. Narration: Clear, expressive lines appropriate for children's voiceover.
6. Dialogue: Short, meaningful character exchanges with emotions ('happy', 'curious', 'excited', 'calm').
7. Speaker attribution is mandatory: every dialogue.characterName must exactly match a name in the top-level characters roster. Never use "Narrator" as a character dialogue speaker or create a Narrator character.
8. For each scene, populate charactersPresent with the exact names of every visible character and every character who speaks. Use an empty dialogue array when only voice-over narration is needed.

You MUST output ONLY a valid JSON object conforming to this exact schema (NO Markdown fences, NO commentary):
{
  "title": "Title of the Story",
  "logline": "One sentence summary of the story.",
  "lesson": "The takeaway lesson of the story.",
  "targetAudience": "${ageGroup}",
  "genre": "${genre}",
  "estimatedDurationSeconds": ${duration},
  "characters": [
    {
      "name": "Hero Name",
      "role": "protagonist",
      "species": "e.g. rabbit, bear, human, robot",
      "description": "Visual appearance and character traits.",
      "personality": ["curious", "brave", "kind"]
    }
  ],
  "scenes": [
    {
      "sceneNumber": 1,
      "title": "Scene 1 Title",
      "summary": "Brief summary of what happens.",
      "visualDescription": "Detailed visual background, lighting, and stage setting.",
      "location": "e.g. Sunny Meadow",
      "timeOfDay": "e.g. Morning",
      "narration": "Voiceover narration spoken for this scene; do not put character dialogue here.",
      "charactersPresent": ["Hero Name"],
      "dialogue": [
        {
          "characterName": "Hero Name",
          "text": "Spoken dialogue line attributed to the visible hero.",
          "emotion": "excited"
        }
      ],
      "characterActions": [
        {
          "characterName": "Hero Name",
          "action": "walk",
          "pose": "curious",
          "description": "Character walks forward looking around."
        }
      ],
      "durationSeconds": ${Math.round(duration / sceneCount)}
    }
  ]
}
`;
  }
}

