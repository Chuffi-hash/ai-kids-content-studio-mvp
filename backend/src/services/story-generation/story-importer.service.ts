import { SCENE_ILLUSTRATION_TEMPLATES } from '../google-flow/generation-prompt.service.js';
import { parseTransitionText } from './parser/transition-text.js';
import { walkSequencesFromReferences } from '../animation/walk-sequences.js';
import { stageMasterImageUrl } from '../animation/stage-image.js';
import { normalizeVoiceEngine, voiceForEngine, narratorVoiceForEngine, ageToVoiceAge } from '../audio-generation/character-voice.js';
import { facingFromText, planGestureClips, planWalkClip, viewportForAspectRatio } from './movement-intent.js';
import { cameraMovementFromDirection, shotTypeFromDirection } from './camera-intent.js';
import { ENVIRONMENTAL_OVERLAY_TYPES } from '../production-config/video-production-config.service.js';
import {
  StructuredStory,
  StructuredScene,
  StructuredCharacter,
  StructuredDialogue,
  StructuredCharacterAction,
  PersistedStoryResult,
} from './story-generation.types.js';
import { CharacterResolutionService } from './character-resolution.service.js';
import { hasRealDescription, pickReusableCharacter } from './character-identity.js';
import { ScenePreparationService } from './scene-preparation.service.js';
import { StoryPersistenceService } from './story-persistence.service.js';
import { AudioGenerationService } from '../audio-generation/audio-generation.service.js';
import { EducationalOverlay, EducationalOverlayType } from '../animation/educational-overlay.renderer.js';
import { EMOTION_EFFECT_META, EmotionEffectType } from '../animation/emotion-effects.js';
import {
  AspectRatioType,
  CharacterInstance,
  AnimationClip,
  ExpressionCue,
  SceneDialogue,
  VectorSceneData,
  FacialExpression,
  SpeakingDirection,
} from '../animation/vector-animation.engine.js';
import {
  prisma,
  createCharacter,
  getCharactersByName,
  getStoryByStoryId,
  updateStoryMetadata,
  getScenesByStoryId,
  createScene,
  getImagesBySceneId,
  createStory,
} from '../database/database.service.js';
import {
  buildRigFromAppearance,
  CHARACTER_PRESETS,
  DEFAULT_APPEARANCE,
} from '../animation/templates/custom-character-rig.js';
import { calculateSceneDurationForSpeech, estimateSpeechDurationMs } from '../timing/timing.service.js';
import { generateVisemeCues } from '../audio-generation/viseme-generator.js';
import {
  resolveEffectiveLanguage,
  resolveCanonicalVoiceForCharacter,
  normalizeCharacterGender,
  inferCharacterGender,
} from '../audio-generation/language-resolver.service.js';
import { randomUUID } from 'crypto';
import { displayNameFromLook, normalizeCharacterId, type ReferenceCharacter } from './genres/cinematic-devotional.js';

/** A script's referenceCharacters entry, plus the library character created for it at import. */
export type ImportedReferenceCharacter = ReferenceCharacter & { characterId?: string; name?: string };

/** referenceCharacters / scenes[].charactersInShot from an original JSON script (the import form may drop them). */
export function readDevotionalFieldsFromScript(originalScript: unknown): {
  referenceCharacters: ReferenceCharacter[];
  charactersInShot: Array<string[] | undefined>;
} {
  const empty = { referenceCharacters: [], charactersInShot: [] };
  if (!originalScript) return empty;
  let json: any;
  try {
    json = typeof originalScript === 'string' ? JSON.parse(originalScript) : originalScript;
  } catch {
    return empty;
  }
  if (!json || typeof json !== 'object') return empty;
  const story = json.story && typeof json.story === 'object' ? json.story : {};
  const rawRefs = Array.isArray(story.referenceCharacters) ? story.referenceCharacters : json.referenceCharacters;
  const referenceCharacters: ReferenceCharacter[] = Array.isArray(rawRefs)
    ? rawRefs
        .filter((c: any) => c && typeof c === 'object' && String(c.id || '').trim())
        .map((c: any) => ({
          id: normalizeCharacterId(c.id),
          ...(typeof c.image === 'string' && c.image.trim() ? { image: c.image.trim() } : {}),
          look: String(c.look || c.description || '').trim(),
        }))
    : [];
  const rawScenes: any[] = Array.isArray(json.scenes) ? json.scenes : Array.isArray(story.scenes) ? story.scenes : [];
  const charactersInShot = rawScenes.map((sc: any) =>
    Array.isArray(sc?.charactersInShot) ? sc.charactersInShot.map((id: unknown) => normalizeCharacterId(String(id))).filter(Boolean) : undefined,
  );
  return { referenceCharacters, charactersInShot };
}
import {
  IntelligentScriptParser,
  ProductionBreakdownExtractor,
  PromptSynthesizer,
  StoryboardIntermediateRepresentation,
  ProductionBreakdown,
  ProjectLookDNA,
  ScriptWarning,
  ParseScriptOptions,
  DEFAULT_PROJECT_LOOK,
} from './parser/index.js';
import { isNonCharacterProductionLabel, looksLikeProductionInstruction } from './parser/metadata-registry.js';

export interface StoryImportInput {
  rawText: string;
  platform?: string;
  aspectRatio?: string;
  targetAudience?: string;
  title?: string;
  language?: string;
  genre?: string;
  visualStyle?: string;
  topic?: string;
  ageGroup?: string;
  targetDurationSeconds?: number;
  desiredDurationSeconds?: number;
  existingCharacters?: Array<{ id: string; name: string; species?: string; voice?: string; aliases?: string[] }>;
  format?: AspectRatioType;
  templateId?: string;
  voiceEngine?: string;
}

export interface DraftDialogueLine {
  id?: string;
  speakerType?: 'character' | 'narrator';
  characterId?: string;
  characterInstanceId?: string;
  characterName: string;
  text: string;
  lang?: string;
  emotion?: string;
  expression?: string;
  speakingDirection?: string;
  voice?: string;
}

export interface DraftOverlayItem {
  id: string;
  type: string;
  label: string;
  color?: string;
}

export interface DraftStoryboardScene {
  sceneNumber: number;
  title: string;
  summary?: string;
  timeOfDay?: string;
  durationSeconds: number;
  visualPrompt: string;
  backgroundMode?: string;
  paintingSpec?: {
    subject?: string;
    pose?: string;
    symbolicObject?: string;
    foreground?: string;
    backgroundColor?: string;
    subjectColor?: string;
    accentColor?: string;
    mood?: string;
    studioFraming?: boolean;
  };
  narration: string;
  dialogue: DraftDialogueLine[];
  characterActions: Array<{ characterName: string; action: string; description?: string }>;
  charactersPresent?: string[];
  /** Cinematic devotional: referenceCharacters ids painted into this shot. */
  charactersInShot?: string[];
  cameraDirection?: string;
  aspectRatio?: string;
  transition?: string;
  soundEffects?: string[];
  musicCues?: string[];
  captions?: string[];
  onScreenText?: string[];
  weather?: string;
  lighting?: string;
  sceneNotes?: string[];
  pacing?: string;
  panels?: Array<{ label?: string; backgroundPrompt: string }>;
  beats?: Array<{
    mode: 'animated' | 'painted';
    action: string;
    durationSeconds: number;
    camera?: { shotType?: string; movement?: string; angle?: string };
    characterActions?: Array<{ characterName: string; action: string; description?: string }>;
  }>;
  suggestedOverlays: DraftOverlayItem[];
  breakdown?: ProductionBreakdown;
  shots?: any[];
}

export interface DraftStoryboardResult {
  title: string;
  targetDurationSeconds: number;
  language: string;
  logline: string;
  lesson: string;
  characters: Array<{
    id?: string;
    name: string;
    species?: string;
    role?: string;
    voice?: string;
    description?: string;
    aliases?: string[];
  }>;
  scenes: DraftStoryboardScene[];
  look?: ProjectLookDNA;
  warnings?: ScriptWarning[];
  platform?: string;
  aspectRatio?: string;
  targetAudience?: string;
  hook?: string;
  callToAction?: string;
  genre?: string;
  visualStyle?: string;
  templateId?: string;
  backgroundMode?: string;
  originalScript?: string;
  bibles?: StoryboardIntermediateRepresentation['bibles'];
  globalContinuity?: Record<string, any>;
  endScreen?: StoryboardIntermediateRepresentation['endScreen'];
  referenceCharacters?: ImportedReferenceCharacter[];
}

export interface ImportDraftScenesInput {
  storyId: string;
  scenes: DraftStoryboardScene[];
  /** Characters from the parse result, used for gender-aware voice assignment. */
  characters?: Array<{ name: string; gender?: string; description?: string; role?: string; species?: string; age?: string; voiceAge?: string }>;
  importMode: 'replace' | 'append';
  updateStoryMetadata?: boolean;
  title?: string;
  targetDurationSeconds?: number;
  language?: string;
  /** kokoro (default) or fish_audio: voice engine for new characters and the narrator. */
  voiceEngine?: string;
  templateId?: string;
  platform?: string;
  aspectRatio?: string;
  targetAudience?: string;
  hook?: string;
  callToAction?: string;
  logline?: string;
  lesson?: string;
  genre?: string;
  visualStyle?: string;
  backgroundMode?: string;
  ageGroup?: string;
  originalScript?: string;
  look?: ProjectLookDNA;
  bibles?: StoryboardIntermediateRepresentation['bibles'];
  globalContinuity?: Record<string, any>;
  endScreen?: StoryboardIntermediateRepresentation['endScreen'];
  referenceCharacters?: ImportedReferenceCharacter[];
}

export interface CreateStoryFromDraftInput {
  title: string;
  targetDurationSeconds: number;
  language?: string;
  logline?: string;
  lesson?: string;
  genre?: string;
  visualStyle?: string;
  audience?: string;
  topic?: string;
  /** kokoro (default) or fish_audio: voice engine for new characters and the narrator. */
  voiceEngine?: string;
  templateId?: string;
  backgroundMode?: string;
  /** Production metadata from the parsed script, kept so the story matches what was imported. */
  platform?: string;
  aspectRatio?: string;
  targetAudience?: string;
  hook?: string;
  callToAction?: string;
  originalScript?: string;
  look?: ProjectLookDNA;
  bibles?: StoryboardIntermediateRepresentation['bibles'];
  globalContinuity?: Record<string, any>;
  endScreen?: StoryboardIntermediateRepresentation['endScreen'];
  referenceCharacters?: ImportedReferenceCharacter[];
  characters?: Array<{
    id?: string;
    name: string;
    species?: string;
    role?: string;
    voice?: string;
    description?: string;
  }>;
  scenes: DraftStoryboardScene[];
}

export class StoryImporterService {
  /**
   * Master intelligent screenplay & production script parser.
   * Produces a fully validated StoryboardIntermediateRepresentation with semantic AST,
   * source position tracking, production element breakdown, Look DNA, and bibles.
   */
  public static parseIntelligentScript(
    rawText: string,
    options?: ParseScriptOptions,
  ): StoryboardIntermediateRepresentation {
    return IntelligentScriptParser.parse(rawText, options);
  }

  /**
   * Serializes a StoryboardIntermediateRepresentation or DraftStoryboardResult to Fountain screenplay text.
   */
  public static serializeToFountain(irOrDraft: any): string {
    if (irOrDraft && Array.isArray(irOrDraft.scenes)) {
      return IntelligentScriptParser.serializeToFountain(irOrDraft);
    }
    return '';
  }

  /**
   * Serializes a StoryboardIntermediateRepresentation or DraftStoryboardResult to clean production Markdown.
   */
  public static serializeToMarkdown(irOrDraft: any): string {
    if (irOrDraft && Array.isArray(irOrDraft.scenes)) {
      return IntelligentScriptParser.serializeToMarkdown(irOrDraft);
    }
    return '';
  }

  /**
   * Intelligently parses Markdown, Screenplay, Plaintext, or JSON into a StructuredStory.
   */
  public static parseRawStoryText(
    rawText: string,
    options?: {
      language?: string;
      defaultTitle?: string;
      genre?: string;
      visualStyle?: string;
      ageGroup?: string;
      platform?: string;
      aspectRatio?: string;
      targetAudience?: string;
      targetDuration?: number;
      targetDurationSeconds?: number;
      desiredDurationSeconds?: number;
      existingCharacters?: Array<{ id: string; name: string; species?: string; voice?: string; aliases?: string[] }>;
    }
  ): StructuredStory {
    const text = (rawText || '').trim();
    if (!text) {
      throw new Error('Story text cannot be empty');
    }

    // Route JSON, Markdown, Fountain and plain text through the same semantic parser.
    // This keeps strict speaker resolution, cast aliases, ordered action beats and
    // production metadata consistent across draft-import and import-and-persist flows.
    return this.parseMarkdownOrTextStory(text, options);
  }

