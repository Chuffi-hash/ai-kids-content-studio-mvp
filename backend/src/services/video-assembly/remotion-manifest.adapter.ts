import fs from 'fs';
import path from 'path';
import { getImagesBySceneId, getShotsBySceneId } from '../database/database.service.js';
import { getVectorRig, VectorRigDefinition } from '../animation/templates/default-characters.js';
import { buildRigFromAppearance } from '../animation/templates/custom-character-rig.js';
import { BrandingService } from '../branding/branding.service.js';
import { ChannelBrandingConfig } from '../branding/branding.types.js';
import {
  calculateAuthoritativeSpeechSchedule,
  INITIAL_PAUSE_MS,
  SPEECH_GAP_MS,
} from '../audio-generation/speech-schedule.types.js';
import {
  rescaleVisemeCues,
} from '../audio-generation/viseme-generator.js';
import type { LipSyncMeta } from '../audio-generation/audio-alignment.provider.js';
import { loadOverlayMedia, type OverlayMedia } from '../overlays/overlay-asset.service.js';
import { calculateExportSceneDurationSeconds } from './video-export-timeline.js';
import {
  ENVIRONMENTAL_OVERLAY_TYPES,
  outputFormatToAspectRatio,
  resolveVideoProductionConfig,
} from '../production-config/video-production-config.service.js';
import type { BackgroundCompositionMode } from '../production-config/video-production-config.types.js';
import { SHOT_RULES, isDevotionalTemplateId } from '../story-generation/genres/cinematic-devotional.js';
import { flowPairShots, isSceneClip } from '../google-flow/flow-image-pair.js';

/**
 * A dialogue line keeps a characterInstanceId after its character was removed and added
 * back under a new instance id; the evaluator then finds no speaker and the mouth never
 * moves. Re-point such orphaned ids only when the scene has exactly one instance of that
 * character (same rule as the editor preview); otherwise keep the id unchanged.
 */
export function repairOrphanedDialogueInstanceId(
  line: { characterInstanceId?: string; characterId?: string; characterName?: string },
  instances: Array<{ instanceId?: string; characterId?: string; name?: string }>,
): string | undefined {
  const instanceId = line.characterInstanceId;
  if (!instanceId || !Array.isArray(instances) || instances.length === 0) return instanceId;
  if (instances.some((instance) => instance?.instanceId === instanceId)) return instanceId;
  const byCharacter = line.characterId
    ? instances.filter((instance) => instance?.characterId === line.characterId)
    : [];
  const name = (line.characterName || '').trim().toLowerCase();
  const candidates = byCharacter.length > 0
    ? byCharacter
    : instances.filter((instance) => Boolean(name) && (instance?.name || '').trim().toLowerCase() === name);
  return candidates.length === 1 && candidates[0].instanceId ? candidates[0].instanceId : instanceId;
}

export type AspectRatio = '16:9' | '9:16' | '1:1' | '4:5';

export interface AudioSegment {
  speakerId: string;
  speakerType: 'narrator' | 'character';
  text: string;
  audioSrc: string;
  startMs: number;
  endMs: number;
  durationMs: number;
  volume: number;
  language?: string;
  priority?: number;
  allowSimultaneous?: boolean;
  wordTimings?: Array<{ text: string; startMs: number; endMs: number }>;
}

export interface AudioTimelineValidationResult {
  valid: boolean;
  overlaps: Array<{
    sceneId: string;
    sceneNumber: number;
    speaker1: string;
    speaker2: string;
    range: string;
    overlapMs: number;
  }>;
}

export function validateAudioTimeline(scenes: RemotionScene[]): AudioTimelineValidationResult {
  const overlaps: AudioTimelineValidationResult['overlaps'] = [];

  for (const sc of scenes) {
    const segments = sc.audioSchedule || [];
    for (let i = 0; i < segments.length; i++) {
      for (let j = i + 1; j < segments.length; j++) {
        const a = segments[i];
        const b = segments[j];
        const overlapStart = Math.max(a.startMs, b.startMs);
        const overlapEnd = Math.min(a.endMs, b.endMs);
        const overlapMs = overlapEnd - overlapStart;

        // Flags unexpected voice overlaps greater than 50ms
        if (overlapMs > 50 && !a.allowSimultaneous && !b.allowSimultaneous) {
          overlaps.push({
            sceneId: sc.id,
            sceneNumber: sc.sceneNumber,
            speaker1: a.speakerId,
            speaker2: b.speakerId,
            range: `${overlapStart}ms - ${overlapEnd}ms`,
            overlapMs,
          });
        }
      }
    }
  }

  return {
    valid: overlaps.length === 0,
    overlaps,
  };
}

export interface RemotionManifestAdapterOptions {
  resolution?: '720p' | '1080p';
  fps?: number;
  format?: '16:9' | '9:16' | '1:1' | '4:5' | 'custom';
  backgroundMusic?: string | null;
  musicVolume?: number;
  /** Volume of scene clips' own sound (0 = muted, song/voices only). */
  clipVolume?: number;
  selectedSceneIds?: string[];
  targetDurationSec?: number;
  serverOrigin?: string; // e.g. http://localhost:5001
  embedBase64Images?: boolean;
  embedBase64Audio?: boolean;
  templateId?: string;
  subtitleTheme?: 'classic' | 'karaoke' | 'speech-bubble' | 'minimal' | 'bold' | 'cinematic-serif';
  backgroundMode?: BackgroundCompositionMode;
  captionPosition?: 'top' | 'middle' | 'bottom';
  branding?: ChannelBrandingConfig;
  excludeMusicFromRemotion?: boolean;
  excludeSilentAudio?: boolean;
}

export interface ManifestValidationWarning {
  code: 'MISSING_LIPSYNC_ALIGNMENT' | 'APPROXIMATE_LIPSYNC' | 'FAILED_DIALOGUE_AUDIO' | string;
  severity: 'info' | 'warning' | 'error';
  sceneId?: string;
  dialogueId?: string;
  message: string;
}

export interface RemotionManifest {
  version: string | number;
  storyId: string;
  storyTitle: string;
  fps: number;
  resolution: '720p' | '1080p';
  format: AspectRatio;
  backgroundMusic?: string;
  musicVolume?: number;
  /** Volume of scene clips' own sound (0 = muted, song/voices only). */
  clipVolume?: number;
  /** Where in the song to start (ms). */
  musicStartMs?: number;
  /** Fade the song out over the last N ms of the video. */
  musicFadeOutMs?: number;
  /** One title shown over the whole video (top safe zone). */
  titleOverlay?: { text: string; fontSize?: number; color?: string };
  silentAudioSrc?: string;
  templateId?: string;
  subtitleTheme?: 'classic' | 'karaoke' | 'speech-bubble' | 'minimal' | 'bold' | 'cinematic-serif';
  backgroundMode?: BackgroundCompositionMode;
  captionPosition?: 'top' | 'middle' | 'bottom';
  branding?: ChannelBrandingConfig;
  validationWarnings?: ManifestValidationWarning[];
  scenes: RemotionScene[];
}

