import React, { useMemo } from 'react';
import {
  AbsoluteFill,
  Audio,
  Composition,
  Img,
  interpolate,
  Sequence,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
  Video,
} from 'remotion';
import {
  AspectRatio,
  DialogueLine,
  dimensions,
  FacialExpression,
  frames,
  getSceneSequenceLayout,
  getVideoDurationInFrames,
  Scene,
  VideoManifest,
  ChannelBrandingConfig,
  evaluateCameraZoom,
  clampCameraPan,
} from './manifest';
import { computeCameraTransform } from './camera';
import { musicStartFrame, musicVolumeAt, titleLayout } from './song-title';
import { evaluateCharacterPose } from './characters/animation-evaluator';
import { resolveSpeakerBubblePlacement } from './speaker-bubble';
import { getVectorRig } from './characters/rigs';
import { VectorCharacter } from './characters/VectorCharacter';
import { RasterCharacter } from './characters/RasterCharacter';
import { calculateResponsiveCharacterPlacement } from './characters/placement-engine';
import { ChannelBrandingOverlay } from './branding/ChannelBrandingOverlay';
import {
  easeProgress,
  getMotionBlurPx,
  getElementMotion,
  getSlideTransform,
  resolveSlide,
  slideCssTransform,
  type ElementMotionConfig,
  type ResolvedSlide,
} from './transitions';
import { AssetOverlay, isAssetOverlay } from './overlays/AssetOverlay';
import { EducationalOverlayRenderer } from './overlays/EducationalOverlay';
import { getVideoTemplate, SubtitleTheme, VideoTemplate } from './templates';

const defaultManifest: VideoManifest = {
  fps: 30,
  resolution: '720p',
  format: '16:9',
  scenes: [
    {
      id: 'default-intro',
      durationMs: 3000,
      title: 'AI Kids Content Studio',
      caption: 'Remotion Production Renderer',
    },
  ],
};

export interface SubtitleWordItem {
  text: string;
  startMs?: number;
  endMs?: number;
  originalIndex: number;
}

export interface DisplaySubtitleChunk {
  words?: SubtitleWordItem[];
  text?: string;
}

export interface ActiveSubtitleState {
  type: 'dialogue' | 'narrator';
  speaker?: string;
  chunk: DisplaySubtitleChunk;
  activeWordIndex: number;
  relativeMs: number;
  isApproximate?: boolean;
}

export interface SubtitleLayoutBox {
  top?: number;
  bottom?: number;
  transform?: string;
  left: number;
  right: number;
  maxWidth: string;
  maxHeight: number;
  fontSize: number;
  speakerFontSize: number;
  lineHeight: number;
  fontFamily: string;
  isVertical: boolean;
}

const DEVANAGARI_REGEX = /[\u0900-\u097F]/;

export function resolveSubtitleLayoutBox(opts: {
  width: number;
  height: number;
  format: AspectRatio;
  captionPosition?: 'top' | 'middle' | 'bottom';
}): SubtitleLayoutBox {
  const { width, height, format, captionPosition = 'bottom' } = opts;
  const isVertical = format === '9:16' || width < height;
  const fontSize = isVertical
    ? Math.max(18, Math.min(34, Math.round(width * 0.028)))
    : Math.max(17, Math.min(32, Math.round(width * 0.0175)));
  const speakerFontSize = Math.max(11, Math.min(18, Math.round(fontSize * 0.62)));
  const horizontalInset = isVertical ? Math.round(width * 0.07) : Math.round(width * 0.08);

  const placement =
    captionPosition === 'top'
      ? { top: isVertical ? Math.round(height * 0.16) : Math.max(24, Math.round(height * 0.06)) }
      : captionPosition === 'middle'
        ? { top: Math.round(height * 0.48), transform: 'translateY(-50%)' }
        : {
            // Keep 9:16 captions above the 24% bottom Reels/Shorts UI overlay safe zone
            bottom: isVertical
              ? Math.max(140, Math.round(height * 0.255))
              : Math.max(24, Math.round(height * 0.055)),
          };

  return {
    ...placement,
    left: horizontalInset,
    right: horizontalInset,
    maxWidth: isVertical ? '92%' : '76%',
    maxHeight: Math.round(height * 0.28),
    fontSize,
    speakerFontSize,
    lineHeight: 1.45,
    fontFamily: '"Noto Sans Devanagari", "Noto Sans", system-ui, -apple-system, sans-serif',
    isVertical,
  };
}

/**
 * Breaks long subtitle paragraphs into digestible 1-2 line sentence/phrase chunks
 * that naturally sync with dialogue/narration timing instead of flooding the video canvas.
 */
export function getSubtitleDisplayChunk(opts: {
  text: string;
  wordTimings?: Array<{ text: string; startMs: number; endMs: number }>;
  relativeMs: number;
  totalDurationMs: number;
  activeWordIndex: number;
  /** Overrides the default 6 (Hindi) / 8 words per caption chunk. */
  maxWords?: number;
}): DisplaySubtitleChunk {
  const { text, wordTimings, relativeMs, totalDurationMs, activeWordIndex, maxWords } = opts;

  if (totalDurationMs > 0 && relativeMs > totalDurationMs + 250) {
    return { text: '' };
  }

  const validWordTimings = Array.isArray(wordTimings)
    ? wordTimings.filter(
        (w) =>
          w &&
          typeof w.text === 'string' &&
          w.text.trim().length > 0 &&
          Number.isFinite(w.startMs) &&
          Number.isFinite(w.endMs),
      )
    : [];

  // Case 1: Word-level timings available
  if (validWordTimings.length > 0) {
    const hasDevanagari = DEVANAGARI_REGEX.test(text) || validWordTimings.some((w) => DEVANAGARI_REGEX.test(w.text));
    const maxWordsPerChunk = maxWords ?? (hasDevanagari ? 6 : 8);
    const softPunctMinWords = Math.min(hasDevanagari ? 3 : 4, Math.max(2, maxWordsPerChunk - 1));

    const chunks: Array<Array<SubtitleWordItem>> = [];
    let currentChunk: Array<SubtitleWordItem> = [];

    for (let i = 0; i < validWordTimings.length; i++) {
      const item = validWordTimings[i];
      currentChunk.push({
        text: item.text,
        startMs: item.startMs,
        endMs: item.endMs,
        originalIndex: i,
      });

      const isTerminalPunct = /[.!?।॥]$/.test(item.text);
      const isSoftPunct = /[,:;—–-]$/.test(item.text);
      const isChunkFull = currentChunk.length >= maxWordsPerChunk;
      const isNaturalSplit = isTerminalPunct || (isSoftPunct && currentChunk.length >= softPunctMinWords);

      if ((isNaturalSplit || isChunkFull || i === validWordTimings.length - 1) && currentChunk.length > 0) {
        chunks.push(currentChunk);
        currentChunk = [];
      }
    }

    if (chunks.length === 0) {
      return { text };
    }

    let activeChunk = chunks.find((c) => {
      const start = c[0].startMs ?? 0;
      const end = c[c.length - 1].endMs ?? start + 1000;
      return relativeMs >= start && relativeMs <= end;
    });

    if (!activeChunk && activeWordIndex >= 0) {
      activeChunk = chunks.find((c) => c.some((w) => w.originalIndex === activeWordIndex));
    }

    // Smooth inter-chunk hold bridge so short pauses between words/clauses do not flash blank subtitles.
    if (!activeChunk) {
      const firstStart = chunks[0][0].startMs ?? 0;
      const lastChunk = chunks[chunks.length - 1];
      const lastEnd = lastChunk[lastChunk.length - 1].endMs ?? firstStart + Math.max(0, totalDurationMs);
      if (relativeMs >= firstStart && relativeMs <= lastEnd + 180) {
        for (const candidate of chunks) {
          if ((candidate[0].startMs ?? 0) <= relativeMs) {
            activeChunk = candidate;
          }
        }
      } else if (relativeMs >= 0 && firstStart <= 300 && relativeMs < firstStart) {
        activeChunk = chunks[0];
      }
    }

    if (!activeChunk) {
      return { text: '' };
    }

    return { words: activeChunk };
  }

  // Case 2: Plain text string without word-level timings (clean static/chunked text, no fake word highlighting)
  const tokens = text.match(/\S+/gu) || [];
  if (tokens.length === 0) {
    return { text: '' };
  }

  const hasDevanagari = DEVANAGARI_REGEX.test(text);
  const maxWordsPerChunk = maxWords ?? (hasDevanagari ? 6 : 8);
  const softPunctMinWords = Math.min(hasDevanagari ? 3 : 4, Math.max(2, maxWordsPerChunk - 1));
  const textChunks: string[][] = [];
  let currentTokens: string[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    currentTokens.push(tok);
    const isTerminalPunct = /[.!?।॥]$/.test(tok);
    const isSoftPunct = /[,:;—–-]$/.test(tok);
    const isFull = currentTokens.length >= maxWordsPerChunk;
    if ((isTerminalPunct || (isSoftPunct && currentTokens.length >= softPunctMinWords) || isFull || i === tokens.length - 1) && currentTokens.length > 0) {
      textChunks.push(currentTokens);
      currentTokens = [];
    }
  }

  if (textChunks.length <= 1) {
    return { text };
  }

  const totalTokens = tokens.length;
  const targetTokenPosition = Math.max(0, Math.min(1, relativeMs / Math.max(1, totalDurationMs))) * totalTokens;
  let runningCount = 0;
  let chunkIdx = textChunks.length - 1;
  for (let i = 0; i < textChunks.length; i++) {
    runningCount += textChunks[i].length;
    if (targetTokenPosition < runningCount || i === textChunks.length - 1) {
      chunkIdx = i;
      break;
    }
  }

  return {
    text: textChunks[chunkIdx].join(' '),
  };
}