  /**
   * Full end-to-end import: parses raw script, resolves characters & consistency,
   * generates animation scenes with seasonal overlays, persists to database,
   * and auto-synthesizes Kokoro-82M Hindi/English audio.
   */
  public static async importAndPersistStory(
    input: StoryImportInput
  ): Promise<PersistedStoryResult> {
    const language = input.language || 'Hindi';
    const structuredStory = this.parseRawStoryText(input.rawText, {
      language,
      defaultTitle: input.title,
      genre: input.genre,
      visualStyle: input.visualStyle,
      ageGroup: input.ageGroup,
      targetDurationSeconds: input.targetDurationSeconds,
      desiredDurationSeconds: input.desiredDurationSeconds,
      existingCharacters: input.existingCharacters,
      platform: input.platform,
      aspectRatio: input.aspectRatio,
      targetAudience: input.targetAudience || input.ageGroup,
    });

    // 1. Resolve Characters & Consistency
    const { resolvedCharacters, characterMapByName } =
      await CharacterResolutionService.resolveStoryCharacters(
        structuredStory.characters,
        []
      );

    // 2. Reconcile scene dialogue and action names against resolved characters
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

    // 4. Inject auto-detected weather / lighting educational overlays and format variant if set
    for (let i = 0; i < preparedScenes.length; i++) {
      const prepScene = preparedScenes[i];
      const sourceStructured = structuredStory.scenes[i];
      const detectedOverlays = this.detectOverlaysForScene(
        sourceStructured?.visualDescription || '',
        sourceStructured?.title || '',
        prepScene.estimatedDurationMs || 6000
      );

      if (prepScene.animationData) {
        if (input.format) {
          prepScene.animationData.activeFormat = input.format;
        }
        if (detectedOverlays.length > 0) {
          const existing = prepScene.animationData.overlays || [];
          prepScene.animationData.overlays = [...existing, ...detectedOverlays];
        }
      }
    }

    // 5. Persist Story, Characters, and Scenes inside an atomic transaction
    const persistedResult = await StoryPersistenceService.persistNewStory(
      structuredStory,
      preparedScenes,
      resolvedCharacters,
      {
        topic: input.topic || structuredStory.title,
        language,
        genre: input.genre || structuredStory.genre,
        visualStyle: input.visualStyle || 'Storybook',
        ageGroup: input.ageGroup || structuredStory.targetAudience,
        templateId: input.templateId,
      }
    );

    // 6. Auto-generate dialogue audio files via Kokoro-82M (best effort)
    try {
      const audioGen = new AudioGenerationService();
      await audioGen.generateAllStoryDialogues(persistedResult.storyId);
    } catch (err) {
      console.warn('[StoryImporter] Initial dialogue audio generation notice:', err);
    }

    return persistedResult;
  }

  /**
   * Normalizes a JSON story payload into the StructuredStory schema.
   */
  private static normalizeParsedJsonStory(
    parsed: any,
    options?: {
      language?: string;
      defaultTitle?: string;
      genre?: string;
      visualStyle?: string;
      ageGroup?: string;
      platform?: string;
      aspectRatio?: string;
      targetAudience?: string;
    }
  ): StructuredStory {
    const characters: StructuredCharacter[] = Array.isArray(parsed.characters)
      ? parsed.characters.map((c: any) => ({
          name: c.name || 'Character',
          role: c.role || 'protagonist',
          species: c.species || (c.name?.toLowerCase().includes('earth') ? 'earth' : 'human'),
          description: c.description || `${c.name || 'Character'} in the story`,
          personality: c.personality || 'friendly and helpful',
        }))
      : [];

    const scenes: StructuredScene[] = (parsed.scenes || []).map((s: any, idx: number) => {
      const dialogue: StructuredDialogue[] = Array.isArray(s.dialogue)
        ? s.dialogue.map((d: any) => ({
            id: d.id,
            speakerType: d.speakerType,
            characterId: d.characterId,
            characterInstanceId: d.characterInstanceId,
            characterName: (d.characterName || d.speaker || '').trim(),
            text: d.text || '',
            lang: d.lang,
            voice: d.voice,
            emotion: d.emotion || 'neutral',
            facialExpression: d.expression || d.facialExpression,
            speakingDirection: d.speakingDirection,
          }))
        : [];

      return {
        sceneNumber: s.sceneNumber || idx + 1,
        title: s.title || `Scene ${idx + 1}`,
        summary: s.summary || s.narration || '',
        visualDescription: s.visualDescription || s.visualPrompt || s.visual || '',
        location: s.location || 'Landscape',
        timeOfDay: s.timeOfDay || 'Day',
        narration: s.narration || '',
        dialogue,
        characterActions: Array.isArray(s.characterActions) ? s.characterActions : [],
        charactersPresent: Array.isArray(s.charactersPresent)
          ? s.charactersPresent.map((value: any) => typeof value === 'string' ? value : value?.name).filter(Boolean)
          : Array.isArray(s.characters)
            ? s.characters.map((value: any) => typeof value === 'string' ? value : value?.name).filter(Boolean)
            : [],
        cameraDirection: typeof s.camera === 'string'
          ? s.camera
          : s.camera?.direction || s.camera?.movement || s.camera?.angle || s.cameraDirection,
        transition: s.transition || s.transitionOut,
        soundEffects: Array.isArray(s.soundEffects) ? s.soundEffects : [],
        musicCues: Array.isArray(s.musicCues) ? s.musicCues : (s.music ? [s.music] : []),
        captions: Array.isArray(s.captions) ? s.captions : (s.openingCaption ? [s.openingCaption] : []),
        onScreenText: Array.isArray(s.onScreenText) ? s.onScreenText : (s.subtitles ? [s.subtitles] : []),
        weather: s.weather,
        lighting: s.lighting,
        sceneNotes: Array.isArray(s.notes) ? s.notes : (s.notes ? [s.notes] : []),
        pacing: s.pacing,
        durationSeconds: Number(s.durationSeconds) > 0 ? Number(s.durationSeconds) : Math.max(4, Math.round((s.narration?.length || 20) / 12)),
        // Pass beats through; characterId → characterName resolution happens in the import step
        ...(Array.isArray(s.beats) ? {
          beats: s.beats.map((b: any) => ({
            mode: b.mode === 'painted' ? 'painted' as const : 'animated' as const,
            action: String(b.action || ''),
            durationSeconds: typeof b.durationSeconds === 'number' ? b.durationSeconds : 2,
            camera: b.camera ? { shotType: b.camera.shotType, movement: b.camera.movement, angle: b.camera.angle } : undefined,
            characterActions: Array.isArray(b.characterActions) ? b.characterActions : undefined,
          }))
        } : {}),
      };
    });

    return {
      title: parsed.title || options?.defaultTitle || 'Imported Story',
      logline: parsed.logline || parsed.topic || 'A wonderful educational story for young learners.',
      lesson: parsed.lesson || 'Understanding our beautiful world.',
      targetAudience: parsed.targetAudience || options?.targetAudience || options?.ageGroup || 'All ages',
      genre: parsed.genre || options?.genre || 'Educational',
      estimatedDurationSeconds: scenes.reduce((acc, s) => acc + s.durationSeconds, 0),
      characters,
      scenes,
      platform: parsed.platform || options?.platform,
      aspectRatio: parsed.aspectRatio || parsed.aspect_ratio || options?.aspectRatio,
      hook: parsed.hook || parsed.openingHook,
      callToAction: parsed.callToAction || parsed.cta,
    };
  }

  /**
   * Parses Markdown or Screenplay formatted scripts by delegating to the unified
   * intelligent parser and mapping the draft result into a StructuredStory.
   */
  private static parseMarkdownOrTextStory(
    text: string,
    options?: {
      language?: string;
      defaultTitle?: string;
      genre?: string;
      visualStyle?: string;
      ageGroup?: string;
      platform?: string;
      aspectRatio?: string;
      targetAudience?: string;
      targetDuration?: number;
      targetDurationSeconds?: number;
      desiredDurationSeconds?: number;
      existingCharacters?: Array<{ id: string; name: string; species?: string; voice?: string; aliases?: string[] }>;
    }
  ): StructuredStory {
    const draft = this.parseScriptForDraft(text, {
      language: options?.language,
      defaultTitle: options?.defaultTitle,
      targetDuration: options?.targetDuration,
      targetDurationSeconds: options?.targetDurationSeconds,
      desiredDurationSeconds: options?.desiredDurationSeconds,
      genre: options?.genre,
      platform: options?.platform,
      aspectRatio: options?.aspectRatio,
      existingCharacters: options?.existingCharacters,
      targetAudience: options?.targetAudience || options?.ageGroup,
    });

    const characters: StructuredCharacter[] = draft.characters.map((c) => ({
      name: c.name,
      role: (c.role as any) || (c.name.toLowerCase().includes('earth') ? 'protagonist' : 'companion'),
      species: c.species || (c.name.toLowerCase().includes('earth') ? 'earth' : 'human'),
      description: c.description || `${c.name} in the story`,
      personality: 'friendly and expressive',
    }));

    const structuredScenes: StructuredScene[] = draft.scenes.map((s) => ({
      sceneNumber: s.sceneNumber,
      title: s.title,
      summary: s.summary || s.visualPrompt || s.title,
      visualDescription: s.visualPrompt,
      location: s.breakdown?.locations?.[0] || 'Landscape',
      timeOfDay: s.timeOfDay || 'Day',
      narration: s.narration || '',
      dialogue: s.dialogue.map((d) => ({
        id: d.id,
        speakerType: d.speakerType,
        characterId: d.characterId,
        characterInstanceId: d.characterInstanceId,
        characterName: d.characterName,
        text: d.text,
        lang: d.lang,
        voice: d.voice,
        emotion: d.emotion || 'cheerful',
        facialExpression: d.expression,
        speakingDirection: d.speakingDirection,
      })),
      characterActions: s.characterActions || [],
      charactersPresent: s.charactersPresent || [],
      cameraDirection: s.cameraDirection,
      aspectRatio: s.aspectRatio || draft.aspectRatio,
      transition: s.transition,
      soundEffects: s.soundEffects || [],
      musicCues: s.musicCues || [],
      captions: s.captions || [],
      onScreenText: s.onScreenText || [],
      weather: s.weather,
      lighting: s.lighting,
      sceneNotes: s.sceneNotes || [],
      pacing: s.pacing,
      ...(s.panels ? { panels: s.panels } : {}),
      durationSeconds: s.durationSeconds,
    }));

    return {
      title: draft.title || options?.defaultTitle || 'Imported Story',
      logline: draft.logline || 'An inspiring journey exploring the beauty of nature and seasons.',
      lesson: draft.lesson || 'Understanding our beautiful world.',
      targetAudience: draft.targetAudience || options?.targetAudience || options?.ageGroup || 'All ages',
      genre: options?.genre || 'Educational',
      estimatedDurationSeconds: draft.targetDurationSeconds || structuredScenes.reduce((acc, s) => acc + s.durationSeconds, 0),
      characters,
      scenes: structuredScenes,
      platform: draft.platform,
      aspectRatio: draft.aspectRatio,
      hook: draft.hook,
      callToAction: draft.callToAction,
    };
  }