export interface RemotionScene {
  id: string;
  sceneNumber: number;
  durationMs: number;
  title?: string;
  caption?: string;
  shotType?: string;
  shots?: Array<{
    id: string;
    shotNumber: number;
    durationMs: number;
    shotType?: string;
    cameraMovement?: string;
    cameraAngle?: string;
    backgroundUrl?: string;
    videoUrl?: string;
    startMs: number;
    endMs: number;
    transition?: {
      type?: string;
      durationMs?: number;
      direction?: 'left' | 'right' | 'up' | 'down';
      easing?: 'ease-in-out' | 'ease-out' | 'linear';
      motionBlur?: boolean;
      source?: 'user' | 'auto';
    };
    characterPlacements?: any[];
  }>;
  background?: {
    imageUrl?: string;
    fit?: 'cover' | 'contain' | 'fill';
    removed?: boolean;
    inheritedFromScene?: number;
    mode?: BackgroundCompositionMode;
  };
  panels?: Array<{ imageUrl?: string; fit?: 'cover' | 'contain' | 'fill'; label?: string }>;
  cameraMovement?: string;
  cameraRotation?: string;
  cameraRotationDegrees?: number;
  cameraZoom?: { from: number; to: number; focusX?: number; focusY?: number };
  narration?: {
    url: string;
    startMs?: number;
    durationMs?: number;
    volume?: number;
    text?: string;
    wordTimings?: Array<{ text: string; startMs: number; endMs: number }>;
    wordTimingSource?: 'forced_aligner' | 'estimated' | 'none';
    wordTimingIsApproximate?: boolean;
    wordTimingWarning?: string;
  };
  dialogues?: Array<{
    id: string;
    speakerType?: 'character' | 'narrator';
    characterName: string;
    characterInstanceId?: string;
    characterId?: string;
    text: string;
    url?: string;
    audioUrl?: string;
    startMs: number;
    durationMs: number;
    volume?: number;
    facialExpression?: string;
    emotion?: string;
    speakingDirection?: string;
    visemeCues?: Array<{
      timeMs: number;
      shape: 'rest' | 'open' | 'wide' | 'round' | 'closed';
      durationMs: number;
    }>;
    lipSyncMeta?: LipSyncMeta;
    audioStatus?: 'pending' | 'completed' | 'failed';
    audioError?: string;
    wordTimings?: Array<{ text: string; startMs: number; endMs: number }>;
    wordTimingSource?: 'forced_aligner' | 'estimated' | 'none';
    wordTimingIsApproximate?: boolean;
    wordTimingWarning?: string;
    allowSimultaneous?: boolean;
  }>;
  audioSchedule?: AudioSegment[];
  characterInstances?: Array<{
    /** Optional enter/exit slide or fade (see remotion/src/transitions.ts ElementMotionConfig). */
    motion?: Record<string, any>;
    instanceId: string;
    characterId: string;
    characterType?: 'vector' | 'raster';
    imageUrl?: string;
    directionalViews?: Record<string, string>;
    mouthAnchor?: {
      x: number;
      y: number;
      size?: number;
      /** Placed by the user or auto-detect (never treated as the old chest default). */
      placed?: boolean;
      /** Skin colour around the mouth; hides the painted mouth while talking. */
      skin?: string;
      /** Mouth position per facing view (side views frame the face differently). */
      views?: Partial<Record<string, { x: number; y: number; size?: number; placed?: boolean; skin?: string }>>;
    };
    facingDirection?: string;
    isSpeaker?: boolean;
    name?: string;
    x: number;
    y: number;
    scale: number;
    rotation: number;
    flipX: boolean;
    zIndex: number;
    customRig?: VectorRigDefinition;
    expression?: string;
  }>;
  animationClips?: Array<{
    clipId: string;
    instanceId: string;
    action: 'idle' | 'walk' | 'turn' | 'wave' | 'jump' | 'point';
    startMs: number;
    durationMs: number;
    loop: boolean;
    speedMultiplier?: number;
    motionMode?: 'in_place' | 'motion_path';
    facingDirection?: string;
    motionPath?: {
      startX: number;
      startY: number;
      endX: number;
      endY: number;
      easing?: 'linear' | 'easeInOut' | 'easeIn' | 'easeOut';
    };
  }>;
  expressionCues?: Array<{
    id?: string;
    instanceId?: string;
    characterInstanceId?: string;
    characterId?: string;
    expression: string;
    startMs: number;
    durationMs: number;
  }>;
  /** Optional per-chunk caption enter/exit slide or fade. */
  captionMotion?: Record<string, any>;
  overlays?: Array<{
    motion?: Record<string, any>;
    id: string;
    type: string;
    x?: number;
    y?: number;
    scale?: number;
    rotation?: number;
    color?: string;
    fillColor?: string;
    textColor?: string;
    strokeWidth?: number;
    fontSize?: number;
    label?: string;
    title?: string;
    endX?: number;
    endY?: number;
    targetX?: number;
    targetY?: number;
    radius?: number;
    radiusX?: number;
    radiusY?: number;
    width?: number;
    height?: number;
    icon?: string;
    style?: string;
    animationStyle?: string;
    hasConnectorLine?: boolean;
    pulseSpeedMs?: number;
    progressDurationMs?: number;
    pathD?: string;
    startMs?: number;
    durationMs?: number;
    layerDepth?: 'below_characters' | 'above_characters';
    overlayAssetId?: string;
    asset?: OverlayMedia;
    attach?: { instanceId: string; anchor: string; offsetX?: number; offsetY?: number };
    opacity?: number;
    flipX?: boolean;
    zIndex?: number;
    speed?: number;
    loop?: boolean;
    trimStartMs?: number;
    endBehavior?: 'hold' | 'hide';
  }>;
  formatVariants?: Record<string, any>;
  transition?: {
    type?: 'cut' | 'fade' | 'slide';
    durationMs?: number;
    direction?: 'left' | 'right' | 'up' | 'down';
    easing?: 'ease-in-out' | 'ease-out' | 'linear';
    motionBlur?: boolean;
    source?: 'user' | 'auto';
  };
}

function estimateWordTimings(text: string, durationMs: number) {
  const tokens = text.match(/\S+/gu) || [];
  if (tokens.length === 0) return [];
  // Proportional timing is an explicitly documented fallback, not forced alignment.
  // Longer words receive slightly more time; punctuation adds a small pause to improve readability.
  // Handles both Hindi (Devanagari letters + marks) and English words.
  const weights = tokens.map((token) => {
    const letters = Math.max(1, token.replace(/[^\p{L}\p{M}\p{N}]/gu, '').length);
    const pause = /[.!?।॥,:;]$/.test(token) ? 0.2 : 0;
    return letters + pause;
  });
  const total = weights.reduce((sum, value) => sum + value, 0);
  let cursor = 0;
  return tokens.map((token, index) => {
    const startMs = cursor;
    cursor = index === tokens.length - 1
      ? durationMs
      : cursor + (durationMs * weights[index]) / total;
    return { text: token, startMs: Math.round(startMs), endMs: Math.round(cursor) };
  });
}

export class RemotionManifestAdapter {
  private serverOrigin: string;
  private storageDir: string;

  constructor(options?: { serverOrigin?: string; storageDir?: string }) {
    const port = process.env.PORT || '5001';
    this.serverOrigin = options?.serverOrigin || process.env.BACKEND_URL || `http://localhost:${port}`;
    this.storageDir = options?.storageDir || process.env.STORAGE_DIR || './storage';
  }

  /**
   * Resolves a relative or /storage/ URL to an absolute URL or local path.
   */
  public resolveAssetUrl(assetUrl?: string | null): string {
    if (!assetUrl) return '';
    if (assetUrl.startsWith('data:') || /^https?:\/\//i.test(assetUrl) || assetUrl.startsWith('file:')) {
      return assetUrl;
    }
    const cleanPath = assetUrl.startsWith('/') ? assetUrl : `/${assetUrl}`;
    return `${this.serverOrigin}${cleanPath}`;
  }