export function resolveActiveSubtitleForScene(opts: {
  activeDialogue?: DialogueLine;
  isNarrationSpeaking: boolean;
  narration?: Scene['narration'];
  sceneCaption?: string;
  sceneDurationMs: number;
  sceneRelativeMs: number;
  maxWordsPerChunk?: number;
}): ActiveSubtitleState | null {
  const { activeDialogue, isNarrationSpeaking, narration, sceneCaption, sceneDurationMs, sceneRelativeMs, maxWordsPerChunk } = opts;

  if (activeDialogue) {
    const dialogueRelativeMs = Math.max(0, sceneRelativeMs - activeDialogue.startMs);
    const validTimings = Array.isArray(activeDialogue.wordTimings)
      ? activeDialogue.wordTimings.filter(
          (w) => w && typeof w.text === 'string' && Number.isFinite(w.startMs) && Number.isFinite(w.endMs),
        )
      : undefined;
    const activeDialogueWordIndex =
      validTimings?.findIndex((word) => dialogueRelativeMs >= word.startMs && dialogueRelativeMs < word.endMs) ?? -1;

    const trimmedName = activeDialogue.characterName?.trim() || '';
    const isNarratorSpeaker =
      activeDialogue.speakerType === 'narrator' || trimmedName.toLowerCase() === 'narrator';

    const chunk = getSubtitleDisplayChunk({
      text: activeDialogue.text,
      wordTimings: validTimings,
      relativeMs: dialogueRelativeMs,
      totalDurationMs: activeDialogue.durationMs,
      activeWordIndex: activeDialogueWordIndex,
      maxWords: maxWordsPerChunk,
    });
    if (!chunk.words?.length && !chunk.text?.trim()) {
      return null;
    }

    return {
      type: isNarratorSpeaker ? 'narrator' : 'dialogue',
      speaker: isNarratorSpeaker ? 'Narrator' : (trimmedName || 'Character'),
      chunk,
      activeWordIndex: activeDialogueWordIndex,
      relativeMs: dialogueRelativeMs,
      isApproximate: activeDialogue.wordTimingIsApproximate,
    };
  }

  const narrText = narration?.text || sceneCaption || '';
  if (isNarrationSpeaking && narrText.trim().length > 0) {
    const narrStartMs = narration?.startMs || 0;
    const narrationDurationMs = narration?.durationMs || sceneDurationMs;
    const narrativeRelativeMs = Math.max(0, sceneRelativeMs - narrStartMs);
    const validNarrTimings = Array.isArray(narration?.wordTimings)
      ? narration.wordTimings.filter(
          (w) => w && typeof w.text === 'string' && Number.isFinite(w.startMs) && Number.isFinite(w.endMs),
        )
      : undefined;
    const activeNarrWordIndex =
      validNarrTimings?.findIndex((w) => narrativeRelativeMs >= w.startMs && narrativeRelativeMs < w.endMs) ?? -1;

    const chunk = getSubtitleDisplayChunk({
      text: narrText,
      wordTimings: validNarrTimings,
      relativeMs: narrativeRelativeMs,
      totalDurationMs: narrationDurationMs,
      activeWordIndex: activeNarrWordIndex,
      maxWords: maxWordsPerChunk,
    });
    if (!chunk.words?.length && !chunk.text?.trim()) {
      return null;
    }

    return {
      type: 'narrator',
      speaker: 'Narrator',
      chunk,
      activeWordIndex: activeNarrWordIndex,
      relativeMs: narrativeRelativeMs,
      isApproximate: narration?.wordTimingIsApproximate,
    };
  }

  return null;
}

/**
 * Renders an intentional, vibrant storybook scenic backdrop (sky, sun, soft hills, grass, flowers)
 * ensuring that missing scene images never degrade into a dark void.
 */
function StorybookScenicBackdrop({
  width,
  height,
  sceneNumber = 1,
}: {
  width: number;
  height: number;
  sceneNumber?: number;
}) {
  const palettes = [
    {
      skyTop: '#60a5fa',
      skyBottom: '#fef08a',
      hillBack: '#86efac',
      hillFront: '#4ade80',
      sunColor: '#fde047',
      sunGlow: '#fef08a',
    },
    {
      skyTop: '#38bdf8',
      skyBottom: '#fed7aa',
      hillBack: '#6ee7b7',
      hillFront: '#22c55e',
      sunColor: '#fbbf24',
      sunGlow: '#fde68a',
    },
    {
      skyTop: '#818cf8',
      skyBottom: '#fbcfe8',
      hillBack: '#a7f3d0',
      hillFront: '#16a34a',
      sunColor: '#f59e0b',
      sunGlow: '#fed7aa',
    },
  ];
  const p = palettes[(sceneNumber - 1) % palettes.length];
  const groundY = Math.round(height * 0.72);

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={{ position: 'absolute', top: 0, left: 0 }}
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id={`skyGrad-${sceneNumber}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={p.skyTop} />
          <stop offset="65%" stopColor={p.skyBottom} />
          <stop offset="100%" stopColor="#d9f99d" />
        </linearGradient>
        <radialGradient id={`sunGlow-${sceneNumber}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={p.sunGlow} stopOpacity="0.8" />
          <stop offset="40%" stopColor={p.sunColor} stopOpacity="0.4" />
          <stop offset="100%" stopColor={p.sunColor} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`hillBackGrad-${sceneNumber}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={p.hillBack} />
          <stop offset="100%" stopColor="#15803d" />
        </linearGradient>
        <linearGradient id={`groundGrad-${sceneNumber}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={p.hillFront} />
          <stop offset="100%" stopColor="#166534" />
        </linearGradient>
      </defs>

      <rect width={width} height={height} fill={`url(#skyGrad-${sceneNumber})`} />

      <circle
        cx={Math.round(width * 0.82)}
        cy={Math.round(height * 0.22)}
        r={Math.round(Math.min(width, height) * 0.18)}
        fill={`url(#sunGlow-${sceneNumber})`}
      />
      <circle
        cx={Math.round(width * 0.82)}
        cy={Math.round(height * 0.22)}
        r={Math.round(Math.min(width, height) * 0.08)}
        fill={p.sunColor}
        opacity={0.95}
      />

      <g opacity={0.75} fill="#ffffff">
        <ellipse
          cx={Math.round(width * 0.25)}
          cy={Math.round(height * 0.20)}
          rx={Math.round(width * 0.09)}
          ry={Math.round(height * 0.045)}
        />
        <ellipse
          cx={Math.round(width * 0.29)}
          cy={Math.round(height * 0.17)}
          rx={Math.round(width * 0.06)}
          ry={Math.round(height * 0.04)}
        />
        <ellipse
          cx={Math.round(width * 0.21)}
          cy={Math.round(height * 0.19)}
          rx={Math.round(width * 0.05)}
          ry={Math.round(height * 0.035)}
        />

        <ellipse
          cx={Math.round(width * 0.62)}
          cy={Math.round(height * 0.28)}
          rx={Math.round(width * 0.075)}
          ry={Math.round(height * 0.038)}
        />
        <ellipse
          cx={Math.round(width * 0.66)}
          cy={Math.round(height * 0.26)}
          rx={Math.round(width * 0.05)}
          ry={Math.round(height * 0.032)}
        />
      </g>

      <path
        d={`M 0 ${Math.round(height * 0.68)} Q ${Math.round(width * 0.3)} ${Math.round(height * 0.58)} ${Math.round(width * 0.65)} ${Math.round(height * 0.65)} T ${width} ${Math.round(height * 0.62)} L ${width} ${height} L 0 ${height} Z`}
        fill={`url(#hillBackGrad-${sceneNumber})`}
        opacity={0.85}
      />

      <path
        d={`M 0 ${groundY} Q ${Math.round(width * 0.45)} ${Math.round(groundY - height * 0.04)} ${width} ${groundY} L ${width} ${height} L 0 ${height} Z`}
        fill={`url(#groundGrad-${sceneNumber})`}
      />

      <circle cx={Math.round(width * 0.12)} cy={Math.round(groundY + 12)} r={4} fill="#fde047" opacity={0.9} />
      <circle cx={Math.round(width * 0.28)} cy={Math.round(groundY + 18)} r={3.5} fill="#f43f5e" opacity={0.85} />
      <circle cx={Math.round(width * 0.52)} cy={Math.round(groundY + 14)} r={4} fill="#ffffff" opacity={0.9} />
      <circle cx={Math.round(width * 0.74)} cy={Math.round(groundY + 20)} r={3.5} fill="#fbbf24" opacity={0.85} />
      <circle cx={Math.round(width * 0.88)} cy={Math.round(groundY + 15)} r={4} fill="#ec4899" opacity={0.9} />
    </svg>
  );
}

/**
 * Mount the next scene (background image/video, characters) and each audio clip a little
 * before it starts, so the Player has loaded them by the time they play. Without it the
 * preview stalls at every scene change and dialogue start while media loads.
 */
const SCENE_PREMOUNT_FRAMES = (fps: number) => Math.max(1, Math.round(fps * 1.5));
const AUDIO_PREMOUNT_FRAMES = (fps: number) => Math.max(1, Math.round(fps * 1));

/** SVG wrapper that applies an element's enter/exit slide or fade. Renders children untouched when none is set. */
function MotionG({
  motion,
  tMs,
  startMs,
  endMs,
  width,
  height,
  children,
}: {
  motion?: ElementMotionConfig;
  tMs: number;
  startMs: number;
  endMs: number;
  width: number;
  height: number;
  children: React.ReactNode;
}) {
  const state = getElementMotion(motion, tMs, startMs, endMs);
  if (!state) return <>{children}</>;
  return (
    <g opacity={state.opacity} transform={`translate(${(state.xPct / 100) * width} ${(state.yPct / 100) * height})`}>
      {children}
    </g>
  );
}

/**
 * Caption enter/exit. The caption segment is the current chunk's first-to-last word timing, so each
 * chunk slides in and out on its own. Chunks without word timings are left static (no timing to key off).
 */
function CaptionMotion({
  motion,
  subtitle,
  width,
  height,
  children,
}: {
  motion?: ElementMotionConfig;
  subtitle: ActiveSubtitleState;
  width: number;
  height: number;
  children: React.ReactNode;
}) {
  const words = (subtitle.chunk.words || []).filter((w) => Number.isFinite(w.startMs) && Number.isFinite(w.endMs));
  if (words.length === 0) return <>{children}</>;
  const state = getElementMotion(motion, subtitle.relativeMs, words[0].startMs as number, words[words.length - 1].endMs as number);
  if (!state) return <>{children}</>;
  // Captions sit near the frame edge, so a full-frame slide would hide them for most of the move.
  // Travel a short distance and fade by how far along the slide it is instead.
  const CAPTION_TRAVEL = 0.12;
  const remaining = Math.min(1, Math.hypot(state.xPct, state.yPct) / 100);
  const opacity = state.opacity * (1 - remaining);
  return (
    <div
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: '100%',
        zIndex: 40,
        pointerEvents: 'none',
        opacity,
        transform: `translate3d(${state.xPct * CAPTION_TRAVEL}%, ${state.yPct * CAPTION_TRAVEL}%, 0)`,
      }}
    >
      {children}
    </div>
  );
}

