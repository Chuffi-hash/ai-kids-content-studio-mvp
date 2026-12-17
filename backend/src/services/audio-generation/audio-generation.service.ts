import { normalizeGeneratedClip } from '../quality-check/audio-quality.service.js';
import { allowsPeopleInScene } from '../google-flow/generation-prompt.service.js';
import { resolveVideoProductionConfig } from '../production-config/video-production-config.service.js';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { execFile } from 'child_process';
import { randomUUID, createHash } from 'crypto';
// @ts-ignore
import ffprobeStatic from '@ffprobe-installer/ffprobe';
import { prisma, updateScene, batchUpdateSceneTimelines, createSceneVersion, getSceneBySceneId, getCharacterById, getCharacterByName, getScenesByStoryId, getStoryByStoryId } from '../database/database.service.js';
import { TTSProviderFactory } from './tts-provider.factory.js';
import { AudioEffectType, SupportedVoice } from './tts-provider.interface.js';
import {
  AudioAlignmentProvider,
  AudioAlignmentProviderRegistry,
  buildLipSyncMeta,
} from './audio-alignment.provider.js';
import { SceneDialogue, SpeakingDirection, FacialExpression } from '../animation/vector-animation.engine.js';
import { resolveCharacterVoiceChoice } from './character-voice.js';
import { EMOTION_DELIVERY_MAP, SpeakingEmotion, calculateEmotionDelivery, normalizeEmotionIntensity } from './emotion-suggester.service.js';
import {
  resolveEffectiveLanguage,
  resolveEffectiveVoice,
  resolveCanonicalVoiceForCharacter,
  toTTSLanguageCode,
  isVoiceCompatibleWithLanguage,
  containsDevanagari,
  getStoryAudioPrefs,
} from './language-resolver.service.js';
import {
  calculateAuthoritativeSpeechSchedule,
  INITIAL_PAUSE_MS,
  SPEECH_GAP_MS,
  SceneSpeechSchedule,
  calculateRequiredSceneDurationMs,
  buildSpeechTimelineUpdates,
} from './speech-schedule.types.js';

const execFileAsync = promisify(execFile);

type SceneSpeechPersistenceUpdate = {
  animationData: any;
  generationStatus?: string;
  audioUrl?: string | null;
  actualAudioDurationMs?: number | null;
};

/**
 * Persist the updated speech data and extend this scene when measured TTS duration
 * exceeds its current bounds. Later scenes move by the exact extension so the
 * story remains contiguous instead of overlapping or silently truncating speech.
 */
const MIN_FITTED_SCENE_MS = 2000;
const FITTED_SCENE_TAIL_MS = 600;

/** Narrated still-image stories (no characters) whose scenes should end with their speech. */
async function storyFitsScenesToSpeech(storyId?: string | null): Promise<boolean> {
  if (!storyId) return false;
  const story = await getStoryByStoryId(storyId);
  if (!story) return false;
  const templateId = resolveVideoProductionConfig({ visualStyle: story.visualStyle, visualBible: (story.visualBible || {}) as Record<string, any> }).renderSettings.templateId;
  const characterCount = await prisma.storyCharacter.count({ where: { storyId: story.storyId } });
  return allowsPeopleInScene(templateId, characterCount);
}

async function persistSceneSpeechTimeline(
  scene: any,
  schedule: SceneSpeechSchedule,
  update: SceneSpeechPersistenceUpdate,
  tailBufferMs = 500,
  fitToSpeech = false,
): Promise<any> {
  const currentDurationMs = Math.max(0, (scene.endMs || 0) - (scene.startMs || 0));
  const required = calculateRequiredSceneDurationMs(currentDurationMs, schedule, tailBufferMs);
  const speechMs = Math.max(0, Math.round(schedule.totalSpeechDurationMs || 0));
  // Narrated still-image formats end each scene with its narration instead of holding dead air.
  const shrink = fitToSpeech && speechMs > 0;
  const durationMs = shrink ? Math.max(MIN_FITTED_SCENE_MS, speechMs + tailBufferMs) : required.durationMs;
  const extensionMs = durationMs - currentDurationMs;

  if (extensionMs === 0 || (!shrink && extensionMs < 0) || !scene.storyId) {
    return updateScene(scene.sceneId, {
      ...update,
      ...(extensionMs > 0
        ? { endMs: (scene.startMs || 0) + durationMs, estimatedDurationMs: durationMs }
        : {}),
    });
  }

  const storyScenes = await getScenesByStoryId(scene.storyId);
  const timeline = buildSpeechTimelineUpdates(
    storyScenes.map((item: any) => ({
      sceneId: item.sceneId,
      order: item.order,
      startMs: item.startMs,
      endMs: item.endMs,
    })),
    scene.sceneId,
    durationMs,
    shrink,
  );
  if (timeline.extensionMs === 0) {
    return updateScene(scene.sceneId, update);
  }

  const timelineUpdates = timeline.updates.map((item, index) =>
    index === 0 ? { ...item, ...update } : item,
  );

  const updatedScenes = await batchUpdateSceneTimelines(scene.storyId, timelineUpdates);
  const updatedScene = updatedScenes.find((item: any) => item.sceneId === scene.sceneId);
  if (!updatedScene) {
    throw new Error(`Scene timeline extension did not return updated scene ${scene.sceneId}`);
  }
  return updatedScene;
}

/**
 * Sanitizes error messages by redacting API keys, secrets, hashes, and bearer tokens.
 */
