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
import { EPIC_PHOTOREAL_TEMPLATE_ID, devotionalScriptHint, isDevotionalTemplateId } from './genres/cinematic-devotional.js';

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
      structuredStory.estimatedDurationSeconds,
      structuredStory.language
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

      // Suggest overlays based on visualDescription and narration (whole-word ASCII matches)
      const combinedText = `${sc.visualDescription || ''} ${sc.narration || ''} ${sc.title || ''}`.toLowerCase();
      const overlays: DraftOverlayItem[] = [];
      const ww = (word: string) => new RegExp(`\\b${word}\\b`).test(combinedText);

      if (ww('sun') || ww('summer') || combinedText.includes('धूप') || combinedText.includes('ग्रीष्म')) {
        overlays.push({ id: randomUUID(), type: 'sunshine_rays', label: 'Sunshine Rays', color: '#fef08a' });
        overlays.push({ id: randomUUID(), type: 'heat_shimmer', label: 'Heat Shimmer', color: '#fde047' });
      }
      if (ww('rain') || ww('monsoon') || combinedText.includes('बारिश') || combinedText.includes('वर्षा') || ww('cloud')) {
        overlays.push({ id: randomUUID(), type: 'rain', label: 'Rain', color: '#38bdf8' });
        overlays.push({ id: randomUUID(), type: 'moving_clouds', label: 'Moving Clouds', color: '#e2e8f0' });
        overlays.push({ id: randomUUID(), type: 'water_splashes', label: 'Water Splashes', color: '#7dd3fc' });
      }
      if (ww('snow') || ww('winter') || combinedText.includes('सर्दी') || combinedText.includes('बर्फ') || ww('fog')) {
        overlays.push({ id: randomUUID(), type: 'snowfall', label: 'Snowfall', color: '#f8fafc' });
        overlays.push({ id: randomUUID(), type: 'fog_mist', label: 'Fog & Mist', color: '#f1f5f9' });
      }
      if (ww('leaf') || ww('leaves') || ww('autumn') || combinedText.includes('पतझड़') || combinedText.includes('शरद')) {
        overlays.push({ id: randomUUID(), type: 'falling_leaves', label: 'Falling Leaves', color: '#f97316' });
      }
      if (ww('bird') || combinedText.includes('पक्षी') || combinedText.includes('चिड़िया')) {
        overlays.push({ id: randomUUID(), type: 'flying_birds', label: 'Flying Birds', color: '#334155' });
      }
      if (ww('butterfly') || combinedText.includes('तितली')) {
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
      structuredStory.estimatedDurationSeconds,
      structuredStory.language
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

    // Write in the current SceneDialogue shape so AudioGenerationService can find it.
    // The old {speaker, line} format is not read by generateAllSceneDialogues.
    const fallbackDialogueId = `dlg-regen-${sceneId}-${Date.now()}`;
    (updatedAnimationData as any).dialogueLines = [
      {
        id: fallbackDialogueId,
        speakerType: 'character',
        characterId: mainChar.id,
        characterName: mainChar.name,
        text: `Look what I found! Let's explore together!`,
        emotion: 'neutral',
        emotionIntensity: 0,
        startMs: 0,
        durationMs: 0,
        visemeCues: [],
        lipSyncMeta: { mode: 'unaligned' },
        audioStatus: 'pending' as const,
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

Please output a strictly valid JSON object matching this schema exactly:
{
  "title": "string",
  "logline": "string",
  "lesson": "string",
  "targetAudience": "${input.ageGroup || 'All ages'}",
  "genre": "${input.genre || 'Adventure'}",
  "estimatedDurationSeconds": ${input.desiredDurationSeconds || 60},
  "characters": [
    { "name": "string", "role": "protagonist", "species": "string", "age": "optional — number string for humans (e.g. 22), omit for animals", "description": "string", "personality": ["string"] }
  ],
  "scenes": [
    {
      "sceneNumber": 1,
      "title": "string",
      "summary": "string",
      "visualDescription": "string",
      "location": "string",
      "timeOfDay": "string",
      "narration": "string",
      "dialogue": [{ "characterName": "string", "text": "string", "emotion": "happy" }],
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
    const ageGroup = input.ageGroup || 'All ages';
    const duration = input.desiredDurationSeconds || 60;
    const sceneCount = input.sceneCount || (duration <= 30 ? 3 : duration <= 60 ? 4 : 5);
    const genre = input.genre || 'Documentary';
    const language = input.language || 'Hindi';
    const tone = input.tone || 'engaging and thoughtful';
    const isChildAudience = /\b[1-9]\b|children|kids|toddler/i.test(ageGroup);

    const templateHints: Record<string, string> = {
      'top-list': `FORMAT — Top N Countdown: Structure exactly ${sceneCount} scenes numbered from ${sceneCount} down to 1. Scene 1 narration should start with "Number ${sceneCount}..." and the final scene should be "Number 1 — the best." Use energetic, punchy narration. The hook should tease "Here are the top ${sceneCount}..."`,
      'did-you-know': `FORMAT — Did You Know / Facts: Structure each scene as a surprising fact. The hook should be a question like "Did you know that...?" Each scene narration should open with a surprising revelation. Number each fact in the narration ("Fact 1:", "Fact 2:", etc.). Keep each fact self-contained.`,
      'quiz-reveal': `FORMAT — Quiz & Reveal: Scene 1 should be the QUESTION — pose it clearly and let viewers think. Scenes 2 to ${sceneCount - 1} can build tension or give hints. The LAST scene must be the dramatic ANSWER reveal. Use narration like "The answer is..." on the final scene. The hook should hook viewers with the question.`,
      'myth-vs-fact': `FORMAT — Myth vs Fact: Each scene should debunk a common myth. Use "panels" arrays with 2 items: label "Myth" (what people wrongly believe) and label "Fact" (the truth). Each scene narration should state the myth then correct it. Use phrases like "Many believe that... but the truth is..."`,
      'comparison': `FORMAT — Comparison: Use "panels" arrays whenever a scene compares two things side by side. Each panel needs a short "label" and an environment-only "backgroundPrompt". You may compare eras, places, options, or before/after states.`,
      'story-time': `FORMAT — Story Time / POV: Write in first-person or close third-person perspective. Create an immersive, cinematic narrative. Use rich atmospheric descriptions in backgroundPrompt. Build emotional tension across scenes. The narration should feel personal and intimate, like someone telling their own story.`,
      'motivation': `FORMAT — Motivational: Each scene should deliver one powerful, stand-alone motivational message or quote. Keep narration short, punchy, and inspiring (1–2 sentences max per scene). Background prompts should be dramatic and visually striking. The hook should be the most powerful line of the whole story.`,
      'mystery': `FORMAT — Mystery / Dark Documentary: Build suspense progressively. Start with an unsettling premise, add clues or revelations in the middle scenes, and end with a twist or resolution. Use dark, atmospheric backgroundPrompts. Narration should be measured and tense. Use rhetorical questions to keep viewers engaged.`,
      'nostalgia-montage': `FORMAT — Nostalgia Montage (Photo Essay): This is a character-free video of Ghibli-style still images with Ken Burns camera movement and Hindi narration. Rules: (1) NO characters, NO characterInstances, NO dialogues arrays — omit them entirely. (2) Each scene MUST have a "backgroundPrompt" in English describing a detailed, Ghibli-style painting of 1990s India — specific objects, warm golden light, hand-painted watercolor feel, no text, no logos, no modern technology. Add "Studio Ghibli style, hand-painted watercolor, warm nostalgic atmosphere, 1990s India" to every backgroundPrompt. (3) Each scene MUST have a "camera" value — cycle through: "zoom-in", "pan-left", "zoom-out", "pan-right". (4) Each scene MUST have a "transition": {"type": "crossfade", "durationMs": 1200}. (5) Narration should be in warm, nostalgic Hindi prose — first-person memories or omniscient narrator. 2–3 sentences max per scene. (6) durationMs should be 6000 per scene (the speech scheduler will extend each scene to match its narration length — never use more than 8000); aim for 12–14 scenes so the finished video runs approximately 2 minutes. (7) Scene "title" should be a short evocative Hindi phrase (3–5 words).`,
    };
    templateHints['moral-story'] = `FORMAT — Moral / Folk Tale (Panchatantra, Jataka, Akbar-Birbal style): Tell one complete tale with a clear beginning, a turning point and an ending. Use 2–3 memorable characters with distinct voices in dialogue. Keep it easy to follow for all ages. The final scene states the moral in one short line (e.g. "सीख: ..."). The hook is a one-line question or situation that makes viewers want the ending.`;
    templateHints['devotional'] = `FORMAT — Devotional / Mythology: Retell a well-known story from Indian mythology, a festival legend or a saint's life, following the widely accepted traditional version — never invent new events for deities or change established details. Tone is respectful, warm and awe-filled; no jokes about deities. Each scene has one clear moment. Background prompts describe grand, luminous temple, sky, river or palace settings in a reverent painterly style (golden light, saffron and deep blue). Narration may open with a short invocation. End with the meaning of the story or a blessing line. Avoid sectarian or political claims.`;
    templateHints['educational'] = `FORMAT — Explainer: Answer one clear question. Scene 1 asks it in under 12 words. Each following scene explains one step or idea with a concrete example or comparison a child could picture. Use simple words; no jargon without explaining it. The last scene sums up the answer in one sentence. Only state facts you are confident are true.`;
    templateHints['poetic-painting'] = `FORMAT — Poetic Oil Painting (Easel Reels): Each scene is a textured oil painting on a wooden artist's easel in a dim studio, preserving empty cloudy canvas space above for captions while portraying a soulful figure, pose, symbolic object, and bottom-edge foreground element directly inside the painting. Rules: (1) NO animated characterInstances or characters array — omit characters entirely so figures remain baked inside the oil painting. (2) Each scene MUST set "backgroundMode": "include_characters" and write "backgroundPrompt" in this exact format: "A photograph of a large textured oil painting on a wooden artist's easel in a dim studio, close-up, shallow depth of field. The painting shows [SUBJECT] [POSE], holding [SYMBOLIC OBJECT] toward the empty space above. [FOREGROUND] fills the bottom edge. Thick impasto oil paint, visible palette-knife strokes, canvas grain, cracked paint texture. Soft cloudy [BACKGROUND COLOR] background, dark [SUBJECT COLOR] figure, one saturated accent color [ACCENT]. Melancholic, poetic, cinematic." (3) Narration should be brief, lyrical lines (1-2 poignant sentences per scene).`;
    const isPainterlyGenre = input.templateId === 'poetic-painting' || input.backgroundMode === 'include_characters' || /poetic\s*paint|oil\s*paint/i.test(genre) || /oil_painting|easel/i.test(input.visualStyle || '');
    const bgModeHint = !input.templateId && input.backgroundMode === 'include_characters'
      ? `BACKGROUND COMPOSITION — INCLUDE CHARACTERS: Write each scene's "backgroundPrompt" as a complete illustrated scene depicting the characters, poses, props, foreground, and setting directly in the artwork (set characters to [] unless dialogue rigs are required).`
      : '';
    const shortFormRules = `SHORT-FORM RULES (apply to every scene): The first sentence of scene 1 is the hook — under 12 words, surprising or emotional, no greetings like "Namaste dosto". One idea per scene. Narration per scene is 1–3 short sentences so each image stays on screen about 4–7 seconds. No filler phrases ("so friends", "as you know"). Facts must be accurate; if unsure, leave it out.`;
    templateHints[EPIC_PHOTOREAL_TEMPLATE_ID] =
      'FORMAT — Photoreal Epic / Mythology: Retell a well-known story from Indian mythology as a photoreal live-action VFX montage — real fur, skin, stone, rain and mist, anamorphic cinematic grade. Each scene is one physical action in a grand ancient setting (mountain kingdom, temple, forest, battlefield, river). Narration may open with a short invocation. End with the meaning of the story or a blessing line. Avoid sectarian or political claims.';
    if (isDevotionalTemplateId(input.templateId) && input.songOnly) {
      templateHints[input.templateId!] = devotionalScriptHint(input.templateId);
    }
    const formatHint = input.templateId ? (templateHints[input.templateId] ?? '') : '';
    const templateHint = formatHint && input.templateId !== 'kids-story' ? `${formatHint}
${shortFormRules}` : (formatHint || bgModeHint);

    return `
You are an expert storyteller and screenwriter for AI Media Studio — a studio that creates animated stories and documentary-style videos for all ages.
Create a complete, engaging story for animated video production.

Story Idea:
${input.topic}

Target Audience: ${ageGroup}
Total Duration: ~${duration} seconds
Language: ${language}
Genre: ${genre}
Tone: ${tone}
Desired Scene Count: ${sceneCount} scenes
${templateHint || 'Comparison tip: If a scene contrasts two or more things (eras, places, before/after, options), include a "panels" array with 2–4 items, each with a short "label" and an environment-only "backgroundPrompt". Otherwise omit "panels".'}
${input.lesson ? `Lesson / Theme: ${input.lesson}` : 'Theme: Informative, thought-provoking, or emotionally resonant.'}
${input.contentRestrictions ? `Content to Avoid: ${input.contentRestrictions}` : isChildAudience ? 'No violence, no scary content, no inappropriate themes.' : 'Avoid gratuitous content; keep it respectful and meaningful.'}

Story Quality Requirements:
1. Structure: Clear beginning, middle, and satisfying resolution.
2. Central Focus: A strong narrative hook — a character, a contrast (past vs present), or a journey.
3. Visual Richness: Each scene must describe colors, lighting, location, and mood for animation.
4. Actions: Use standard animation actions for characters: 'walk', 'wave', 'jump', or 'idle'.
5. Narration: Concrete sensory detail over vague adjectives. No restating the lesson in narration unless explicitly requested.
6. Dialogue:
   - Sound like real people or characters actually talking — short sentences, spoken contractions, no speeches.
   - Each character's personality shapes their words: a shy character uses short hesitant lines; a bold one speaks directly.
   - Show feelings through words and actions instead of naming them. "मुझे डर लग रहा है..." is acceptable once; saying "मैं बहुत खुश हूँ!" on every happy line is not.
   - Allowed emotions: neutral, happy, excited, sad, worried, fearful, curious, calm, serious, angry, surprised, whispering, shouting, reassuring, confused, sleepy.
   - Add "emotionIntensity" (0–40) to each dialogue line; vary it across the story, not all lines at the same level.
   - The story must use more than 3 distinct emotions across its lines — do NOT make everything happy.
   - Sad, worried and fearful lines are allowed at gentle intensity (10–20).
7. Narrator mood: add "narrationEmotion" (from the same list, restricted to: neutral, calm, curious, happy, excited, sad, worried, serious, whispering, reassuring) and "narrationEmotionIntensity" (0–30) to each scene. Vary the narrator's mood to match the scene.
${language.toLowerCase().includes('hindi') ? `
Hindi writing rules:
- Use everyday spoken Hindi: बहुत (not अत्यंत), फिर (not तत्पश्चात), लेकिन/पर (not किंतु), इसलिए (not अतः).
- Do NOT start multiple lines with the same interjection (वाह, अरे, ओह). Use each at most once.
- Do NOT spell out the moral in narration ("इस कहानी से हमें यह सीख मिलती है कि…") unless a lesson was requested.
- Do NOT repeat "दोस्तों" or "प्यारे बच्चों" more than once across the whole story.
- Keep English words in Devanagari (स्कूल, टीचर) but do NOT mix Latin-script English words inside Hindi sentences.
` : ''}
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
      "narration": "Voiceover narration spoken for this scene.",
      "narrationEmotion": "calm",
      "narrationEmotionIntensity": 15,
      "dialogue": [
        {
          "characterName": "Hero Name",
          "text": "Spoken dialogue line.",
          "emotion": "excited",
          "emotionIntensity": 25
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
      "durationSeconds": ${Math.round(duration / sceneCount)},
      "backgroundPrompt": "${isPainterlyGenre ? 'OPTIONAL: complete scene prompt including subjects, poses, props, and impasto painterly style' : 'OPTIONAL: single background image prompt (environment only, no characters)'}",
      "panels": [
        { "label": "Before", "backgroundPrompt": "${isPainterlyGenre ? 'panel 1 scene prompt' : 'environment for panel 1, no characters'}" },
        { "label": "After", "backgroundPrompt": "${isPainterlyGenre ? 'panel 2 scene prompt' : 'environment for panel 2, no characters'}" }
      ]
    }
  ]
}
NOTE: "panels" is optional. Include it only when a scene directly compares two or more things.
NOTE: "backgroundPrompt" and "panels" can coexist; backgroundPrompt falls back to panels[0].backgroundPrompt when absent.
`;
  }
}