function SceneView({
  scene,
  format,
  subtitleTheme = 'classic',
  template,
  manifestBackgroundMode,
  manifestCaptionPosition,
  isFirstScene = false,
  isLastScene = false,
  sceneIndex = 0,
  storyTitle,
  branding,
  fps: fallbackFps = 30,
  width: fallbackWidth = 1280,
  height: fallbackHeight = 720,
  transitionInFrames = 0,
  transitionOutFrames = 0,
  transitionIn = null,
  transitionOut = null,
  hasVideoTitle = false,
  clipVolume = 0,
}: {
  scene: Scene;
  format: AspectRatio;
  subtitleTheme?: SubtitleTheme;
  template: VideoTemplate;
  manifestBackgroundMode?: 'auto' | 'environment_only' | 'include_characters';
  manifestCaptionPosition?: 'top' | 'middle' | 'bottom';
  isFirstScene?: boolean;
  isLastScene?: boolean;
  sceneIndex?: number;
  storyTitle?: string;
  branding?: ChannelBrandingConfig;
  fps?: number;
  width?: number;
  height?: number;
  transitionInFrames?: number;
  transitionOutFrames?: number;
  transitionIn?: ResolvedSlide | null;
  transitionOut?: ResolvedSlide | null;
  /** A whole-video title is set: it is the only title (no scene titles, intro or outro cards). */
  hasVideoTitle?: boolean;
  /** Volume of scene clips' own sound (0 = muted; song/voices carry the sound). */
  clipVolume?: number;
}) {
  let frame = 0;
  try {
    frame = useCurrentFrame();
  } catch {
    frame = 0;
  }

  let configFps = fallbackFps;
  let configWidth = fallbackWidth;
  let configHeight = fallbackHeight;
  try {
    const vc = useVideoConfig();
    configFps = vc.fps;
    configWidth = vc.width;
    configHeight = vc.height;
  } catch {
    // Fall back safely to passed props if video context is unavailable
  }

  const fps = configFps;
  const width = configWidth;
  const height = configHeight;
  const totalFrames = frames(scene.durationMs, fps);
  // Incoming scenes begin rendering early so their fade can overlap the prior
  // scene. Hold their first pose during that lead-in, then advance their own
  // animation clock only after the sequential scene boundary.
  const contentFrame = Math.max(0, frame - transitionInFrames);
  const progress = Math.min(1, Math.max(0, contentFrame / Math.max(1, totalFrames - 1)));
  const sceneRelativeMs = (contentFrame / fps) * 1000;

  // Scene fades use the shared sequence layout, so preview and MP4 export
  // animate exactly the same incoming/outgoing overlap frames.
  // Slides move the visuals instead of fading them, so opacity stays at 1.
  const fadeIn = transitionInFrames > 0 && !transitionIn
    ? Math.max(0, Math.min(1, frame / transitionInFrames))
    : 1;
  const fadeOut = transitionOutFrames > 0 && !transitionOut
    ? Math.max(0, Math.min(1, (totalFrames - 1 - contentFrame) / transitionOutFrames))
    : 1;
  const sceneOpacity = Math.min(fadeIn, fadeOut);

  // Scene slide: the visuals layer (background, characters, overlays) moves; branding and captions stay put.
  const slideInActive = Boolean(transitionIn) && transitionInFrames > 0 && frame < transitionInFrames;
  const slideOutStart = totalFrames - transitionOutFrames;
  const slideOutActive = Boolean(transitionOut) && transitionOutFrames > 0 && contentFrame >= slideOutStart;
  let sceneSlideTransform: string | undefined;
  let sceneSlideBlurPx = 0;
  if (slideInActive && transitionIn) {
    const raw = frame / transitionInFrames;
    sceneSlideTransform = slideCssTransform(getSlideTransform(easeProgress(raw, transitionIn.easing), transitionIn.direction, 'in'));
    if (transitionIn.motionBlur) sceneSlideBlurPx = getMotionBlurPx(raw, transitionIn.easing, height);
  } else if (slideOutActive && transitionOut) {
    const raw = Math.min(1, (contentFrame - slideOutStart) / transitionOutFrames);
    sceneSlideTransform = slideCssTransform(getSlideTransform(easeProgress(raw, transitionOut.easing), transitionOut.direction, 'out'));
    if (transitionOut.motionBlur) sceneSlideBlurPx = getMotionBlurPx(raw, transitionOut.easing, height);
  }
  const isSlideWindow = slideInActive || slideOutActive;

  // Active Shot within Scene (if multi-shot breakdown exists)
  const shots = scene.shots && scene.shots.length > 0 ? scene.shots : undefined;
  const activeShotIndex = shots
    ? shots.findIndex((s) => sceneRelativeMs >= s.startMs && sceneRelativeMs < s.endMs)
    : -1;
  // When the scene runs past the last shot's end (e.g. voice made the scene longer),
  // hold the last shot instead of jumping back to shot 0.
  const resolvedShotIndex = activeShotIndex >= 0 ? activeShotIndex : (shots ? shots.length - 1 : 0);
  const activeShot = shots ? shots[resolvedShotIndex] : undefined;

  // Shot-level transition handling (crossfade / cut between shots)
  const shotTransition = activeShot?.transition;
  const transitionType = shotTransition?.type || 'cut';
  const shotSlide = resolveSlide(shotTransition);
  const transitionDurationMs = shotSlide
    ? shotSlide.durationMs
    : Math.max(100, Math.min(2000, shotTransition?.durationMs || 500));
  const timeIntoShotMs = activeShot ? sceneRelativeMs - activeShot.startMs : 0;
  const isCrossfading = (transitionType === 'fade' || Boolean(shotSlide)) && resolvedShotIndex > 0 && timeIntoShotMs < transitionDurationMs;
  const isSlidingShot = isCrossfading && Boolean(shotSlide);
  const shotRawProgress = isCrossfading ? Math.min(1, Math.max(0, timeIntoShotMs / transitionDurationMs)) : 1;
  const crossfadeAlpha = shotRawProgress;
  const outgoingShotAlpha = isSlidingShot ? 1 : 1 - crossfadeAlpha;
  const incomingShotAlpha = isSlidingShot ? 1 : (isCrossfading ? crossfadeAlpha : 1);
  const shotEased = isSlidingShot && shotSlide ? easeProgress(shotRawProgress, shotSlide.easing) : 1;
  const shotOutOffset = isSlidingShot && shotSlide ? getSlideTransform(shotEased, shotSlide.direction, 'out') : { xPct: 0, yPct: 0 };
  const shotInOffset = isSlidingShot && shotSlide ? getSlideTransform(shotEased, shotSlide.direction, 'in') : { xPct: 0, yPct: 0 };
  const shotBlurPx = isSlidingShot && shotSlide?.motionBlur ? getMotionBlurPx(shotRawProgress, shotSlide.easing, height) : 0;
  const shotBlurFilter = shotBlurPx > 0.05 ? `blur(${shotBlurPx.toFixed(2)}px)` : undefined;
  const prevShot = isCrossfading && shots ? shots[resolvedShotIndex - 1] : undefined;
  // Scene-local frame where a shot's clip starts. The first shot keeps playing through the
  // scene's lead-in (as scene clips always have); later shots start at their own start.
  const shotVideoFromFrame = (shotStartMs: number) =>
    shotStartMs > 0 ? transitionInFrames + Math.round((shotStartMs / 1000) * fps) : 0;

  // Resolve camera settings
  const rawMovement =
    activeShot?.cameraMovement ||
    scene.cameraMovement ||
    (typeof scene.camera === 'string' ? scene.camera : scene.camera?.movement) ||
    'static';
  const rawRotation =
    scene.cameraRotation ||
    (typeof scene.camera === 'object' ? scene.camera?.rotation : 'none') ||
    'none';
  const rawDegrees =
    scene.cameraRotationDegrees ||
    (typeof scene.camera === 'object' ? scene.camera?.rotationDegrees : 10) ||
    10;

  let cameraProgress = progress;
  if (activeShot && activeShot.endMs > activeShot.startMs) {
    cameraProgress = Math.min(1, Math.max(0, (sceneRelativeMs - activeShot.startMs) / (activeShot.endMs - activeShot.startMs)));
  }

  const isNostalgia = template.id === 'nostalgia-montage';
  const isPoeticPainting = template.id === 'poetic-painting' || Boolean(template.hideCutoutCharacters);
  // A "painted" shot (mode=painted) or scene artwork with baked-in characters hides cutout rigs.
  const activeShotMode = (activeShot as any)?.shotDirection?.mode;
  const isPaintedShotWithPicture = activeShotMode === 'painted' && Boolean(activeShot?.backgroundUrl);
  const bgHasBakedCharacters =
    (scene.background as any)?.mode === 'include_characters' ||
    (manifestBackgroundMode === 'include_characters' && (scene.characterInstances?.length ?? 0) === 0);
  const hideCutoutsForScene =
    isNostalgia || isPoeticPainting || isPaintedShotWithPicture || bgHasBakedCharacters;
  const cameraTransform = computeCameraTransform({
    movement: rawMovement,
    rotation: rawRotation,
    rotationDegrees: rawDegrees,
    cameraAngle: activeShot?.cameraAngle,
    shotType: activeShot?.shotType || scene.shotType,
    progress: cameraProgress,
    width,
    height,
    motionScale: isNostalgia ? 2 : 1,
    sceneIndex,
  });
  // A custom zoom (editor "Camera Zoom") replaces the movement's zoom and zooms into its focus point.
  const customZoom = scene.cameraZoom ? evaluateCameraZoom(scene.cameraZoom, cameraProgress) : null;
  const { rotationDeg } = cameraTransform;
  const scale = customZoom ? customZoom.scale : cameraTransform.scale;
  const originX = customZoom ? customZoom.originX : 0.5;
  const originY = customZoom ? customZoom.originY : 0.5;
  const cameraOrigin = `${originX * 100}% ${originY * 100}%`;
  // A pan never uncovers the frame's edge (the zoom margin limits how far it can shift).
  const { dx, dy } = rotationDeg === 0
    ? clampCameraPan(cameraTransform.dx, cameraTransform.dy, scale, originX, originY, width, height)
    : cameraTransform;

  // Background resolution (active shot backgroundUrl takes precedence if set)
  const bg = scene.background;
  const isBgRemoved = Boolean(bg?.removed);
  const shotBgUrl = activeShot?.backgroundUrl;
  const bgUrl = isBgRemoved
    ? ''
    : shotBgUrl || bg?.imageUrl || scene.backgroundUrl || (scene.backgroundSrc ? staticFile(scene.backgroundSrc) : '');
  const formatVariant = scene.formatVariants?.[format];
  const charOverrides = formatVariant?.characterOverrides;
  const overlayOverrides = formatVariant?.overlayOverrides;

  const rawFit = bg?.fit || 'cover';
  const objectFit: React.CSSProperties['objectFit'] = rawFit === 'contain' ? 'contain' : (rawFit === 'fill' ? 'fill' : 'cover');
  const focalPoint = bg?.focalPoint || formatVariant?.background?.focalPoint;
  const objectPosition: React.CSSProperties['objectPosition'] = focalPoint
    ? `${focalPoint.x}% ${focalPoint.y}%`
    : 'center';





  // Base raw instances: use scene.characterInstances if present, otherwise reconstruct from activeShot.characterPlacements
  const rawSceneInstances = (scene.characterInstances && scene.characterInstances.length > 0)
    ? scene.characterInstances
    : (activeShot?.characterPlacements && activeShot.characterPlacements.length > 0)
      ? activeShot.characterPlacements.map((cp, idx) => ({
          instanceId: cp.instanceId || `inst-${idx}`,
          characterId: cp.characterId || `char-${idx}`,
          name: cp.name || 'Character',
          x: cp.x ?? 640,
          y: cp.y ?? 480,
          scale: cp.scale ?? 1.0,
          rotation: cp.rotation ?? 0,
          flipX: Boolean(cp.flipX),
          facingDirection: cp.facingDirection || 'front',
          zIndex: cp.zIndex ?? (idx + 1),
          action: cp.action || 'idle',
          expression: cp.expression as FacialExpression | undefined,
          isSpeaker: Boolean(cp.isSpeaker),
          customRig: getVectorRig(cp.characterId || cp.name),
        }))
      : [];

  // Stage incoming instances for active shot
  const stagedIncomingInstances = rawSceneInstances.map((inst, instIdx) => {
    const currPlacement = activeShot?.characterPlacements?.find(
      (cp) => cp.instanceId === inst.instanceId || cp.characterId === inst.characterId || cp.name === inst.name
    );
    let targetFlipX = inst.flipX;
    if (rawSceneInstances.length === 2 && targetFlipX === undefined) {
      const other = rawSceneInstances[1 - instIdx];
      if (other && inst.x > other.x) {
        targetFlipX = true;
      }
    }
    return {
      ...inst,
      x: currPlacement?.x ?? (typeof inst.x === 'number' ? inst.x : 640),
      y: currPlacement?.y ?? (typeof inst.y === 'number' ? inst.y : 480),
      scale: currPlacement?.scale ?? (typeof inst.scale === 'number' ? inst.scale : 1.0),
      rotation: currPlacement?.rotation ?? (typeof inst.rotation === 'number' ? inst.rotation : 0),
      flipX: currPlacement?.flipX ?? (typeof inst.flipX === 'boolean' ? inst.flipX : targetFlipX),
      facingDirection: currPlacement?.facingDirection || inst.facingDirection || 'front',
      action: currPlacement?.action || inst.action || 'idle',
      expression: (currPlacement?.expression || inst.expression) as FacialExpression | undefined,
      zIndex: currPlacement?.zIndex ?? (typeof inst.zIndex === 'number' ? inst.zIndex : (instIdx + 1)),
      isSpeaker: typeof currPlacement?.isSpeaker === 'boolean' ? currPlacement.isSpeaker : Boolean(inst.isSpeaker),
    };
  });

  const instances = calculateResponsiveCharacterPlacement({
    instances: stagedIncomingInstances as any,
    format,
    canvasWidth: width,
    canvasHeight: height,
    formatVariants: scene.formatVariants,
  });

  // Evaluate outgoing instances for previous shot during crossfade
  const stagedOutgoingInstances = (isCrossfading && prevShot)
    ? rawSceneInstances.map((inst, instIdx) => {
        const prevPlacement = prevShot.characterPlacements?.find(
          (cp) => cp.instanceId === inst.instanceId || cp.characterId === inst.characterId || cp.name === inst.name
        );
        let targetFlipX = inst.flipX;
        if (rawSceneInstances.length === 2 && targetFlipX === undefined) {
          const other = rawSceneInstances[1 - instIdx];
          if (other && inst.x > other.x) {
            targetFlipX = true;
          }
        }
        return {
          ...inst,
          x: prevPlacement?.x ?? (typeof inst.x === 'number' ? inst.x : 640),
          y: prevPlacement?.y ?? (typeof inst.y === 'number' ? inst.y : 480),
          scale: prevPlacement?.scale ?? (typeof inst.scale === 'number' ? inst.scale : 1.0),
          rotation: prevPlacement?.rotation ?? (typeof inst.rotation === 'number' ? inst.rotation : 0),
          flipX: prevPlacement?.flipX ?? (typeof inst.flipX === 'boolean' ? inst.flipX : targetFlipX),
          facingDirection: prevPlacement?.facingDirection || inst.facingDirection || 'front',
          action: prevPlacement?.action || inst.action || 'idle',
          expression: (prevPlacement?.expression || inst.expression) as FacialExpression | undefined,
          zIndex: prevPlacement?.zIndex ?? (typeof inst.zIndex === 'number' ? inst.zIndex : (instIdx + 1)),
          isSpeaker: typeof prevPlacement?.isSpeaker === 'boolean' ? prevPlacement.isSpeaker : Boolean(inst.isSpeaker),
        };
      })
    : [];

  const outgoingInstances = stagedOutgoingInstances.length > 0
    ? calculateResponsiveCharacterPlacement({
        instances: stagedOutgoingInstances as any,
        format,
        canvasWidth: width,
        canvasHeight: height,
        formatVariants: scene.formatVariants,
      })
    : [];

  // Dynamically map motion paths of animation clips to current format dimensions and anchored instance coordinates
  const scaledClips = useMemo(() => {
    if (format === '16:9' || (width === 1280 && height === 720)) {
      return scene.animationClips || [];
    }
    return (scene.animationClips || []).map((clip) => {
      if (clip.motionPath) {
        const baseInst = rawSceneInstances.find((i) => i.instanceId === clip.instanceId);
        const curInst = instances.find((i) => i.instanceId === clip.instanceId);
        if (baseInst && curInst) {
          const deltaStartX = (clip.motionPath.startX - baseInst.x) * (width / 1280);
          const deltaEndX = (clip.motionPath.endX - baseInst.x) * (width / 1280);
          const deltaStartY = (clip.motionPath.startY - baseInst.y) * (height / 720);
          const deltaEndY = (clip.motionPath.endY - baseInst.y) * (height / 720);
          return {
            ...clip,
            motionPath: {
              ...clip.motionPath,
              startX: Math.round(curInst.x + deltaStartX),
              startY: Math.round(curInst.y + deltaStartY),
              endX: Math.round(curInst.x + deltaEndX),
              endY: Math.round(curInst.y + deltaEndY),
            },
          };
        }
        const xOffsetStart = clip.motionPath.startX - 640;
        const xOffsetEnd = clip.motionPath.endX - 640;
        return {
          ...clip,
          motionPath: {
            ...clip.motionPath,
            startX: Math.round(width / 2 + xOffsetStart * (width / 1280)),
            startY: Math.round(clip.motionPath.startY * (height / 720)),
            endX: Math.round(width / 2 + xOffsetEnd * (width / 1280)),
            endY: Math.round(clip.motionPath.endY * (height / 720)),
          },
        };
      }
      return clip;
    });
  }, [scene.animationClips, instances, rawSceneInstances, format, width, height]);

  const sortedIncomingInstances = [...instances].sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));
  const sortedOutgoingInstances = [...outgoingInstances].sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));

  // Overlays
  const overlays = (scene.overlays || []).filter((o) => o.type !== 'asset').map((o) => {
    const override = overlayOverrides?.[o.id];
    if (override) {
      return {
        ...o,
        x: override.x !== undefined ? override.x : o.x,
        y: override.y !== undefined ? override.y : o.y,
        scale: override.scale !== undefined ? override.scale : o.scale,
      };
    }
    // Full-screen atmospheric effects (e.g. rain, snowfall, wind, lightning, rays) dynamically span the canvas
    const isFullScreenAtmospheric = [
      'rain',
      'snowfall',
      'wind',
      'falling_leaves',
      'sunshine_rays',
      'heat_shimmer',
      'fog_mist',
      'lightning',
      'floating_hearts',
      'rose_petals',
      'gloom',
      'memory_glow',
      'joy_confetti',
      'shock_lines',
    ].includes(o.type);

    if (isFullScreenAtmospheric) {
      return o;
    }

    const mapXY = (px: number, py: number): [number, number] => {
      if (format === '16:9' && width !== 1280) {
        const s = width / 1280;
        return [Math.round(px * s), Math.round(py * s)];
      }
      if (format === '9:16' || format === '1:1' || width < height) {
        const xOffset = px - 640;
        const newX = width / 2 + (xOffset * (width / 1280));
        const yRatio = py / 720;
        return [Math.round(newX), Math.round(yRatio * height)];
      }
      return [px, py];
    };

    if (o.x !== undefined && o.y !== undefined) {
      const [nx, ny] = mapXY(o.x, o.y);
      const result: any = { ...o, x: nx, y: ny };
      if (o.targetX !== undefined && o.targetY !== undefined) {
        const [tnx, tny] = mapXY(o.targetX, o.targetY);
        result.targetX = tnx;
        result.targetY = tny;
      }
      return result;
    }
    return o;
  });

  const belowOverlays = overlays.filter((o) => o.layerDepth === 'below_characters');
  const aboveOverlays = overlays.filter((o) => o.layerDepth !== 'below_characters');

  const charactersHidden = hideCutoutsForScene;
  const assetOverlays = (scene.overlays || [])
    .filter(isAssetOverlay)
    .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0))
    .map((o) => {
      const character = o.attach && !charactersHidden
        ? instances.find((inst) => inst.instanceId === o.attach!.instanceId)
        : undefined;
      return (
        <AssetOverlay
          key={o.id}
          overlay={o}
          sceneDurationMs={scene.durationMs}
          sceneRelativeMs={sceneRelativeMs}
          leadInFrames={transitionInFrames}
          frame={frame}
          fps={fps}
          format={format}
          width={width}
          height={height}
          zIndex={o.layerDepth === 'below_characters' ? 5 : 20}
          override={overlayOverrides?.[o.id]}
          attachedTo={character && {
            pose: evaluateCharacterPose(character, scaledClips, sceneRelativeMs, scene.expressionCues || [], scene.dialogues || []),
            restScale: character.scale || 1,
            isRaster: (character as any).characterType === 'raster' || Boolean((character as any).imageUrl) || Boolean((character as any).directionalViews),
            rig: character.customRig || getVectorRig(character.characterId),
            mouthAnchor: (character as any).mouthAnchor,
            directionalViews: (character as any).directionalViews,
            motion: (character as any).motion,
          }}
        />
      );
    });

  // Active dialogue line for subtitles
  const dialogues = scene.dialogues || [];
  // Dialogue and narration timing follows the content clock, not the earlier
  // visual lead-in used to crossfade between scenes.
  const activeDialogue = dialogues.find(
    (d) => sceneRelativeMs >= d.startMs && sceneRelativeMs <= d.startMs + d.durationMs
  );

  const narrationUrl = scene.narration?.url || scene.narrationUrl;
  const narrStartMs = scene.narration?.startMs || 0;
  const narrationDurationMs = scene.narration?.durationMs || scene.durationMs;
  const isNarrationSpeaking = Boolean(
    narrationUrl &&
    sceneRelativeMs >= narrStartMs &&
    sceneRelativeMs <= narrStartMs + narrationDurationMs
  );

  // Subtitle Payload: Dialogue line takes priority when active; otherwise Narration speaks
  const activeSubtitle = resolveActiveSubtitleForScene({
    activeDialogue,
    isNarrationSpeaking,
    narration: scene.narration,
    sceneCaption: scene.caption,
    sceneDurationMs: scene.durationMs,
    sceneRelativeMs,
    maxWordsPerChunk: subtitleTheme === 'bold' ? 4 : subtitleTheme === 'cinematic-serif' ? 50 : undefined,
  });

  const subtitleLayout = resolveSubtitleLayoutBox({
    width,
    height,
    format,
    captionPosition:
      formatVariant?.captionPosition ||
      manifestCaptionPosition ||
      template.defaultCaptionPosition ||
      'bottom',
  });

  // Speech-bubble theme: a character's line comes out of that character's mouth.
  const speakerBubble = (() => {
    if (subtitleTheme !== 'speech-bubble' || !activeSubtitle || activeSubtitle.type !== 'dialogue' || !activeDialogue) {
      return null;
    }
    // Cutout characters are hidden when characters are baked into the artwork.
    if (hideCutoutsForScene) return null;
    if (isCrossfading) return null;
    const speaker = (() => {
      if (activeDialogue.characterInstanceId) {
        return sortedIncomingInstances.find((inst) => inst.instanceId === activeDialogue.characterInstanceId);
      }
      const matches = activeDialogue.characterId
        ? sortedIncomingInstances.filter((inst) => inst.characterId === activeDialogue.characterId)
        : sortedIncomingInstances.filter((inst) =>
          (inst as any).name?.trim().toLowerCase() === activeDialogue.characterName?.trim().toLowerCase());
      return matches.length === 1 ? matches[0] : undefined;
    })();
    if (!speaker) return null;
    const pose = evaluateCharacterPose(speaker, scaledClips, sceneRelativeMs, scene.expressionCues || [], dialogues);
    const isRaster = (speaker as any).characterType === 'raster' || Boolean((speaker as any).imageUrl) || Boolean((speaker as any).directionalViews);
    return resolveSpeakerBubblePlacement({
      pose,
      mouthAnchor: (speaker as any).mouthAnchor,
      directionalViews: (speaker as any).directionalViews,
      isRaster,
      width,
      height,
      camera: { dx, dy, scale, rotationDeg },
      maxWidth: Math.min(Number(subtitleLayout.maxWidth) || width * 0.42, Math.round(width * (subtitleLayout.isVertical ? 0.78 : 0.42))),
    });
  })();

  return (
    <AbsoluteFill style={{ backgroundColor: isSlideWindow ? 'transparent' : '#101726', overflow: 'hidden', opacity: sceneOpacity }}>
      {/* Scene slide wrapper: moves visuals only; branding and captions below stay fixed */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
          backgroundColor: '#101726',
          transform: sceneSlideTransform,
          filter: sceneSlideBlurPx > 0.05 ? `blur(${sceneSlideBlurPx.toFixed(2)}px)` : undefined,
        }}
      >
      {/* Camera 2D Transform Container */}
      <div
        style={{
          width: '100%',
          height: '100%',
          position: 'absolute',
          transform: `translate(${dx}px, ${dy}px) scale(${scale}) rotate(${rotationDeg}deg)`,
          transformOrigin: cameraOrigin,
        }}
      >
        {/* Layer 1: Background Container (zIndex: 1) */}
        <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', zIndex: 1 }}>

          {/* ── Generic comparison panels (shown whenever ≥2 panels have an image) ── */}
          {(() => {
            const activePanels = (scene.panels || []).filter((p) => p.imageUrl);
            if (activePanels.length >= 2) {
              const n = activePanels.length;
              const isPortrait = format === '9:16' || format === '4:5';
              // Layout: 2 panels side-by-side in landscape, stacked in portrait; 3 columns/rows; 4 as 2×2
              const rows = n === 4 ? 2 : (isPortrait && n >= 2 ? n : 1);
              const cols = n === 4 ? 2 : (isPortrait ? 1 : n);
              const panelW = width / cols;
              const panelH = height / rows;
              const dividerThick = 2;
              const pillStyle: React.CSSProperties = {
                background: 'rgba(0,0,0,0.55)', color: '#fff',
                fontFamily: 'sans-serif', fontSize: Math.round(Math.min(panelW, panelH) * 0.055),
                fontWeight: 700, letterSpacing: '0.07em',
                padding: '3px 12px', borderRadius: 20, backdropFilter: 'blur(4px)',
              };
              return (
                <AbsoluteFill style={{ zIndex: 2 }}>
                  {activePanels.map((p, i) => {
                    const col = i % cols;
                    const row = Math.floor(i / cols);
                    const sc = interpolate(frame, [0, totalFrames], [1.0 + (i % 2) * 0.04, 1.06 - (i % 2) * 0.04], { extrapolateRight: 'clamp' });
                    return (
                      <div key={i} style={{
                        position: 'absolute',
                        left: col * panelW, top: row * panelH,
                        width: panelW, height: panelH, overflow: 'hidden',
                      }}>
                        <Img src={p.imageUrl!} style={{
                          width: '100%', height: '100%',
                          objectFit: 'cover', objectPosition: 'center',
                          transform: `scale(${sc})`, transformOrigin: 'center center',
                        }} />
                        {p.label && (
                          <div style={{ position: 'absolute', top: 12, left: 0, right: 0, display: 'flex', justifyContent: 'center', zIndex: 10, pointerEvents: 'none' }}>
                            <span style={pillStyle}>{p.label}</span>
                          </div>
                        )}
                        {/* Divider line on the right edge except the last column */}
                        {col < cols - 1 && (
                          <div style={{ position: 'absolute', top: 0, bottom: 0, right: 0, width: dividerThick, background: 'rgba(255,255,255,0.35)' }} />
                        )}
                        {row < rows - 1 && (
                          <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: dividerThick, background: 'rgba(255,255,255,0.35)' }} />
                        )}
                      </div>
                    );
                  })}
                </AbsoluteFill>
              );
            }
            return (
            <>
          {/* Outgoing Shot Background (during crossfade) */}
          {isCrossfading && prevShot && (
            <AbsoluteFill style={{ zIndex: 1, opacity: outgoingShotAlpha, transform: isSlidingShot ? slideCssTransform(shotOutOffset) : undefined, filter: shotBlurFilter }}>
              {prevShot.videoUrl ? (
                <Sequence from={shotVideoFromFrame(prevShot.startMs)} layout="none">
                  <Video
                    src={prevShot.videoUrl.startsWith('http') || prevShot.videoUrl.startsWith('data:') ? prevShot.videoUrl : staticFile(prevShot.videoUrl)}
                    muted
                    style={{ width: '100%', height: '100%', objectFit, objectPosition }}
                  />
                </Sequence>
              ) : prevShot.backgroundUrl ? (
                <Img
                  src={prevShot.backgroundUrl}
                  style={{ width: '100%', height: '100%', objectFit, objectPosition }}
                />
              ) : (
                <StorybookScenicBackdrop width={width} height={height} sceneNumber={scene.sceneNumber || 1} />
              )}
            </AbsoluteFill>
          )}

          {/* Active Shot Background */}
          <AbsoluteFill style={{ zIndex: 2, opacity: incomingShotAlpha, transform: isSlidingShot ? slideCssTransform(shotInOffset) : undefined, filter: shotBlurFilter }}>
            {activeShot?.videoUrl ? (
              <AbsoluteFill>
                {/* A shot clip starts at its own shot (a later shot does not jump into the middle of
                    its clip). Clip sound plays only when clipVolume is on; otherwise the
                    song and voices carry the sound. */}
                <Sequence from={shotVideoFromFrame(activeShot.startMs)} layout="none">
                  <Video
                    src={activeShot.videoUrl.startsWith('http') || activeShot.videoUrl.startsWith('data:') ? activeShot.videoUrl : staticFile(activeShot.videoUrl)}
                    muted={!(clipVolume > 0)}
                    volume={Math.max(0, Math.min(1, clipVolume))}
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit,
                      objectPosition,
                    }}
                  />
                </Sequence>
              </AbsoluteFill>
            ) : scene.videoSrc ? (
              <AbsoluteFill>
                <Video
                  src={scene.videoSrc.startsWith('http') || scene.videoSrc.startsWith('data:') ? scene.videoSrc : staticFile(scene.videoSrc)}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit,
                    objectPosition,
                  }}
                />
              </AbsoluteFill>
            ) : scene.frames && scene.frames.length > 0 ? (
              <AbsoluteFill>
                <Img
                  src={(() => {
                    const idx = Math.min(scene.frames.length - 1, Math.floor(progress * scene.frames.length));
                    const f = scene.frames[idx];
                    return f.startsWith('http') || f.startsWith('data:') ? f : staticFile(f);
                  })()}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit,
                    objectPosition,
                  }}
                />
              </AbsoluteFill>
            ) : bgUrl ? (
              <AbsoluteFill>
                <Img
                  src={bgUrl}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit,
                    objectPosition,
                  }}
                  onError={(e) => {
                    console.warn('[Remotion] Scene background image load failed, falling back to storybook scenery:', e);
                  }}
                />
              </AbsoluteFill>
            ) : (
              <StorybookScenicBackdrop
                width={width}
                height={height}
                sceneNumber={scene.sceneNumber || 1}
              />
            )}
          </AbsoluteFill>
          </>
            );
          })()}
        </div>

        {/* Layer 2: Below-Character Atmospheric Effects / Overlays (zIndex: 5) */}
        {belowOverlays.length > 0 && (
          <svg
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', zIndex: 5, overflow: 'visible', pointerEvents: 'none' }}
          >
            {belowOverlays.map((o) => (
              <MotionG
                key={o.id}
                motion={(o as any).motion}
                tMs={sceneRelativeMs}
                startMs={o.startMs ?? 0}
                endMs={o.durationMs ? (o.startMs ?? 0) + o.durationMs : scene.durationMs}
                width={width}
                height={height}
              >
                <EducationalOverlayRenderer
                  overlay={o}
                  sceneRelativeMs={sceneRelativeMs}
                  viewportWidth={width}
                  viewportHeight={height}
                />
              </MotionG>
            ))}
          </svg>
        )}

        {/* Layer 3: Articulated Vector Characters & Animations (zIndex: 10) — skipped when characters are painted in artwork */}
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', zIndex: 10, overflow: 'visible', pointerEvents: 'none', display: hideCutoutsForScene ? 'none' : undefined }}
        >
          {/* Outgoing characters during crossfade */}
          {isCrossfading && prevShot && sortedOutgoingInstances.length > 0 && (
            <g opacity={outgoingShotAlpha} transform={isSlidingShot ? `translate(${(shotOutOffset.xPct / 100) * width} ${(shotOutOffset.yPct / 100) * height})` : undefined}>
              {sortedOutgoingInstances.map((inst) => {
                const isRaster = (inst as any).characterType === 'raster' || Boolean((inst as any).imageUrl) || Boolean((inst as any).directionalViews);
                const pose = evaluateCharacterPose(
                  inst,
                  scaledClips,
                  sceneRelativeMs,
                  scene.expressionCues || [],
                  dialogues
                );
                if (isRaster) {
                  return (
                    <MotionG
                      key={`prev-${inst.instanceId}`}
                      motion={(inst as any).motion}
                      tMs={sceneRelativeMs}
                      startMs={0}
                      endMs={scene.durationMs}
                      width={width}
                      height={height}
                    >
                      <RasterCharacter instance={inst as any} pose={pose} />
                    </MotionG>
                  );
                }
                const rig = inst.customRig || getVectorRig(inst.characterId);
                return (
                  <MotionG
                    key={`prev-${inst.instanceId}`}
                    motion={(inst as any).motion}
                    tMs={sceneRelativeMs}
                    startMs={0}
                    endMs={scene.durationMs}
                    width={width}
                    height={height}
                  >
                    <VectorCharacter rig={rig} pose={pose} />
                  </MotionG>
                );
              })}
            </g>
          )}

          {/* Active / Incoming Characters (Supports both Vector Rigs and AI Raster Characters) */}
          <g opacity={incomingShotAlpha} transform={isSlidingShot ? `translate(${(shotInOffset.xPct / 100) * width} ${(shotInOffset.yPct / 100) * height})` : undefined}>
            {sortedIncomingInstances.map((inst) => {
              const isRaster = (inst as any).characterType === 'raster' || Boolean((inst as any).imageUrl) || Boolean((inst as any).directionalViews);
              const pose = evaluateCharacterPose(
                inst,
                scaledClips,
                sceneRelativeMs,
                scene.expressionCues || [],
                dialogues
              );
              if (isRaster) {
                return (
                  <MotionG
                    key={`curr-${inst.instanceId}`}
                    motion={(inst as any).motion}
                    tMs={sceneRelativeMs}
                    startMs={0}
                    endMs={scene.durationMs}
                    width={width}
                    height={height}
                  >
                    <RasterCharacter instance={inst as any} pose={pose} />
                  </MotionG>
                );
              }
              const rig = inst.customRig || getVectorRig(inst.characterId);
              return (
                <MotionG
                  key={`curr-${inst.instanceId}`}
                  motion={(inst as any).motion}
                  tMs={sceneRelativeMs}
                  startMs={0}
                  endMs={scene.durationMs}
                  width={width}
                  height={height}
                >
                  <VectorCharacter rig={rig} pose={pose} />
                </MotionG>
              );
            })}
          </g>
        </svg>

        {/* Nostalgia film look: vignette + sepia grade + grain (zIndex: 19) */}
        {isNostalgia && (() => {
          const grainSeed = Math.floor(sceneRelativeMs / 50) % 60;
          return (
            <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', zIndex: 19, pointerEvents: 'none' }}>
              {/* Warm sepia tone over the whole frame */}
              <div style={{ position: 'absolute', inset: 0, filter: 'sepia(0.22) saturate(1.1) contrast(1.03)', background: 'transparent' }} />
              {/* Vignette */}
              <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(ellipse 85% 85% at 50% 50%, transparent 55%, rgba(10,5,0,0.55) 100%)' }} />
              {/* Warm amber overlay tint */}
              <div style={{ position: 'absolute', inset: 0, background: 'rgba(90,55,10,0.07)' }} />
              {/* SVG film grain */}
              <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0.09 }} xmlns="http://www.w3.org/2000/svg">
                <filter id={`grain-${grainSeed}`}>
                  <feTurbulence type="fractalNoise" baseFrequency="0.68" numOctaves="4" seed={grainSeed} stitchTiles="stitch" />
                  <feColorMatrix type="saturate" values="0" />
                </filter>
                <rect width="100%" height="100%" filter={`url(#grain-${grainSeed})`} />
              </svg>
            </div>
          );
        })()}

        {/* Layer 4: Foreground Overlays & Effects (zIndex: 20) */}
        {aboveOverlays.length > 0 && (
          <svg
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', zIndex: 20, overflow: 'visible', pointerEvents: 'none' }}
          >
            {aboveOverlays.map((o) => (
              <MotionG
                key={o.id}
                motion={(o as any).motion}
                tMs={sceneRelativeMs}
                startMs={o.startMs ?? 0}
                endMs={o.durationMs ? (o.startMs ?? 0) + o.durationMs : scene.durationMs}
                width={width}
                height={height}
              >
                <EducationalOverlayRenderer
                  overlay={o}
                  sceneRelativeMs={sceneRelativeMs}
                  viewportWidth={width}
                  viewportHeight={height}
                />
              </MotionG>
            ))}
          </svg>
        )}

        {/* Library overlays, behind (5) or in front of (20) the characters */}
        {assetOverlays}
      </div>
      </div>

      {/* Layer 6: Channel Branding & Logo Overlay (zIndex: 35 - Above Foreground, Below Captions).
          Skipped in the outgoing scene's slide window so the logo is drawn once, not twice. */}
      {!slideOutActive && (
        <ChannelBrandingOverlay
          branding={branding}
          format={format}
          viewportWidth={width}
          viewportHeight={height}
          currentTimeMs={sceneRelativeMs}
        />
      )}

      {/* Screen-Space Overlays: Scene Title with Template Visual Styling — hidden for nostalgia-montage & poetic-painting (clean canvas look) */}
      {scene.title && !isNostalgia && !isPoeticPainting && !hasVideoTitle && (
        <div
          style={{
            position: 'absolute',
            top: subtitleLayout.isVertical ? Math.round(height * 0.15) : Math.round(height * 0.05),
            left: width * 0.06,
            right: width * 0.06,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            pointerEvents: 'none',
            zIndex: 30,
          }}
        >
          {template.tagLabel && (
            <div
              style={{
                fontSize: Math.max(12, Math.round(width * 0.014)),
                fontWeight: 700,
                color: template.titleColor || '#ffffff',
                backgroundColor: template.titleBadgeBg || 'rgba(0,0,0,0.5)',
                border: `1px solid ${template.titleBadgeBorder || 'rgba(255,255,255,0.2)'}`,
                borderRadius: 20,
                padding: '3px 12px',
                marginBottom: 6,
                letterSpacing: 1.2,
                textTransform: 'uppercase',
                backdropFilter: 'blur(6px)',
              }}
            >
              {template.tagLabel}
            </div>
          )}
          <div
            style={{
              fontWeight: 800,
              fontSize: Math.max(24, Math.round(width * 0.032)),
              color: template.titleColor || '#ffffff',
              textShadow: '0 3px 12px rgba(0,0,0,0.85), 0 1px 3px rgba(0,0,0,0.9)',
              fontFamily: 'system-ui, -apple-system, sans-serif',
              lineHeight: 1.2,
            }}
          >
            {scene.title}
          </div>
        </div>
      )}

      {/* Template Feature: Intro Card for intro-outro template */}
      {template.showIntroCard && !hasVideoTitle && isFirstScene && progress < 0.45 && (
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'rgba(15, 23, 42, 0.72)',
            backdropFilter: 'blur(10px)',
            opacity: progress < 0.35 ? 1 : Math.max(0, (0.45 - progress) / 0.1),
            transition: 'opacity 0.3s ease',
            pointerEvents: 'none',
            zIndex: 50,
          }}
        >
          <div
            style={{
              fontSize: Math.max(16, Math.round(width * 0.02)),
              fontWeight: 700,
              color: '#38bdf8',
              letterSpacing: 3,
              textTransform: 'uppercase',
              marginBottom: 12,
            }}
          >
            AI Kids Content Studio
          </div>
          <div
            style={{
              fontSize: Math.max(32, Math.round(width * 0.05)),
              fontWeight: 900,
              color: '#ffffff',
              textAlign: 'center',
              maxWidth: '80%',
              lineHeight: 1.2,
              textShadow: '0 4px 20px rgba(0,0,0,0.8)',
            }}
          >
            {storyTitle || scene.title || 'Adventure Story'}
          </div>
        </div>
      )}

      {/* Template Feature: Outro Card for intro-outro template */}
      {template.showOutroCard && !hasVideoTitle && isLastScene && progress > 0.65 && (
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'rgba(15, 23, 42, 0.75)',
            backdropFilter: 'blur(12px)',
            opacity: Math.min(1, (progress - 0.65) / 0.15),
            pointerEvents: 'none',
            zIndex: 50,
          }}
        >
          <div
            style={{
              fontSize: Math.max(34, Math.round(width * 0.052)),
              fontWeight: 900,
              color: '#facc15',
              letterSpacing: 2,
              textShadow: '0 4px 20px rgba(0,0,0,0.8)',
              marginBottom: 10,
            }}
          >
            The End
          </div>
          <div
            style={{
              fontSize: Math.max(18, Math.round(width * 0.024)),
              fontWeight: 600,
              color: '#e2e8f0',
            }}
          >
            Thanks for watching!
          </div>
        </div>
      )}

      {/* Screen-Space Subtitles / Captions (Active Dialogue or Scene Caption / Narration) */}
      {activeSubtitle && (
        <CaptionMotion motion={scene.captionMotion} subtitle={activeSubtitle} width={width} height={height}>
      {(() => {
        const isNarratorSubtitle = activeSubtitle.type === 'narrator';
        const isBubble = subtitleTheme === 'speech-bubble';
        const isKaraoke = subtitleTheme === 'karaoke';
        const isMinimal = subtitleTheme === 'minimal';
        const isBold = subtitleTheme === 'bold';
        const boldFontSize = Math.round(Math.min(height * 0.065, width * 0.1));

        const isCinematicSerif = subtitleTheme === 'cinematic-serif';

        if (isCinematicSerif) {
          const serifFontSize = Math.round(Math.min(height * 0.038, width * 0.065));
          const words = activeSubtitle.chunk.words;
          const firstWordStart = words?.[0]?.startMs;
          const lastWordEnd = words?.[words.length - 1]?.endMs;
          const FADE_MS = 400;
          let opacity = 1;
          if (typeof firstWordStart === 'number' && typeof lastWordEnd === 'number') {
            const rel = activeSubtitle.relativeMs;
            if (rel < firstWordStart + FADE_MS) {
              opacity = Math.max(0, Math.min(1, (rel - firstWordStart) / FADE_MS));
            } else if (rel > lastWordEnd - FADE_MS) {
              opacity = Math.max(0, Math.min(1, (lastWordEnd - rel) / FADE_MS));
            }
          }
          const lineText = words && words.length > 0
            ? words.map((w) => w.text).join(' ')
            : (activeSubtitle.chunk.text || '');
          return (
            <div
              style={{
                position: 'absolute',
                left: '8%',
                right: '8%',
                ...(subtitleLayout.top !== undefined
                  ? { top: subtitleLayout.top, ...(subtitleLayout.transform ? { transform: subtitleLayout.transform } : {}) }
                  : { top: '48%', transform: 'translateY(-50%)' }),
                display: 'flex',
                justifyContent: 'center',
                pointerEvents: 'none',
                zIndex: 40,
                opacity,
                transition: 'opacity 0.1s linear',
              }}
            >
              <div
                style={{
                  fontSize: serifFontSize,
                  fontWeight: 400,
                  lineHeight: 1.5,
                  textAlign: 'center',
                  color: '#ffffff',
                  fontFamily: '"Noto Serif Devanagari", "Noto Serif", Georgia, serif',
                  textShadow: '0 2px 12px rgba(0, 0, 0, 0.7), 0 0 40px rgba(0, 0, 0, 0.4)',
                  letterSpacing: '0.02em',
                  overflowWrap: 'anywhere',
                }}
              >
                {lineText}
              </div>
            </div>
          );
        }

        if (isBold) {
          const strokePx = Math.max(3, Math.round(boldFontSize * 0.07));
          const words = activeSubtitle.chunk.words;
          return (
            <div
              style={{
                position: 'absolute',
                left: '6%',
                right: '6%',
                ...(subtitleLayout.top !== undefined
                  ? { top: subtitleLayout.top, ...(subtitleLayout.transform ? { transform: subtitleLayout.transform } : {}) }
                  : { bottom: Math.round(height * (height > width ? 0.2 : 0.12)) }),
                display: 'flex',
                justifyContent: 'center',
                pointerEvents: 'none',
                zIndex: 40,
              }}
            >
              <div
                style={{
                  fontSize: boldFontSize,
                  fontWeight: 900,
                  lineHeight: 1.18,
                  textAlign: 'center',
                  color: '#ffffff',
                  fontFamily: subtitleLayout.fontFamily,
                  WebkitTextStroke: `${strokePx}px #000000`,
                  paintOrder: 'stroke fill',
                  textShadow: `0 ${Math.round(strokePx * 1.2)}px ${strokePx * 3}px rgba(0,0,0,0.75)`,
                  overflowWrap: 'anywhere',
                }}
              >
                {words && words.length > 0
                  ? words.map((word, index) => {
                      const isActiveWord = word.originalIndex === activeSubtitle.activeWordIndex;
                      return (
                        <React.Fragment key={`b-${word.originalIndex ?? index}`}>
                          <span
                            style={{
                              color: isActiveWord ? '#facc15' : '#ffffff',
                              display: 'inline-block',
                              transform: isActiveWord ? 'scale(1.08)' : 'none',
                            }}
                          >
                            {word.text}
                          </span>
                          {index < words.length - 1 ? ' ' : ''}
                        </React.Fragment>
                      );
                    })
                  : activeSubtitle.chunk.text}
              </div>
            </div>
          );
        }

        const containerBackground = isBubble
          ? (isNarratorSubtitle ? '#fefce8' : '#ffffff')
          : isMinimal
            ? 'rgba(0, 0, 0, 0.45)'
            : isKaraoke
              ? 'rgba(15, 23, 42, 0.92)'
              : 'rgba(10, 15, 28, 0.94)';

        const containerBorder = isBubble
          ? (isNarratorSubtitle ? '2px solid rgba(217, 119, 6, 0.42)' : '2px solid rgba(37, 99, 235, 0.35)')
          : isMinimal
            ? '1px solid rgba(255, 255, 255, 0.12)'
            : isKaraoke
              ? '1px solid rgba(56, 189, 248, 0.32)'
              : '1px solid rgba(255, 255, 255, 0.22)';

        const speakerColor = isBubble
          ? (isNarratorSubtitle ? '#b45309' : '#1d4ed8')
          : (isNarratorSubtitle ? '#fbbf24' : '#38bdf8');

        const baseTextColor = isBubble ? '#0f172a' : '#ffffff';

        return (
          <div
            style={{
              position: 'absolute',
              ...(speakerBubble
                ? {
                    left: speakerBubble.left,
                    top: speakerBubble.top,
                    width: speakerBubble.maxWidth,
                    transform: speakerBubble.mode === 'above' ? 'translate(-50%, -100%)' : 'translateX(-50%)',
                  }
                : {
                    ...(subtitleLayout.top !== undefined ? { top: subtitleLayout.top } : {}),
                    ...(subtitleLayout.bottom !== undefined ? { bottom: subtitleLayout.bottom } : {}),
                    ...(subtitleLayout.transform ? { transform: subtitleLayout.transform } : {}),
                    left: subtitleLayout.left,
                    right: subtitleLayout.right,
                  }),
              display: 'flex',
              justifyContent: 'center',
              pointerEvents: 'none',
              zIndex: 40,
              ...(speakerBubble ? { flexDirection: 'column' as const, alignItems: 'center' } : {}),
            }}
          >
            <div
              style={{
                backgroundColor: containerBackground,
                border: containerBorder,
                color: baseTextColor,
                borderRadius: speakerBubble
                  ? 18
                  : isBubble
                  ? (isNarratorSubtitle ? 14 : '18px 18px 18px 4px')
                  : isMinimal
                    ? 6
                    : isKaraoke
                      ? 14
                      : 6,
                padding: isMinimal ? '8px 14px' : '10px 22px',
                maxWidth: speakerBubble ? speakerBubble.maxWidth : subtitleLayout.maxWidth,
                maxHeight: subtitleLayout.maxHeight,
                overflow: 'hidden',
                textAlign: 'center',
                boxShadow: isMinimal ? 'none' : '0 8px 28px rgba(0, 0, 0, 0.5)',
                backdropFilter: isMinimal ? 'none' : 'blur(8px)',
              }}
            >
              {activeSubtitle.speaker && (
                <div
                  style={{
                    fontSize: subtitleLayout.speakerFontSize,
                    fontWeight: 700,
                    color: speakerColor,
                    marginBottom: 4,
                    textTransform: 'uppercase',
                    letterSpacing: 0.9,
                    fontFamily: subtitleLayout.fontFamily,
                    lineHeight: 1.25,
                  }}
                >
                  {activeSubtitle.speaker}
                </div>
              )}
              <div
                style={{
                  fontSize: subtitleLayout.fontSize,
                  fontWeight: 600,
                  color: baseTextColor,
                  lineHeight: subtitleLayout.lineHeight,
                  fontFamily: subtitleLayout.fontFamily,
                  textShadow: isMinimal ? '0 2px 6px rgba(0, 0, 0, 0.85)' : 'none',
                  paddingBottom: 2,
                  whiteSpace: 'normal',
                  overflowWrap: 'anywhere',
                }}
              >
                {activeSubtitle.chunk.words && activeSubtitle.chunk.words.length > 0 ? (
                  activeSubtitle.chunk.words.map((word, index) => {
                    const isActiveWord = word.originalIndex === activeSubtitle.activeWordIndex;
                    const hasSpoken =
                      typeof word.endMs === 'number' && word.endMs <= activeSubtitle.relativeMs;

                    const wordColor = isKaraoke
                      ? isActiveWord
                        ? '#fde047'
                        : hasSpoken
                          ? '#ffffff'
                          : 'rgba(226, 232, 240, 0.82)'
                      : 'inherit';

                    return (
                      <React.Fragment key={`w-${word.originalIndex ?? index}`}>
                        <span
                          style={{
                            color: wordColor,
                            background:
                              isKaraoke && isActiveWord
                                ? 'rgba(250, 204, 21, 0.16)'
                                : 'transparent',
                            borderRadius: 4,
                            padding: isKaraoke && isActiveWord ? '0 3px' : 0,
                            fontWeight: isKaraoke && isActiveWord ? 800 : 600,
                            textDecoration:
                              isKaraoke && isActiveWord ? 'underline' : 'none',
                            textUnderlineOffset: isKaraoke && isActiveWord ? 4 : undefined,
                          }}
                        >
                          {word.text}
                        </span>
                        {index < activeSubtitle.chunk.words!.length - 1 ? ' ' : ''}
                      </React.Fragment>
                    );
                  })
                ) : (
                  activeSubtitle.chunk.text
                )}
              </div>
            </div>
            {speakerBubble && speakerBubble.mode === 'above' && (
              <div
                aria-hidden="true"
                style={{
                  width: 0,
                  height: 0,
                  marginTop: -1,
                  transform: `translateX(${Math.max(-speakerBubble.maxWidth / 2 + 24, Math.min(speakerBubble.maxWidth / 2 - 24, speakerBubble.tailOffsetX))}px)`,
                  borderLeft: '12px solid transparent',
                  borderRight: '12px solid transparent',
                  borderTop: `18px solid ${containerBackground}`,
                  filter: 'drop-shadow(0 3px 2px rgba(0, 0, 0, 0.25))',
                }}
              />
            )}
          </div>
        );
      })()}
        </CaptionMotion>
      )}

      {/* Narration Audio: Strictly sequenced to startMs and durationMs */}
      {narrationUrl && (
        <Sequence
          from={transitionInFrames + frames(scene.narration?.startMs || 0, fps)}
          durationInFrames={frames(scene.narration?.durationMs || scene.durationMs, fps)}
          premountFor={AUDIO_PREMOUNT_FRAMES(fps)}
        >
          <Audio
            src={narrationUrl}
            volume={scene.narration?.volume ?? 1.0}
            onError={(e) => console.warn('[Remotion] Narration audio error:', e)}
          />
        </Sequence>
      )}

      {/* Character Dialogue Audio Tracks */}
      {dialogues.map((d) => {
        const audioSrc = d.url || d.audioUrl;
        if (!audioSrc) return null;
        const fromFrame = transitionInFrames + frames(d.startMs, fps);
        const durationFrames = frames(d.durationMs, fps);
        return (
          <Sequence
            key={d.id}
            from={fromFrame}
            durationInFrames={durationFrames}
            premountFor={AUDIO_PREMOUNT_FRAMES(fps)}
          >
            <Audio
              src={audioSrc}
              volume={d.volume ?? 1.0}
              onError={(e) => console.warn(`[Remotion] Dialogue audio error for ${d.characterName || (d as any).speaker || 'character'}:`, e)}
            />
          </Sequence>
        );
      })}

      {/* Pilot Audio Tracks & Additional Sound Effects */}
      {scene.audioTracks?.map((track, i) => (
        <Sequence
          key={`scene-audio-track-${i}`}
          from={transitionInFrames + frames(track.startMs, fps)}
          durationInFrames={frames(track.durationMs, fps)}
          premountFor={AUDIO_PREMOUNT_FRAMES(fps)}
        >
          <Audio
            src={track.src.startsWith('http') || track.src.startsWith('data:') ? track.src : staticFile(track.src)}
            volume={track.volume}
            onError={(e) => console.warn(`[Remotion] Audio track error:`, e)}
          />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
}

function VideoTitleOverlay({ text, fontSize, color, width, height }: {
  text: string; fontSize?: number; color?: string; width: number; height: number;
}) {
  const layout = titleLayout(width, height, fontSize);
  return (
    <AbsoluteFill style={{ pointerEvents: 'none', zIndex: 50 }}>
      <div
        data-testid="video-title-overlay"
        style={{
          position: 'absolute',
          top: layout.top,
          left: 0,
          right: 0,
          display: 'flex',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            maxWidth: layout.maxWidth,
            fontFamily: '"Noto Sans Devanagari", "Noto Serif Devanagari", "Mukta", "Noto Color Emoji", "Segoe UI Emoji", "Apple Color Emoji", system-ui, sans-serif',
            fontSize: layout.fontSize,
            fontWeight: 800,
            lineHeight: 1.25,
            color: color || '#FFF4D6',
            textAlign: 'center',
            textShadow: '0 2px 6px rgba(0,0,0,0.85), 0 0 24px rgba(255,170,60,0.55)',
          }}
        >
          {text}
        </div>
      </div>
    </AbsoluteFill>
  );
}

export function StoryVideo(rawProps?: { manifest?: VideoManifest } | VideoManifest) {
  const manifest: VideoManifest =
    (rawProps && 'manifest' in rawProps && rawProps.manifest)
      ? rawProps.manifest
      : (rawProps && 'scenes' in rawProps && Array.isArray((rawProps as any).scenes))
        ? (rawProps as VideoManifest)
        : defaultManifest;
  const fps = manifest?.fps ?? 30;
  const format = manifest?.format ?? '16:9';
  const template = getVideoTemplate(manifest?.templateId);
  const activeSubtitleTheme = manifest?.subtitleTheme || template.subtitleTheme;
  const dims = dimensions(format, manifest?.resolution || '720p');

  const sequenceLayout = getSceneSequenceLayout(manifest.scenes || [], fps);
  const layoutBySceneId = new Map(sequenceLayout.map((entry) => [entry.sceneId, entry] as const));

  const serifFontFace = activeSubtitleTheme === 'cinematic-serif'
    ? `@font-face { font-family: 'Noto Serif Devanagari'; font-style: normal; font-weight: 400; font-display: swap; src: url('${staticFile('fonts/NotoSerifDevanagari.ttf')}') format('truetype'); }`
    : null;

  return (
    <AbsoluteFill>
      {serifFontFace && <style dangerouslySetInnerHTML={{ __html: serifFontFace }} />}
      {/* Background Music Track */}
      {manifest.backgroundMusic && (() => {
        const songStart = musicStartFrame(manifest.musicStartMs, fps);
        const fadeOutMs = manifest.musicFadeOutMs;
        const baseVolume = manifest.musicVolume ?? 0.2;
        // A song with a start point or fade plays once and ends with the video.
        const songMode = songStart > 0 || (fadeOutMs ?? 0) > 0;
        const total = getVideoDurationInFrames(manifest.scenes || [], fps);
        return (
          <Audio
            src={manifest.backgroundMusic}
            {...(songStart > 0 ? { trimBefore: songStart } : {})}
            volume={songMode ? (f: number) => musicVolumeAt(f, total, fps, baseVolume, fadeOutMs) : baseVolume}
            loop={!songMode}
            onError={(e) => console.warn('[Remotion] Background music error:', e)}
          />
        );
      })()}

      {/* Sequential Scenes */}
      {(manifest?.scenes || []).map((scene, idx, arr) => {
        const layout = layoutBySceneId.get(scene.id);
        if (!layout) return null;

        return (
          <Sequence
            key={scene.id}
            from={layout.from}
            durationInFrames={layout.durationInFrames}
            premountFor={SCENE_PREMOUNT_FRAMES(fps)}
          >
            <SceneView
              scene={scene}
              format={format}
              subtitleTheme={activeSubtitleTheme}
              template={template}
              manifestBackgroundMode={manifest?.backgroundMode}
              manifestCaptionPosition={manifest?.captionPosition}
              isFirstScene={idx === 0}
              isLastScene={idx === arr.length - 1}
              sceneIndex={idx}
              storyTitle={manifest?.storyTitle}
              branding={manifest?.branding}
              fps={fps}
              width={dims.width}
              height={dims.height}
              transitionInFrames={layout.transitionInFrames}
              transitionOutFrames={layout.transitionOutFrames}
              transitionIn={layout.transitionIn}
              transitionOut={layout.transitionOut}
              hasVideoTitle={Boolean(manifest.titleOverlay?.text)}
              clipVolume={manifest.clipVolume ?? 0}
            />
          </Sequence>
        );
      })}

      {/* One title over the whole video, inside the top safe zone. */}
      {manifest.titleOverlay?.text && (
        <VideoTitleOverlay
          text={manifest.titleOverlay.text}
          fontSize={manifest.titleOverlay.fontSize}
          color={manifest.titleOverlay.color}
          width={dims.width}
          height={dims.height}
        />
      )}

      {/* Guarantees an audio stream even when a story has no narration/dialogue. */}
      {manifest.silentAudioSrc && (
        <Audio
          src={
            manifest.silentAudioSrc.startsWith('data:') || manifest.silentAudioSrc.startsWith('http')
              ? manifest.silentAudioSrc
              : staticFile(manifest.silentAudioSrc)
          }
          volume={0}
          loop
          onError={(e) => console.warn('[Remotion] Silent audio track notice:', e)}
        />
      )}
    </AbsoluteFill>
  );
}

export function RemotionRoot() {
  const fps = defaultManifest.fps ?? 30;
  const { width, height } = dimensions(
    defaultManifest.format,
    defaultManifest.resolution
  );
  const totalFrames = getVideoDurationInFrames(defaultManifest.scenes, fps);

  return (
    <Composition
      id="StoryVideo"
      component={StoryVideo}
      durationInFrames={Math.max(1, totalFrames)}
      fps={fps}
      width={width}
      height={height}
      defaultProps={{ manifest: defaultManifest }}
      calculateMetadata={({ props }) => {
        const m = (props as { manifest?: VideoManifest })?.manifest || defaultManifest;
        const currentFps = m.fps ?? 30;
        const dims = dimensions(m.format, m.resolution);
        const duration = getVideoDurationInFrames(m.scenes || [], currentFps);
        return {
          durationInFrames: Math.max(1, duration),
          fps: currentFps,
          width: dims.width,
          height: dims.height,
        };
      }}
    />
  );
}