  /**
   * Resolves a storage path to a local absolute disk path.
   */
  public resolveLocalPath(urlPath: string): string {
    if (!urlPath) return '';
    if (urlPath.startsWith('/storage/')) {
      return path.resolve(process.cwd(), this.storageDir, urlPath.replace(/^\/storage\//, ''));
    }
    if (urlPath.startsWith('storage/')) {
      return path.resolve(process.cwd(), this.storageDir, urlPath.replace(/^storage\//, ''));
    }
    const match = urlPath.match(/\/storage\/(.+)$/);
    if (match) {
      return path.resolve(process.cwd(), this.storageDir, match[1]);
    }
    return path.resolve(urlPath);
  }

  /**
   * Converts a local image file into a base64 Data URI if it exists.
   *
   * Prefer file signatures over extensions: generated SVG assets are sometimes
   * stored with a .png name by legacy providers. Labelling SVG bytes as PNG
   * makes Chromium's image decoder fail and leaves Remotion's Img delayRender
   * pending until the render times out.
   */
  private detectImageMimeType(fileBuf: Buffer, localPath: string): string {
    if (
      fileBuf.length >= 8 &&
      fileBuf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    ) {
      return 'image/png';
    }
    if (fileBuf.length >= 3 && fileBuf[0] === 0xff && fileBuf[1] === 0xd8 && fileBuf[2] === 0xff) {
      return 'image/jpeg';
    }
    if (fileBuf.length >= 6 && /^GIF8[79]a$/.test(fileBuf.subarray(0, 6).toString('ascii'))) {
      return 'image/gif';
    }
    if (
      fileBuf.length >= 12 &&
      fileBuf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      fileBuf.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return 'image/webp';
    }

    let textHead = fileBuf.subarray(0, Math.min(fileBuf.length, 2048)).toString('utf8');
    if (textHead.charCodeAt(0) === 0xfeff) textHead = textHead.slice(1);
    textHead = textHead.trimStart();
    if (textHead.toLowerCase().includes('<svg')) {
      return 'image/svg+xml';
    }

    const ext = path.extname(localPath).toLowerCase();
    const extensionMime: Record<string, string> = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.svg': 'image/svg+xml',
      '.gif': 'image/gif',
      '.webp': 'image/webp',
      '.avif': 'image/avif',
      '.bmp': 'image/bmp',
    };
    return extensionMime[ext] || 'application/octet-stream';
  }

  /**
   * Converts a local image file into a base64 Data URI if it exists.
   * Missing optional /storage assets are omitted rather than turning into
   * localhost URLs which cannot be fetched by offline Remotion renders.
   */
  public convertLocalImageToDataUri(imagePathOrUrl?: string | null): string {
    if (!imagePathOrUrl) return '';
    if (imagePathOrUrl.startsWith('data:')) {
      return imagePathOrUrl;
    }
    if (imagePathOrUrl.startsWith('http://') || imagePathOrUrl.startsWith('https://')) {
      // Older editor scene instances may already contain a fully resolved
      // backend URL (http://localhost:5001/storage/...). When that URL maps to
      // a local storage file, embed the file for offline/container Remotion
      // renders instead of asking Chromium to fetch localhost from itself.
      try {
        const parsed = new URL(imagePathOrUrl);
        if (parsed.pathname.startsWith('/storage/')) {
          const localStoragePath = this.resolveLocalPath(parsed.pathname);
          if (fs.existsSync(localStoragePath)) {
            const fileBuf = fs.readFileSync(localStoragePath);
            const mimeType = this.detectImageMimeType(fileBuf, localStoragePath);
            if (mimeType !== 'application/octet-stream') {
              return `data:${mimeType};base64,${fileBuf.toString('base64')}`;
            }
          }
        }
      } catch {
        // Keep the original URL fallback for externally hosted image assets.
      }
      return imagePathOrUrl;
    }

    const localPath = this.resolveLocalPath(imagePathOrUrl);
    if (fs.existsSync(localPath)) {
      try {
        const fileBuf = fs.readFileSync(localPath);
        const mimeType = this.detectImageMimeType(fileBuf, localPath);
        if (mimeType === 'application/octet-stream') {
          console.warn(`[RemotionAdapter] Unsupported image type for ${localPath}; omitting the asset.`);
          return '';
        }
        return `data:${mimeType};base64,${fileBuf.toString('base64')}`;
      } catch (err) {
        console.warn(`[RemotionAdapter] Failed to convert ${localPath} to data URI:`, err);
        return '';
      }
    }

    // Preserve the existing URL fallback for scene, shot and character assets:
    // the production renderer may be able to fetch these from the backend.
    return this.resolveAssetUrl(imagePathOrUrl);
  }

  /**
   * Resolves optional branding art. A missing local logo/badge must not produce
   * an unreachable localhost URL that causes Remotion's <Img> to cancel a render.
   * Required scene/shot/character assets continue using convertLocalImageToDataUri.
   */
  public convertOptionalLocalImageToDataUri(imagePathOrUrl?: string | null): string {
    if (!imagePathOrUrl) return '';
    if (
      imagePathOrUrl.startsWith('data:') ||
      imagePathOrUrl.startsWith('http://') ||
      imagePathOrUrl.startsWith('https://')
    ) {
      return imagePathOrUrl;
    }

    const isStoragePath =
      imagePathOrUrl.startsWith('/storage/') ||
      imagePathOrUrl.startsWith('storage/') ||
      imagePathOrUrl.includes('/storage/');
    const localPath = this.resolveLocalPath(imagePathOrUrl);
    if (isStoragePath && !fs.existsSync(localPath)) {
      console.warn(`[RemotionAdapter] Optional local branding asset is missing; omitting it: ${imagePathOrUrl}`);
      return '';
    }
    return this.convertLocalImageToDataUri(imagePathOrUrl);
  }
  /**
   * Converts a local audio file into a base64 Data URI if it exists,
   * allowing offline Remotion rendering without depending on a running HTTP server.
   */
  public convertLocalAudioToDataUri(audioPathOrUrl?: string | null): string {
    if (!audioPathOrUrl) return '';
    if (audioPathOrUrl.startsWith('data:')) {
      return audioPathOrUrl;
    }
    const localPath = this.resolveLocalPath(audioPathOrUrl);
    if (fs.existsSync(localPath)) {
      try {
        const ext = path.extname(localPath).toLowerCase().replace('.', '') || 'wav';
        const mimeType = ext === 'mp3' ? 'mpeg' : (ext === 'ogg' ? 'ogg' : 'wav');
        const fileBuf = fs.readFileSync(localPath);
        return `data:audio/${mimeType};base64,${fileBuf.toString('base64')}`;
      } catch (err) {
        console.warn(`[RemotionAdapter] Failed to convert audio ${localPath} to data URI:`, err);
      }
    }
    return this.resolveAssetUrl(audioPathOrUrl);
  }

  /**
   * Resolves background music into a browser-accessible URL without exposing raw local disk paths.
   */
  public resolveMusicUrl(musicSource?: string | null): string | undefined {
    if (!musicSource || musicSource === 'none') return undefined;

    // Direct HTTP(S) or data URL
    if (musicSource.startsWith('data:') || /^https?:\/\//i.test(musicSource)) {
      return musicSource;
    }

    // Direct /storage/ path
    if (musicSource.startsWith('/storage/')) {
      return this.resolveAssetUrl(musicSource);
    }
    if (musicSource.startsWith('storage/')) {
      return this.resolveAssetUrl(`/${musicSource}`);
    }

    const absStorageDir = path.resolve(process.cwd(), this.storageDir);

    // Named track without extension e.g. "playful"
    const candidates = [
      path.join(absStorageDir, 'music', `${musicSource}.mp3`),
      path.join(absStorageDir, 'music', `${musicSource}.wav`),
      path.join(absStorageDir, 'music', musicSource),
    ];
    for (const cand of candidates) {
      if (fs.existsSync(cand)) {
        const relToStorage = path.relative(absStorageDir, cand).replace(/\\/g, '/');
        return this.resolveAssetUrl(`/storage/${relToStorage}`);
      }
    }

    // If it's a local filesystem path within storageDir
    const absPath = path.resolve(musicSource);
    if (absPath.startsWith(absStorageDir) && fs.existsSync(absPath)) {
      const relToStorage = path.relative(absStorageDir, absPath).replace(/\\/g, '/');
      return this.resolveAssetUrl(`/storage/${relToStorage}`);
    }

    // If file exists locally outside storageDir, copy it to storage/music
    if (fs.existsSync(absPath)) {
      try {
        const musicStorageDir = path.join(absStorageDir, 'music');
        if (!fs.existsSync(musicStorageDir)) fs.mkdirSync(musicStorageDir, { recursive: true });
        const ext = path.extname(absPath) || '.mp3';
        const targetFilename = `imported-bgm-${path.basename(absPath, ext)}${ext}`;
        const targetPath = path.join(musicStorageDir, targetFilename);
        if (!fs.existsSync(targetPath)) {
          fs.copyFileSync(absPath, targetPath);
        }
        return this.resolveAssetUrl(`/storage/music/${targetFilename}`);
      } catch (err) {
        console.warn(`[RemotionAdapter] Could not copy local music to storage:`, err);
      }
    }

    // Avoid exposing raw filesystem paths to the browser
    if (/^[a-zA-Z]:[\\/]/.test(musicSource) || musicSource.startsWith('/')) {
      console.warn(`[RemotionAdapter] Inaccessible music path: ${musicSource}`);
      return undefined;
    }

    return this.resolveAssetUrl(`/storage/music/${musicSource}`);
  }

  private adaptAssetOverlay(o: any, media: OverlayMedia, instances: any[], embedImages: boolean) {
    const instanceId = o.attach && repairOrphanedDialogueInstanceId(
      { characterInstanceId: o.attach.instanceId, characterId: o.attach.characterId, characterName: o.attach.characterName },
      instances,
    );
    return {
      overlayAssetId: o.overlayAssetId,
      // Remotion's video reader needs a real address; everything else can travel inside the manifest.
      asset: {
        ...media,
        src: media.kind === 'video' || !embedImages
          ? this.resolveAssetUrl(media.src)
          : media.kind === 'lottie'
            ? `data:application/json;base64,${fs.readFileSync(this.resolveLocalPath(media.src)).toString('base64')}`
            : this.convertLocalImageToDataUri(media.src),
      },
      ...(instanceId ? { attach: { instanceId, anchor: o.attach.anchor || 'above_head', offsetX: finite(o.attach.offsetX), offsetY: finite(o.attach.offsetY) } } : {}),
      opacity: finite(o.opacity) ?? 1,
      flipX: Boolean(o.flipX),
      zIndex: finite(o.zIndex) ?? 0,
      speed: finite(o.speed) ?? 1,
      loop: Boolean(o.loop),
      trimStartMs: finite(o.trimStartMs) ?? 0,
      endBehavior: o.endBehavior === 'hide' ? 'hide' as const : 'hold' as const,
    };
  }

  /**
   * Adapts story and scene database models into a validated Remotion Manifest (ManifestV2).
   */
  public async buildManifest(
    story: any,
    allScenes: any[],
    options: RemotionManifestAdapterOptions = {}
  ): Promise<RemotionManifest> {
    const productionConfig = resolveVideoProductionConfig(story);
    const caps = productionConfig.animationCapabilities;

    const configMusicVolume =
      typeof productionConfig.renderSettings.musicVolume === 'number' &&
      Number.isFinite(productionConfig.renderSettings.musicVolume)
        ? Math.max(0, Math.min(1, productionConfig.renderSettings.musicVolume))
        : 0.2;

    const {
      resolution = productionConfig.renderSettings.quality || '720p',
      fps = productionConfig.renderSettings.fps || 30,
      format = outputFormatToAspectRatio(productionConfig.activeOutputFormat),
      backgroundMusic = productionConfig.renderSettings.backgroundMusic,
      musicVolume = configMusicVolume,
      selectedSceneIds,
      embedBase64Images = true,
      embedBase64Audio = false,
      templateId = productionConfig.renderSettings.templateId || 'kids-story',
      subtitleTheme = productionConfig.renderSettings.subtitleTheme,
      backgroundMode = productionConfig.renderSettings.backgroundMode,
      captionPosition = productionConfig.renderSettings.captionPosition,
    } = options;
    const resolvedCaptionPosition =
      captionPosition || (templateId === 'poetic-painting' ? 'top' : templateId === 'cinematic-reel' ? 'middle' : undefined);
    const normalizedMusicVolume =
      typeof musicVolume === 'number' && Number.isFinite(musicVolume)
        ? Math.max(0, Math.min(1, musicVolume))
        : 0.2;
    // Clip sound is off unless the user turned it on (song-only reels stay
    // song-only); imported clips with sound opt in via renderSettings.
    const rawClipVolume = options.clipVolume ?? productionConfig.renderSettings.clipVolume;
    const normalizedClipVolume =
      typeof rawClipVolume === 'number' && Number.isFinite(rawClipVolume)
        ? Math.max(0, Math.min(1, rawClipVolume))
        : 0;

    const normalizedFormat: AspectRatio =
      format === '9:16' || format === '1:1' || format === '4:5' ? format : '16:9';

    let scenes = allScenes;
    if (Array.isArray(selectedSceneIds) && selectedSceneIds.length > 0) {
      const filtered = allScenes.filter(
        (s) => selectedSceneIds.includes(s.sceneId) || selectedSceneIds.includes(s.id)
      );
      if (filtered.length > 0) {
        scenes = filtered;
      }
    }

    if (!scenes || scenes.length === 0) {
      throw new Error('Cannot build Remotion manifest: No scenes available');
    }

    // Resolve Channel Branding Configuration
    const brandingService = new BrandingService({ storageDir: this.storageDir });
    const rawBranding = options.branding || (story?.storyId ? await brandingService.getBrandingConfig(story.storyId) : undefined);
    let resolvedBranding: ChannelBrandingConfig | undefined = undefined;
    if (rawBranding && rawBranding.enabled && rawBranding.logoUrl) {
      resolvedBranding = {
        ...rawBranding,
        logoUrl: embedBase64Images
          ? this.convertOptionalLocalImageToDataUri(rawBranding.logoUrl)
          : this.resolveAssetUrl(rawBranding.logoUrl),
        secondaryLogoUrl: rawBranding.secondaryLogoUrl
          ? (embedBase64Images ? this.convertOptionalLocalImageToDataUri(rawBranding.secondaryLogoUrl) : this.resolveAssetUrl(rawBranding.secondaryLogoUrl))
          : undefined,
        subscribeBadgeUrl: rawBranding.subscribeBadgeUrl
          ? (embedBase64Images ? this.convertOptionalLocalImageToDataUri(rawBranding.subscribeBadgeUrl) : this.resolveAssetUrl(rawBranding.subscribeBadgeUrl))
          : undefined,
      };
    }

    const adaptedScenes: RemotionScene[] = [];
    const validationWarnings: ManifestValidationWarning[] = [];
    const overlayMedia = await loadOverlayMedia(
      scenes.flatMap((scene: any) => (scene.animationData?.overlays || []).map((o: any) => o?.overlayAssetId)),
    );

    for (let i = 0; i < scenes.length; i++) {
      const scene = scenes[i];
      const sceneNum = scene.number || i + 1;
      const animData = scene.animationData || {};

      // 1. Background image resolution with Story Continuity Fallback
      const isBgExplicitlyRemoved = Boolean(animData.background?.removed);
      let backgroundConfig: RemotionScene['background'] = undefined;

      if (isBgExplicitlyRemoved) {
        backgroundConfig = {
          imageUrl: '',
          fit: 'cover',
          removed: true,
        };
      } else {
        let rawBgUrl = animData.background?.imageUrl || scene.imageUrl;
        if (!rawBgUrl) {
          try {
            const images = await getImagesBySceneId(scene.sceneId || scene.id);
            if (images && images.length > 0 && images[0].imageUrl) {
              rawBgUrl = images[0].imageUrl;
            }
          } catch {
            // DB image query unavailable in offline or standalone test environment
          }
        }

        // Story Continuity Fallback:
        // If this scene has no background image, inherit from the nearest preceding scene in the story
        let inheritedFromSceneNum: number | undefined = undefined;
        if (!rawBgUrl) {
          for (let p = i - 1; p >= 0; p--) {
            const prevScene = scenes[p];
            const prevAnim = prevScene.animationData || {};
            if (prevAnim.background?.removed) continue;
            let candidateBg = prevAnim.background?.imageUrl || prevScene.imageUrl;
            if (!candidateBg) {
              try {
                const prevImages = await getImagesBySceneId(prevScene.sceneId || prevScene.id);
                if (prevImages && prevImages.length > 0 && prevImages[0].imageUrl) {
                  candidateBg = prevImages[0].imageUrl;
                }
              } catch {
                // DB image query unavailable
              }
            }
            if (candidateBg) {
              rawBgUrl = candidateBg;
              inheritedFromSceneNum = prevScene.number || p + 1;
              break;
            }
          }
        }

        if (rawBgUrl) {
          const resolvedBg = embedBase64Images
            ? this.convertLocalImageToDataUri(rawBgUrl)
            : this.resolveAssetUrl(rawBgUrl);

          const resolvedBgMode: BackgroundCompositionMode | undefined =
            animData.background?.mode === 'include_characters' ||
            animData.background?.mode === 'environment_only' ||
            animData.background?.mode === 'auto'
              ? animData.background.mode
              : backgroundMode;
          backgroundConfig = {
            imageUrl: resolvedBg,
            fit: animData.background?.fit || 'cover',
            removed: false,
            inheritedFromScene: inheritedFromSceneNum,
            ...(resolvedBgMode ? { mode: resolvedBgMode } : {}),
          };
        }
      }

      // 1a. Generic comparison panels
      let panelsConfig: RemotionScene['panels'] = undefined;
      const bgPanels = animData.background?.panels as Array<{ label?: string; prompt?: string; imageUrl?: string }> | undefined;
      if (bgPanels && bgPanels.length >= 2) {
        // Panel 0 falls back to the scene's main background image
        const resolvedPanels = bgPanels.map((p, i) => {
          const rawUrl = p.imageUrl || (i === 0 ? (animData.background?.imageUrl || scene.imageUrl || '') : '');
          const resolvedUrl = rawUrl
            ? (embedBase64Images ? this.convertLocalImageToDataUri(rawUrl) : this.resolveAssetUrl(rawUrl))
            : undefined;
          return { imageUrl: resolvedUrl || undefined, fit: 'cover' as const, label: p.label };
        });
        const withImages = resolvedPanels.filter((p) => p.imageUrl);
        if (withImages.length >= 2) {
          panelsConfig = resolvedPanels;
        }
      }

      // 1b. Multi-shot cinematic breakdown adaptation (if present on scene or in database)
      let rawShots = Array.isArray(scene.shots) ? scene.shots : [];
      if (rawShots.length === 0) {
        try {
          rawShots = await getShotsBySceneId(scene.sceneId || scene.id);
        } catch {
          // DB query unavailable in offline test environments
        }
      }

      let adaptedShots: RemotionScene['shots'] = undefined;
      if (rawShots.length > 0) {
        let shotCursorMs = 0;
        adaptedShots = rawShots.map((st: any, sIdx: number) => {
          const sDur = st.durationMs || 5000;
          const sStart = typeof st.startMs === 'number' ? st.startMs : shotCursorMs;
          const sEnd = typeof st.endMs === 'number' ? st.endMs : sStart + sDur;
          shotCursorMs = sEnd;

          let shotBg = st.backgroundUrl;
          if (shotBg && embedBase64Images) {
            shotBg = this.convertLocalImageToDataUri(shotBg);
          } else if (shotBg) {
            shotBg = this.resolveAssetUrl(shotBg);
          }

          const rawCharPlacements = (st.characterInstructions as any)?.placements || st.characterPlacements;
          const charPlacements = Array.isArray(rawCharPlacements)
            ? rawCharPlacements.map((cp: any) => {
                const charType = cp.characterType || (cp.imageUrl ? 'raster' : 'vector');
                let cpImg = cp.imageUrl;
                let cpViews = cp.directionalViews;
                let cpSequences = cp.animationSequences;
                if (embedBase64Images && cpSequences) {
                  const convertedSequences: any = {};
                  for (const [action, directionalSequences] of Object.entries(cpSequences as Record<string, any>)) {
                    convertedSequences[action] = {};
                    for (const [direction, sequence] of Object.entries(directionalSequences || {}) as Array<[string, any]>) {
                      convertedSequences[action][direction] = {
                        ...sequence,
                        frames: Array.isArray(sequence?.frames)
                          ? sequence.frames.map((frame: string) => this.convertLocalImageToDataUri(frame))
                          : [],
                      };
                    }
                  }
                  cpSequences = convertedSequences;
                }
                if (embedBase64Images && cpImg) {
                  cpImg = this.convertLocalImageToDataUri(cpImg);
                }
                if (embedBase64Images && cpViews) {
                  const converted: Record<string, string> = {};
                  for (const [dir, u] of Object.entries(cpViews)) {
                    converted[dir] = this.convertLocalImageToDataUri(u as string);
                  }
                  cpViews = converted;
                }
                return {
                  instanceId: cp.instanceId,
                  characterId: cp.characterId,
                  characterType: charType,
                  imageUrl: cpImg,
                  directionalViews: cpViews,
                  animationSequences: cpSequences,
                  name: cp.name,
                  x: cp.x,
                  y: cp.y,
                  scale: cp.scale,
                  rotation: typeof cp.rotation === 'number' ? cp.rotation : 0,
                  flipX: Boolean(cp.flipX),
                  facingDirection: cp.facingDirection || 'front',
                  action: cp.action,
                  expression: cp.expression,
                  zIndex: cp.zIndex,
                  isSpeaker: Boolean(cp.isSpeaker),
                };
              })
            : undefined;

          const shotTransitionRaw = (st as any).transition ||
            (st.shotDirection as any)?.transition ||
            ((st as any).transitionType ? { type: (st as any).transitionType, durationMs: (st as any).transitionDurationMs || 500 } : undefined);
          // Shot transitions follow the same capability gate as scene transitions.
          const shotTransition = caps.transitions ? shotTransitionRaw : undefined;

          return {
            id: st.shotId || st.id || `shot-${sceneNum}-${sIdx + 1}`,
            shotNumber: st.number || sIdx + 1,
            durationMs: sDur,
            shotType: st.shotType,
            cameraMovement: st.cameraMovement,
            cameraAngle: st.cameraAngle,
            backgroundUrl: shotBg,
            videoUrl: st.videoUrl ? this.resolveAssetUrl(st.videoUrl) : undefined,
            startMs: sStart,
            endMs: sEnd,
            transition: shotTransition,
            characterPlacements: charPlacements,
          };
        });
      }

      // 2. Authoritative Audio Scheduling & Overlap Prevention Model
      const SCENE_END_BUFFER_MS = 500;
      const sceneInstancesForDialogue: any[] = animData.characterInstances || scene.characterInstances || (scene as any).characters || [];
      const rawDialogues = Array.isArray(animData.dialogueLines)
        ? animData.dialogueLines
        : (Array.isArray(animData.dialogues) ? animData.dialogues : []);

      // Validate scene narration according to Prisma schema (narration must be a string if defined)
      let canonNarrationText: string | undefined = undefined;
      if (scene.narration !== undefined && scene.narration !== null) {
        if (typeof scene.narration !== 'string') {
          throw new TypeError(
            `Invalid scene narration for scene ${scene.sceneId || scene.number || sceneNum}: expected string, received ${typeof scene.narration}`
          );
        }
        canonNarrationText = scene.narration;
      }
      const narrationSourceTextMatchesAudio =
        typeof animData.narrationSourceText === 'string' &&
        animData.narrationSourceText === canonNarrationText;
      const narrationSpokenText = narrationSourceTextMatchesAudio &&
        typeof animData.narrationSpokenText === 'string' &&
        animData.narrationSpokenText.trim()
          ? animData.narrationSpokenText
          : canonNarrationText;
      const storedNarrationWordTimings = narrationSourceTextMatchesAudio && Array.isArray(animData.narrationWordTimings)
        ? animData.narrationWordTimings
        : [];
      const narrationWordTimings = storedNarrationWordTimings;
      const narrationWordTimingSource = narrationWordTimings.length > 0 && animData.narrationWordTimingSource === 'forced_aligner'
        ? 'forced_aligner' as const
        : 'estimated' as const;
      const narrationWordTimingIsApproximate = narrationWordTimingSource !== 'forced_aligner';
      const narrationWordTimingWarning = narrationSourceTextMatchesAudio
        ? animData.narrationWordTimingWarning
        : 'Narration text changed after its audio was generated. Regenerate narration audio to realign subtitles.';

      let canonNarrationAudioUrl: string | undefined = scene.audioUrl;
      let canonNarrationDurationMs: number = scene.actualAudioDurationMs || 0;
      let canonNarrationStartMs: number | undefined = scene.narrationStartMs;

      const estNarrationDuration = canonNarrationDurationMs > 0
        ? canonNarrationDurationMs
        : (canonNarrationText ? Math.max(1500, Math.round(canonNarrationText.length * 75)) : 2500);

      const effectiveSchedule = (animData.speechSchedule && Array.isArray(animData.speechSchedule.items))
        ? animData.speechSchedule
        : calculateAuthoritativeSpeechSchedule({
            narration: (canonNarrationAudioUrl || canonNarrationText) ? {
              text: canonNarrationText,
              audioUrl: canonNarrationAudioUrl,
              durationMs: estNarrationDuration,
              startMs: typeof canonNarrationStartMs === 'number' ? canonNarrationStartMs : INITIAL_PAUSE_MS,
            } : null,
            dialogues: rawDialogues.map((d: any, idx: number) => ({
              id: d.id || `dlg-${sceneNum}-${idx + 1}`,
              characterId: d.characterId,
              characterName: d.characterName,
              text: d.text,
              audioUrl: d.audioUrl || d.url,
              durationMs: d.durationMs && d.durationMs > 0
                ? d.durationMs
                : (d.text ? Math.max(1200, Math.round(d.text.length * 70)) : 2000),
              startMs: typeof d.startMs === 'number' ? d.startMs : undefined,
              allowSimultaneous: d.allowSimultaneous,
            })),
            initialPauseMs: INITIAL_PAUSE_MS,
            speechGapMs: SPEECH_GAP_MS,
          });

      const scheduledItemMap = new Map<string, any>((effectiveSchedule.items || []).map((it: any) => [it.id, it]));

      let narrationConfig: RemotionScene['narration'] = undefined;
      let narrStartMs = effectiveSchedule.narrationStartMs ?? INITIAL_PAUSE_MS;
      let narrationDurationMs = effectiveSchedule.narrationDurationMs ?? 0;
      let narrEndMs = narrStartMs + narrationDurationMs;

      if (canonNarrationAudioUrl) {
        const resolvedNarrationAudio = embedBase64Audio
          ? this.convertLocalAudioToDataUri(canonNarrationAudioUrl)
          : this.resolveAssetUrl(canonNarrationAudioUrl);

        if (!narrationDurationMs) {
          narrationDurationMs = estNarrationDuration;
          narrEndMs = narrStartMs + narrationDurationMs;
        }

        narrationConfig = {
          url: resolvedNarrationAudio,
          startMs: narrStartMs,
          durationMs: narrationDurationMs,
          volume: 1.0,
          text: narrationSpokenText,
          wordTimings: narrationWordTimings.length > 0
            ? narrationWordTimings
            : (narrationSpokenText ? estimateWordTimings(narrationSpokenText, narrationDurationMs) : undefined),
          wordTimingSource: narrationWordTimingSource,
          wordTimingIsApproximate: narrationWordTimingIsApproximate,
          wordTimingWarning: narrationWordTimingWarning,
        };

        if (caps.animatedSubtitles && narrationSpokenText && narrationWordTimingIsApproximate) {
          validationWarnings.push({
            code: 'APPROXIMATE_WORD_TIMING',
            severity: 'info',
            sceneId: scene.sceneId || scene.id || `scene-${sceneNum}`,
            message: narrationWordTimingWarning
              || `Narration in scene ${sceneNum} uses estimated word timestamps. Enable the local WhisperX forced aligner for word-level timing.`,
          });
        }
      }

      const adaptedDialogues: NonNullable<RemotionScene['dialogues']> = [];
      const audioSchedule: AudioSegment[] = [];

      if (narrationConfig) {
        audioSchedule.push({
          speakerId: 'narrator',
          speakerType: 'narrator',
          text: narrationSpokenText || '',
          audioSrc: narrationConfig.url,
          startMs: narrStartMs,
          endMs: narrEndMs,
          durationMs: narrationDurationMs,
          volume: 1.0,
          language: story.targetLanguage || 'hi',
          priority: 10,
          wordTimings: narrationConfig.wordTimings,
        });
      }

      for (let dIdx = 0; dIdx < rawDialogues.length; dIdx++) {
        const line = rawDialogues[dIdx];
        const sceneIdentifier = scene.sceneId || scene.id || `scene-${sceneNum}`;
        const lineId = line.id || `dlg-${sceneNum}-${dIdx + 1}`;
        const adaptedSpeakerType: 'character' | 'narrator' =
          line.speakerType === 'narrator' ||
          (!line.characterId &&
            !line.characterInstanceId &&
            line.characterName?.trim().toLowerCase() === 'narrator')
            ? 'narrator'
            : 'character';

        if (line.audioStatus === 'failed') {
          throw new Error(
            `Cannot export Remotion manifest: dialogue "${lineId}" in scene "${sceneIdentifier}" has failed TTS status (${line.audioError || 'synthesis failed'}). Regenerate dialogue audio before exporting.`,
          );
        }

        const rawAudio = line.audioUrl || line.url;
        const resolvedAudio = rawAudio
          ? (embedBase64Audio ? this.convertLocalAudioToDataUri(rawAudio) : this.resolveAssetUrl(rawAudio))
          : undefined;

        const scheduledItem = scheduledItemMap.get(lineId);
        const lineDurationMs = scheduledItem?.durationMs ?? (line.durationMs && line.durationMs > 0
          ? line.durationMs
          : (line.text ? Math.max(1200, Math.round(line.text.length * 70)) : 2000));
        const lineStartMs = scheduledItem?.startMs ?? (typeof line.startMs === 'number' ? line.startMs : 0);
        const lineEndMs = lineStartMs + lineDurationMs;

        const rawCues = Array.isArray(line.visemeCues) ? line.visemeCues : [];
        const isLegacyRhubarbPhonemeClaim =
          line.lipSyncMeta?.mode === 'phoneme_aligned' &&
          line.lipSyncMeta?.provider === 'rhubarb_lip_sync';

        // Migrate metadata written by the previous implementation: Rhubarb emits
        // speech-recognized mouth cues, not phoneme/word forced-alignment timestamps.
        let resolvedLipSyncMeta: LipSyncMeta | undefined = isLegacyRhubarbPhonemeClaim
          ? {
              mode: 'speech_recognized_visemes',
              provider: 'rhubarb_lip_sync',
              isApproximate: true,
              isPhonemeAligned: false,
              timingSource: 'rhubarb_recognizer',
              alignedAt: line.lipSyncMeta?.alignedAt,
              warning: 'Migrated legacy Rhubarb metadata: output is speech-recognized mouth cues, not phoneme-level alignment.',
            }
          : line.lipSyncMeta;

        const hasTrustedAlignmentMetadata = Boolean(
          resolvedLipSyncMeta &&
          resolvedLipSyncMeta.mode !== 'unaligned' &&
          resolvedLipSyncMeta.timingSource !== 'none'
        );
        // Legacy text-estimated cues without trustworthy source metadata are unsafe:
        // discard them instead of presenting them as audio-aligned animation.
        const isExplicitlyUnalignedDraft = !hasTrustedAlignmentMetadata;
        let normalizedVisemes = isExplicitlyUnalignedDraft ? [] : rawCues;

        if (adaptedSpeakerType !== 'narrator' && (line.text || '').trim().length > 0) {
          if (rawCues.length === 0 || isExplicitlyUnalignedDraft) {
            normalizedVisemes = [];
            resolvedLipSyncMeta = {
              mode: 'unaligned',
              provider: line.lipSyncMeta?.provider || 'none',
              isApproximate: false,
              isPhonemeAligned: false,
              timingSource: 'none',
              warning: 'Missing audio alignment data; mouth forced to rest state.',
            };
            validationWarnings.push({
              code: 'MISSING_LIPSYNC_ALIGNMENT',
              severity: 'warning',
              sceneId: sceneIdentifier,
              dialogueId: lineId,
              message: `Dialogue "${lineId}" in scene ${sceneNum} has no audio-aligned lip-sync (draft or missing); mouth will stay at rest state until dialogue audio is synthesized and aligned.`,
            });
          } else {
            const lastCue = rawCues[rawCues.length - 1];
            const cueSpanMs = lastCue.timeMs + (lastCue.durationMs || 0);
            if (Math.abs(cueSpanMs - lineDurationMs) > 80) {
              normalizedVisemes = rescaleVisemeCues(rawCues, lineDurationMs);
            }
            if (!resolvedLipSyncMeta) {
              // Defensive guard: the branch above should have classified this line as unaligned.
              normalizedVisemes = [];
              resolvedLipSyncMeta = {
                mode: 'unaligned',
                provider: 'unknown',
                isApproximate: false,
                isPhonemeAligned: false,
                timingSource: 'none',
                warning: 'Mouth cues had no trustworthy alignment source metadata and were discarded.',
              };
            }
            if (!resolvedLipSyncMeta.isPhonemeAligned || resolvedLipSyncMeta.isApproximate) {
              validationWarnings.push({
                code: 'APPROXIMATE_LIPSYNC',
                severity: 'info',
                sceneId: sceneIdentifier,
                dialogueId: lineId,
                message: `Dialogue "${lineId}" in scene ${sceneNum} uses approximate mouth movement (${resolvedLipSyncMeta.provider}, mode=${resolvedLipSyncMeta.mode}) rather than phoneme forced alignment.`,
              });
            }
          }
        }

        const dialogueTranscriptMatchesAudio =
          typeof line.audioMeta?.text === 'string' &&
          line.audioMeta.text.trim() === String(line.text || '').trim();
        const hasStoredDialogueWordTimings = dialogueTranscriptMatchesAudio &&
          Array.isArray(line.wordTimings) &&
          line.wordTimings.length > 0;
        const resolvedWordTimingSource = hasStoredDialogueWordTimings && line.wordTimingSource === 'forced_aligner'
          ? 'forced_aligner' as const
          : 'estimated' as const;
        const resolvedWordTimings = hasStoredDialogueWordTimings
          ? line.wordTimings
          : estimateWordTimings(line.text || '', lineDurationMs);
        const wordTimingIsApproximate = resolvedWordTimingSource !== 'forced_aligner';
        const resolvedWordTimingWarning = dialogueTranscriptMatchesAudio
          ? line.wordTimingWarning
          : 'Dialogue text changed after its audio was generated. Regenerate dialogue audio to realign subtitles.';

        if (caps.animatedSubtitles && (line.text || '').trim() && wordTimingIsApproximate) {
          validationWarnings.push({
            code: 'APPROXIMATE_WORD_TIMING',
            severity: 'info',
            sceneId: sceneIdentifier,
            dialogueId: lineId,
            message: resolvedWordTimingWarning
              || `Dialogue "${lineId}" in scene ${sceneNum} uses estimated word timestamps. Enable the local WhisperX forced aligner for word-level timing.`,
          });
        }

        const adaptedLine = {
          id: lineId,
          speakerType: adaptedSpeakerType,
          characterName: adaptedSpeakerType === 'narrator' ? 'Narrator' : (line.characterName || 'Character'),
          characterInstanceId: adaptedSpeakerType === 'narrator' ? undefined : repairOrphanedDialogueInstanceId(line, sceneInstancesForDialogue),
          characterId: adaptedSpeakerType === 'narrator' ? undefined : line.characterId,
          text: line.text || '',
          url: resolvedAudio,
          audioUrl: resolvedAudio,
          startMs: lineStartMs,
          durationMs: lineDurationMs,
          volume: typeof line.volume === 'number' ? Math.max(0, Math.min(1, line.volume)) : 1.0,
          facialExpression: line.facialExpression,
          emotion: line.emotion,
          speakingDirection: line.speakingDirection,
          visemeCues: normalizedVisemes,
          lipSyncMeta: resolvedLipSyncMeta,
          audioStatus: line.audioStatus,
          audioError: line.audioError,
          wordTimings: resolvedWordTimings,
          wordTimingSource: resolvedWordTimingSource,
          wordTimingIsApproximate,
          wordTimingWarning: resolvedWordTimingWarning,
          allowSimultaneous: Boolean(line.allowSimultaneous),
        };

        adaptedDialogues.push(adaptedLine);

        if (resolvedAudio) {
          audioSchedule.push({
            speakerId: adaptedLine.characterId || adaptedLine.characterInstanceId || adaptedLine.characterName,
            speakerType: adaptedSpeakerType,
            text: adaptedLine.text,
            audioSrc: resolvedAudio,
            startMs: lineStartMs,
            endMs: lineEndMs,
            durationMs: lineDurationMs,
            volume: adaptedLine.volume,
            allowSimultaneous: Boolean(adaptedLine.allowSimultaneous),
            language: story.targetLanguage || 'hi',
            priority: 5,
            wordTimings: adaptedLine.wordTimings,
          });
        }
      }

      // Include the scene's zero-based timeline window and every narration/dialogue endpoint.
      // Reject over-limit scenes rather than silently cutting off the tail of speech.
      const totalAudioEndMs = Math.max(
        narrEndMs,
        adaptedDialogues.reduce((max, d) => Math.max(max, d.startMs + d.durationMs), 0)
      );
      // Guard: startMs/endMs may be undefined on draft/preview scenes not yet persisted.
      const safeStartMs = scene.startMs ?? 0;
      const safeEndMs = scene.endMs ?? (scene.estimatedDurationMs ?? 5000);
      const durationSec = Math.max(2.0, calculateExportSceneDurationSeconds({
        id: scene.id,
        sceneId: scene.sceneId,
        startMs: safeStartMs,
        endMs: safeEndMs,
        estimatedDurationMs: scene.estimatedDurationMs,
        actualAudioDurationMs: totalAudioEndMs + SCENE_END_BUFFER_MS,
      }));
      const durationMs = Math.round(durationSec * 1000);

      // 2b. Google Flow pictures without a shot breakdown: two Flow images set to "both" play
      // back-to-back, and a Flow image-to-video clip plays over the whole scene. Clips travel
      // as shot videoUrl (a real address; the manifest only allows local names in videoSrc).
      // An imported external clip is the scene: it wins over any shot breakdown.
      const hasImportedClip = Boolean(animData.importedClip) && isSceneClip(scene.videoUrl);
      if ((!adaptedShots || hasImportedClip) && !animData.background?.removed) {
        const toImage = (u: string) => (embedBase64Images ? this.convertLocalImageToDataUri(u) : this.resolveAssetUrl(u));
        const pairShots = hasImportedClip ? null : flowPairShots(scene, durationMs);
        if (pairShots) {
          adaptedShots = pairShots.map((s) => ({
            ...s,
            backgroundUrl: toImage(s.backgroundUrl),
            videoUrl: s.videoUrl ? this.resolveAssetUrl(s.videoUrl) : undefined,
            transition: caps.transitions ? s.transition : undefined,
          }));
        } else if (isSceneClip(scene.videoUrl)) {
          adaptedShots = [{
            id: `${scene.sceneId || scene.id || `scene-${sceneNum}`}-scene-video`,
            shotNumber: 1,
            durationMs,
            startMs: 0,
            endMs: durationMs,
            backgroundUrl: backgroundConfig?.imageUrl,
            videoUrl: this.resolveAssetUrl(scene.videoUrl),
          }];
        }
      }

      // 3. Character Instances with storybook staging heuristics
      const rawInstances = animData.characterInstances || scene.characterInstances || (scene as any).characters || [];
      const adaptedInstances: RemotionScene['characterInstances'] = rawInstances.map((inst: any, instIdx: number) => {
        const hasHeadTags = inst.customRig?.parts?.head?.shapes?.some(
          (s: any) => s.tag === 'eyes' || s.tag === 'mouth'
        );

        let rig: VectorRigDefinition;
        if (inst.customRig && hasHeadTags) {
          rig = inst.customRig;
        } else if (inst.appearance) {
          rig = buildRigFromAppearance(inst.characterId, inst.name || 'Character', inst.appearance);
        } else if (inst.customRig) {
          rig = inst.customRig;
        } else {
          rig = getVectorRig(inst.characterId);
        }

        // Two-character conversational staging heuristic:
        // When two characters are in the scene and positioned left & right,
        // ensure character on the right faces left toward character on the left.
        let flipX = Boolean(inst.flipX);
        if (rawInstances.length === 2 && inst.flipX === undefined) {
          const other = rawInstances[1 - instIdx];
          if (other && inst.x > other.x) {
            flipX = true;
          }
        }

        const charType = inst.characterType || (inst.imageUrl ? 'raster' : 'vector');
        let imgUrl = inst.imageUrl;
        let directionalViews = inst.directionalViews;
        let animationSequences = inst.animationSequences;
        if (embedBase64Images && animationSequences) {
          const convertedSequences: any = {};
          for (const [action, directionalSequences] of Object.entries(animationSequences as Record<string, any>)) {
            convertedSequences[action] = {};
            for (const [direction, sequence] of Object.entries(directionalSequences || {}) as Array<[string, any]>) {
              convertedSequences[action][direction] = {
                ...sequence,
                frames: Array.isArray(sequence?.frames)
                  ? sequence.frames.map((frame: string) => this.convertLocalImageToDataUri(frame))
                  : [],
              };
            }
          }
          animationSequences = convertedSequences;
        }
        if (embedBase64Images && imgUrl) {
          imgUrl = this.convertLocalImageToDataUri(imgUrl);
        }
        if (embedBase64Images && directionalViews) {
          const convertedViews: Record<string, string> = {};
          for (const [dir, vUrl] of Object.entries(directionalViews)) {
            convertedViews[dir] = this.convertLocalImageToDataUri(vUrl as string);
          }
          directionalViews = convertedViews;
        }

        return {
          ...(inst.motion ? { motion: inst.motion } : {}),
          instanceId: inst.instanceId,
          characterId: inst.characterId,
          characterType: charType,
          imageUrl: imgUrl,
          directionalViews,
          animationSequences,
          mouthAnchor: inst.mouthAnchor,
          name: inst.name,
          x: inst.x,
          y: inst.y,
          scale: inst.scale ?? 1.0,
          rotation: inst.rotation ?? 0,
          flipX,
          facingDirection: inst.facingDirection || 'front',
          zIndex: inst.zIndex ?? (instIdx + 1),
          expression: inst.expression || 'neutral',
          isSpeaker: Boolean(inst.isSpeaker),
          customRig: rig,
        };
      });

      // 5. Animation Clips
      const adaptedClips = (animData.animationClips || scene.animationClips || []).map((clip: any) => ({
        clipId: clip.clipId,
        instanceId: clip.instanceId,
        action: clip.action || 'idle',
        facingDirection: clip.facingDirection,
        startMs: clip.startMs || 0,
        durationMs: clip.durationMs || durationMs,
        loop: clip.loop ?? true,
        speedMultiplier: clip.speedMultiplier ?? 1.0,
        motionMode: clip.motionMode || 'in_place',
        // motionPath carries startScale/endScale for walks towards or away from the camera.
        motionPath: clip.motionPath,
        // Without the gait a run would play the walk frames in the MP4.
        ...(clip.gait ? { gait: clip.gait } : {}),
      }));

      // 6. Expression Cues
      const adaptedExpCues = (animData.expressionCues || []).map((cue: any) => ({
        id: cue.id,
        instanceId: cue.instanceId || cue.characterInstanceId,
        characterInstanceId: cue.characterInstanceId || cue.instanceId,
        characterId: cue.characterId,
        expression: cue.expression || 'neutral',
        startMs: cue.startMs || 0,
        durationMs: cue.durationMs || 1000,
      }));

      // 7. Educational Overlays
      const unavailable = new Set<string>();
      const usableOverlays = (animData.overlays || []).filter((o: any) => {
        if (o.visible === false) return false;
        if (o.type !== 'asset') return true;
        const media = overlayMedia.get(o.overlayAssetId);
        if (media && fs.existsSync(this.resolveLocalPath(media.src))) return true;
        unavailable.add(o.name || o.title || 'An overlay');
        return false;
      });
      if (unavailable.size > 0) {
        validationWarnings.push({
          code: 'OVERLAY_UNAVAILABLE',
          severity: 'warning',
          sceneId: scene.sceneId || scene.id || `scene-${sceneNum}`,
          message: `Scene ${sceneNum}: ${[...unavailable].join(', ')} will not appear in the video because its file is missing or not ready. Check it in the overlay library.`,
        });
      }
      const adaptedOverlays = usableOverlays.map((o: any) => ({
        ...(o.type === 'asset' ? this.adaptAssetOverlay(o, overlayMedia.get(o.overlayAssetId)!, adaptedInstances || [], embedBase64Images) : {}),
        ...(o.motion ? { motion: o.motion } : {}),
        id: o.id,
        type: o.type,
        x: o.x ?? 640,
        y: o.y ?? 360,
        scale: o.scale ?? 1,
        rotation: o.rotation ?? 0,
        color: o.color,
        fillColor: o.fillColor,
        textColor: o.textColor,
        strokeWidth: o.strokeWidth,
        fontSize: o.fontSize,
        label: o.label,
        title: o.title,
        endX: o.endX ?? o.targetX,
        endY: o.endY ?? o.targetY,
        targetX: o.targetX ?? o.endX,
        targetY: o.targetY ?? o.endY,
        radius: o.radius,
        radiusX: o.radiusX,
        radiusY: o.radiusY,
        width: o.width,
        height: o.height,
        icon: o.icon,
        style: o.style,
        animationStyle: o.animationStyle,
        hasConnectorLine: o.hasConnectorLine,
        pulseSpeedMs: o.pulseSpeedMs,
        progressDurationMs: o.progressDurationMs,
        pathD: o.pathD,
        startMs: o.startMs ?? 0,
        durationMs: o.durationMs ?? durationMs,
        layerDepth: (o.layerDepth === 'below_characters' || o.layerPosition === 'below_characters' || (o.zIndex !== undefined && o.zIndex < 0))
          ? 'below_characters' as const
          : 'above_characters' as const,
      }));

      // 8. Camera settings & transitions (respecting VideoProductionConfig capabilities)
      const cameraMovement = caps.cameraMovement
        ? (animData.cameraMovement || scene.cameraMovement || 'static')
        : 'static';
      const cameraRotation = caps.cameraMovement
        ? (animData.cameraRotation || 'none')
        : 'none';
      const cameraRotationDegrees = animData.cameraRotationDegrees ?? 10;
      const transition = caps.transitions
        ? (animData.transition || scene.transition || { type: 'fade', durationMs: 200 })
        : { type: 'none', durationMs: 0 };

      const finalOverlays = caps.environmentalAnimation
        ? adaptedOverlays
        : adaptedOverlays.filter((o: any) => !ENVIRONMENTAL_OVERLAY_TYPES.includes(o.type));
      const hiddenOverlayTypes = adaptedOverlays
        .filter((o: any) => !finalOverlays.includes(o))
        .map((o: any) => String(o.type));
      if (hiddenOverlayTypes.length > 0) {
        // The editor canvas still draws them, so say why the video does not.
        validationWarnings.push({
          code: 'ENVIRONMENT_OVERLAYS_HIDDEN',
          severity: 'warning',
          sceneId: scene.sceneId || scene.id || `scene-${sceneNum}`,
          message: `Scene ${sceneNum}: ${[...new Set(hiddenOverlayTypes)].join(', ')} will not appear in the video because Environment Animation is off for this story. Turn it on in Story Details (or choose the Full animation preset).`,
        });
      }

      adaptedScenes.push({
        id: scene.sceneId || scene.id || `scene-${sceneNum}`,
        sceneNumber: sceneNum,
        durationMs,
        title: scene.title || `Scene ${sceneNum}`,
        caption: caps.animatedSubtitles ? (scene.caption || narrationSpokenText || '') : '',
        shotType: scene.shotType || animData.shotType || 'wide_establishing',
        shots: adaptedShots,
        background: backgroundConfig,
        ...(panelsConfig ? { panels: panelsConfig } : {}),
        cameraMovement,
        // Editor "Camera Zoom": start/end size and the point zoomed into.
        cameraZoom: caps.cameraMovement ? sanitizeCameraZoom(animData.cameraZoom) : undefined,
        cameraRotation,
        cameraRotationDegrees,
        narration: caps.narration ? narrationConfig : undefined,
        dialogues: caps.dialogue ? adaptedDialogues : [],
        audioSchedule: audioSchedule.filter((entry) =>
          entry.speakerType === 'narrator' ? caps.narration : caps.dialogue
        ),
        characterInstances: (adaptedInstances || []).map((inst: any) => ({
          ...inst,
          expression: caps.facialExpressions ? inst.expression : 'neutral',
          isSpeaker: caps.lipSync ? inst.isSpeaker : false,
        })),
        animationClips: caps.characterBodyAnimation ? adaptedClips : [],
        expressionCues: caps.facialExpressions ? adaptedExpCues : [],
        overlays: finalOverlays,
        formatVariants: animData.formatVariants || scene.formatVariants,
        ...(animData.captionMotion ? { captionMotion: animData.captionMotion } : {}),
        transition,
      });
    }

    // Resolve background music URL if present (unless muted, excluded for ducking, or disabled in config)
    const resolvedBgm =
      options.excludeMusicFromRemotion || !caps.backgroundMusic || normalizedMusicVolume <= 0
        ? undefined
        : this.resolveMusicUrl(backgroundMusic);

    return {
      version: '2.0.0',
      storyId: story.storyId || story.id || 'story',
      storyTitle: story.title || 'Untitled Story',
      fps,
      resolution,
      format: normalizedFormat,
      backgroundMusic: resolvedBgm,
      musicVolume: normalizedMusicVolume,
      clipVolume: normalizedClipVolume,
      silentAudioSrc: options.excludeSilentAudio ? undefined : 'silent.wav',
      templateId,
      ...resolveSongAndTitle(productionConfig.renderSettings, templateId, story.title),
      subtitleTheme,
      ...(backgroundMode ? { backgroundMode } : {}),
      ...(resolvedCaptionPosition ? { captionPosition: resolvedCaptionPosition } : {}),
      branding: resolvedBranding,
      validationWarnings: validationWarnings.length > 0 ? validationWarnings : undefined,
      scenes: adaptedScenes,
    };
  }
}

/**
 * Song start/fade and the whole-video title for the manifest.
 * Devotional reels default to a 1.5 s song fade-out and the story title on top,
 * unless the user set their own value (titleOverlay: null turns the title off).
 */
export function resolveSongAndTitle(
  renderSettings: { musicStartMs?: number; musicFadeOutMs?: number; titleOverlay?: { text: string; fontSize?: number; color?: string } | null } | undefined,
  templateId: string | undefined,
  storyTitle: string | undefined,
): Pick<RemotionManifest, 'musicStartMs' | 'musicFadeOutMs' | 'titleOverlay'> {
  const devotional = isDevotionalTemplateId(templateId);
  const out: Pick<RemotionManifest, 'musicStartMs' | 'musicFadeOutMs' | 'titleOverlay'> = {};
  const start = finite(renderSettings?.musicStartMs);
  if (start !== undefined && start > 0) out.musicStartMs = start;
  const fade = finite(renderSettings?.musicFadeOutMs) ?? (devotional ? SHOT_RULES.songFadeOutMs : undefined);
  if (fade !== undefined && fade > 0) out.musicFadeOutMs = fade;
  const title = renderSettings?.titleOverlay;
  if (title && title.text?.trim()) {
    out.titleOverlay = { ...title, text: title.text.trim() };
  } else if (title === undefined && devotional && storyTitle?.trim()) {
    out.titleOverlay = { text: storyTitle.trim() };
  }
  return out;
}

function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function sanitizeCameraZoom(raw: any): { from: number; to: number; focusX: number; focusY: number } | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const zoom = (value: any) => Math.min(2.5, Math.max(1, Number(value) || 1));
  const point = (value: any) => Math.min(1, Math.max(0, Number.isFinite(Number(value)) ? Number(value) : 0.5));
  const from = zoom(raw.from);
  const to = zoom(raw.to);
  if (from === 1 && to === 1) return undefined;
  return { from, to, focusX: point(raw.focusX), focusY: point(raw.focusY) };
}
