import type { SceneDialogue } from '../../types/animation';
import type {
  EditorScene,
  ManifestValidationWarning,
  WordAlignmentStatusResponse,
  WordTimingSource,
} from '../../types/editor';

export interface AlignmentStatusPresentation {
  status: 'ready' | 'disabled' | 'unavailable' | 'unknown';
  badgeText: string;
  tone: 'info' | 'warning' | 'neutral';
  summary: string;
  visemeNote: string;
}

export function getAlignmentStatusPresentation(
  response: WordAlignmentStatusResponse | null,
  loadError?: string | null,
): AlignmentStatusPresentation {
  const visemeNote =
    response?.visemeAlignment?.message ||
    'Mouth-shape visemes (Rhubarb/audio envelope) are a separate stream and do not provide word timestamps.';

  if (loadError) {
    return {
      status: 'unknown',
      badgeText: 'Alignment Status Unreachable',
      tone: 'warning',
      summary: `${loadError} Subtitles fall back to estimated timing unless aligned word timestamps are already saved.`,
      visemeNote,
    };
  }

  if (!response?.wordAlignment) {
    return {
      status: 'unknown',
      badgeText: 'Checking Aligner',
      tone: 'neutral',
      summary: 'Checking backend forced word-alignment status...',
      visemeNote,
    };
  }

  const wa = response.wordAlignment;
  if (wa.status === 'ready' || (wa.enabled && wa.available)) {
    return {
      status: 'ready',
      badgeText: 'Ready — Forced Word Alignment',
      tone: 'info',
      summary:
        wa.message ||
        `WhisperX forced alignment is ready (${wa.languages.join(', ')}). Newly generated speech receives word-level timestamps.`,
      visemeNote,
    };
  }

  if (wa.status === 'unavailable' || wa.enabled) {
    return {
      status: 'unavailable',
      badgeText: 'Unavailable — Estimated Timing',
      tone: 'warning',
      summary:
        wa.message ||
        'WhisperX is enabled on the backend, but its worker or model dependencies are unavailable. Subtitle timing will be estimated.',
      visemeNote,
    };
  }

  return {
    status: 'disabled',
    badgeText: 'Disabled — Estimated Timing',
    tone: 'warning',
    summary:
      wa.message ||
      'Optional WhisperX forced alignment is disabled on the backend. Subtitle timing will be estimated.',
    visemeNote,
  };
}

export interface SubtitleTimingEvaluation {
  badgeLabel: string;
  tone: 'aligned' | 'estimated' | 'warning' | 'none';
  timingSource: WordTimingSource;
  isStale: boolean;
  isTextStale: boolean;
  isApproximate: boolean;
  warningMessage?: string;
}