export function sanitizeErrorMessage(msg: string): string {
  if (!msg) return '';
  return msg
    .replace(/Bearer\s+[a-zA-Z0-9_\-\.]+/gi, 'Bearer [REDACTED]')
    .replace(/(?:key|token|secret|password)=["']?[a-zA-Z0-9_\-\.]+["']?/gi, '$1=[REDACTED]')
    .replace(/[a-f0-9]{32,64}/gi, '[HASH_REDACTED]');
}

/**
 * Rigorously sanitizes text before speech synthesis (TTS) to ensure:
 * 1. Markdown symbols, braces, brackets, and parentheticals are stripped.
 * 2. Production metadata lines (e.g. "Suggested Facial Expressions: ...", "Visual Prompt: ...") are completely eliminated.
 * 3. Emotion arrow notations ("Confused -> Surprised -> Worried") are removed.
 * 4. Purely instruction text is never spoken aloud by the voice actors.
 */
export function sanitizeTextForTTS(rawText: string): string {
  if (!rawText || typeof rawText !== 'string') return '';

  // 1. Remove bracketed / parenthetical notes and markdown formatting:
  let cleaned = rawText
    .replace(/\[\[.*?\]\]/gs, '')
    .replace(/\[.*?\]/gs, '')
    .replace(/\(.*?\)/gs, '')
    .replace(/[*_#`~]/g, '');

  // 2. Split into lines and filter out production instruction lines / labels:
  const lines = cleaned.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const cleanLines: string[] = [];

  for (const line of lines) {
    const stripped = line.replace(/^[-*•–—\s]+/, '').trim();

    // Check if line is a metadata/instruction line:
    if (
      /^(?:suggested\s+)?(?:facial\s+)?(?:expression(?:s)?|चेहरे के भाव|अभिव्यक्ति)\s*(?::|—|-)\s*/i.test(stripped) ||
      /^(?:suggested\s+)?(?:character\s+)?(?:emotion(?:s)?|speaking\s+emotion|भाव|बोलने का भाव)\s*(?::|—|-)\s*/i.test(stripped) ||
      /^(?:visual\s+prompt|background\s+prompt|visual|background|दृश्य|पृष्ठभूमि)\s*(?::|—|-)\s*/i.test(stripped) ||
      /^(?:camera\s+direction|camera\s+movement|camera\s+framing|camera|शॉट)\s*(?::|—|-)\s*/i.test(stripped) ||
      /^(?:scene\s+transition|transition)\s*(?::|—|-)\s*/i.test(stripped) ||
      /^(?:opening\s+caption|closing\s+caption|caption|कैप्शन)\s*(?::|—|-)\s*/i.test(stripped) ||
      /^(?:character\s+action|action|क्रिया|अभिनय)\s*(?::|—|-)\s*/i.test(stripped) ||
      /^(?:shot\s+type|shot\s+breakdown|shot)\s*(?::|—|-)\s*/i.test(stripped) ||
      /^(?:soundtrack|music|audio\s+effect|effects|overlay|overlays)\s*(?::|—|-)\s*/i.test(stripped) ||
      // Sequence of emotions with arrows: e.g. "Confused -> Surprised -> Worried -> Determined"
      /^(?:[A-Za-z\s]+(?:\s*(?:->|➔|-->|—>)\s*[A-Za-z\s]+)+)\.?$/i.test(stripped)
    ) {
      continue;
    }

    // Script direction labels ("**Visual Direction:** ...") are never spoken: the label goes,
    // the sentence after it stays (story scripts often narrate there). A bare label is dropped.
    const directionLabel = /^(?:visual\s+direction|stage\s+direction|scene\s+direction|scene\s+description|direction|दृश्य\s+निर्देश|निर्देश)\s*(?::|—|-)\s*/i;
    if (directionLabel.test(stripped)) {
      const rest = stripped.replace(directionLabel, '').trim();
      if (rest) cleanLines.push(rest);
      continue;
    }

    // Strip leading "Narration:" or "Narrator:" label if present
    const narrationPrefixMatch = stripped.match(/^(?:narration|narrator|सूत्रधार|कथावाचक)\s*(?::|—|-)\s*(.+)/i);
    if (narrationPrefixMatch && narrationPrefixMatch[1]) {
      cleanLines.push(narrationPrefixMatch[1].trim());
    } else {
      cleanLines.push(stripped);
    }
  }

  cleaned = cleanLines.join(' ').replace(/\s+/g, ' ').trim();

  // Strip residual emotion arrow notations e.g. "->", "➔", "-->"
  cleaned = cleaned.replace(/\s*(?:->|➔|-->|—>)\s*/g, ' ').trim();

  return cleaned;
}

export type DialogueBatchResultList = SceneDialogue[] & {
  failedDialogueIds: string[];
  failures: Array<{ id: string; error: string }>;
};

export class AudioGenerationService {
  private storageDir: string;
  private audioDir: string;

  constructor() {
    this.storageDir = process.env.STORAGE_DIR || './storage';
    this.audioDir = path.join(process.cwd(), this.storageDir, 'audio');
    if (!fs.existsSync(this.audioDir)) {
      fs.mkdirSync(this.audioDir, { recursive: true });
    }
  }

  /**
   * Retrieves available voices catalogue and system capabilities.
   */
  async getVoices(provider?: string): Promise<{
    activeProvider: string;
    isKokoroAvailable: boolean;
    isFishAudioAvailable: boolean;
    voices: SupportedVoice[];
    fishAudioVoices: SupportedVoice[];
    effects: Array<{ id: string; name: string; description: string }>;
    providers: Array<{ id: string; name: string; available: boolean; model?: string; isFree?: boolean }>;
  }> {
    return await TTSProviderFactory.getAllVoices(provider);
  }

  /**
   * Generates a short voice preview audio sample for user auditioning.
   * Deterministically cached based on text, language, voice, emotion, intensity, speed, and effect.
   */
  async previewVoice(options: {
    voice?: string;
    provider?: string;
    speed?: number;
    effect?: AudioEffectType;
    sampleText?: string;
    lang?: string;
    emotion?: SpeakingEmotion;
    emotionIntensity?: number;
  }): Promise<{
    audioUrl: string;
    durationMs: number;
    voice: string;
    provider: string;
    effect: AudioEffectType;
    emotion: SpeakingEmotion;
    emotionIntensity: number;
  }> {
    const providerInstance = await TTSProviderFactory.getProvider(options.provider);
    const effectiveLang = resolveEffectiveLanguage({ lang: options.lang, text: options.sampleText });
    const voice = resolveEffectiveVoice({
      requestedVoice: options.voice,
      lang: effectiveLang,
      provider: options.provider,
    });
    const lang = toTTSLanguageCode(effectiveLang, providerInstance.name);
    const effect = options.effect || 'normal';
    const speed = options.speed || 1.0;
    const emotion = (options.emotion || 'neutral') as SpeakingEmotion;

    // Delivery calculation with subtle emotion intensity: neutral = 0%, non-neutral = 15%
    const defaultIntensity = emotion === 'neutral' ? 0 : 15;
    const resolvedIntensity = options.emotionIntensity !== undefined ? options.emotionIntensity : defaultIntensity;

    const delivery = calculateEmotionDelivery({
      emotion,
      intensity: resolvedIntensity,
      baseSpeed: speed,
      baseEffect: effect,
    });

    const defaultHindiSample = "नमस्ते! मैं आपके साथ एक शानदार कहानी सुनाने के लिए तैयार हूँ।";
    const defaultEnglishSample = "Hello! I am ready to tell a wonderful story for you.";
    const previewText = (options.sampleText || (lang === 'hi' ? defaultHindiSample : defaultEnglishSample)).trim();

    // Deterministic cache key incorporating provider, text, lang, voice, emotion, intensity, speed, effect, pitch, presence
    const cacheKey = createHash('sha256')
      .update(JSON.stringify({
        provider: providerInstance.name,
        text: previewText,
        lang,
        voice,
        emotion,
        intensity: delivery.intensity,
        speed: delivery.calibratedSpeed,
        effect: delivery.effectiveEffect,
        pitch: delivery.pitchShiftSemitones,
        presence: delivery.presenceGainDb,
      }))
      .digest('hex')
      .substring(0, 16);

    const ext = providerInstance.name === 'fish_audio' ? 'mp3' : 'wav';
    const cachedFilename = `preview-${providerInstance.name}-${voice}-${cacheKey}.${ext}`;
    const cachedFilePath = path.join(this.audioDir, cachedFilename);

    // Reuse existing cached preview if file exists and has valid size
    if (fs.existsSync(cachedFilePath) && fs.statSync(cachedFilePath).size > 1000) {
      let durationMs = 0;
      try {
        durationMs = await this.probeAudioDuration(cachedFilePath);
      } catch {
        durationMs = 2500;
      }
      return {
        audioUrl: `/storage/audio/${cachedFilename}`,
        durationMs,
        voice,
        provider: providerInstance.name,
        effect: delivery.effectiveEffect,
        emotion,
        emotionIntensity: delivery.intensity,
      };
    }

    const result = await providerInstance.generateSpeech(previewText, {
      voice,
      speed: delivery.calibratedSpeed,
      effect: delivery.effectiveEffect,
      lang,
      emotion,
      emotionIntensity: delivery.intensity,
      sentencePause: delivery.sentencePause,
      clausePause: delivery.clausePause,
      pitchShiftSemitones: delivery.pitchShiftSemitones,
      presenceGainDb: delivery.presenceGainDb,
    });

    await fs.promises.writeFile(cachedFilePath, result.audioBuffer);

    let durationMs = result.durationMs;
    if (!durationMs || durationMs <= 0) {
      try {
        durationMs = await this.probeAudioDuration(cachedFilePath);
      } catch {
        durationMs = 2500;
      }
    }

    return {
      audioUrl: `/storage/audio/${cachedFilename}`,
      durationMs,
      voice,
      provider: providerInstance.name,
      effect: delivery.effectiveEffect,
      emotion,
      emotionIntensity: delivery.intensity,
    };
  }

  /**
   * Generates spoken narration audio from text for a given scene.
   * Saves the audio file, accurately measures its duration with ffprobe,
   * updates the database record, and creates a scene version entry.
   */
  async generateNarrationAudio(options: {
    sceneId: string;
    narration: string;
    provider?: string;
    voice?: string;
    speed?: number;
    effect?: AudioEffectType;
    lang?: string;
    emotion?: SpeakingEmotion;
    emotionIntensity?: number;
  }): Promise<{
    audioUrl: string;
    durationMs: number;
    filename: string;
    provider: string;
    voice: string;
    requestedVoice?: string;
    actualVoice?: string;
    isFallback?: boolean;
    fallbackReason?: string;
    effect: AudioEffectType;
    emotion: SpeakingEmotion;
    emotionIntensity: number;
    wordTimings?: Array<{ text: string; startMs: number; endMs: number }>;
    wordTimingSource: 'forced_aligner' | 'estimated' | 'none';
    wordTimingIsApproximate: boolean;
    wordTimingWarning?: string;
  }> {
    const { sceneId, narration, speed = 1.0, effect = 'normal' } = options;

    if (!narration || narration.trim().length === 0) {
      throw new Error('Narration text is required for audio generation');
    }

    const scene = await getSceneBySceneId(sceneId);
    // A caller that names no voice (bulk generation, render-time regeneration) uses the
    // narrator voice saved on the scene, e.g. the Fish Audio narrator chosen at import.
    const savedNarration = (scene?.animationData as any)?.narrationConfig || {};
    // Always read saved voice/lang/emotion — only the provider switch should suppress the saved provider.
    // Previously useSaved = !options.provider && !options.voice caused the saved voice to be dropped
    // when the caller passed options.provider to switch TTS engine but omitted voice.
    const story = scene?.storyId ? await getStoryByStoryId(scene.storyId) : null;
    const storyAudioPrefs = getStoryAudioPrefs(story);
    // Provider precedence: explicit option > scene-saved narrationConfig > story-level voiceEngine
    const provider = options.provider
      || savedNarration.provider
      || storyAudioPrefs.voiceEngine
      || undefined;
    const voice = options.voice || savedNarration.voice || undefined;
    const lang = options.lang || savedNarration.lang || undefined;
    // Emotion: explicit option > saved narrationConfig emotion > neutral
    const emotion = options.emotion || savedNarration.emotion || 'neutral';
    const emotionIntensity = options.emotionIntensity !== undefined
      ? options.emotionIntensity
      : savedNarration.emotionIntensity;
    const effectiveLang = resolveEffectiveLanguage({
      lang,
      text: narration,
      projectLang: storyAudioPrefs.lang,
    });
    const selectedVoice = resolveEffectiveVoice({
      requestedVoice: voice,
      lang: effectiveLang,
      provider,
    });

    const delivery = calculateEmotionDelivery({
      emotion,
      intensity: emotionIntensity,
      baseSpeed: speed,
      baseEffect: effect,
    });

    console.log(`[AudioGeneration] Generating narration for scene ${sceneId}: "${narration.substring(0, 60)}..." (provider: ${provider || 'default'}, voice: ${selectedVoice}, lang: ${effectiveLang}, emotion: ${emotion}, intensity: ${delivery.intensity}%)`);

    // Clean narration text: rigorously filter production metadata, stage directions, and instruction labels
    const textToSpeak = sanitizeTextForTTS(narration);
    if (!textToSpeak || textToSpeak.length === 0) {
      throw new Error('No spoken narration content found after stripping metadata instructions');
    }

    // Select TTS provider (Kokoro-82M by default or fallback)
    const providerInstance = await TTSProviderFactory.getProvider(provider);

    let ttsResult;
    let isFallback = false;
    let fallbackReason: string | undefined;
    let actualVoice = selectedVoice;

    try {
      ttsResult = await providerInstance.generateSpeech(textToSpeak, {
        voice: selectedVoice,
        speed: delivery.calibratedSpeed,
        effect: delivery.effectiveEffect,
        lang: effectiveLang,
        emotion,
        emotionIntensity: delivery.intensity,
        sentencePause: delivery.sentencePause,
        clausePause: delivery.clausePause,
        pitchShiftSemitones: delivery.pitchShiftSemitones,
        presenceGainDb: delivery.presenceGainDb,
      });
      actualVoice = ttsResult.voice || selectedVoice;
    } catch (err: any) {
      console.warn(`[AudioGeneration] TTS generation with provider "${providerInstance.name}" failed:`, err);
      // For Fish Audio: transparently fall back to Kokoro TTS without exposing API keys
      if (providerInstance.name === 'fish_audio') {
        const sanitizedErr = sanitizeErrorMessage(err.message || String(err));
        console.warn(`[AudioGeneration] Fish Audio failed, transparently falling back to Kokoro TTS: ${sanitizedErr}`);
        try {
          const fallbackProvider = await TTSProviderFactory.getProvider('kokoro_82m');
          const fallbackVoice = effectiveLang === 'hi' ? 'hf_alpha' : 'af_heart';
          ttsResult = await fallbackProvider.generateSpeech(textToSpeak, {
            voice: fallbackVoice,
            speed: delivery.calibratedSpeed,
            effect: delivery.effectiveEffect,
            lang: effectiveLang,
            emotion,
            emotionIntensity: delivery.intensity,
          });
          isFallback = true;
          fallbackReason = `Fish Audio reference or service unavailable (${sanitizedErr}). Safely fell back to Kokoro TTS.`;
          actualVoice = fallbackVoice;
        } catch (fallbackErr: any) {
          console.warn('[AudioGeneration] Kokoro TTS fallback failed, attempting Google TTS:', fallbackErr);
          const googleFallback = await TTSProviderFactory.getProvider('google');
          const googleVoice = effectiveLang === 'hi' ? 'hi-IN-Standard' : 'en-US-Standard';
          ttsResult = await googleFallback.generateSpeech(textToSpeak, {
            voice: googleVoice,
            speed: delivery.calibratedSpeed,
            effect: delivery.effectiveEffect,
            lang: toTTSLanguageCode(effectiveLang, 'google'),
          });
          isFallback = true;
          fallbackReason = `Fish Audio & Kokoro unavailable. Safely fell back to Google TTS.`;
          actualVoice = googleVoice;
        }
      } else if (providerInstance.name !== 'google') {
        console.log('[AudioGeneration] Attempting fallback to Google TTS...');
        const fallbackProvider = await TTSProviderFactory.getProvider('google');
        const fallbackVoice = effectiveLang === 'hi' ? 'hi-IN-Standard' : 'en-US-Standard';
        try {
          ttsResult = await fallbackProvider.generateSpeech(textToSpeak, {
            voice: fallbackVoice,
            speed: delivery.calibratedSpeed,
            effect: delivery.effectiveEffect,
            lang: toTTSLanguageCode(effectiveLang, 'google'),
          });
          isFallback = true;
          fallbackReason = `${providerInstance.name} failed (${sanitizeErrorMessage(err?.message || String(err)).slice(0, 240)}). Safely fell back to Google TTS.`;
          actualVoice = fallbackVoice;
        } catch (fallbackErr: any) {
          throw new Error(`Narration speech generation failed for language "${effectiveLang}": ${sanitizeErrorMessage(err.message || String(err))} (fallback: ${sanitizeErrorMessage(fallbackErr.message || String(fallbackErr))})`);
        }
      } else {
        throw new Error(`Narration speech generation failed for language "${effectiveLang}": ${sanitizeErrorMessage(err.message || String(err))}`);
      }
    }

    const timestamp = Date.now();
    const filename = `narration-${sceneId}-${timestamp}.${ttsResult.format}`;
    const filePath = path.join(this.audioDir, filename);

    await fs.promises.writeFile(filePath, ttsResult.audioBuffer);
    console.log(`[AudioGeneration] Audio file saved to ${filePath}, size: ${ttsResult.audioBuffer.length} bytes`);
    const loudnessNormalized = await normalizeGeneratedClip(filePath);
    const savedAudioBuffer = loudnessNormalized ? await fs.promises.readFile(filePath) : ttsResult.audioBuffer;

    // Accurately probe duration using ffprobe
    let durationMs = 0;
    let durationIsEstimate = false;
    try {
      durationMs = await this.probeAudioDuration(filePath);
      console.log(`[AudioGeneration] Probed audio duration: ${durationMs}ms`);
    } catch (probeError) {
      console.warn(`[AudioGeneration] Failed to probe duration via ffprobe, estimating from word count:`, probeError);
      const words = textToSpeak.split(/\s+/).length;
      durationMs = Math.round(words * 450 + 1000);
      durationIsEstimate = true;
    }

    const audioUrl = `/storage/audio/${filename}`;
    const wordAlignment = await AudioAlignmentProviderRegistry.alignWordTimings({
      audioPath: filePath,
      audioBuffer: savedAudioBuffer,
      text: textToSpeak,
      lang: effectiveLang,
      durationMs,
    });

    // Update scene and persist narrator word-timing provenance with the same audio asset.
    const existingScene = await getSceneBySceneId(sceneId);
    if (existingScene) {
      const existingAnimationData = (existingScene.animationData as any) || {};
      await updateScene(existingScene.sceneId, {
        audioUrl,
        actualAudioDurationMs: durationMs,
        animationData: {
          ...existingAnimationData,
          narrationSourceText: narration,
          narrationSpokenText: textToSpeak,
          narrationWordTimings: wordAlignment.wordTimings || [],
          narrationWordTimingSource: wordAlignment.wordTimingSource,
          narrationWordTimingIsApproximate: wordAlignment.wordTimingIsApproximate,
          narrationWordTimingWarning: wordAlignment.wordTimingWarning,
          narrationProviderUsed: ttsResult.provider,
          narrationIsFallback: isFallback,
          narrationDurationIsEstimate: durationIsEstimate,
          narrationLoudnessNormalized: loudnessNormalized,
        },
        generationStatus: 'completed',
      });

      // Record a SceneVersion
      await createSceneVersion({
        id: randomUUID(),
        sceneId: existingScene.sceneId,
        narration: textToSpeak,
        audioUrl,
        durationMs,
        prompt: existingScene.visualPrompt,
        cameraDirection: existingScene.cameraDirection,
        imageUrl: existingScene.imageUrl,
        videoUrl: existingScene.videoUrl,
      });
    }

    return {
      audioUrl,
      durationMs,
      filename,
      provider: ttsResult.provider,
      voice: actualVoice,
      requestedVoice: selectedVoice,
      actualVoice,
      isFallback,
      fallbackReason,
      effect: ttsResult.effect,
      emotion,
      emotionIntensity: delivery.intensity,
      wordTimings: wordAlignment.wordTimings,
      wordTimingSource: wordAlignment.wordTimingSource,
      wordTimingIsApproximate: wordAlignment.wordTimingIsApproximate,
      wordTimingWarning: wordAlignment.wordTimingWarning,
    };
  }

  /**
   * Generates character dialogue audio using Kokoro-82M, calculates exact duration,
   * derives lip-sync viseme cues, and saves the dialogue audio file.
   */
  /**
   * Generates spoken audio for a single dialogue line spoken by a character in a scene,
   * derives lip-sync viseme cues, and saves the dialogue audio file.
   * Follows strict precedence: Project defaults -> Character defaults -> Scene overrides -> Dialogue-line overrides.
   */
  async generateCharacterDialogueAudio(options: {
    id?: string;
    sceneId: string;
    speakerType?: 'character' | 'narrator';
    characterId?: string;
    characterInstanceId?: string;
    characterName: string;
    text: string;
    voice?: string;
    speakingDirection?: SpeakingDirection;
    emotion?: SpeakingEmotion;
    emotionIntensity?: number;
    facialExpression?: FacialExpression;
    speed?: number;
    effect?: AudioEffectType;
    volume?: number;
    startMs?: number;
    provider?: string;
    lang?: string;
    allowSimultaneous?: boolean;
    alignmentProvider?: AudioAlignmentProvider;
    /** The user chose this line's voice for this line only; it beats the character's voice. */
    voiceOverride?: boolean;
  }): Promise<SceneDialogue> {
    const {
      id,
      sceneId,
      speakerType,
      characterId,
      characterInstanceId,
      characterName,
      text,
      speakingDirection,
      emotion,
      emotionIntensity,
      facialExpression,
      startMs = 0,
      effect = 'normal',
      volume = 1.0,
      provider,
      allowSimultaneous,
      alignmentProvider,
    } = options;

    if (!text || text.trim().length === 0) {
      throw new Error('Dialogue text is required');
    }

    const textToSpeak = sanitizeTextForTTS(text);
    if (!textToSpeak || textToSpeak.length === 0) {
      throw new Error('No spoken dialogue content found after stripping metadata instructions');
    }

    // 1. Fetch Scene and Story for Hierarchical Precedence
    const scene = await getSceneBySceneId(sceneId);
    const story = scene?.storyId ? await getStoryByStoryId(scene.storyId) : null;

    // A. Project defaults
    const storyAudioPrefs = getStoryAudioPrefs(story);
    // Story-level voice map (assigned at import time, beats shared character saved voice)
    const storyScriptProd = (story?.visualBible as any)?.scriptProduction;
    const storyCharVoicesMap = storyScriptProd?.characterVoices as Record<string, { voiceId: string; provider: string }> | undefined;
    const storyNarratorVoice = storyScriptProd?.narratorVoice as { voiceId: string; provider: string } | undefined;
    const projectLang = storyAudioPrefs.lang ?? 'hi';
    const projectVoice = projectLang === 'hi' ? 'hf_alpha' : 'af_heart';

    // B. Character defaults
    let charLang: string | undefined;
    let charVoiceId: string | undefined;
    let charSpeed: number | undefined;
    let charEmotion: string | undefined;
    let charIntensity: number | undefined;
    let charEffect: AudioEffectType | undefined;
    let charProvider: string | undefined;
    let charModel: string | undefined;

    let fetchedChar: any = null;
    try {
      fetchedChar = characterId ? await getCharacterById(characterId) : null;
      if (!fetchedChar && characterName) {
        fetchedChar = await getCharacterByName(characterName);
      }
      const voiceConfig = (fetchedChar?.canonicalAppearance as any)?.voiceConfig || (fetchedChar as any)?.voiceConfig;
      if (voiceConfig) {
        charLang = voiceConfig.lang;
        charVoiceId = voiceConfig.voiceId;
        charSpeed = voiceConfig.speed;
        charEmotion = voiceConfig.emotion || voiceConfig.style;
        charIntensity = voiceConfig.emotionIntensity;
        charEffect = voiceConfig.effect;
        charProvider = voiceConfig.provider;
        charModel = voiceConfig.model;
      }
    } catch (err) {
      console.warn(`[AudioGeneration] Could not fetch character ${characterId || characterName} for voiceConfig:`, err);
    }

    // The character's own saved voice, before any name-based guess below.
    const savedCharVoiceId = charVoiceId && charVoiceId !== 'default' ? charVoiceId : undefined;
    const savedCharProvider = savedCharVoiceId ? charProvider : undefined;

    // Character default voice heuristics based on species/name if no explicit voiceConfig
    const textHasDevanagari = /[\u0900-\u097F]/.test(textToSpeak);
    if (!charVoiceId || charVoiceId === 'default') {
      const lowerName = (characterName || '').toLowerCase();
      const lowerId = (characterId || '').toLowerCase();
      const isHindiContext = (options.lang === 'hi') || (charLang === 'hi') || (projectLang === 'hi') || textHasDevanagari;
      if (
        lowerId.includes('earth') ||
        lowerName.includes('earth') ||
        lowerName.includes('terra') ||
        lowerName.includes('planet') ||
        characterName.includes('पृथ्वी')
      ) {
        charVoiceId = isHindiContext ? 'hf_alpha' : 'bm_daniel';
        charLang = isHindiContext ? 'hi' : (charLang || 'en');
      } else if (lowerId.includes('pip') || lowerName.includes('bear')) {
        charVoiceId = isHindiContext ? 'hm_omega' : 'bm_george';
        charLang = isHindiContext ? 'hi' : (charLang || 'en');
      } else if (lowerId.includes('sammy') || lowerName.includes('kid') || lowerName.includes('boy')) {
        charVoiceId = isHindiContext ? 'hm_omega' : 'am_adam';
        charLang = isHindiContext ? 'hi' : (charLang || 'en');
      } else if (lowerName.includes('robot')) {
        charVoiceId = isHindiContext ? 'hm_psi' : 'bm_lewis';
        charLang = isHindiContext ? 'hi' : (charLang || 'en');
      } else if (lowerName.includes('girl')) {
        charVoiceId = isHindiContext ? 'hf_beta' : 'af_bella';
        charLang = isHindiContext ? 'hi' : (charLang || 'en');
      }
    }

    // C. Scene overrides (characterPerformances)
    const animData = (scene as any)?.animationData;
    const scenePerf =
      (characterInstanceId && animData?.characterPerformances?.[characterInstanceId]) ||
      (characterId && animData?.characterPerformances?.[characterId]) ||
      (characterName && animData?.characterPerformances?.[characterName]);

    const sceneLang = scenePerf?.lang;
    const sceneVoiceId = scenePerf?.voiceId;
    const sceneSpeed = scenePerf?.speed;
    const sceneEmotion = scenePerf?.emotion;
    const sceneIntensity = scenePerf?.emotionIntensity;
    const sceneProvider = scenePerf?.provider;

    // D. Dialogue-line overrides
    const lineLang = options.lang;
    const lineVoiceId = (options.voice && options.voice !== 'default') ? options.voice : undefined;
    const lineSpeed = options.speed;
    const lineEmotion = emotion || speakingDirection;
    const lineIntensity = emotionIntensity;
    const lineEffect = (effect && effect !== 'normal') ? effect : undefined;
    // A character sounds the same in every scene: story voice map beats shared character record,
    // unless the user picked this line's voice on purpose.
    const isNarratorLine = speakerType === 'narrator' ||
      (!characterId && !characterInstanceId && characterName?.trim().toLowerCase() === 'narrator');
    const storyVoiceForLine = isNarratorLine
      ? storyNarratorVoice
      : (characterId ? storyCharVoicesMap?.[characterId] : undefined);
    const voiceChoice = resolveCharacterVoiceChoice({
      line: { voice: lineVoiceId, provider, voiceOverride: options.voiceOverride },
      scene: { voiceId: sceneVoiceId, provider: sceneProvider },
      character: { voiceId: savedCharVoiceId, provider: savedCharProvider },
      storyVoice: storyVoiceForLine,
    });
    // Provider source follows voice source. When the voice comes from the story map or the
    // character record, the provider also comes from there — the caller-passed `provider` only
    // wins for explicit line overrides, so an old "kokoro" value on the line can't beat an
    // Edge TTS voice from the story map.
    const effectiveProvider = voiceChoice.source === 'line-override'
      ? (provider || voiceChoice.provider || storyAudioPrefs.voiceEngine || undefined)
      : voiceChoice.source === 'none'
        ? (provider || sceneProvider || charProvider || storyAudioPrefs.voiceEngine || undefined)
        : (voiceChoice.provider || storyAudioPrefs.voiceEngine || undefined);

    // Effective language resolution: Line override -> Scene override -> Character setting -> Text content -> Story project -> Default Hindi
    const effectiveLang = resolveEffectiveLanguage({
      lang: lineLang || sceneLang || charLang,
      text: textToSpeak,
      projectLang: storyAudioPrefs.lang,
      characterLang: charLang,
    });

    // Effective voice resolution with strict language compatibility (never allows English voice for Hindi)
    const effectiveVoice = resolveEffectiveVoice({
      requestedVoice: voiceChoice.voice || charVoiceId,
      characterName: characterName || (fetchedChar as any)?.name,
      species: (fetchedChar as any)?.species,
      lang: effectiveLang,
      provider: effectiveProvider,
    });

    const effectiveEmotion = ((lineEmotion || sceneEmotion || charEmotion || 'neutral') as string).toLowerCase() as SpeakingEmotion;
    const baseSpeed = lineSpeed ?? sceneSpeed ?? charSpeed ?? 1.0;
    const baseEffect = lineEffect || charEffect || 'normal';

    // Effective intensity according to strict precedence: neutral = 0%, subtle non-neutral = 15%
    let effectiveIntensity = lineIntensity !== undefined
      ? lineIntensity
      : (sceneIntensity !== undefined
        ? sceneIntensity
        : (charIntensity !== undefined ? charIntensity : undefined));

    if (effectiveIntensity === undefined) {
      effectiveIntensity = effectiveEmotion === 'neutral' ? 0 : 15;
    }

    // Calculate emotion delivery with intensity
    const delivery = calculateEmotionDelivery({
      emotion: effectiveEmotion,
      intensity: effectiveIntensity,
      baseSpeed,
      baseEffect,
    });

    console.log(
      `[AudioGeneration] Generating dialogue for character "${characterName}": "${textToSpeak.slice(0, 40)}..." (lang: ${effectiveLang}, voice: ${effectiveVoice}, provider: ${effectiveProvider || 'default'}, speed: ${delivery.calibratedSpeed}, effect: ${delivery.effectiveEffect}, emotion: ${effectiveEmotion}, intensity: ${delivery.intensity}%)`
    );

    // Emotion changes pace and pauses, never pitch, for characters: a pitch shift per
    // emotion made the same character sound like a different person from scene to scene.
    const isNarratorSpeakerLine =
      speakerType === 'narrator' ||
      (!characterId && !characterInstanceId && characterName?.trim().toLowerCase() === 'narrator');

    // 2. Synthesize speech using TTS provider (Kokoro-82M by default or Fish Audio)
    const providerInstance = await TTSProviderFactory.getProvider(effectiveProvider);
    let ttsResult;
    let isFallback = false;
    let fallbackReason: string | undefined;
    let actualVoice = effectiveVoice;

    const isExplicitProvider = Boolean(effectiveProvider && effectiveProvider.toLowerCase() !== 'auto');
    try {
      ttsResult = await providerInstance.generateSpeech(textToSpeak, {
        voice: effectiveVoice,
        speed: delivery.calibratedSpeed,
        effect: delivery.effectiveEffect,
        lang: effectiveLang,
        emotion: effectiveEmotion,
        emotionIntensity: delivery.intensity,
        sentencePause: delivery.sentencePause,
        clausePause: delivery.clausePause,
        pitchShiftSemitones: isNarratorSpeakerLine ? delivery.pitchShiftSemitones : 0,
        presenceGainDb: delivery.presenceGainDb,
      });
      actualVoice = ttsResult.voice || effectiveVoice;
    } catch (err: any) {
      console.warn(`[AudioGeneration] Dialogue TTS with provider "${providerInstance.name}" failed:`, err);
      // Do not silently fall back from an explicitly pinned provider (e.g. kokoro/mock) to generic Google voice,
      // as that masks failures and drops distinct character voices.
      if (isExplicitProvider && providerInstance.name !== 'fish_audio') {
        throw new Error(
          `Dialogue speech generation failed for provider "${providerInstance.name}" (${effectiveLang}): ${sanitizeErrorMessage(err.message || String(err))}`
        );
      }
      // For Fish Audio: transparently fall back to Kokoro TTS without leaking keys
      if (providerInstance.name === 'fish_audio') {
        const sanitizedErr = sanitizeErrorMessage(err.message || String(err));
        console.warn(`[AudioGeneration] Falling back from Fish Audio to Kokoro TTS for dialogue: ${sanitizedErr}`);
        try {
          const fallbackProvider = await TTSProviderFactory.getProvider('kokoro_82m');
          const fallbackVoice = effectiveLang === 'hi' ? 'hf_alpha' : 'af_heart';
          ttsResult = await fallbackProvider.generateSpeech(textToSpeak, {
            voice: fallbackVoice,
            speed: delivery.calibratedSpeed,
            effect: delivery.effectiveEffect,
            lang: effectiveLang,
            emotion: effectiveEmotion,
            emotionIntensity: delivery.intensity,
          });
          isFallback = true;
          fallbackReason = `Fish Audio unavailable (${sanitizedErr}). Safely fell back to Kokoro TTS.`;
          actualVoice = fallbackVoice;
        } catch (fallbackErr: any) {
          console.warn('[AudioGeneration] Kokoro TTS fallback failed, attempting Google TTS for dialogue:', fallbackErr);
          const fallback = await TTSProviderFactory.getProvider('google');
          const fallbackVoice = effectiveLang === 'hi' ? 'hi-IN-Standard' : 'en-US-Standard';
          ttsResult = await fallback.generateSpeech(textToSpeak, {
            voice: fallbackVoice,
            speed: delivery.calibratedSpeed,
            effect: delivery.effectiveEffect,
            lang: toTTSLanguageCode(effectiveLang, 'google'),
          });
          isFallback = true;
          fallbackReason = `Fish Audio & Kokoro unavailable. Safely fell back to Google TTS.`;
          actualVoice = fallbackVoice;
        }
      } else if (providerInstance.name !== 'google') {
        console.log('[AudioGeneration] Falling back to Google TTS for dialogue...');
        const fallback = await TTSProviderFactory.getProvider('google');
        const fallbackVoice = effectiveLang === 'hi' ? 'hi-IN-Standard' : 'en-US-Standard';
        try {
          ttsResult = await fallback.generateSpeech(textToSpeak, {
            voice: fallbackVoice,
            speed: delivery.calibratedSpeed,
            effect: delivery.effectiveEffect,
            lang: toTTSLanguageCode(effectiveLang, 'google'),
          });
          isFallback = true;
          fallbackReason = `${providerInstance.name} failed (${sanitizeErrorMessage(err?.message || String(err)).slice(0, 240)}). Safely fell back to Google TTS.`;
          actualVoice = fallbackVoice;
        } catch (fallbackErr: any) {
          throw new Error(`Dialogue speech generation failed for language "${effectiveLang}": ${sanitizeErrorMessage(err.message || String(err))} (fallback: ${sanitizeErrorMessage(fallbackErr.message || String(fallbackErr))})`);
        }
      } else {
        throw new Error(`Dialogue speech generation failed for language "${effectiveLang}": ${sanitizeErrorMessage(err.message || String(err))}`);
      }
    }

    const timestamp = Date.now();
    const cleanId = (characterId || 'char').replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `dialogue-${sceneId}-${cleanId}-${timestamp}.${ttsResult.format}`;
    const filePath = path.join(this.audioDir, filename);

    await fs.promises.writeFile(filePath, ttsResult.audioBuffer);
    const loudnessNormalized = await normalizeGeneratedClip(filePath);
    const savedAudioBuffer = loudnessNormalized ? await fs.promises.readFile(filePath) : ttsResult.audioBuffer;

    // 3. Measure duration accurately using ffprobe
    let durationMs = 0;
    try {
      durationMs = await this.probeAudioDuration(filePath);
    } catch {
      const words = textToSpeak.split(/\s+/).length;
      durationMs = Math.round((words * 400 + 400) / delivery.calibratedSpeed);
    }

    // 4. Derive time-coded mouth cues (Rhubarb speech recognizer -> WAV energy approximation -> unaligned)
    const isNarratorSpeaker =
      speakerType === 'narrator' ||
      (!characterId && !characterInstanceId && characterName?.trim().toLowerCase() === 'narrator');

    const alignmentInput = {
      audioPath: filePath,
      audioBuffer: savedAudioBuffer,
      text: textToSpeak,
      lang: effectiveLang,
      durationMs,
    };
    const alignmentResult = isNarratorSpeaker
      ? await AudioAlignmentProviderRegistry.alignWordTimings(alignmentInput).then((wordAlignment) => ({
          mode: 'unaligned' as const,
          provider: 'none',
          isApproximate: false,
          isPhonemeAligned: false,
          timingSource: 'none' as const,
          visemeCues: [],
          wordTimings: wordAlignment.wordTimings,
          wordTimingSource: wordAlignment.wordTimingSource,
          wordTimingIsApproximate: wordAlignment.wordTimingIsApproximate,
          wordTimingWarning: wordAlignment.wordTimingWarning,
        }))
      : await AudioAlignmentProviderRegistry.alignAudio(
          alignmentInput,
          { provider: alignmentProvider },
        );

    const dialogueItem: SceneDialogue = {
      id: id || randomUUID(),
      speakerType: isNarratorSpeaker ? 'narrator' : 'character',
      characterId: isNarratorSpeaker ? undefined : characterId,
      characterInstanceId: isNarratorSpeaker ? undefined : characterInstanceId,
      characterName: isNarratorSpeaker ? 'Narrator' : characterName,
      text: textToSpeak,
      lang: effectiveLang,
      voice: ttsResult.voice || effectiveVoice,
      speakingDirection: effectiveEmotion,
      emotion: effectiveEmotion,
      emotionIntensity: delivery.intensity,
      facialExpression,
      speed: baseSpeed,
      effect: delivery.effectiveEffect,
      volume: typeof volume === 'number' && Number.isFinite(volume) ? Math.max(0, Math.min(2.0, volume)) : 1.0,
      audioUrl: `/storage/audio/${filename}`,
      audioStatus: 'completed',
      provider: ttsResult.provider || effectiveProvider,
      model: (ttsResult.provider || effectiveProvider) === 'fish_audio' ? 's2.1-pro-free' : undefined,
      isFallback,
      fallbackReason,
      requestedVoice: effectiveVoice,
      actualVoice,
      allowSimultaneous: Boolean(allowSimultaneous),
      voiceOverride: options.voiceOverride === true && voiceChoice.source === 'line-override',
      audioMeta: {
        text: textToSpeak,
        lang: effectiveLang,
        voice: actualVoice,
        provider: ttsResult.provider || effectiveProvider,
        model: (ttsResult.provider || effectiveProvider) === 'fish_audio' ? 's2.1-pro-free' : undefined,
        emotion: effectiveEmotion,
        emotionIntensity: delivery.intensity,
        speed: baseSpeed,
        effect: delivery.effectiveEffect,
        volume: typeof volume === 'number' && Number.isFinite(volume) ? Math.max(0, Math.min(2.0, volume)) : 1.0,
      },
      startMs,
      durationMs,
      visemeCues: alignmentResult.visemeCues,
      wordTimings: alignmentResult.wordTimings,
      wordTimingSource: alignmentResult.wordTimingSource || 'estimated',
      wordTimingIsApproximate: alignmentResult.wordTimingIsApproximate ?? true,
      wordTimingWarning: alignmentResult.wordTimingWarning,
      lipSyncMeta: isNarratorSpeaker ? undefined : buildLipSyncMeta(alignmentResult),
    };

    return dialogueItem;
  }

  private invalidateDialogueAudioOnFailure(
    line: SceneDialogue,
    errorMessage: string,
    provider?: string,
  ): SceneDialogue {
    return {
      ...line,
      audioUrl: undefined,
      audioMeta: undefined,
      visemeCues: [],
      wordTimings: undefined,
      wordTimingSource: 'none',
      wordTimingIsApproximate: true,
      wordTimingWarning: 'Dialogue audio failed; word timing is unavailable.',
      audioStatus: 'failed',
      audioError: errorMessage,
      lipSyncMeta: {
        mode: 'unaligned',
        provider: provider || line.provider || 'none',
        isApproximate: false,
        isPhonemeAligned: false,
        timingSource: 'none',
        alignedAt: new Date().toISOString(),
        warning: `TTS generation failed; stale audio invalidated (${errorMessage}).`,
      },
    };
  }

  private alignSceneDialogueSchedule(
    scene: any,
    dialogueLines: SceneDialogue[],
  ): { speechSchedule: SceneSpeechSchedule; alignedDialogueLines: SceneDialogue[] } {
    const narrationDurationMs = scene.actualAudioDurationMs || 0;
    const speechSchedule = calculateAuthoritativeSpeechSchedule({
      narration: scene.narration && (scene.audioUrl || narrationDurationMs > 0)
        ? { text: scene.narration, durationMs: narrationDurationMs || 3000, startMs: INITIAL_PAUSE_MS }
        : undefined,
      dialogues: dialogueLines.map((d) => ({
        id: d.id,
        characterId: d.characterId,
        characterInstanceId: d.characterInstanceId,
        characterName: d.characterName,
        text: d.text,
        audioUrl: d.audioUrl,
        durationMs: d.durationMs || 3000,
        startMs: d.startPinned || d.allowSimultaneous ? d.startMs : undefined,
        allowSimultaneous: d.allowSimultaneous,
        isEstimate: !Boolean(d.audioUrl),
      })),
      initialPauseMs: INITIAL_PAUSE_MS,
      speechGapMs: SPEECH_GAP_MS,
    });
    const scheduledMap = new Map(speechSchedule.items.map((it) => [it.id, it]));
    const alignedDialogueLines = dialogueLines.map((dlg) => {
      const scheduled = scheduledMap.get(dlg.id);
      return scheduled ? { ...dlg, startMs: scheduled.startMs, durationMs: scheduled.durationMs } : dlg;
    });
    return { speechSchedule, alignedDialogueLines };
  }


  private async persistAlignedSceneDialogue(
    scene: any,
    animData: any,
    alignedDialogueLines: SceneDialogue[],
    speechSchedule: SceneSpeechSchedule,
    generationStatus: 'completed' | 'failed',
  ): Promise<void> {
    await persistSceneSpeechTimeline(
      scene,
      speechSchedule,
      {
        animationData: {
          ...animData,
          dialogueLines: alignedDialogueLines,
          speechSchedule,
        },
        generationStatus,
      },
      400,
    );
  }


  /**
   * Persists one regenerated dialogue line, re-aligns every line in the scene,
   * expands the owning scene if the measured audio requires it, and returns
   * the updated scene windows so the editor can refresh its timeline.
   */
  async upsertAndAlignSceneDialogue(
    sceneId: string,
    dialogue: SceneDialogue,
  ): Promise<{
    dialogue: SceneDialogue;
    dialogueLines: SceneDialogue[];
    scene: any;
    scenes: any[];
    speechSchedule: SceneSpeechSchedule;
  }> {
    const scene = await getSceneBySceneId(sceneId);
    if (!scene) throw new Error(`Scene not found: ${sceneId}`);

    const currentAnimationData = (scene as any).animationData;
    const animData = currentAnimationData && typeof currentAnimationData === 'object'
      ? { ...currentAnimationData }
      : {};
    const existingLines: SceneDialogue[] = Array.isArray(animData.dialogueLines)
      ? [...animData.dialogueLines]
      : [];
    const matchIndex = existingLines.findIndex((line) => line.id === dialogue.id);
    if (matchIndex >= 0) {
      const previousLine = existingLines[matchIndex];
      existingLines[matchIndex] = {
        ...previousLine,
        ...dialogue,
        id: previousLine.id,
        speakerType: dialogue.speakerType ?? previousLine.speakerType,
        characterId: dialogue.characterId ?? previousLine.characterId,
        characterInstanceId: dialogue.characterInstanceId ?? previousLine.characterInstanceId,
      };
    } else {
      existingLines.push(dialogue);
    }

    const { speechSchedule, alignedDialogueLines } = this.alignSceneDialogueSchedule(scene, existingLines);
    await this.persistAlignedSceneDialogue(
      scene,
      animData,
      alignedDialogueLines,
      speechSchedule,
      'completed',
    );

    const updatedScene = await getSceneBySceneId(sceneId);
    const updatedScenes = scene.storyId
      ? await getScenesByStoryId(scene.storyId)
      : (updatedScene ? [updatedScene] : []);
    const updatedDialogue = alignedDialogueLines.find((line) => line.id === dialogue.id) || dialogue;

    return {
      dialogue: updatedDialogue,
      dialogueLines: alignedDialogueLines,
      scene: updatedScene,
      scenes: updatedScenes,
      speechSchedule,
    };
  }

  /**
   * Batch generates speech audio for all dialogue lines in a scene,
   * updates viseme cues, and saves the updated dialogue lines to the scene.
   */
  async generateAllSceneDialogues(
    sceneId: string,
    options: {
      provider?: string;
      effect?: AudioEffectType;
      forceRegenerate?: boolean;
    } = {}
  ): Promise<DialogueBatchResultList> {
    const scene = await getSceneBySceneId(sceneId);
    if (!scene) {
      throw new Error(`Scene not found: ${sceneId}`);
    }

    const story = scene.storyId ? await getStoryByStoryId(scene.storyId) : null;
    const projectLang = resolveEffectiveLanguage({ projectLang: (story as any)?.language });
    // Story-level voice map (beats shared character saved voice)
    const storyScriptProdBatch = (story?.visualBible as any)?.scriptProduction;
    const storyCharVoicesBatch = storyScriptProdBatch?.characterVoices as Record<string, { voiceId: string; provider: string }> | undefined;
    const storyNarratorVoiceBatch = storyScriptProdBatch?.narratorVoice as { voiceId: string; provider: string } | undefined;

    const animData = (scene as any).animationData;
    if (!animData || !Array.isArray(animData.dialogueLines) || animData.dialogueLines.length === 0) {
      return Object.assign([] as SceneDialogue[], { failedDialogueIds: [], failures: [] });
    }

    const updatedDialogueLines = [...animData.dialogueLines];
    const failedDialogueIds: string[] = [];
    const failures: Array<{ id: string; error: string }> = [];

    for (let i = 0; i < updatedDialogueLines.length; i++) {
      const line = updatedDialogueLines[i];
      if (!line.text || !line.text.trim()) continue;

      let lineVoice = line.voice;
      let charCfg: any = null;
      try {
        let char = line.characterId ? await getCharacterById(line.characterId) : null;
        if (!char && line.characterName) {
          char = await getCharacterByName(line.characterName);
        }
        charCfg = (char?.canonicalAppearance as any)?.voiceConfig || (char as any)?.voiceConfig;
      } catch {
        // keep existing lineVoice
      }
      // Story voice beats shared character saved voice unless the line was overridden on purpose.
      const isNarratorLine = line.speakerType === 'narrator';
      const storyVoiceForLine = isNarratorLine
        ? storyNarratorVoiceBatch
        : (line.characterId ? storyCharVoicesBatch?.[line.characterId] : undefined);
      const voiceChoice = resolveCharacterVoiceChoice({
        line: { voice: line.voice, provider: line.provider, voiceOverride: (line as any).voiceOverride },
        character: isNarratorLine ? null : { voiceId: charCfg?.voiceId, provider: charCfg?.provider },
        storyVoice: storyVoiceForLine,
      });
      if (voiceChoice.voice) lineVoice = voiceChoice.voice;

      // line.provider is an explicit per-line choice; it beats the character's saved/inferred provider.
      const effectiveLineProvider = options.provider || (voiceChoice.source !== 'line' ? voiceChoice.provider : null) || charCfg?.provider;

      // Skip only when audio exists on disk, did not previously fail, and settings match
      if (line.audioUrl && line.audioStatus !== 'failed' && !options.forceRegenerate) {
        const localRel = line.audioUrl.startsWith('/') ? line.audioUrl.slice(1) : line.audioUrl;
        const absPath = path.join(this.audioDir, path.basename(localRel));
        const meta = (line as any).audioMeta;
        const targetIntensity = normalizeEmotionIntensity(line.emotionIntensity, line.emotion);
        const targetLang = resolveEffectiveLanguage({
          lang: line.lang,
          text: line.text,
          projectLang,
        });
        const targetVoice = resolveEffectiveVoice({
          requestedVoice: lineVoice,
          characterName: line.characterName,
          lang: targetLang,
          provider: effectiveLineProvider,
        });
        const targetSpeed = line.speed || 1.0;
        const targetEffect = line.effect || options.effect || 'normal';
        const targetEmotion = line.emotion || line.speakingDirection || 'neutral';

        // If the line has an explicit provider set, it must match the previously-generated
        // provider. This catches the case where a user switched a line from e.g. kokoro to
        // fish_audio: the character's saved voice config would otherwise shadow the change.
        // Guard: meta may be undefined for lines never yet generated — evaluate after Boolean(meta).
        const lineProviderMatches = !meta || !line.provider || !meta.provider || meta.provider === line.provider;

        const isCompatible = Boolean(meta) && lineProviderMatches && (
          meta.text === line.text.trim() &&
          meta.lang === targetLang &&
          meta.voice === targetVoice &&
          (!effectiveLineProvider || !meta.provider || meta.provider === effectiveLineProvider) &&
          meta.emotion === targetEmotion &&
          meta.emotionIntensity === targetIntensity &&
          meta.speed === targetSpeed &&
          (meta.effect || 'normal') === targetEffect
        );

        if (fs.existsSync(absPath) && isCompatible) {
          continue;
        }
      }

      try {
        const generated = await this.generateCharacterDialogueAudio({
          id: line.id,
          sceneId: scene.sceneId,
          speakerType: line.speakerType,
          characterId: line.characterId,
          characterInstanceId: line.characterInstanceId,
          characterName: line.characterName,
          text: line.text,
          lang: line.lang,
          voice: lineVoice,
          voiceOverride: (line as any).voiceOverride === true,
          speakingDirection: line.speakingDirection,
          emotion: line.emotion,
          emotionIntensity: line.emotionIntensity,
          facialExpression: line.facialExpression,
          speed: line.speed,
          startMs: line.startMs,
          effect: line.effect || options.effect || 'normal',
          volume: line.volume,
          allowSimultaneous: line.allowSimultaneous,
          provider: effectiveLineProvider,
        });

        generated.id = line.id || generated.id;
        generated.speakerType = line.speakerType || generated.speakerType;
        generated.startMs = typeof line.startMs === 'number' ? line.startMs : generated.startMs;
        generated.startPinned = line.startPinned;
        updatedDialogueLines[i] = generated;
      } catch (err: any) {
        const errMsg = sanitizeErrorMessage(err?.message || String(err));
        console.error(`[AudioGeneration] Failed generating dialogue audio for line "${line.id || line.text}":`, err);
        const lineId = line.id || `line-${i}`;
        failedDialogueIds.push(lineId);
        failures.push({ id: lineId, error: errMsg });
        updatedDialogueLines[i] = this.invalidateDialogueAudioOnFailure(line, errMsg, effectiveLineProvider);
      }
    }

    const { speechSchedule, alignedDialogueLines } = this.alignSceneDialogueSchedule(scene, updatedDialogueLines);

    await this.persistAlignedSceneDialogue(
      scene,
      animData,
      alignedDialogueLines,
      speechSchedule,
      failedDialogueIds.length > 0 ? 'failed' : 'completed',
    );

    return Object.assign(alignedDialogueLines, { failedDialogueIds, failures });
  }

  /**
   * Regenerates dialogue audio for lines spoken by a specific character in a scene.
   */
  async regenerateCharacterDialogueInScene(
    sceneId: string,
    characterIdOrName: string,
    options: { provider?: string } = {}
  ): Promise<DialogueBatchResultList> {
    const scene = await getSceneBySceneId(sceneId);
    if (!scene) {
      throw new Error(`Scene not found: ${sceneId}`);
    }

    const animData = (scene as any).animationData;
    if (!animData || !Array.isArray(animData.dialogueLines) || animData.dialogueLines.length === 0) {
      return Object.assign([] as SceneDialogue[], { failedDialogueIds: [], failures: [] });
    }

    let charObj = await getCharacterById(characterIdOrName);
    if (!charObj) {
      charObj = await getCharacterByName(characterIdOrName);
    }
    const resolvedVoice = (charObj?.canonicalAppearance as any)?.voiceConfig?.voiceId;

    const updatedDialogueLines = [...animData.dialogueLines];
    const failedDialogueIds: string[] = [];
    const failures: Array<{ id: string; error: string }> = [];

    for (let i = 0; i < updatedDialogueLines.length; i++) {
      const line = updatedDialogueLines[i];
      const matchesChar =
        (line.characterId && line.characterId === characterIdOrName) ||
        (charObj && line.characterId === charObj.id) ||
        (line.characterName && line.characterName.toLowerCase() === characterIdOrName.toLowerCase()) ||
        (charObj && line.characterName && line.characterName.toLowerCase() === charObj.name.toLowerCase());

      if (!matchesChar || !line.text || !line.text.trim()) continue;

      try {
        const generated = await this.generateCharacterDialogueAudio({
          id: line.id,
          sceneId: scene.sceneId,
          speakerType: line.speakerType,
          characterId: line.characterId || charObj?.id,
          characterInstanceId: line.characterInstanceId,
          characterName: line.characterName || charObj?.name || 'Character',
          text: line.text,
          lang: line.lang,
          voice: resolvedVoice || line.voice,
          speakingDirection: line.speakingDirection,
          emotion: line.emotion,
          emotionIntensity: line.emotionIntensity,
          facialExpression: line.facialExpression,
          speed: line.speed,
          startMs: line.startMs,
          effect: line.effect || 'normal',
          volume: line.volume,
          allowSimultaneous: line.allowSimultaneous,
          provider: options.provider,
        });

        generated.id = line.id || generated.id;
        generated.speakerType = line.speakerType || generated.speakerType;
        generated.startMs = typeof line.startMs === 'number' ? line.startMs : generated.startMs;
        generated.startPinned = line.startPinned;
        updatedDialogueLines[i] = generated;
      } catch (err: any) {
        const errMsg = sanitizeErrorMessage(err?.message || String(err));
        console.error(`[AudioGeneration] Failed regenerating dialogue audio for character ${characterIdOrName}:`, err);
        const lineId = line.id || `line-${i}`;
        failedDialogueIds.push(lineId);
        failures.push({ id: lineId, error: errMsg });
        updatedDialogueLines[i] = this.invalidateDialogueAudioOnFailure(line, errMsg, options.provider);
      }
    }

    const { speechSchedule, alignedDialogueLines } = this.alignSceneDialogueSchedule(scene, updatedDialogueLines);

    await this.persistAlignedSceneDialogue(
      scene,
      animData,
      alignedDialogueLines,
      speechSchedule,
      failedDialogueIds.length > 0 ? 'failed' : 'completed',
    );

    return Object.assign(alignedDialogueLines, { failedDialogueIds, failures });
  }

  /**
   * Batch generates dialogue audio for all scenes across an entire story.
   */
  async generateAllStoryDialogues(
    storyId: string,
    options: {
      provider?: string;
      effect?: AudioEffectType;
      forceRegenerate?: boolean;
    } = {}
  ): Promise<{ sceneId: string; dialogues: SceneDialogue[]; failedDialogueIds: string[] }[]> {
    const scenes = await getScenesByStoryId(storyId);
    const results: { sceneId: string; dialogues: SceneDialogue[]; failedDialogueIds: string[] }[] = [];

    for (const scene of scenes) {
      try {
        const dialogues = await this.generateAllSceneDialogues(scene.sceneId, options);
        results.push({
          sceneId: scene.sceneId,
          dialogues,
          failedDialogueIds: dialogues.failedDialogueIds || [],
        });
      } catch (err) {
        console.error(`[AudioGeneration] Error generating dialogues for scene ${scene.sceneId}:`, err);
        results.push({ sceneId: scene.sceneId, dialogues: [], failedDialogueIds: [] });
      }
    }

    return results;
  }

  /**
   * Removes narration audio from a scene with database and version history record
   */
  async removeSceneAudio(sceneId: string): Promise<void> {
    const existingScene = await getSceneBySceneId(sceneId);
    if (!existingScene) {
      throw new Error('Scene not found');
    }

    await updateScene(existingScene.sceneId, {
      audioUrl: null,
      actualAudioDurationMs: null,
    });

    await createSceneVersion({
      id: randomUUID(),
      sceneId: existingScene.sceneId,
      narration: existingScene.narration,
      audioUrl: null,
      durationMs: existingScene.estimatedDurationMs || 5000,
      prompt: existingScene.visualPrompt,
      cameraDirection: existingScene.cameraDirection,
      imageUrl: existingScene.imageUrl,
      videoUrl: existingScene.videoUrl,
    });

    console.log(`[AudioGeneration] Removed narration audio for scene ${sceneId}`);
  }

  /**
   * Saves a user-uploaded audio file (background music or custom narration)
   */
  async saveUploadedAudio(options: {
    filename: string;
    base64Data: string;
    category?: 'music' | 'narration' | 'sfx';
  }): Promise<{
    url: string;
    filename: string;
    durationMs: number;
    name: string;
  }> {
    const { filename, base64Data, category = 'music' } = options;
    const cleanName = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_');
    const ext = path.extname(cleanName).toLowerCase();
    if (!['.mp3', '.wav', '.m4a', '.ogg', '.aac'].includes(ext)) {
      throw new Error(`Unsupported audio format "${ext}". Supported formats: .mp3, .wav, .m4a, .ogg, .aac`);
    }

    const targetFolder = category === 'music'
      ? path.join(process.cwd(), this.storageDir, 'music')
      : path.join(this.audioDir, 'uploads');

    if (!fs.existsSync(targetFolder)) {
      fs.mkdirSync(targetFolder, { recursive: true });
    }

    const finalFilename = `upload-${Date.now()}-${cleanName}`;
    const targetPath = path.join(targetFolder, finalFilename);

    const buffer = Buffer.from(base64Data, 'base64');
    if (buffer.length > 25 * 1024 * 1024) {
      throw new Error('Audio file exceeds maximum size limit (25MB)');
    }

    await fs.promises.writeFile(targetPath, buffer);

    let durationMs = 0;
    try {
      durationMs = await this.probeAudioDuration(targetPath);
    } catch (e) {
      console.warn('[AudioGeneration] Probing uploaded audio duration failed:', e);
    }

    const relativeUrl = category === 'music'
      ? `/storage/music/${finalFilename}`
      : `/storage/audio/uploads/${finalFilename}`;

    return {
      url: relativeUrl,
      filename: finalFilename,
      durationMs,
      name: cleanName.replace(ext, ''),
    };
  }

  /**
   * Generates and orchestrates all speech audio (narration + character dialogues) for a scene,
   * calculates the authoritative non-overlapping speech schedule, applies start times,
   * expands scene duration if speech exceeds current duration, and saves everything to the database.
   */
  async generateSceneSpeechAudio(
    sceneId: string,
    options?: {
      forceRegenerate?: boolean;
      provider?: string;
    }
  ): Promise<{
    success: boolean;
    sceneId: string;
    scene: any;
    narration: any;
    dialogues: SceneDialogue[];
    speechSchedule: SceneSpeechSchedule;
    failedDialogueIds: string[];
    partialFailures: Array<{ type: 'narration' | 'dialogue'; id: string; error: string }>;
  }> {
    const scene = await getSceneBySceneId(sceneId);
    if (!scene) {
      throw new Error(`Scene not found: ${sceneId}`);
    }

    const forceRegenerate = Boolean(options?.forceRegenerate);
    const provider = options?.provider;
    const partialFailures: Array<{ type: 'narration' | 'dialogue'; id: string; error: string }> = [];

    // 1. Narration audio generation
    let narrationResult: any = null;
    let narrationDurationMs = 0;
    const hasNarrationText = Boolean(scene.narration && scene.narration.trim().length > 0);

    if (hasNarrationText) {
      if (forceRegenerate || !scene.audioUrl) {
        try {
          narrationResult = await this.generateNarrationAudio({
            sceneId,
            narration: scene.narration,
            provider,
          });
          narrationDurationMs = narrationResult.durationMs;
        } catch (err: any) {
          console.error(`[AudioGeneration] Failed to generate narration in generateSceneSpeechAudio:`, err);
          partialFailures.push({
            type: 'narration',
            id: 'narration',
            error: sanitizeErrorMessage(err.message || String(err)),
          });
        }
      } else if (scene.audioUrl) {
        narrationDurationMs = scene.actualAudioDurationMs || 0;
        if (!narrationDurationMs && scene.audioUrl) {
          try {
            const diskPath = path.join(process.cwd(), scene.audioUrl.startsWith('/') ? scene.audioUrl.slice(1) : scene.audioUrl);
            narrationDurationMs = await this.probeAudioDuration(diskPath);
          } catch {
            narrationDurationMs = 2500;
          }
        }
        narrationResult = {
          audioUrl: scene.audioUrl,
          durationMs: narrationDurationMs,
        };
      }
    }

    // 2. Dialogue lines generation
    const animData = (scene.animationData as any) || {
      version: 1,
      viewport: { width: 1280, height: 720 },
      characterInstances: [],
      animationClips: [],
      dialogueLines: [],
    };
    const rawDialogues: SceneDialogue[] = Array.isArray(animData.dialogueLines) ? animData.dialogueLines : [];
    const updatedDialogues: SceneDialogue[] = [];

    for (let i = 0; i < rawDialogues.length; i++) {
      const dlg = rawDialogues[i];
      if (forceRegenerate || !dlg.audioUrl || dlg.audioStatus === 'failed') {
        try {
          const generatedDlg = await this.generateCharacterDialogueAudio({
            id: dlg.id,
            sceneId,
            speakerType: dlg.speakerType,
            characterId: dlg.characterId,
            characterInstanceId: dlg.characterInstanceId,
            characterName: dlg.characterName,
            text: dlg.text,
            voice: dlg.voice,
            voiceOverride: (dlg as any).voiceOverride === true,
            speakingDirection: dlg.speakingDirection,
            emotion: dlg.emotion,
            emotionIntensity: dlg.emotionIntensity,
            facialExpression: dlg.facialExpression,
            speed: dlg.speed,
            effect: dlg.effect,
            volume: dlg.volume,
            startMs: dlg.startMs,
            provider: dlg.provider || provider,
            lang: dlg.lang,
            allowSimultaneous: dlg.allowSimultaneous,
          });
          updatedDialogues.push({
            ...dlg,
            ...generatedDlg,
            id: dlg.id || generatedDlg.id,
            speakerType: dlg.speakerType || generatedDlg.speakerType,
            allowSimultaneous: dlg.allowSimultaneous,
          });
        } catch (err: any) {
          const errMsg = sanitizeErrorMessage(err.message || String(err));
          console.error(`[AudioGeneration] Failed to generate dialogue ${dlg.id}:`, err);
          partialFailures.push({
            type: 'dialogue',
            id: dlg.id,
            error: errMsg,
          });
          updatedDialogues.push(this.invalidateDialogueAudioOnFailure(dlg, errMsg, dlg.provider || provider));
        }
      } else {
        updatedDialogues.push(dlg);
      }
    }

    // 3. Calculate authoritative speech schedule
    const scheduleInput = {
      narration: hasNarrationText ? {
        text: scene.narration,
        audioUrl: narrationResult?.audioUrl || scene.audioUrl,
        durationMs: narrationDurationMs,
        isEstimate: false,
      } : null,
      dialogues: updatedDialogues.map((d) => ({
        id: d.id,
        characterId: d.characterId,
        characterInstanceId: d.characterInstanceId,
        characterName: d.characterName,
        text: d.text,
        audioUrl: d.audioUrl,
        durationMs: d.durationMs || 3000,
        startMs: d.startPinned || d.allowSimultaneous ? d.startMs : undefined,
        allowSimultaneous: d.allowSimultaneous,
        isEstimate: !Boolean(d.audioUrl),
      })),
      initialPauseMs: INITIAL_PAUSE_MS,
      speechGapMs: SPEECH_GAP_MS,
    };

    const speechSchedule = calculateAuthoritativeSpeechSchedule(scheduleInput);

    // 4. Align dialogue startMs with authoritative schedule
    const scheduledMap = new Map(speechSchedule.items.map((it) => [it.id, it]));
    const finalDialogues = updatedDialogues.map((dlg) => {
      const scheduled = scheduledMap.get(dlg.id);
      if (scheduled) {
        return {
          ...dlg,
          startMs: scheduled.startMs,
          durationMs: scheduled.durationMs,
        };
      }
      return dlg;
    });

    // 5. Keep the scene long enough for the complete measured speech schedule.
    // Any extension shifts later scenes by the same delta to preserve a contiguous story.

    // 6. Update database record and downstream scene positions atomically.
    // generateNarrationAudio saved word timings and provenance on the scene after `scene` was read;
    // build on the latest record so the timeline write does not erase them.
    const latestScene = narrationResult ? await getSceneBySceneId(sceneId) : null;
    const latestAnimData = (latestScene?.animationData as any) || animData;
    const updatedAnimData = {
      ...latestAnimData,
      dialogueLines: finalDialogues,
      speechSchedule,
    };

    const narrationFailed = partialFailures.some((f) => f.type === 'narration');
    const resolvedNarrationAudioUrl = narrationResult?.audioUrl
      ? narrationResult.audioUrl
      : (forceRegenerate && narrationFailed ? null : scene.audioUrl);
    const resolvedNarrationDurationMs = narrationDurationMs > 0
      ? narrationDurationMs
      : (forceRegenerate && narrationFailed ? null : scene.actualAudioDurationMs);

    const fitToSpeech = finalDialogues.length === 0 && await storyFitsScenesToSpeech(scene.storyId);
    const updatedScene = await persistSceneSpeechTimeline(scene, speechSchedule, {
      audioUrl: resolvedNarrationAudioUrl,
      actualAudioDurationMs: resolvedNarrationDurationMs,
      animationData: updatedAnimData,
      generationStatus: partialFailures.length > 0 ? 'failed' : 'completed',
    }, fitToSpeech ? FITTED_SCENE_TAIL_MS : 500, fitToSpeech);

    await createSceneVersion({
      id: randomUUID(),
      sceneId: scene.sceneId,
      narration: scene.narration,
      audioUrl: resolvedNarrationAudioUrl,
      durationMs: narrationDurationMs,
      prompt: scene.visualPrompt,
      cameraDirection: scene.cameraDirection,
      imageUrl: scene.imageUrl,
      videoUrl: scene.videoUrl,
    });

    const failedDialogueIds = partialFailures
      .filter((p) => p.type === 'dialogue')
      .map((p) => p.id);

    return {
      success: partialFailures.length === 0,
      sceneId,
      scene: updatedScene,
      narration: narrationResult,
      dialogues: finalDialogues,
      speechSchedule,
      failedDialogueIds,
      partialFailures,
    };
  }

  /**
   * Reads exact audio duration in milliseconds using ffprobe
   */
  async probeAudioDuration(filePath: string): Promise<number> {
    const ffprobePath = ffprobeStatic?.path || 'ffprobe';
    const { stdout } = await execFileAsync(ffprobePath, [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      filePath,
    ]);

    const seconds = parseFloat(stdout.trim());
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.round(seconds * 1000);
    }
    throw new Error(`Invalid duration output from ffprobe: "${stdout}"`);
  }
}