  /**
   * Intelligently detects and generates EducationalOverlay items
   * based on scene visual keywords (weather, lighting, educational markers).
   */
  public static detectOverlaysForScene(
    visualPrompt: string,
    title: string,
    durationMs: number,
    explicitEffects?: string[]
  ): EducationalOverlay[] {
    // When the script explicitly lists visual effects, trust those and add nothing extra
    if (explicitEffects && explicitEffects.length > 0) return [];

    const combined = `${visualPrompt} ${title}`.toLowerCase();
    const overlays: EducationalOverlay[] = [];
    // Whole-word match for single ASCII words (prevents "grain" → rain, "fall" → "rainfall", etc.)
    const ww = (word: string) => new RegExp(`\\b${word}\\b`).test(combined);

    // Summer / Sunshine / Sun rays
    if (ww('sun') || ww('summer') || combined.includes('धूप') || combined.includes('ग्रीष्म')) {
      overlays.push({
        id: `overlay-sun-${randomUUID().slice(0, 6)}`,
        type: 'sunshine_rays',
        startMs: 0,
        durationMs,
        x: 0,
        y: 0,
        color: '#fef08a',
        layerPosition: 'below_characters',
      });
      overlays.push({
        id: `overlay-heat-${randomUUID().slice(0, 6)}`,
        type: 'heat_shimmer',
        startMs: 500,
        durationMs: durationMs - 500,
        x: 640,
        y: 540,
        color: '#fde047',
        layerPosition: 'below_characters',
      });
    }

    // Rain / Monsoon / Clouds / Water
    if (ww('rain') || ww('monsoon') || combined.includes('बारिश') || combined.includes('वर्षा') || ww('cloud')) {
      overlays.push({
        id: `overlay-rain-${randomUUID().slice(0, 6)}`,
        type: 'rain',
        startMs: 0,
        durationMs,
        x: 0,
        y: 0,
        color: '#38bdf8',
        layerPosition: 'above_characters',
      });
      overlays.push({
        id: `overlay-clouds-${randomUUID().slice(0, 6)}`,
        type: 'moving_clouds',
        startMs: 0,
        durationMs,
        x: 0,
        y: 120,
        color: '#e2e8f0',
        layerPosition: 'below_characters',
      });
      overlays.push({
        id: `overlay-splash-${randomUUID().slice(0, 6)}`,
        type: 'water_splashes',
        startMs: 800,
        durationMs: durationMs - 800,
        x: 640,
        y: 620,
        color: '#7dd3fc',
        layerPosition: 'above_characters',
      });
    }

    // Winter / Snow / Cold / Fog
    if (ww('snow') || ww('winter') || combined.includes('सर्दी') || combined.includes('बर्फ') || ww('fog')) {
      overlays.push({
        id: `overlay-snow-${randomUUID().slice(0, 6)}`,
        type: 'snowfall',
        startMs: 0,
        durationMs,
        x: 0,
        y: 0,
        color: '#f8fafc',
        layerPosition: 'above_characters',
      });
      overlays.push({
        id: `overlay-fog-${randomUUID().slice(0, 6)}`,
        type: 'fog_mist',
        startMs: 400,
        durationMs: durationMs - 400,
        x: 640,
        y: 550,
        color: '#f1f5f9',
        layerPosition: 'below_characters',
      });
    }

    // Autumn / Leaves / Wind / Birds
    if (ww('autumn') || ww('fall') || ww('leaves') || combined.includes('पतझड़') || ww('wind')) {
      overlays.push({
        id: `overlay-leaves-${randomUUID().slice(0, 6)}`,
        type: 'falling_leaves',
        startMs: 0,
        durationMs,
        x: 0,
        y: 0,
        color: '#f97316',
        layerPosition: 'above_characters',
      });
      overlays.push({
        id: `overlay-birds-${randomUUID().slice(0, 6)}`,
        type: 'flying_birds',
        startMs: 600,
        durationMs: durationMs - 600,
        x: 0,
        y: 140,
        color: '#334155',
        layerPosition: 'below_characters',
      });
    }

    // Butterflies / Garden / Spring
    if (combined.includes('butterfl') || ww('spring') || ww('garden') || combined.includes('बसंत') || combined.includes('तितली')) {
      overlays.push({
        id: `overlay-butterfly-${randomUUID().slice(0, 6)}`,
        type: 'butterflies',
        startMs: 400,
        durationMs: durationMs - 400,
        x: 640,
        y: 450,
        color: '#f43f5e',
        layerPosition: 'above_characters',
      });
    }

    return overlays;
  }

  /**
   * Intelligently parses Markdown, Plaintext, or Screenplay scripts into an editable DraftStoryboardResult.
   * Handles Devanagari Hindi, em-dashes, rich metadata extraction, separated narration vs dialogue,
   * actions, expressions, and overlays with 100% precision.
   */
  public static parseScriptForDraft(
    rawText: string,
    options?: {
      language?: string;
      defaultTitle?: string;
      targetDuration?: number;
      targetDurationSeconds?: number;
      desiredDurationSeconds?: number;
      genre?: string;
      platform?: string;
      aspectRatio?: string;
      targetAudience?: string;
      existingCharacters?: Array<{ id: string; name: string; species?: string; voice?: string; aliases?: string[] }>;
    }
  ): DraftStoryboardResult {
    const text = (rawText || '').trim();
    if (!text) {
      throw new Error('Script text cannot be empty');
    }

    const effectiveDuration = [options?.targetDurationSeconds, options?.desiredDurationSeconds, options?.targetDuration].find(
      (d) => typeof d === 'number' && Number.isFinite(d) && d > 0
    );

    const ir = IntelligentScriptParser.parse(text, {
      language: options?.language,
      defaultTitle: options?.defaultTitle,
      targetDuration: effectiveDuration,
      targetDurationSeconds: effectiveDuration,
      existingCharacters: options?.existingCharacters,
      genre: options?.genre,
      platform: options?.platform,
      aspectRatio: options?.aspectRatio,
      targetAudience: options?.targetAudience,
    });

    return IntelligentScriptParser.adaptIRToDraftStoryboardResult(ir);
  }