export function evaluateDialogueTimingStatus(
  dialogue: SceneDialogue,
  draftText?: string,
): SubtitleTimingEvaluation {
  const hasAudio = Boolean(dialogue.audioUrl);
  const currentText = (draftText !== undefined ? draftText : dialogue.text || '').trim();
  const meta = dialogue.audioMeta;
  const isTextStale = Boolean(
    hasAudio && meta?.text !== undefined && meta.text.trim() !== currentText,
  );

  const currentProvider = dialogue.provider || meta?.provider || 'kokoro';
  const metaProvider = meta?.provider || 'kokoro';

  const isParamStale = Boolean(
    hasAudio &&
    meta &&
    (
      (dialogue.voice && meta.voice && meta.voice !== dialogue.voice) ||
      (currentProvider !== metaProvider) ||
      (dialogue.lang && meta.lang && meta.lang !== dialogue.lang) ||
      (dialogue.emotion && meta.emotion && meta.emotion !== dialogue.emotion) ||
      (typeof dialogue.emotionIntensity === 'number' &&
        typeof meta.emotionIntensity === 'number' &&
        meta.emotionIntensity !== dialogue.emotionIntensity) ||
      (typeof dialogue.speed === 'number' &&
        typeof meta.speed === 'number' &&
        meta.speed !== dialogue.speed) ||
      (dialogue.effect && meta.effect && meta.effect !== dialogue.effect) ||
      (typeof dialogue.volume === 'number' &&
        typeof meta.volume === 'number' &&
        meta.volume !== dialogue.volume)
    ),
  );

  const isStale = isTextStale || isParamStale;

  if (!hasAudio || dialogue.audioStatus === 'failed' || dialogue.wordTimingSource === 'none') {
    return {
      badgeLabel: 'Timing unavailable',
      tone: 'none',
      timingSource: 'none',
      isStale: false,
      isTextStale: false,
      isApproximate: true,
      warningMessage:
        dialogue.audioStatus === 'failed'
          ? (dialogue.audioError || dialogue.wordTimingWarning || 'Audio synthesis failed; word timing is unavailable.')
          : dialogue.wordTimingWarning,
    };
  }

  if (isStale) {
    return {
      badgeLabel: 'Stale timing — regenerate',
      tone: 'warning',
      timingSource: 'estimated',
      isStale: true,
      isTextStale,
      isApproximate: true,
      warningMessage: isTextStale
        ? 'Dialogue text changed after audio generation. Regenerate dialogue audio so word timestamps match.'
        : 'Voice or delivery settings changed after audio generation. Regenerate dialogue audio to update.',
    };
  }

  const hasWordTimings = Array.isArray(dialogue.wordTimings) && dialogue.wordTimings.length > 0;
  const isForcedAligned =
    dialogue.wordTimingSource === 'forced_aligner' &&
    dialogue.wordTimingIsApproximate !== true &&
    hasWordTimings;

  if (isForcedAligned) {
    return {
      badgeLabel: 'Word aligned',
      tone: 'aligned',
      timingSource: 'forced_aligner',
      isStale: false,
      isTextStale: false,
      isApproximate: false,
    };
  }

  return {
    badgeLabel: 'Estimated timing',
    tone: 'estimated',
    timingSource: 'estimated',
    isStale: false,
    isTextStale: false,
    isApproximate: true,
    warningMessage:
      dialogue.wordTimingWarning ||
      'Estimated subtitle timing from speech duration; not forced-aligned.',
  };
}

export function evaluateNarrationTimingStatus(
  scene: EditorScene,
  draftNarrationText?: string,
  draftVoiceConfig?: {
    provider?: string;
    voice?: string;
    lang?: string;
    speed?: number;
    effect?: string;
    emotion?: string;
    emotionIntensity?: number;
  },
): SubtitleTimingEvaluation {
  const animData = scene.animationData;
  const hasAudio = Boolean(scene.audioUrl);
  const effectiveText = (
    draftNarrationText !== undefined ? draftNarrationText : scene.narration || ''
  ).trim();
  const baselineText = (
    animData?.narrationSourceText ??
    animData?.narrationSpokenText ??
    scene.narration ??
    ''
  ).trim();

  const isTextStale = Boolean(
    hasAudio &&
    (
      (animData?.narrationSourceText !== undefined &&
        animData.narrationSourceText.trim() !== effectiveText) ||
      (draftNarrationText !== undefined &&
        animData?.narrationSourceText === undefined &&
        baselineText !== effectiveText)
    ),
  );

  const savedCfg = animData?.narrationConfig;
  const isParamStale = Boolean(
    hasAudio &&
    savedCfg &&
    draftVoiceConfig &&
    (
      (draftVoiceConfig.provider && savedCfg.provider && draftVoiceConfig.provider !== savedCfg.provider) ||
      (draftVoiceConfig.voice && savedCfg.voice && draftVoiceConfig.voice !== savedCfg.voice) ||
      (draftVoiceConfig.lang && savedCfg.lang && draftVoiceConfig.lang !== savedCfg.lang) ||
      (typeof draftVoiceConfig.speed === 'number' &&
        typeof savedCfg.speed === 'number' &&
        draftVoiceConfig.speed !== savedCfg.speed) ||
      (draftVoiceConfig.effect && savedCfg.effect && draftVoiceConfig.effect !== savedCfg.effect) ||
      (draftVoiceConfig.emotion && savedCfg.emotion && draftVoiceConfig.emotion !== savedCfg.emotion) ||
      (typeof draftVoiceConfig.emotionIntensity === 'number' &&
        typeof savedCfg.emotionIntensity === 'number' &&
        draftVoiceConfig.emotionIntensity !== savedCfg.emotionIntensity)
    ),
  );

  const isStale = isTextStale || isParamStale;

  if (!hasAudio) {
    return {
      badgeLabel: 'No narration audio',
      tone: 'none',
      timingSource: 'none',
      isStale: false,
      isTextStale: false,
      isApproximate: true,
      warningMessage: effectiveText
        ? 'Generate narration audio before expecting synchronized subtitles.'
        : undefined,
    };
  }

  if (isStale) {
    return {
      badgeLabel: 'Stale narration timing',
      tone: 'warning',
      timingSource: 'estimated',
      isStale: true,
      isTextStale,
      isApproximate: true,
      warningMessage: isTextStale
        ? 'Narration text changed after audio generation. Stored word timestamps are stale; regenerate voice to realign.'
        : 'Narrator voice settings changed after audio generation. Regenerate voice to apply changes.',
    };
  }

  const timings = animData?.narrationWordTimings;
  const hasWordTimings = Array.isArray(timings) && timings.length > 0;
  const isForcedAligned =
    animData?.narrationWordTimingSource === 'forced_aligner' &&
    animData?.narrationWordTimingIsApproximate !== true &&
    hasWordTimings;

  if (isForcedAligned) {
    return {
      badgeLabel: 'Word aligned',
      tone: 'aligned',
      timingSource: 'forced_aligner',
      isStale: false,
      isTextStale: false,
      isApproximate: false,
    };
  }

  if (animData?.narrationWordTimingSource === 'none') {
    return {
      badgeLabel: 'Estimated timing',
      tone: 'estimated',
      timingSource: 'estimated',
      isStale: false,
      isTextStale: false,
      isApproximate: true,
      warningMessage:
        animData.narrationWordTimingWarning ||
        'Narration word timing was unavailable; subtitles fall back to estimated pacing.',
    };
  }

  return {
    badgeLabel: 'Estimated timing',
    tone: 'estimated',
    timingSource: 'estimated',
    isStale: false,
    isTextStale: false,
    isApproximate: true,
    warningMessage:
      animData?.narrationWordTimingWarning ||
      'Estimated narration subtitle timing; not forced-aligned.',
  };
}