  /**
   * Commits reviewed/edited draft storyboard scenes into the database
   * for an existing story without triggering automated media generation.
   *
   * Creates real editable scenes, character instances, dialogue lines with Hindi voices,
   * expressions, educational overlays, but leaves imageUrl/audioUrl/videoUrl null so the user
   * can review, generate backgrounds and audio, and assemble independently.
   */
  public static async importDraftScenesToStory(
    input: ImportDraftScenesInput
  ): Promise<any[]> {
    const { storyId, scenes: draftScenes, importMode, updateStoryMetadata: shouldUpdateMeta, title, targetDurationSeconds, language } = input;

    const story = await getStoryByStoryId(storyId);
    if (!story) {
      throw new Error(`Story not found: ${storyId}`);
    }
    const scriptDevotional = readDevotionalFieldsFromScript(input.originalScript);
    const referenceCharacters: ImportedReferenceCharacter[] =
      input.referenceCharacters?.length ? input.referenceCharacters : scriptDevotional.referenceCharacters;

    const isHindi = language ? language.toLowerCase().includes('hi') : true;
    const voiceEngine = normalizeVoiceEngine(input.voiceEngine);
    const voiceLang: 'hi' | 'en' = isHindi ? 'hi' : 'en';
    // Build name->gender, name->age, name->voiceAge maps from declared characters
    const charGenderMap = new Map<string, import('../audio-generation/language-resolver.service.js').CharacterGender>();
    const charAgeMap = new Map<string, string>();
    const charVoiceAgeMap = new Map<string, string>();
    const charDescriptionMap = new Map<string, string>();
    let narratorGender: import('../audio-generation/language-resolver.service.js').CharacterGender | undefined;
    for (const ch of (input.characters || [])) {
      const cName = String(ch.name || '').trim();
      const cGender = normalizeCharacterGender(ch.gender) ?? inferCharacterGender(ch.name, ch.description);
      if (cName && cGender) charGenderMap.set(cName.toLowerCase(), cGender);
      if (cName && ch.age) charAgeMap.set(cName.toLowerCase(), String(ch.age));
      if (cName && (ch as any).voiceAge) charVoiceAgeMap.set(cName.toLowerCase(), String((ch as any).voiceAge));
      const cleanedCharName = cleanSpeakerName(cName);
      if (cleanedCharName && ch.description) charDescriptionMap.set(cleanedCharName.toLowerCase(), ch.description);
      // Capture narrator gender so the narrator voice matches the script's intent
      if (cGender && (cName.toLowerCase() === 'narrator' || cName === 'सूत्रधार' || cName === 'कथावाचक')) {
        narratorGender = cGender;
      }
    }
    // Narrator first, using script-declared gender (female default). Children/elders get their
    // age-matched variant before adults, so pass voiceAge to voiceForEngine when present.
    const takenVoices = new Set<string>();
    const narratorKokoro = resolveCanonicalVoiceForCharacter('Narrator', voiceLang, narratorGender);
    const narratorVoice = narratorVoiceForEngine(voiceEngine, narratorKokoro, voiceLang, takenVoices,
      Array.from(charGenderMap, ([name, gender]) => ({
        kokoroVoiceId: resolveCanonicalVoiceForCharacter(name, voiceLang, gender),
        age: charAgeMap.get(name),
        voiceAge: charVoiceAgeMap.get(name),
      })));

    // 1. Resolve character names (excluding reserved metadata keys, production labels, and Narrator)
    const charNamesSet = new Set<string>();
    for (const sc of draftScenes) {
      if (Array.isArray((sc as any).charactersPresent)) {
        for (const cp of (sc as any).charactersPresent) {
          const cleaned = cleanSpeakerName(cp);
          if (
            cleaned &&
            !isReservedMetadataKey(cleaned) &&
            cleaned.toLowerCase() !== 'narrator' &&
            cleaned !== 'सूत्रधार' &&
            cleaned !== 'कथावाचक'
          ) {
            charNamesSet.add(cleaned);
          }
        }
      }
      for (const d of sc.dialogue || []) {
        if ((d as any).speakerType === 'narrator') continue;
        if (d.characterName) {
          const cleaned = cleanSpeakerName(d.characterName);
          if (
            cleaned &&
            !isReservedMetadataKey(cleaned) &&
            cleaned.toLowerCase() !== 'narrator' &&
            cleaned !== 'सूत्रधार' &&
            cleaned !== 'कथावाचक'
          ) {
            charNamesSet.add(cleaned);
          }
        }
      }
      for (const a of sc.characterActions || []) {
        if (a.characterName) {
          const cleaned = cleanSpeakerName(a.characterName);
          if (
            cleaned &&
            !isReservedMetadataKey(cleaned) &&
            cleaned.toLowerCase() !== 'narrator' &&
            cleaned !== 'सूत्रधार' &&
            cleaned !== 'कथावाचक'
          ) {
            charNamesSet.add(cleaned);
          }
        }
      }
    }

    // Priority: children/elders claim age-matched Edge variants before adults.
    // Map voiceAge names to priority numbers (lower = earlier).
    const VOICE_AGE_PRIORITY: Record<string, number> = { child: 0, elder: 1, teen: 2, adult: 3 };
    const getCharPriority = (name: string): number => {
      const va = charVoiceAgeMap.get(name.toLowerCase());
      if (va) return VOICE_AGE_PRIORITY[va] ?? 4;
      return VOICE_AGE_PRIORITY[ageToVoiceAge(charAgeMap.get(name.toLowerCase())) ?? ''] ?? 4;
    };
    const sortedCharNames = Array.from(charNamesSet).sort((a, b) => getCharPriority(a) - getCharPriority(b));

    const runInTransaction = async (fn: (tx: any) => Promise<any>) => {
      if (typeof (prisma as any)?.$transaction === 'function') {
        return (prisma as any).$transaction(fn);
      }
      return fn(prisma);
    };

    return await runInTransaction(async (tx: any) => {
      // Read before replace mode removes the links, so a re-import keeps this story's characters.
      const ownCharacterIds: string[] = (await tx.storyCharacter.findMany({
        where: { storyId },
        select: { characterId: true },
      })).map((link: any) => link.characterId);

      // 2. In replace mode, clean up old scenes, links, and unshared orphaned characters
      if (importMode === 'replace') {
        const oldScenes = await tx.scene.findMany({
          where: { storyId },
          select: { sceneId: true },
        });
        const oldSceneIds = oldScenes.map((s: any) => s.sceneId);
        if (oldSceneIds.length > 0) {
          await tx.image.deleteMany({ where: { sceneId: { in: oldSceneIds } } });
          await tx.sceneVersion.deleteMany({ where: { sceneId: { in: oldSceneIds } } });
          await tx.scene.deleteMany({ where: { storyId } });
        }

        const existingLinks = await tx.storyCharacter.findMany({
          where: { storyId },
          select: { characterId: true },
        });

        // Reference characters of a devotional script were linked just before this import; keep them.
        const keepCharacterIds = referenceCharacters
          .map((r) => r.characterId)
          .filter((id): id is string => typeof id === 'string' && id.length > 0);
        await tx.storyCharacter.deleteMany({
          where: keepCharacterIds.length ? { storyId, characterId: { notIn: keepCharacterIds } } : { storyId },
        });

        // Only delete character record if no other story references it
        for (const link of existingLinks) {
          if (keepCharacterIds.includes(link.characterId)) continue;
          const otherLinksCount = await tx.storyCharacter.count({
            where: { characterId: link.characterId },
          });
          if (otherLinksCount === 0) {
            const charRec = await tx.character.findUnique({
              where: { id: link.characterId },
              select: { name: true },
            });
            const stillNeeded = charRec && Array.from(charNamesSet).some(
              (cn) => cn.toLowerCase() === charRec.name.toLowerCase()
            );
            if (!stillNeeded) {
              await tx.character.deleteMany({ where: { id: link.characterId } });
            }
          }
        }

        const ghostNames = [
          'Duration',
          'Background Prompt',
          'Opening Caption',
          'Earth Speaking Emotion',
          'Earth Facial Expression',
          'Character Action',
          'Character Actions',
          'Suggested Facial Expressions',
          'Suggested Facial Expression',
          'Facial Expression',
          'Facial Expressions',
          'Suggested Character Emotions',
          'Suggested Emotions',
          'Suggested Emotion',
          'Suggested Overlays',
          'Closing Dialogue',
          'Visual Prompt',
          'Narration',
        ];
        try {
          const ghostChars = await tx.character.findMany({
            where: { name: { in: ghostNames } },
            select: { id: true },
          });
          if (ghostChars.length > 0) {
            const ghostIds = ghostChars.map((c: any) => c.id);
            await tx.storyCharacter.deleteMany({ where: { characterId: { in: ghostIds } } });
            await tx.character.deleteMany({ where: { id: { in: ghostIds } } });
          }
        } catch (err) {
          console.warn('[StoryImporter] Ghost character cleanup notice:', err);
        }
      }

      // 3. Resolve and link characters (sorted: children/elders first so they claim age variants)
      const resolvedCharsMap = new Map<string, any>();
      const allLinkedChars: any[] = [];
      // The parser matches by name alone, so a draft line can carry another story's character ID.
      const sameNameIdToChar = new Map<string, any>();
      // Track story-level voice assignments for plan item 3 (save to visualBible)
      const storyCharacterVoices: Record<string, { voiceId: string; provider: string }> = {};
      // Cast list: saved to scriptProduction so PATCH audio-prefs can re-derive voices when engine changes.
      const characterCast: Record<string, { kokoroVoiceId: string; age?: string; voiceAge?: string }> = {};

      for (const name of sortedCharNames) {
        const lower = name.toLowerCase();

        // Always compute an engine voice (new and existing chars both get story-level voices).
        const charGender = charGenderMap.get(lower) ?? inferCharacterGender(name);
        const charVoiceAge = charVoiceAgeMap.get(lower) as 'child' | 'teen' | 'adult' | 'elder' | undefined;
        const charKokoroId = resolveCanonicalVoiceForCharacter(name, voiceLang, charGender);
        const engineVoice = voiceForEngine(voiceEngine, charKokoroId, voiceLang, takenVoices, charAgeMap.get(lower), charVoiceAge);

        const sameNameCharacters = await tx.character.findMany({
          where: {
            name: {
              equals: name.trim(),
              mode: 'insensitive',
            },
          },
          orderBy: { createdAt: 'asc' },
        });
        const scriptDescription = charDescriptionMap.get(lower);
        let charRecord: any = pickReusableCharacter(name, scriptDescription, sameNameCharacters, ownCharacterIds);
        if (!charRecord) {
          const isEarth = lower === 'earth' || lower === 'terra' || lower === 'धरती' || lower === 'पृथ्वी' || name.includes('पृथ्वी') || name.includes('धरती');
          const isPip = lower === 'pip' || lower.startsWith('pip ');
          const isMaya = lower === 'maya' || lower.startsWith('maya ');
          const isSparky = lower === 'sparky' || lower.startsWith('sparky ');
          const isSammy = lower === 'sammy' || lower.startsWith('sammy ');

          // charGender / engineVoice already computed above
          const voiceConfig = {
            voiceId: engineVoice.voiceId,
            provider: engineVoice.provider,
            lang: isHindi ? 'hi' : 'en',
            speed: 1.0,
            style: 'cheerful',
            effect: 'normal',
          };

          let app: any;
          let species = 'human';
          let personality = 'Friendly and curious';
          let distinctiveFeatures = 'Storybook character';

          if (isEarth) {
            app = {
              ...CHARACTER_PRESETS.earth.appearance,
              voiceConfig,
            };
            species = 'earth';
            personality = 'Smiling, wise living planet';
            distinctiveFeatures = 'Planet Earth continents';
          } else if (isPip) {
            app = {
              ...CHARACTER_PRESETS.bear_cub.appearance,
              voiceConfig,
            };
            species = 'bear';
            personality = 'Curious and playful bear cub';
            distinctiveFeatures = 'Bear ears and honey golden fur';
          } else if (isSparky) {
            app = {
              ...CHARACTER_PRESETS.robot.appearance,
              voiceConfig,
            };
            species = 'robot';
            personality = 'Inventive and energetic robot';
            distinctiveFeatures = 'Metallic body and glowing eyes';
          } else if (isMaya) {
            app = {
              ...CHARACTER_PRESETS.kid_girl.appearance,
              voiceConfig,
            };
            species = 'human';
            personality = 'Bright and imaginative young girl';
            distinctiveFeatures = 'Ponytail and pink hoodie';
          } else if (isSammy) {
            app = {
              ...CHARACTER_PRESETS.kid_boy.appearance,
              voiceConfig,
            };
            species = 'human';
            personality = 'Adventurous and cheerful young boy';
            distinctiveFeatures = 'Star shirt and sneakers';
          } else {
            // A family title makes the name a person's nickname: "उल्लू दादाजी" is a grandfather.
            const isFamilyTitle = /(?:दादा|दादी|नाना|नानी|चाचा|चाची|मामा|मामी|मौसी|बुआ|भैया|दीदी|ताऊ|ताई|अंकल|आंटी)|\b(?:grand(?:pa|ma|father|mother)|uncle|aunt(?:y|ie)?|mr|mrs|miss|teacher|ji)\b/iu.test(lower);
            const isBearSpecies = !isFamilyTitle && (lower.includes('bear') || lower.includes('भालू'));
            const isRobotSpecies = !isFamilyTitle && (lower.includes('robot') || lower.includes('रोबोट'));
            const isOwlSpecies = !isFamilyTitle && (lower.includes('owl') || lower.includes('उल्लू'));
            species = isBearSpecies ? 'bear' : isRobotSpecies ? 'robot' : isOwlSpecies ? 'animal' : 'human';
            app = {
              ...DEFAULT_APPEARANCE,
              species,
              voiceConfig,
            };
          }

          charRecord = await tx.character.create({
            data: {
              id: randomUUID(),
              name,
              species,
              personality,
              visualDescription: hasRealDescription(name, scriptDescription)
                ? scriptDescription
                : `${name} the character in the story`,
              distinctiveFeatures,
              canonicalAppearance: app,
            },
          });
        }

        for (const sameName of sameNameCharacters) sameNameIdToChar.set(sameName.id, charRecord);
        resolvedCharsMap.set(lower, charRecord);
        allLinkedChars.push(charRecord);
        // Record this story's voice assignment (beats shared character record in audio generation)
        if (charRecord?.id) {
          storyCharacterVoices[charRecord.id] = { voiceId: engineVoice.voiceId, provider: engineVoice.provider };
          // Save cast so PATCH audio-prefs can re-derive voices for a different engine.
          const castEntry: { kokoroVoiceId: string; age?: string; voiceAge?: string } = { kokoroVoiceId: charKokoroId };
          const charAge = charAgeMap.get(lower);
          if (charAge) castEntry.age = charAge;
          const charVoiceAgeStr = charVoiceAgeMap.get(lower);
          if (charVoiceAgeStr) castEntry.voiceAge = charVoiceAgeStr;
          characterCast[charRecord.id] = castEntry;
        }

        const existingLink = await tx.storyCharacter.findFirst({
          where: { storyId, characterId: charRecord.id },
        });
        if (!existingLink) {
          await tx.storyCharacter.create({
            data: {
              id: randomUUID(),
              storyId,
              characterId: charRecord.id,
            },
          });
        }
      }

      // 4. Determine ordering and starting timestamps
      let runningTimeMs = 0;
      let startOrder = 1;
      let startNumber = 1;

      if (importMode === 'replace') {
        runningTimeMs = 0;
        startOrder = 1;
        startNumber = 1;
      } else {
        const existingScenes = await tx.scene.findMany({
          where: { storyId, deletedAt: null },
          orderBy: { order: 'asc' },
        });
        if (existingScenes.length > 0) {
          const last = existingScenes[existingScenes.length - 1];
          runningTimeMs = last.endMs || 0;
          const maxOrder = Math.max(...existingScenes.map((s: any) => s.order || 0));
          const maxNumber = Math.max(...existingScenes.map((s: any) => s.number || 0));
          startOrder = maxOrder + 1;
          startNumber = maxNumber + 1;
        }
      }

      // 5. Create real scenes in database
      for (let i = 0; i < draftScenes.length; i++) {
        // A scene without its own format uses the story's (a 9:16 script must not become 16:9).
        const draft = { ...draftScenes[i], aspectRatio: draftScenes[i].aspectRatio || input.aspectRatio };
        const sceneNum = startNumber + i;
        const order = startOrder + i;
        const durationSeconds = draft.durationSeconds || 10;
        let durationMs = Math.max(2000, durationSeconds * 1000);
        const startMs = runningTimeMs;
        let endMs = startMs + durationMs;

        // Identify scene characters
        const sceneCharRecords: any[] = [];
        const sceneCharNames = new Set<string>();
        if (Array.isArray((draft as any).charactersPresent)) {
          for (const cp of (draft as any).charactersPresent) {
            const cl = cleanSpeakerName(cp);
            if (
              cl &&
              !isReservedMetadataKey(cl) &&
              cl.toLowerCase() !== 'narrator' &&
              cl !== 'सूत्रधार' &&
              cl !== 'कथावाचक'
            ) {
              sceneCharNames.add(cl.toLowerCase());
            }
          }
        }
        for (const d of draft.dialogue || []) {
          if (d.characterName) {
            const cl = cleanSpeakerName(d.characterName);
            if (
              cl &&
              !isReservedMetadataKey(cl) &&
              cl.toLowerCase() !== 'narrator' &&
              cl !== 'सूत्रधार' &&
              cl !== 'कथावाचक'
            ) {
              sceneCharNames.add(cl.toLowerCase());
            }
          }
        }
        for (const a of draft.characterActions || []) {
          if (a.characterName) {
            const cl = cleanSpeakerName(a.characterName);
            if (
              cl &&
              !isReservedMetadataKey(cl) &&
              cl.toLowerCase() !== 'narrator' &&
              cl !== 'सूत्रधार' &&
              cl !== 'कथावाचक'
            ) {
              sceneCharNames.add(cl.toLowerCase());
            }
          }
        }

        for (const cName of sceneCharNames) {
          const rec = resolvedCharsMap.get(cName);
          if (rec && !sceneCharRecords.some((c) => c.id === rec.id)) {
            sceneCharRecords.push(rec);
          }
        }

        // Build character instances with rigs (omitted when characters are depicted inside the background scene art)
        // A scene that asks for environment_only gets character layers even when the story paints
        // characters into its backgrounds (hybrid devotional reels: painted shots + layer shots).
        const sceneIncludesCharsInBg =
          input.templateId === 'poetic-painting' ||
          Boolean(draft.paintingSpec) ||
          (draft.backgroundMode === 'environment_only'
            ? false
            : draft.backgroundMode === 'include_characters' || input.backgroundMode === 'include_characters');
        const count = sceneCharRecords.length;
        const characterInstances: CharacterInstance[] = sceneIncludesCharsInBg
          ? []
          : sceneCharRecords.map((char, cIdx) => {
          const instanceId = `char-${char.id}-${sceneNum}-${cIdx}`;
          let xPos = 640;
          if (count === 2) {
            xPos = cIdx === 0 ? 460 : 820;
          } else if (count >= 3) {
            const step = 640 / (count + 1);
            xPos = 320 + (cIdx + 1) * step;
          }

          let app = char.canonicalAppearance;
          if (!app) {
            const isEarth = char.species === 'earth' || char.name?.toLowerCase().includes('earth');
            app = isEarth ? CHARACTER_PRESETS.earth.appearance : DEFAULT_APPEARANCE;
          }

          const rig = buildRigFromAppearance(char.id, char.name, app);
          const references = (char.canonicalAppearance as any)?.references || {};
          // The stage shows the transparent cutout when one was made (Remove background).
          const masterImageUrl = stageMasterImageUrl(char);
          const directionalViews: Record<string, string> = {};
          if (masterImageUrl) directionalViews.front = masterImageUrl;
          for (const [direction, value] of Object.entries(references.directionalViews || {})) {
            const url = typeof value === 'string' ? value : (value as any)?.url;
            if (url && direction !== 'front') directionalViews[direction] = String(url);
          }
          // Every direction's walk cycle, so the character walks with the legs drawn for where it goes.
          const animationSequences = walkSequencesFromReferences(references);
          const isRasterCharacter = Boolean(masterImageUrl);

          return {
            instanceId,
            characterId: char.id,
            assetType: isRasterCharacter ? 'image' : 'vector_rig',
            characterType: isRasterCharacter ? 'raster' : 'vector',
            imageUrl: isRasterCharacter ? masterImageUrl : undefined,
            directionalViews: isRasterCharacter ? directionalViews : undefined,
            animationSequences: isRasterCharacter ? animationSequences : undefined,
            facingDirection: 'front',
            name: char.name?.toLowerCase() === 'earth' ? 'Earth' : char.name,
            x: Math.round(xPos),
            y: 470,
            scale: 1.0,
            rotation: 0,
            flipX: count === 2 && cIdx === 1,
            zIndex: cIdx + 1,
            customRig: isRasterCharacter ? undefined : rig,
            appearance: app,
          };
        });

        // Build sequential dialogue lines and expression cues
        const hasNarration = Boolean(draft.narration && draft.narration.trim());
        const speechDurationMs = hasNarration ? estimateSpeechDurationMs(draft.narration) : 0;
        let curDiagStartMs = speechDurationMs > 0 ? speechDurationMs + 500 : 500;
        const dialogueLines: SceneDialogue[] = [];
        const expressionCues: ExpressionCue[] = [];

        for (const d of draft.dialogue || []) {
          if (!d.text || !d.text.trim()) continue;
          const cleanedName = cleanSpeakerName(d.characterName || '');
          const lowerCleaned = cleanedName.toLowerCase();
          const isExplicitNarrator =
            (d as any).speakerType === 'narrator' ||
            ['narrator', 'voiceover', 'vo', 'v.o.', 'सूत्रधार', 'कथावाचक'].includes(lowerCleaned);
          if (isReservedMetadataKey(cleanedName) && !isExplicitNarrator) continue;

          if (!cleanedName && !isExplicitNarrator) {
            throw new Error(`Scene ${draft.sceneNumber}: Dialogue line "${d.text.slice(0, 40)}" is missing an explicit speaker.`);
          }

          const explicitCharId = typeof d.characterId === 'string' && d.characterId.trim() ? d.characterId.trim() : undefined;
          const explicitInstanceId = typeof d.characterInstanceId === 'string' && d.characterInstanceId.trim() ? d.characterInstanceId.trim() : undefined;

          if (isExplicitNarrator && (explicitCharId || explicitInstanceId)) {
            throw new Error(`Scene ${draft.sceneNumber}: Narrator dialogue cannot target characterId or characterInstanceId.`);
          }

          // Resolve speaker by exact characterId first (if provided), then exact name against scene/resolved characters
          const matchedChar = isExplicitNarrator
            ? undefined
            : explicitCharId
              ? (sceneCharRecords.find((c) => c.id === explicitCharId) || allLinkedChars.find((c) => c.id === explicitCharId) || sameNameIdToChar.get(explicitCharId))
              : (sceneCharRecords.find((c) => c.name.toLowerCase() === lowerCleaned) || (cleanedName ? resolvedCharsMap.get(lowerCleaned) : undefined));

          if (!isExplicitNarrator && explicitCharId && !matchedChar) {
            throw new Error(`Scene ${draft.sceneNumber}: Dialogue line references invalid characterId "${explicitCharId}".`);
          }
          if (!isExplicitNarrator && !matchedChar) {
            throw new Error(`Scene ${draft.sceneNumber}: Dialogue speaker "${cleanedName}" could not be resolved to any character in the story.`);
          }

          let matchedInst: CharacterInstance | undefined = undefined;
          if (!isExplicitNarrator) {
            if (explicitInstanceId) {
              matchedInst = characterInstances.find((ci) => ci.instanceId === explicitInstanceId);
              if (!matchedInst) {
                throw new Error(`Scene ${draft.sceneNumber}: Dialogue line references invalid characterInstanceId "${explicitInstanceId}" not present in scene.`);
              }
              if (matchedChar && matchedInst.characterId !== matchedChar.id) {
                throw new Error(`Scene ${draft.sceneNumber}: characterInstanceId "${explicitInstanceId}" belongs to character "${matchedInst.characterId}", not "${matchedChar.id}".`);
              }
            } else {
              matchedInst = characterInstances.find(
                (ci) => (matchedChar && ci.characterId === matchedChar.id) || ci.name?.toLowerCase() === lowerCleaned
              );
            }
          }

          let charVoice = d.voice;
          if (!charVoice && isExplicitNarrator && voiceEngine) {
            charVoice = narratorVoice.voiceId;
          }
          if (!charVoice) {
            charVoice = resolveDefaultVoiceForCharacter(isExplicitNarrator ? 'Narrator' : matchedChar!.name, isHindi);
          }

          const { speakingDirection: mappedDirection, facialExpression } = mapEmotionToDirectionAndExpression(d.emotion || 'cheerful');
          const lineDurationMs = Math.max(1500, estimateSpeechDurationMs(d.text));
          const draftVisemeCues = isExplicitNarrator ? [] : generateVisemeCues(d.text, lineDurationMs);
          // Draft/imported lines before TTS synthesis carry explicit unaligned metadata so
          // final rendering refuses to treat draft estimates as aligned lip-sync.
          const dialogueItem: SceneDialogue = {
            id: d.id || randomUUID(),
            speakerType: isExplicitNarrator ? 'narrator' : 'character',
            characterId: matchedChar?.id,
            characterInstanceId: matchedInst?.instanceId,
            characterName: isExplicitNarrator ? 'Narrator' : matchedChar!.name,
            text: d.text,
            lang: d.lang || (isHindi ? 'hi' : 'en'),
            voice: charVoice,
            speakingDirection: (d.speakingDirection as SpeakingDirection) || mappedDirection,
            emotion: (d.emotion || 'cheerful') as any,
            facialExpression: (d.expression as FacialExpression) || facialExpression,
            speed: 1.0,
            startMs: curDiagStartMs,
            durationMs: lineDurationMs,
            visemeCues: draftVisemeCues,
            lipSyncMeta: isExplicitNarrator
              ? undefined
              : {
                  mode: 'unaligned',
                  provider: 'draft_estimate',
                  isApproximate: true,
                  isPhonemeAligned: false,
                  timingSource: 'none',
                  warning: 'Pre-synthesis draft cues only; synthesize dialogue audio for audio-aligned lip-sync.',
                },
          };
          dialogueLines.push(dialogueItem);

          if (matchedInst) {
            expressionCues.push({
              id: randomUUID(),
              instanceId: matchedInst.instanceId,
              characterInstanceId: matchedInst.instanceId,
              characterId: matchedInst.characterId,
              expression: facialExpression,
              startMs: curDiagStartMs,
              durationMs: lineDurationMs + 400,
            });
          }

          curDiagStartMs += lineDurationMs + 400;
        }

        // Expand this scene to contain the full narration/dialogue timeline before
        // assigning the next scene's start. The dialogue offsets remain unchanged.
        durationMs = calculateSceneDurationForSpeech(durationMs, speechDurationMs, dialogueLines);
        endMs = startMs + durationMs;
        runningTimeMs = endMs;

        // Build EducationalOverlays from suggested overlays
        const overlays: EducationalOverlay[] = [];
        for (const sug of draft.suggestedOverlays || []) {
          const type = sug.type as EducationalOverlayType;
          const emotionMeta = EMOTION_EFFECT_META[type as EmotionEffectType];
          const isAbove = ['rain', 'water_splashes', 'snowfall', 'falling_leaves', 'butterflies'].includes(type);
          const overlay: EducationalOverlay = {
            id: sug.id || `overlay-${type}-${randomUUID().slice(0, 6)}`,
            type,
            startMs: 0,
            durationMs,
            x: emotionMeta?.defaultX ?? 0,
            y: emotionMeta?.defaultY ?? 0,
            color: sug.color || emotionMeta?.color || '#38bdf8',
            layerPosition: emotionMeta ? emotionMeta.layerPosition : (isAbove ? 'above_characters' : 'below_characters'),
          };
          if (emotionMeta?.defaultTargetX !== undefined) overlay.targetX = emotionMeta.defaultTargetX;
          if (emotionMeta?.defaultTargetY !== undefined) overlay.targetY = emotionMeta.defaultTargetY;
          if (emotionMeta?.defaultRadius !== undefined) overlay.radius = emotionMeta.defaultRadius;
          if (emotionMeta?.defaultStrokeWidth !== undefined) overlay.strokeWidth = emotionMeta.defaultStrokeWidth;
          overlays.push(overlay);
        }

        // Build character animation clips — all actions for each character, in order
        const clips: AnimationClip[] = characterInstances.flatMap((ci): AnimationClip[] => {
          const matchingActions = (draft.characterActions || []).filter(
            (a) => cleanSpeakerName(a.characterName || '').toLowerCase() === ci.name?.toLowerCase()
          );

          if (matchingActions.length === 0) {
            return [{
              clipId: `clip-${ci.instanceId}-idle`,
              instanceId: ci.instanceId,
              action: 'idle' as any,
              startMs: 0,
              durationMs,
              loop: true,
            }];
          }

          const isCompound = matchingActions.length > 1;
          // Each action gets a proportional time slice; the last action fills remaining time.
          const slotMs = isCompound
            ? Math.max(750, Math.floor(durationMs / matchingActions.length))
            : durationMs;

          let nextStartMs = 0;
          const actionClips: AnimationClip[] = [];

          matchingActions.forEach((matchingAction, actionIdx) => {
            const isFinalAction = actionIdx === matchingActions.length - 1;
            const remainingMs = Math.max(500, durationMs - nextStartMs);
            const timeSlotMs = isFinalAction ? remainingMs : Math.min(slotMs, remainingMs);
            const act = matchingAction.action || 'idle';
            const beatText = [matchingAction.action, (matchingAction as any)?.description].filter(Boolean).join(' - ');
            // "facing front-left" is the stance the character holds when it is not walking somewhere.
            const stance = act === 'walk' ? undefined : facingFromText(beatText);
            if (stance) {
              ci.facingDirection = stance as any;
              ci.flipX = false;
            }

            if (act === 'jump' || act === 'wave' || act === 'point') {
              planGestureClips(act, beatText, nextStartMs, timeSlotMs, isFinalAction).forEach((plan, index) => {
                actionClips.push({
                  clipId: index === 0
                    ? `clip-${ci.instanceId}-${actionIdx}-${act}`
                    : `clip-${ci.instanceId}-${actionIdx}-${act}-${index}`,
                  instanceId: ci.instanceId,
                  action: plan.action,
                  startMs: plan.startMs,
                  durationMs: plan.durationMs,
                  loop: plan.loop,
                });
              });
              nextStartMs += timeSlotMs;
              return;
            }

            if (act === 'walk') {
              const scriptFacing = facingFromText(beatText);
              const plan = planWalkClip(
                beatText,
                { x: ci.x, y: ci.y },
                viewportForAspectRatio(draft.aspectRatio),
                Math.min(Math.max(1800, Math.round(timeSlotMs * 0.45)), 3000),
                timeSlotMs,
                scriptFacing || (ci.facingDirection as any),
              );
              // After walking, the character faces wherever it walked.
              ci.facingDirection = plan.facingDirection as any;
              ci.flipX = false;
              const walkClip: AnimationClip = {
                clipId: `clip-${ci.instanceId}-${actionIdx}-walk`,
                instanceId: ci.instanceId,
                action: 'walk',
                startMs: nextStartMs,
                durationMs: plan.durationMs,
                loop: false,
                speedMultiplier: plan.speedMultiplier,
                motionMode: 'motion_path',
                motionPath: plan.motionPath,
                facingDirection: plan.facingDirection as any,
                gait: plan.gait,
              };
              actionClips.push(walkClip);
              const afterWalkStart = nextStartMs + plan.durationMs + 100;
              const slotEnd = isFinalAction ? durationMs : nextStartMs + timeSlotMs;
              const restMs = slotEnd - afterWalkStart;
              if (restMs > 300) {
                actionClips.push({
                  clipId: `clip-${ci.instanceId}-${actionIdx}-idle`,
                  instanceId: ci.instanceId,
                  action: 'idle',
                  startMs: afterWalkStart,
                  durationMs: restMs,
                  loop: isFinalAction,
                });
              }
              nextStartMs += timeSlotMs;
              return;
            }

            actionClips.push({
              clipId: `clip-${ci.instanceId}-${actionIdx}-${act}`,
              instanceId: ci.instanceId,
              action: (['idle', 'walk', 'turn', 'wave', 'jump', 'point'].includes(act) ? act : 'idle') as any,
              startMs: nextStartMs,
              durationMs: timeSlotMs,
              loop: isFinalAction,
            });
            nextStartMs += timeSlotMs;
          });

          return actionClips;
        });

        const animationData: VectorSceneData = {
          version: 1,
          viewport: draft.aspectRatio === '9:16'
            ? { width: 720, height: 1280 }
            : draft.aspectRatio === '1:1'
              ? { width: 1080, height: 1080 }
              : draft.aspectRatio === '4:5'
                ? { width: 1080, height: 1350 }
                : { width: 1280, height: 720 },
          activeFormat: draft.aspectRatio as any,
          ...(sceneCharactersInShot(draft, i, scriptDevotional.charactersInShot)
            ? { charactersInShot: sceneCharactersInShot(draft, i, scriptDevotional.charactersInShot) }
            : {}),
          ...((sceneIncludesCharsInBg || draft.paintingSpec || draft.backgroundMode)
            ? {
                background: {
                  mode: draft.backgroundMode || input.backgroundMode || (sceneIncludesCharsInBg ? 'include_characters' : 'environment_only'),
                  includeCharacters: sceneIncludesCharsInBg,
                  ...(draft.paintingSpec ? { paintingSpec: draft.paintingSpec } : {}),
                },
              }
            : {}),
          // "Wide shot, Slow pan right" from the script, as the editor's camera settings.
          ...(cameraMovementFromDirection(draft.cameraDirection) ? { cameraMovement: cameraMovementFromDirection(draft.cameraDirection) } : {}),
          ...(shotTypeFromDirection(draft.cameraDirection) ? { shotType: shotTypeFromDirection(draft.cameraDirection) } : {}),
          characterInstances,
          animationClips: clips,
          expressionCues,
          dialogueLines,
          overlays,
          // A script's transition note ("SLIDE LEFT", "CUT TO") becomes a real transition into this scene.
          ...(parseTransitionText(draft.transition) ? { transition: parseTransitionText(draft.transition) } : {}),
          productionMetadata: {
            platform: (draft as any).platform,
            aspectRatio: draft.aspectRatio,
            hook: (draft as any).hook,
            callToAction: (draft as any).callToAction,
            targetAudience: (draft as any).targetAudience,
            cameraDirection: draft.cameraDirection,
            transition: draft.transition,
            soundEffects: draft.soundEffects || [],
            musicCues: draft.musicCues || [],
            captions: draft.captions || [],
            onScreenText: draft.onScreenText || [],
            weather: draft.weather,
            lighting: draft.lighting,
            sceneNotes: draft.sceneNotes || [],
            pacing: draft.pacing,
          },
          // The narration voice follows the story's voice engine (the inspector reads this).
          ...(voiceEngine
            ? { narrationConfig: { provider: narratorVoice.provider, voice: narratorVoice.voiceId, lang: voiceLang } }
            : {}),
        } as VectorSceneData;

        const sceneId = `${storyId}-scene-${sceneNum}-${randomUUID().slice(0, 6)}`;
        await tx.scene.create({
          data: {
            id: randomUUID(),
            sceneId,
            storyId,
            title: draft.title || `Scene ${sceneNum}`,
            number: sceneNum,
            order,
            startMs,
            endMs,
            narration: draft.narration || '',
            visualPrompt: draft.visualPrompt || null,
            cameraDirection: draft.cameraDirection || 'Eye level wide establishing shot',
            characterIds: JSON.stringify(sceneCharRecords.map((c) => c.id)),
            estimatedDurationMs: durationMs,
            generationStatus: 'draft',
            imageUrl: null, // NOT automatically generated
            audioUrl: null, // NOT automatically generated
            videoUrl: null, // NOT automatically generated
            animationData,
          },
        });

        // Create Shots from beats if the script provided them
        if (draft.beats && draft.beats.length > 0) {
          for (let beatIdx = 0; beatIdx < draft.beats.length; beatIdx++) {
            const beat = draft.beats[beatIdx];
            const beatDurationMs = Math.round(beat.durationSeconds * 1000);
            const shotId = `shot-${sceneId}-${beatIdx + 1}-${randomUUID().slice(0, 6)}`;
            await tx.shot.create({
              data: {
                id: randomUUID(),
                shotId,
                storyId,
                sceneId,
                number: beatIdx + 1,
                order: beatIdx + 1,
                title: beat.action.slice(0, 80) || `Shot ${beatIdx + 1}`,
                description: beat.action,
                durationMs: beatDurationMs,
                shotType: beat.camera?.shotType || 'wide_establishing',
                cameraAngle: beat.camera?.angle || 'eye_level',
                cameraMovement: beat.camera?.movement || 'static',
                lighting: 'Natural day lighting',
                shotDirection: { mode: beat.mode, beatAction: beat.action, characterActions: beat.characterActions || [] },
                characterInstructions: beat.characterActions && beat.characterActions.length > 0
                  ? beat.characterActions
                  : null,
                backgroundPrompt: null,
                videoPrompt: null,
                promptHistory: [],
                backgroundUrl: null,
                videoUrl: null,
                assetStatus: 'pending',
                approvalStatus: 'pending',
                productionStatus: 'draft',
              },
            });
          }
        }
      }

      // 6. Persist story-level production metadata without replacing the existing visual Bible.
      if (shouldUpdateMeta) {
        const updateData: any = {};
        if (title && title.trim()) updateData.title = title.trim();
        if (targetDurationSeconds && targetDurationSeconds > 0) updateData.targetDuration = targetDurationSeconds;
        if (input.logline !== undefined) updateData.logline = input.logline;
        if (input.lesson !== undefined) updateData.lesson = input.lesson;
        if (input.genre !== undefined) updateData.genre = input.genre;
        if (input.visualStyle !== undefined) updateData.visualStyle = input.visualStyle;
        if (input.targetAudience !== undefined) updateData.audience = input.targetAudience;
        if (input.ageGroup !== undefined) updateData.ageGroup = input.ageGroup;

        const currentBible = story.visualBible && typeof story.visualBible === 'object' && !Array.isArray(story.visualBible)
          ? { ...(story.visualBible as Record<string, any>) }
          : {};
        const currentProduction = currentBible.scriptProduction && typeof currentBible.scriptProduction === 'object'
          ? { ...currentBible.scriptProduction }
          : {};
        const productionPatch: Record<string, unknown> = {
          platform: input.platform,
          aspectRatio: input.aspectRatio,
          targetAudience: input.targetAudience,
          hook: input.hook,
          callToAction: input.callToAction,
          language,
          endScreen: input.endScreen,
          ...(input.backgroundMode ? { backgroundMode: input.backgroundMode } : {}),
          // Always save voice engine and narrator voice so audio generation and the editor can read them
          ...(voiceEngine ? {
            voiceEngine,
            narratorVoice: { voiceId: narratorVoice.voiceId, provider: narratorVoice.provider },
            narratorGender: narratorGender ?? 'female',
            narratorKokoroId: narratorKokoro,
          } : {}),
          // Per-story character voices: beats shared character saved voice in audio generation
          ...(Object.keys(storyCharacterVoices).length > 0 ? { characterVoices: storyCharacterVoices } : {}),
          // Cast list so PATCH audio-prefs can re-derive voices for a different engine without re-importing
          ...(Object.keys(characterCast).length > 0 ? { characterCast } : {}),
        };
        for (const [key, value] of Object.entries(productionPatch)) {
          if (value !== undefined) currentProduction[key] = value;
        }
        if (Object.keys(currentProduction).length > 0) currentBible.scriptProduction = currentProduction;
        // The script asked for rain, fog, leaves...: show them in the video too, unless this story
        // already has its own animation settings (the Standard preset would hide them).
        const asksForEnvironment = draftScenes.some((scene) =>
          (scene.suggestedOverlays || []).some((overlay: any) => ENVIRONMENTAL_OVERLAY_TYPES.includes(String(overlay?.type))),
        );
        const savedProduction = currentBible.productionConfig && typeof currentBible.productionConfig === 'object'
          ? currentBible.productionConfig
          : {};
        const updatedProductionConfig: Record<string, any> = { ...savedProduction };
        if (asksForEnvironment && !savedProduction.animationPreset && !savedProduction.animationCapabilities) {
          updatedProductionConfig.animationCapabilities = { environmentalAnimation: true };
        }
        if (input.templateId || input.backgroundMode) {
          updatedProductionConfig.renderSettings = {
            ...(savedProduction.renderSettings || {}),
            ...(input.templateId ? { templateId: input.templateId } : {}),
            ...(input.backgroundMode ? { backgroundMode: input.backgroundMode } : {}),
            ...(input.templateId === 'poetic-painting'
              ? { subtitleTheme: 'minimal', captionPosition: 'top', backgroundMode: input.backgroundMode || 'include_characters' }
              : input.templateId && currentProduction.aspectRatio === '9:16' && SCENE_ILLUSTRATION_TEMPLATES.has(input.templateId)
                ? { subtitleTheme: 'bold' }
                : input.templateId === 'nostalgia-montage' ? { subtitleTheme: 'classic' } : {}),
          };
        }
        currentBible.productionConfig = updatedProductionConfig;
        if (input.look !== undefined) currentBible.look = input.look;
        if (input.bibles !== undefined) currentBible.bibles = input.bibles;
        if (input.globalContinuity !== undefined) currentBible.globalContinuity = input.globalContinuity;
        if (referenceCharacters.length > 0) currentBible.referenceCharacters = referenceCharacters;
        if (Object.keys(currentBible).length > 0) updateData.visualBible = currentBible;

        if (input.originalScript && input.originalScript.trim()) {
          const priorScript = typeof story.originalScript === 'string' ? story.originalScript : '';
          updateData.originalScript = input.importMode === 'append' && priorScript.trim()
            ? priorScript.trimEnd() + '\n\n' + input.originalScript.trim()
            : input.originalScript;
        }
        if (Object.keys(updateData).length > 0) {
          await tx.story.update({ where: { storyId }, data: updateData });
        }
      }

      // Always save voiceEngine and character voice map to scriptProduction, even without full meta update.
      if (voiceEngine && !shouldUpdateMeta) {
        const minBible = story.visualBible && typeof story.visualBible === 'object' && !Array.isArray(story.visualBible)
          ? { ...(story.visualBible as Record<string, any>) }
          : {};
        const minProd: Record<string, any> = { ...(minBible.scriptProduction || {}) };
        minProd.voiceEngine = voiceEngine;
        minProd.narratorVoice = { voiceId: narratorVoice.voiceId, provider: narratorVoice.provider };
        minProd.narratorGender = narratorGender ?? 'female';
        minProd.narratorKokoroId = narratorKokoro;
        if (Object.keys(storyCharacterVoices).length > 0) minProd.characterVoices = storyCharacterVoices;
        if (Object.keys(characterCast).length > 0) minProd.characterCast = characterCast;
        minBible.scriptProduction = minProd;
        await tx.story.update({ where: { storyId }, data: { visualBible: minBible } });
      }

      // 7. Fetch and return all scenes for this story with formatting matching GET /story/:storyId
      const allScenes = await tx.scene.findMany({
        where: { storyId, deletedAt: null },
        orderBy: { order: 'asc' },
      });

      return await Promise.all(
        allScenes.map(async (scene: any) => {
          const images = await tx.image.findMany({
            where: { sceneId: scene.sceneId },
            orderBy: { createdAt: 'desc' },
          });
          const latestImage = images.length > 0 ? images[0] : null;

          let parsedCharacterIds: string[] = [];
          if (scene.characterIds) {
            try {
              parsedCharacterIds = JSON.parse(scene.characterIds);
            } catch {
              parsedCharacterIds = [scene.characterIds];
            }
          }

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
            cameraDirection: scene.cameraDirection || 'Eye level wide establishing shot',
            characterIds: parsedCharacterIds,
            imageUrl: scene.imageUrl || (latestImage ? latestImage.imageUrl : null),
            videoUrl: scene.videoUrl || null,
            audioUrl: scene.audioUrl || null,
            generationStatus: scene.generationStatus || 'draft',
            estimatedDurationMs: scene.estimatedDurationMs || 0,
            actualAudioDurationMs: scene.actualAudioDurationMs || null,
            generationError: scene.generationError || null,
            animationData: scene.animationData || null,
            versions: scene.versions || [],
            image: latestImage || null,
            createdAt: scene.createdAt,
            updatedAt: scene.updatedAt,
          };
        })
      );
    });
  }

  /**
   * Creates a new story and commits reviewed draft storyboard scenes.
   */
  public static async createStoryFromDraft(
    input: CreateStoryFromDraftInput
  ): Promise<{ storyId: string; story: any; scenes: any[] }> {
    const storyId = `story-${Date.now()}-${randomUUID().slice(0, 8)}`;
    const language = input.language || 'Hindi';
    const isHindi = language.toLowerCase().includes('hi');
    const voiceEngine = normalizeVoiceEngine(input.voiceEngine);
    const voiceLang: 'hi' | 'en' = isHindi ? 'hi' : 'en';
    const takenVoices = new Set<string>();
    // Narrator uses script-declared gender when available
    const narratorCharFromDraft = (input.characters || []).find(
      (c) => (c.name || '').toLowerCase() === 'narrator' || c.name === 'सूत्रधार' || c.name === 'कथावाचक'
    );
    const narratorGenderFromDraft = normalizeCharacterGender((narratorCharFromDraft as any)?.gender);
    narratorVoiceForEngine(voiceEngine, resolveCanonicalVoiceForCharacter('Narrator', voiceLang, narratorGenderFromDraft), voiceLang, takenVoices,
      (input.characters || []).filter((c) => c.name).map((c) => ({
        kokoroVoiceId: resolveCanonicalVoiceForCharacter(c.name, voiceLang, normalizeCharacterGender((c as any).gender) ?? inferCharacterGender(c.name, (c as any).description)),
        age: (c as any).age,
        voiceAge: (c as any).voiceAge,
      })));

    // Parse genre, templateId, visualStyle, and backgroundMode from originalScript JSON if the form didn't set them
    let scriptGenre: string | undefined;
    let scriptTemplateId: string | undefined;
    let scriptVisualStyle: string | undefined;
    let scriptBackgroundMode: string | undefined;
    if (input.originalScript) {
      try {
        const os = typeof input.originalScript === 'string' ? JSON.parse(input.originalScript) : input.originalScript;
        if (os && typeof os === 'object') {
          const osStory = (os.story && typeof os.story === 'object') ? os.story : {};
          scriptGenre =
            (typeof osStory.genre === 'string' && osStory.genre.trim() ? osStory.genre.trim() : undefined) ||
            (typeof os.genre === 'string' && os.genre.trim() ? os.genre.trim() : undefined);
          scriptTemplateId =
            (typeof osStory.templateId === 'string' && osStory.templateId.trim() ? osStory.templateId.trim() : undefined) ||
            (typeof os.templateId === 'string' && os.templateId.trim() ? os.templateId.trim() : undefined);
          scriptVisualStyle =
            (typeof osStory.visualStyle === 'string' && osStory.visualStyle.trim() ? osStory.visualStyle.trim() : undefined) ||
            (typeof os.visualStyle === 'string' && os.visualStyle.trim() ? os.visualStyle.trim() : undefined);
          scriptBackgroundMode =
            (typeof osStory.backgroundMode === 'string' && osStory.backgroundMode.trim() ? osStory.backgroundMode.trim() : undefined) ||
            (typeof os.backgroundMode === 'string' && os.backgroundMode.trim() ? os.backgroundMode.trim() : undefined);
        }
      } catch { /* originalScript is plain text, not JSON */ }
    }

    // 1. Create story record
    const storyRecord = await createStory({
      id: randomUUID(),
      storyId,
      title: input.title || 'Untitled Story',
      topic: input.topic || input.title || 'Educational Story',
      ageGroup: input.audience || 'All ages',
      audience: input.audience || 'All ages',
      targetDuration: input.targetDurationSeconds || 60,
      visualStyle: input.visualStyle || scriptVisualStyle || 'Storybook',
      genre: input.genre || scriptGenre || 'Adventure',
      logline: input.logline,
      lesson: input.lesson,
    });

    // 2. Resolve characters
    const declaredCharacters = input.characters || [];
    for (const char of declaredCharacters) {
      if (!char.name) continue;
      const cleanName = cleanSpeakerName(char.name);
      if (!cleanName || isReservedMetadataKey(cleanName) || cleanName.toLowerCase() === 'narrator') continue;
      const charRec = pickReusableCharacter(cleanName, char.description, await getCharactersByName(cleanName));
      let charId = charRec?.id;
      if (!charRec) {
        const charGender = normalizeCharacterGender((char as any).gender) ?? inferCharacterGender(cleanName, (char as any).description);
        const charVoiceAgeDraft = (char as any).voiceAge as 'child' | 'teen' | 'adult' | 'elder' | undefined;
        const engineVoice = voiceForEngine(voiceEngine, resolveCanonicalVoiceForCharacter(cleanName, voiceLang, charGender), voiceLang, takenVoices, (char as any).age, charVoiceAgeDraft);
        const voiceConfig = {
          voiceId: engineVoice.voiceId,
          provider: engineVoice.provider,
          lang: isHindi ? 'hi' : 'en',
          speed: 1.0,
          style: 'cheerful',
          effect: 'normal',
        };
        const isEarth = cleanName.toLowerCase() === 'earth' || cleanName.toLowerCase().includes('earth');
        const app = isEarth
          ? {
              ...CHARACTER_PRESETS.earth.appearance,
              voiceConfig,
            }
          : {
              ...DEFAULT_APPEARANCE,
              species: char.species || 'human',
              voiceConfig,
            };

        const created = await createCharacter({
          id: randomUUID(),
          name: isEarth ? 'Earth' : cleanName,
          species: char.species || (isEarth ? 'earth' : 'human'),
          personality: isEarth ? 'Smiling, wise living planet' : 'Friendly and curious',
          visualDescription: char.description || `${cleanName} the story character`,
          distinctiveFeatures: isEarth ? 'Planet Earth continents' : 'Storybook character',
          canonicalAppearance: app,
        }, { allowDuplicateName: true });
        charId = created.id;
      }
      if (charId) {
        await (prisma as any).storyCharacter.create({
          data: {
            id: randomUUID(),
            storyId,
            characterId: charId,
          },
        }).catch(() => {});
      }
    }

    // 2b. Cinematic devotional: one library character per referenceCharacters entry, so the
    // existing master_reference / FlowCharacterMapping flow can make and save its Flow reference.
    const scriptRefs = input.referenceCharacters?.length
      ? input.referenceCharacters
      : readDevotionalFieldsFromScript(input.originalScript).referenceCharacters;
    const importedRefs: ImportedReferenceCharacter[] = [];
    for (const ref of scriptRefs) {
      const name = displayNameFromLook(ref.look, ref.id);
      const look = ref.look.replace(/^\s*[^:]{1,40}:\s*/, '').trim() || ref.look;
      const existing = pickReusableCharacter(name, look, await getCharactersByName(name));
      const charId = existing?.id ?? (await createCharacter({
        id: randomUUID(),
        name,
        species: /vanara/i.test(ref.look) ? 'vanara' : 'deity',
        personality: 'Calm, strong and kind',
        visualDescription: look,
        distinctiveFeatures: look,
        canonicalAppearance: { ...DEFAULT_APPEARANCE, species: /vanara/i.test(ref.look) ? 'vanara' : 'deity' },
      }, { allowDuplicateName: true })).id;
      await (prisma as any).storyCharacter.create({
        data: { id: randomUUID(), storyId, characterId: charId },
      }).catch(() => {});
      importedRefs.push({ ...ref, name, characterId: charId });
    }

    // 3. Persist scenes via importDraftScenesToStory
    const scenes = await this.importDraftScenesToStory({
      referenceCharacters: importedRefs.length ? importedRefs : undefined,
      storyId,
      scenes: input.scenes,
      characters: input.characters,
      importMode: 'replace',
      updateStoryMetadata: true,
      title: input.title,
      targetDurationSeconds: input.targetDurationSeconds,
      language,
      voiceEngine: input.voiceEngine,
      templateId: input.templateId || scriptTemplateId,
      backgroundMode: input.backgroundMode || scriptBackgroundMode || (importedRefs.length ? 'include_characters' : undefined),
      visualStyle: input.visualStyle || scriptVisualStyle,
      genre: input.genre || scriptGenre,
      platform: input.platform,
      aspectRatio: input.aspectRatio,
      targetAudience: input.targetAudience,
      hook: input.hook,
      callToAction: input.callToAction,
      originalScript: input.originalScript,
      look: input.look,
      bibles: input.bibles,
      globalContinuity: input.globalContinuity,
      endScreen: input.endScreen,
    });

    return { storyId, story: storyRecord, scenes };
  }
}

export const RESERVED_METADATA_KEYS = new Set([
  'duration',
  'scene duration',
  'length',
  'time',
  'estimated duration',
  'visual',
  'visual prompt',
  'visual description',
  'background',
  'background prompt',
  'background description',
  'image',
  'image prompt',
  'setting',
  'location',
  'narration',
  'narration script',
  'narration text',
  'narrator',
  'voiceover',
  'vo',
  'v.o.',
  'effects',
  'effect',
  'overlays',
  'overlay',
  'suggested overlays',
  'atmosphere',
  'visual effects',
  'action',
  'pose',
  'character action',
  'character actions',
  'expression',
  'expressions',
  'facial expression',
  'facial expressions',
  'suggested facial expressions',
  'suggested facial expression',
  'suggested character emotions',
  'suggested emotions',
  'suggested emotion',
  'earth facial expression',
  'speaking emotion',
  'emotion',
  'emotions',
  'earth speaking emotion',
  'speaking style',
  'tone',
  'caption',
  'opening caption',
  'closing caption',
  'closing dialogue',
  'opening dialogue',
  'title overlay',
  'subtitles',
  'camera',
  'camera direction',
  'transition',
  'shot',
  'scene',
  'title',
  'summary',
  'logline',
  'lesson',
  'end screen text',
  'end screen',
  'end_screen',
  'closing text',
  'outro',
  'character consistency',
  'character consistency notes',
  'consistency',
  'scene notes',
  'scene note',
  'visual direction',
  'camera direction',
  'अवधि',
  'समय',
  'दृश्य',
  'पृष्ठभूमि',
  'सूत्रधार',
  'कथावाचक',
  'वॉइसओवर',
  'प्रभाव',
  'मौसम प्रभाव',
  'क्रिया',
  'अभिनय',
  'चेहरे के भाव',
  'भाव-भंगिमा',
  'बोलने का भाव',
  'ध्वनि का भाव',
  'भाव',
  'कैप्शन',
  'शीर्षक',
]);