export interface StorySubtitleDiagnosticsSummary {
  alignedCount: number;
  estimatedCount: number;
  staleCount: number;
  missingAudioCount: number;
  staleItems: Array<{ sceneId: string; sceneTitle: string; label: string; reason: string }>;
  manifestWarnings: ManifestValidationWarning[];
}

export function summarizeStorySubtitleDiagnostics(
  scenes: EditorScene[],
  manifestWarnings: ManifestValidationWarning[] = [],
): StorySubtitleDiagnosticsSummary {
  let alignedCount = 0;
  let estimatedCount = 0;
  let staleCount = 0;
  let missingAudioCount = 0;
  const staleItems: Array<{ sceneId: string; sceneTitle: string; label: string; reason: string }> = [];

  for (const scene of scenes) {
    if ((scene.narration || '').trim()) {
      const narr = evaluateNarrationTimingStatus(scene);
      if (narr.timingSource === 'none') missingAudioCount += 1;
      else if (narr.isStale) {
        staleCount += 1;
        staleItems.push({
          sceneId: scene.sceneId,
          sceneTitle: scene.title,
          label: `${scene.title} narration`,
          reason: narr.warningMessage || 'Narration audio does not match current script.',
        });
      } else if (narr.timingSource === 'forced_aligner') alignedCount += 1;
      else estimatedCount += 1;
    }

    for (const dlg of scene.animationData?.dialogueLines || []) {
      const res = evaluateDialogueTimingStatus(dlg);
      if (res.timingSource === 'none') missingAudioCount += 1;
      else if (res.isStale) {
        staleCount += 1;
        staleItems.push({
          sceneId: scene.sceneId,
          sceneTitle: scene.title,
          label: `${dlg.characterName || 'Dialogue'} (${scene.title})`,
          reason: res.warningMessage || 'Dialogue audio is out of sync with edited text/settings.',
        });
      } else if (res.timingSource === 'forced_aligner') alignedCount += 1;
      else estimatedCount += 1;
    }
  }

  return {
    alignedCount,
    estimatedCount,
    staleCount,
    missingAudioCount,
    staleItems,
    manifestWarnings,
  };
}