export function isReservedMetadataKey(str: string): boolean {
  if (!str) return false;
  const lower = str.trim().toLowerCase().replace(/^[-–—•*_#\s]+|[-–—•*_#:\s]+$/g, '');
  if (RESERVED_METADATA_KEYS.has(lower)) return true;
  if (
    lower.startsWith('end screen') ||
    lower.startsWith('character consistency') ||
    lower.startsWith('visual direction') ||
    lower.startsWith('scene note')
  ) {
    return true;
  }
  return false;
}

export function cleanSpeakerName(rawSpeaker: string): string {
  if (!rawSpeaker || typeof rawSpeaker !== 'string') return '';
  let cleaned = rawSpeaker
    .replace(/^[-–—•*_\s#"'“”«»\d\.\)]+/, '')
    .replace(/[-–—•*_\s#"'“”«»:]+$/, '')
    .trim();

  const lowerCheck = cleaned.toLowerCase();
  if (lowerCheck === 'narrator' || cleaned.includes('सूत्रधार') || cleaned.includes('कथावाचक')) {
    return 'Narrator';
  }

  if (
    !cleaned ||
    isReservedMetadataKey(cleaned) ||
    isNonCharacterProductionLabel(cleaned) ||
    looksLikeProductionInstruction(cleaned)
  ) {
    return '';
  }

  // If passed "Earth dialogue — surprised" or "Earth: ...", take the first part before em-dash or dash with spaces
  if (cleaned.includes('—') || cleaned.includes('–')) {
    const parts = cleaned.split(/[—–]/);
    if (parts[0] && parts[0].trim().length > 0) {
      cleaned = parts[0].trim();
    }
  } else if (cleaned.includes(' - ')) {
    const parts = cleaned.split(' - ');
    if (parts[0] && parts[0].trim().length > 0) {
      cleaned = parts[0].trim();
    }
  }

  cleaned = cleaned
    .replace(/^[-–—•*_\s#"'“”«»\d\.\)]+/, '')
    .replace(/[-–—•*_\s#"'“”«»:]+$/, '')
    .trim();

  // Strip parentheticals like (the bear), (V.O.), (O.S.), (angry) unless the whole string is inside parens
  if (/^[^(].*\([^)]*\)/.test(cleaned)) {
    cleaned = cleaned.replace(/\s*\([^)]*\)/g, '').trim();
  }

  // Strip dialogue/speech/character suffixes
  cleaned = cleaned.replace(/\s+(?:dialogue|speech|speaking|line|lines|character|संवाद|बोली)$/i, '').trim();

  if (
    !cleaned ||
    isReservedMetadataKey(cleaned) ||
    isNonCharacterProductionLabel(cleaned) ||
    looksLikeProductionInstruction(cleaned)
  ) {
    return '';
  }

  // Strip descriptive suffix with "the ...": "Pip the bear" -> "Pip", "Bruno the bear" -> "Bruno", "Maya the little girl" -> "Maya"
  // Keep names like "Professor Owl", "Mama Bear", "Barnaby Bear" intact!
  cleaned = cleaned.replace(/\s+the\s+(?:little\s+|curious\s+|friendly\s+|wise\s+|small\s+)?(?:bear|cub|girl|boy|robot|dog|cat|owl|kid)\b/i, '').trim();

  // Strip Hindi species/descriptor suffix: "चिंटू भालू" -> "चिंटू"
  cleaned = cleaned.replace(/\s+(?:भालू|लड़की|लड़का|बच्चा|रोबोट)$/u, '').trim();

  const lower = cleaned.toLowerCase();
  if (lower === 'earth' || lower === 'terra' || cleaned.includes('धरती') || cleaned.includes('पृथ्वी')) {
    return 'Earth';
  }
  if (lower === 'narrator' || cleaned.includes('सूत्रधार') || cleaned.includes('कथावाचक')) {
    return 'Narrator';
  }
  if (lower === 'pip') {
    return 'Pip';
  }
  if (lower === 'maya') {
    return 'Maya';
  }
  if (lower === 'sparky') {
    return 'Sparky';
  }
  if (lower === 'milo') {
    return 'Milo';
  }
  if (lower === 'sammy') {
    return 'Sammy';
  }
  return cleaned;
}

export function normalizeOverlayType(rawTag: string): EducationalOverlayType | null {
  // Checked against the raw text (not `clean` below, which strips Hindi characters to underscores).
  const raw = rawTag.toLowerCase();
  const clean = rawTag.toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');

  if (clean.includes('heartbreak') || clean.includes('heart_break') || clean.includes('broken_heart') || raw.includes('दिल टूट') || raw.includes('टूटा दिल')) {
    return 'heartbreak';
  }
  if (clean.includes('heartbeat') || clean.includes('heart_beat') || raw.includes('धड़कन')) {
    return 'heartbeat';
  }
  if (clean.includes('breakup') || clean.includes('break_up') || clean.includes('broken_bond') || raw.includes('रिश्ता टूट') || raw.includes('जुदाई') || raw.includes('अलगाव')) {
    return 'broken_bond';
  }
  if (clean.includes('tear') || clean.includes('crying') || clean.includes('cry') || raw.includes('आँसू') || raw.includes('आंसू') || raw.includes('रोना')) {
    return 'teardrops';
  }
  if (clean.includes('gloom') || clean.includes('sorrow') || raw.includes('उदासी') || raw.includes('मायूसी')) {
    return 'gloom';
  }
  if (clean.includes('memor') || clean.includes('nostalg') || raw.includes('यादें') || raw.includes('याद')) {
    return 'memory_glow';
  }
  if (clean.includes('anger') || clean.includes('angry') || clean.includes('rage') || raw.includes('गुस्सा') || raw.includes('क्रोध')) {
    return 'anger_burst';
  }
  if (clean.includes('shock') || clean.includes('astonish') || raw.includes('चौंक') || raw.includes('हैरान')) {
    return 'shock_lines';
  }
  if (clean.includes('doubt') || clean.includes('confus') || clean.includes('uncertain') || raw.includes('शक') || raw.includes('संशय') || raw.includes('असमंजस')) {
    return 'doubt_marks';
  }
  if (clean.includes('petal') || raw.includes('पंखुड़ियां') || raw.includes('गुलाब')) {
    return 'rose_petals';
  }
  if (clean.includes('joy') || clean.includes('celebrat') || clean.includes('confetti') || raw.includes('खुशी') || raw.includes('जश्न') || raw.includes('उत्सव')) {
    return 'joy_confetti';
  }
  if (clean.includes('love') || clean.includes('romance') || clean.includes('floating_heart') || raw.includes('प्यार') || raw.includes('मोहब्बत') || raw.includes('इश्क़') || raw.includes('इश्क')) {
    return 'floating_hearts';
  }
  if (clean.includes('sun') || clean.includes('ray') || clean.includes('beam') || clean.includes('धूप') || clean.includes('किरण')) {
    return 'sunshine_rays';
  }
  if (clean.includes('shimmer') || clean.includes('heat') || clean.includes('गर्मी')) {
    return 'heat_shimmer';
  }
  if (clean.includes('rain') || clean.includes('shower') || clean.includes('barish') || clean.includes('बारिश')) {
    return 'rain';
  }
  if (clean.includes('cloud') || clean.includes('बादल')) {
    return 'moving_clouds';
  }
  if (clean.includes('splash') || clean.includes('water') || clean.includes('पानी')) {
    return 'water_splashes';
  }
  if (clean.includes('snow') || clean.includes('ice') || clean.includes('बर्फ')) {
    return 'snowfall';
  }
  if (clean.includes('fog') || clean.includes('mist') || clean.includes('haze') || clean.includes('कोहरा')) {
    return 'fog_mist';
  }
  if (clean.includes('leaf') || clean.includes('leaves') || clean.includes('autumn') || clean.includes('पतझड़') || clean.includes('पत्ते')) {
    return 'falling_leaves';
  }
  if (clean.includes('bird') || clean.includes('पक्षी') || clean.includes('चिड़िया')) {
    return 'flying_birds';
  }
  if (clean.includes('butterfly') || clean.includes('butterflies') || clean.includes('तितली') || clean.includes('तितलियां')) {
    return 'butterflies';
  }
  if (clean.includes('highlight') || clean.includes('ring') || clean.includes('glow')) {
    return 'highlight_ring';
  }
  return null;
}

export function normalizeCharacterAction(rawAction: string): { action: 'idle' | 'walk' | 'wave' | 'jump' | 'point'; description: string } {
  const lower = rawAction.toLowerCase();
  let act: 'idle' | 'walk' | 'wave' | 'jump' | 'point' = 'idle';
  if (lower.includes('point') || lower.includes('gesture') || lower.includes('indicate') || lower.includes('इशारा') || lower.includes('gestures')) {
    act = 'point';
  } else if (lower.includes('wave') || lower.includes('greet') || lower.includes('हाथ हिला') || lower.includes('warning')) {
    act = 'wave';
  } else if (lower.includes('walk') || lower.includes('move') || lower.includes('float') || lower.includes('चल')) {
    act = 'walk';
  } else if (lower.includes('jump') || lower.includes('dance') || lower.includes('bounce') || lower.includes('कूद')) {
    act = 'jump';
  }
  return { action: act, description: rawAction.trim() };
}

export function matchSceneHeader(rawLine: string, inPreamble: boolean): { sceneNum: number; headerTitle: string; durationHint?: number } | null {
  const line = rawLine.trim();
  // 1. Matches: "## Scene 1: ...", "Scene 1: ...", "SCENE 1 - ...", "दृश्य 1: ..."
  let m = line.match(/^(?:#{1,4}\s*|\*{1,2}\s*)?(?:Scene|दृश्य)\s*(\d+)(?:[\s:.—)\-]+(.*)|$)/i);
  // 2. Matches: "## 1. ...", "### 1: ..."
  if (!m) {
    m = line.match(/^(?:#{1,4}\s+)(\d+)[\s:.—)\-]+(.*?)(?:\*{1,2})?$/i);
  }
  // 3. Matches: "1. गर्मी का कमाल!" (if not in preamble or contains exclamation/dash/parens)
  if (!m && !inPreamble) {
    m = line.match(/^(\d+)[\s:.—)\-]+(.*?)(?:\*{1,2})?$/i);
  }
  // 4. In preamble, if line is "1. गर्मी का कमाल!" or "**1. गर्मी का कमाल!**"
  if (!m && inPreamble) {
    const listMatch = line.match(/^(?:\*{1,2})?(\d+)\.\s+([\u0900-\u097F\w\s!?,.—\-]+?)(?:\*{1,2})?$/);
    if (listMatch) {
      const candidateTitle = listMatch[2].trim();
      // Ensure it's not a character or bullet like "1. Earth: ..."
      if (!candidateTitle.includes(':') && candidateTitle.length > 2) {
        m = listMatch;
      }
    }
  }

  // 5. Matches Forced Scene Headings: ".MEADOW - DAY", ".SCENE 1: SUMMER"
  if (!m) {
    const forced = line.match(/^\.([A-Za-z0-9\u0900-\u097F].*)$/);
    if (forced) {
      const hashMatch = forced[1].match(/#([a-zA-Z0-9\-.]+)#\s*$/);
      const sceneNum = hashMatch ? parseInt(hashMatch[1], 10) : undefined;
      const cleanTitle = forced[1].replace(/#([a-zA-Z0-9\-.]+)#\s*$/, '').trim();
      const numMatch = cleanTitle.match(/(?:Scene|दृश्य)\s*(\d+)/i);
      const finalNum = sceneNum || (numMatch ? parseInt(numMatch[1], 10) : 1);
      m = [line, String(finalNum), cleanTitle];
    }
  }

  // 6. Matches Standard Fountain Headings: "INT. MEADOW - DAY", "EXT. MOUNTAINS - NIGHT #2#"
  if (!m) {
    const fountain = line.match(/^\s*(?:(INT|EXT|EST|INT\.\/EXT|INT\/EXT|I\/E)(\.|\s)|(FADE IN:\s*))(.*)$/i);
    if (fountain) {
      const hashMatch = line.match(/#([a-zA-Z0-9\-.]+)#\s*$/);
      const sceneNum = hashMatch ? parseInt(hashMatch[1], 10) : undefined;
      const cleanSlug = line.replace(/#([a-zA-Z0-9\-.]+)#\s*$/, '').trim();
      const numMatch = cleanSlug.match(/(?:Scene|दृश्य)\s*(\d+)/i);
      const finalNum = sceneNum || (numMatch ? parseInt(numMatch[1], 10) : 1);
      m = [line, String(finalNum), cleanSlug];
    }
  }

  if (!m) return null;

  const num = parseInt(m[1], 10);
  let sceneTitle = m[2]?.replace(/^\*{1,2}|\*{1,2}$/g, '').trim() || `Scene ${num}`;
  let durationHint: number | undefined;

  const durHeaderMatch = sceneTitle.match(/\((?:Duration:\s*)?(\d+)\s*(?:s|sec|seconds|सेकंड)?\)/i);
  if (durHeaderMatch) {
    durationHint = parseInt(durHeaderMatch[1], 10);
    sceneTitle = sceneTitle.replace(durHeaderMatch[0], '').trim();
  }

  return { sceneNum: num, headerTitle: sceneTitle || `Scene ${num}`, durationHint };
}

export function mapEmotionToDirectionAndExpression(emotion: string): {
  speakingDirection: SpeakingDirection;
  facialExpression: FacialExpression;
} {
  const emotionLower = (emotion || 'cheerful').toLowerCase();
  let speakingDirection: SpeakingDirection = 'cheerful';
  let facialExpression: FacialExpression = 'happy';

  if (emotionLower.includes('sad') || emotionLower.includes('gloomy') || emotionLower.includes('उदास')) {
    speakingDirection = 'sad';
    facialExpression = 'sad';
  } else if (
    emotionLower.includes('scare') ||
    emotionLower.includes('fear') ||
    emotionLower.includes('worr') ||
    emotionLower.includes('concern') ||
    emotionLower.includes('चिंतित') ||
    emotionLower.includes('डर')
  ) {
    speakingDirection = 'worried';
    facialExpression = 'scared';
  } else if (
    emotionLower.includes('surpris') ||
    emotionLower.includes('amaz') ||
    emotionLower.includes('wonder') ||
    emotionLower.includes('हैरान') ||
    emotionLower.includes('अचंभित')
  ) {
    speakingDirection = 'excited';
    facialExpression = 'surprised';
  } else if (
    emotionLower.includes('excit') ||
    emotionLower.includes('playful') ||
    emotionLower.includes('enthusiast') ||
    emotionLower.includes('उत्साहित') ||
    emotionLower.includes('चुलबुली')
  ) {
    speakingDirection = 'excited';
    facialExpression = 'happy';
  } else if (
    emotionLower.includes('curio') ||
    emotionLower.includes('thoughtful') ||
    emotionLower.includes('जिज्ञासु')
  ) {
    speakingDirection = 'curious';
    facialExpression = 'curious';
  } else if (
    emotionLower.includes('calm') ||
    emotionLower.includes('gentle') ||
    emotionLower.includes('peace') ||
    emotionLower.includes('शांत')
  ) {
    speakingDirection = 'calm';
    facialExpression = 'neutral';
  } else if (
    emotionLower.includes('angr') ||
    emotionLower.includes('serious') ||
    emotionLower.includes('गुस्सा')
  ) {
    speakingDirection = 'serious';
    facialExpression = 'angry';
  } else if (
    emotionLower.includes('sleep') ||
    emotionLower.includes('tired')
  ) {
    speakingDirection = 'calm';
    facialExpression = 'neutral';
  }

  return { speakingDirection, facialExpression };
}

export function resolveDefaultVoiceForCharacter(
  characterName: string,
  isHindi: boolean
): string {
  return resolveCanonicalVoiceForCharacter(characterName, isHindi ? 'hi' : 'en');
}

export function getOverlayLabel(type: string): string {
  const emotionMeta = EMOTION_EFFECT_META[type as EmotionEffectType];
  if (emotionMeta) return emotionMeta.label;
  switch (type) {
    case 'sunshine_rays':
      return 'Sunshine Rays';
    case 'heat_shimmer':
      return 'Heat Shimmer';
    case 'rain':
      return 'Rain';
    case 'moving_clouds':
      return 'Moving Clouds';
    case 'water_splashes':
      return 'Water Splashes';
    case 'snowfall':
      return 'Snowfall';
    case 'fog_mist':
      return 'Fog & Mist';
    case 'falling_leaves':
      return 'Falling Autumn Leaves';
    case 'flying_birds':
      return 'Flying Birds';
    case 'butterflies':
      return 'Butterflies';
    case 'highlight_ring':
      return 'Highlight Glow';
    default:
      return type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }
}

function sceneCharactersInShot(
  draft: DraftStoryboardScene,
  index: number,
  fromScript: Array<string[] | undefined>,
): string[] | undefined {
  if (Array.isArray(draft.charactersInShot)) return draft.charactersInShot;
  return fromScript[(draft.sceneNumber ?? index + 1) - 1] ?? fromScript[index];
}
