import { getApiUrl } from '../utils/urlHelper';
import {
  EditorStory,
  EditorScene,
  ExportJobStatus,
  SceneVersionItem,
  DraftStoryboardResult,
  DraftStoryboardScene,
  AIDirectorJobStatus,
  AIDirectorRequestPayload,
  WordAlignmentStatusResponse,
} from '../types/editor';
import { SceneDialogue, FlowPairUse } from '../types/animation';
import { VideoTemplateId } from '../components/editor/productionOptions';

const API_URL = getApiUrl();

export async function fetchEditorStory(storyId: string, includeDeleted = false): Promise<EditorStory> {
  const url = includeDeleted
    ? `${API_URL}/api/content/story/${storyId}?includeDeleted=true`
    : `${API_URL}/api/content/story/${storyId}`;

  const res = await fetch(url);
  if (!res.ok) {
    if (res.status === 404) throw new Error('Story not found');
    throw new Error('Failed to load story');
  }
  return res.json();
}

export async function saveStoryMetadata(
  storyId: string,
  metadata: {
    title?: string;
    logline?: string;
    lesson?: string;
    targetDuration?: number | null;
    topic?: string | null;
    ageGroup?: string | null;
    audience?: string | null;
    genre?: string | null;
    visualStyle?: string | null;
  },
  options: { keepalive?: boolean } = {}
): Promise<any> {
  const res = await fetch(`${API_URL}/api/content/story/${storyId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(metadata),
    keepalive: options.keepalive === true,
  });
  if (!res.ok) throw new Error('Failed to update story metadata');
  return res.json();
}

export async function regenerateStoryContent(
  storyId: string,
  payload: {
    topic: string;
    ageGroup?: string;
    desiredDurationSeconds?: number;
    language?: string;
    title?: string;
    genre?: string;
    lesson?: string;
    characterIds?: string[];
  }
): Promise<any> {
  const res = await fetch(`${API_URL}/api/content/story/${storyId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(err?.message || 'Failed to regenerate story');
  }
  return res.json();
}

export async function regenerateSceneContent(
  sceneId: string,
  prompt?: string
): Promise<any> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/regenerate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(err?.message || 'Failed to regenerate scene');
  }
  return res.json();
}

export async function fetchStoryCharacters(storyId: string): Promise<any[]> {
  const res = await fetch(`${API_URL}/api/content/story/${storyId}/characters`);
  if (!res.ok) throw new Error('Failed to fetch story characters');
  return res.json();
}

export async function linkCharacterToStory(storyId: string, characterId: string): Promise<any> {
  const res = await fetch(`${API_URL}/api/content/story/${storyId}/characters`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ characterId }),
  });
  if (!res.ok) throw new Error('Failed to link character to story');
  return res.json();
}

export async function setStoryCharacters(storyId: string, characterIds: string[]): Promise<any> {
  const res = await fetch(`${API_URL}/api/content/story/${storyId}/characters`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ characterIds }),
  });
  if (!res.ok) throw new Error('Failed to update story characters');
  return res.json();
}

export async function unlinkCharacterFromStory(storyId: string, characterId: string): Promise<any> {
  const res = await fetch(`${API_URL}/api/content/story/${storyId}/characters/${characterId}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error('Failed to unlink character from story');
  return res.json();
}

const KEEPALIVE_BODY_LIMIT = 60_000;

export interface BatchSaveTimelineOptions {
  /** Payload is the complete scene list: restore/remove scenes so the server matches it (undo/redo). */
  reconcileSceneSet?: boolean;
  /** Let the request outlive the page (used when leaving the editor). */
  keepalive?: boolean;
}

export async function batchSaveTimeline(
  storyId: string,
  scenes: EditorScene[],
  options: BatchSaveTimelineOptions = {}
): Promise<any> {
  const payload = scenes.map((s) => ({
    sceneId: s.sceneId,
    order: s.order,
    startMs: s.startMs,
    endMs: s.endMs,
    estimatedDurationMs: s.estimatedDurationMs,
    actualAudioDurationMs: s.actualAudioDurationMs,
    title: s.title,
    narration: s.narration,
    visualPrompt: s.visualPrompt,
    cameraDirection: s.cameraDirection,
    characterIds: s.characterIds,
    imageUrl: s.imageUrl,
    videoUrl: s.videoUrl,
    audioUrl: s.audioUrl,
    generationStatus: s.generationStatus,
    animationData: s.animationData,
  }));

  const body = JSON.stringify({ scenes: payload, ...(options.reconcileSceneSet ? { reconcileSceneSet: true } : {}) });
  const res = await fetch(`${API_URL}/api/content/story/${storyId}/scenes/timeline`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body,
    // Browsers cap keepalive bodies at 64 KiB; larger saves fall back to a normal request.
    keepalive: options.keepalive === true && body.length < KEEPALIVE_BODY_LIMIT,
  });
  if (!res.ok) throw new Error('Failed to save timeline');
  return res.json();
}

export async function createScene(
  storyId: string,
  data?: {
    title?: string;
    narration?: string;
    visualPrompt?: string;
    cameraDirection?: string;
    durationMs?: number;
  }
): Promise<EditorScene> {
  const res = await fetch(`${API_URL}/api/content/story/${storyId}/scenes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data || {}),
  });
  if (!res.ok) throw new Error('Failed to create scene');
  return res.json();
}

export async function updateScene(
  sceneId: string,
  data: Partial<EditorScene>
): Promise<EditorScene> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error('Failed to update scene');
  return res.json();
}

export async function duplicateScene(sceneId: string): Promise<EditorScene> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/duplicate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  if (!res.ok) throw new Error('Failed to duplicate scene');
  return res.json();
}

export async function splitScene(sceneId: string, splitMs: number): Promise<any> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/split`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ splitMs }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to split scene');
  }
  return res.json();
}

export async function mergeScenes(sceneId: string, targetSceneId?: string): Promise<any> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/merge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetSceneId }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to merge scenes');
  }
  return res.json();
}

export async function deleteScene(sceneId: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error('Failed to delete scene');
}

export async function deleteScenes(
  storyId: string,
  sceneIds: string[],
): Promise<{ success: boolean; deletedCount: number; sceneIds: string[] }> {
  const uniqueSceneIds = Array.from(new Set(sceneIds.map((id) => id.trim()).filter(Boolean)));
  if (!storyId || uniqueSceneIds.length === 0) {
    throw new Error('A story and at least one scene must be selected');
  }

  const res = await fetch(`${API_URL}/api/content/story/${encodeURIComponent(storyId)}/scenes/bulk-delete`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sceneIds: uniqueSceneIds }),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.message || 'Failed to delete selected scenes');
  return payload;
}

export interface GenerateSceneImageOptions {
  cameraDirection?: string;
  cameraMovement?: string;
  aspectRatio?: string;
  visualStyle?: string;
  projectLook?: any;
  fit?: 'cover' | 'contain';
  previewOnly?: boolean;
}

export async function generateSceneImage(
  sceneId: string,
  storyId: string,
  characters: any[],
  promptOverride?: string,
  options?: GenerateSceneImageOptions
): Promise<{ url: string; imageId: string; prompt?: string; image?: any; scene?: any }> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/image`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      storyId,
      characters,
      prompt: promptOverride,
      cameraDirection: options?.cameraDirection,
      cameraMovement: options?.cameraMovement,
      aspectRatio: options?.aspectRatio,
      visualStyle: options?.visualStyle,
      projectLook: options?.projectLook,
      fit: options?.fit,
      previewOnly: options?.previewOnly,
    }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to generate image');
  }
  const data = await res.json();
  return {
    url: data.imageUrl || data.image?.url || data.image?.filePath,
    imageId: data.image?.id,
    prompt: data.prompt || data.image?.prompt,
    image: data.image,
    scene: data.scene,
  };
}

export interface SupportedVoice {
  id: string;
  name: string;
  gender: 'female' | 'male' | 'neutral';
  lang: string;
  accent?: string;
  grade?: string;
  description?: string;
}

export interface TTSVoicesResponse {
  activeProvider: string;
  isKokoroAvailable: boolean;
  isFishAudioAvailable?: boolean;
  voices: SupportedVoice[];
  fishAudioVoices?: SupportedVoice[];
  effects: Array<{ id: string; name: string; description: string }>;
  providers?: Array<{ id: string; name: string; available: boolean; model?: string; isFree?: boolean }>;
}

export async function getTTSVoices(provider?: string): Promise<TTSVoicesResponse> {
  const url = provider
    ? `${API_URL}/api/content/tts/voices?provider=${encodeURIComponent(provider)}`
    : `${API_URL}/api/content/tts/voices`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Failed to load voices catalogue');
  return res.json();
}

export async function fetchWordAlignmentStatus(): Promise<WordAlignmentStatusResponse> {
  const res = await fetch(`${API_URL}/api/content/audio/alignment/status`);
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to inspect word-alignment status');
  }
  return res.json();
}

export async function previewVoice(options: {
  voice: string;
  provider?: string;
  speed?: number;
  effect?: 'normal' | 'robot' | 'cartoon' | 'whisper' | 'shout';
  sampleText?: string;
  lang?: string;
  emotion?: string;
  emotionIntensity?: number;
}): Promise<{ audioUrl: string; durationMs: number; voice: string; effect: string; emotion?: string; emotionIntensity?: number }> {
  const res = await fetch(`${API_URL}/api/content/tts/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to preview voice');
  }
  return res.json();
}

export async function suggestEmotion(text: string): Promise<{
  emotion: string;
  facialExpression: string;
  confidence: number;
  rationale: string;
}> {
  const res = await fetch(`${API_URL}/api/content/suggest-emotion`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) throw new Error('Failed to suggest emotion');
  const data = await res.json();
  return data.suggestion;
}

export async function generateSceneVoice(
  sceneId: string,
  narration?: string,
  options?: {
    provider?: string;
    voice?: string;
    speed?: number;
    effect?: 'normal' | 'robot' | 'cartoon' | 'whisper' | 'shout';
    lang?: string;
    emotion?: string;
    emotionIntensity?: number;
  }
): Promise<{
  audioUrl: string;
  durationMs: number;
  provider?: string;
  voice?: string;
  effect?: string;
  emotion?: string;
  emotionIntensity?: number;
  isFallback?: boolean;
  fallbackReason?: string;
}> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/voice`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      narration,
      ...options,
    }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to generate voice narration');
  }
  return res.json();
}

export async function generateSceneAllSpeech(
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
  dialogues: any[];
  speechSchedule: any;
  partialFailures: Array<{ type: 'narration' | 'dialogue'; id: string; error: string }>;
}> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/speech/generate-all`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options || {}),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to generate all scene speech');
  }
  return res.json();
}

export async function generateSceneVideo(
  sceneId: string,
  imageUrl?: string,
  duration?: number,
  workflow: 'ffmpeg' | 'ai' = 'ffmpeg',
  prompt?: string
): Promise<{ url: string; duration: number; motionType?: string; provider?: string }> {
  const res = await fetch(`${API_URL}/api/production/scenes/${sceneId}/video`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageUrl, duration, workflow, prompt }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to generate scene video');
  }
  const data = await res.json();
  return {
    url: data.video?.url,
    duration: data.video?.duration,
    motionType: data.video?.motionType,
    provider: data.video?.provider,
  };
}



export async function fetchRemotionPreviewManifest(
  storyId: string,
  options: {
    format?: string;
    resolution?: string;
    fps?: number;
    templateId?: string;
    subtitleTheme?: string;
    backgroundMusic?: string;
    musicVolume?: number;
  } = {}
): Promise<any> {
  const query = new URLSearchParams();
  Object.entries(options).forEach(([key, value]) => {
    if (value !== undefined && value !== null) query.set(key, String(value));
  });
  const response = await fetch(`${API_URL}/api/production/story/${storyId}/remotion-preview?${query.toString()}`);
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.message || 'Failed to load Remotion preview');
  }
  const data = await response.json();
  return data.manifest;
}


export async function startAIDirector(
  input: AIDirectorRequestPayload,
): Promise<{ success?: boolean; directorJobId: string; status?: string; statusUrl: string }> {
  const response = await fetch(`${API_URL}/api/content/story/director`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.message || 'Failed to start AI Director');
  }
  return response.json();
}

export async function pollAIDirector(directorJobId: string): Promise<AIDirectorJobStatus> {
  const response = await fetch(`${API_URL}/api/content/story/director/${encodeURIComponent(directorJobId)}`);
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.message || 'Failed to check AI Director status');
  }
  return response.json();
}

export async function cancelAIDirector(
  directorJobId: string,
): Promise<{ success: boolean; directorJobId: string; status: string }> {
  const response = await fetch(`${API_URL}/api/content/story/director/${encodeURIComponent(directorJobId)}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.message || 'Failed to cancel AI Director job');
  }
  return response.json();
}

export async function startExportVariations(
  storyId: string,
  formats: Array<'16:9' | '9:16' | '1:1' | '4:5'>,
  options: {
    resolution?: '720p' | '1080p';
    fps?: number;
    renderer?: 'ffmpeg' | 'remotion';
    templateId?: string;
    subtitleTheme?: string;
    backgroundMusic?: string | null;
    musicVolume?: number;
    idempotencyKey?: string;
  } = {}
): Promise<{ jobs: ExportJobStatus[] }> {
  const response = await fetch(`${API_URL}/api/production/story/${storyId}/export-variations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...options, formats }),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.message || 'Failed to start video variations');
  }
  return response.json();
}

export async function startExport(
  storyId: string,
  options?: {
    resolution?: '1080p' | '720p';
    fps?: number;
    backgroundMusic?: string | null;
    musicVolume?: number;
    format?: '16:9' | '9:16' | '1:1' | '4:5' | 'custom';
    selectedSceneIds?: string[];
    targetDurationSec?: number;
    renderer?: 'ffmpeg' | 'remotion';
    templateId?: VideoTemplateId;
    subtitleTheme?: 'classic' | 'karaoke' | 'speech-bubble' | 'minimal' | 'bold' | 'cinematic-serif';
  }
): Promise<{ job: ExportJobStatus }> {
  const res = await fetch(`${API_URL}/api/production/story/${storyId}/export`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options || {}),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to start export');
  }
  return res.json();
}

export async function importStory(data: {
  rawText: string;
  title?: string;
  language?: string;
  genre?: string;
  visualStyle?: string;
  topic?: string;
  ageGroup?: string;
  format?: string;
}): Promise<any> {
  const res = await fetch(`${API_URL}/api/content/story/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to import story');
  }
  return res.json();
}

export async function pollExportStatus(jobId: string): Promise<ExportJobStatus> {
  const res = await fetch(`${API_URL}/api/production/export/${jobId}`);
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw new Error(error.message || 'Failed to get export job status');
  }
  return res.json();
}

export async function cancelExportJob(jobId: string): Promise<ExportJobStatus> {
  const response = await fetch(`${API_URL}/api/production/export/${jobId}/cancel`, {
    method: 'POST',
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || 'Failed to cancel export job');
  }
  return data.job || data;
}

export async function listStoryExportJobs(storyId: string): Promise<ExportJobStatus[]> {
  const res = await fetch(`${API_URL}/api/production/story/${storyId}/exports`);
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw new Error(error.message || 'Failed to list export jobs');
  }
  const data = await res.json();
  return data.jobs || [];
}

/** Google Flow image-to-video for a scene (scene image = start frame). */
export async function generateFlowSceneVideo(
  sceneId: string,
  whatMoves?: string,
  /** With two Flow images on the scene: which image the video starts from. */
  pairSlot?: 1 | 2,
): Promise<{ success: boolean; workerJobId?: string; prompt: string; flowCharacterNames: string[] }> {
  const res = await fetch(`${API_URL}/api/content/scenes/${encodeURIComponent(sceneId)}/video/flow`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...(whatMoves ? { whatMoves } : {}), ...(pairSlot ? { pairSlot } : {}) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'Failed to start Google Flow video');
  return data;
}

/** Use the scene's first, second or both Google Flow images (both = back-to-back halves). */
export async function setFlowPairUse(
  sceneId: string,
  use: FlowPairUse,
): Promise<{ success: boolean; use: FlowPairUse; imageUrl: string; videoUrl: string | null; scene: any }> {
  const res = await fetch(`${API_URL}/api/content/scenes/${encodeURIComponent(sceneId)}/flow-pair`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ use }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'Could not change the Google Flow images');
  return data;
}

/** Import a video clip file (data URI) as the scene's clip. */
export async function importSceneClip(
  sceneId: string,
  mediaData: string,
): Promise<{ success: boolean; sceneId: string; videoUrl: string }> {
  const res = await fetch(`${API_URL}/api/content/scenes/${encodeURIComponent(sceneId)}/video/flow-import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mediaData }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'Failed to import clip');
  return data;
}

export interface ImportedClipRef {
  url: string;
  filename: string;
  durationMs?: number | null;
}

/** Read a clip file's duration in the browser (null when unreadable). */
export function readClipDurationMs(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    const done = (value: number | null) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    video.preload = 'metadata';
    video.onloadedmetadata = () =>
      done(Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration * 1000) : null);
    video.onerror = () => done(null);
    video.src = url;
  });
}

/** Upload one externally generated clip file (raw body, with progress). */
export function uploadStoryClip(
  storyId: string,
  file: File,
  onProgress?: (fraction: number) => void,
): Promise<ImportedClipRef> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(
      'POST',
      `${API_URL}/api/content/story/${encodeURIComponent(storyId)}/clips/upload?filename=${encodeURIComponent(file.name)}`,
    );
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total);
    };
    xhr.onload = () => {
      let data: any = {};
      try { data = JSON.parse(xhr.responseText || '{}'); } catch { /* keep {} */ }
      if (xhr.status >= 200 && xhr.status < 300 && data.clip?.url) {
        resolve({ url: data.clip.url, filename: file.name });
      } else {
        reject(new Error(data.message || `Clip upload failed (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error('Clip upload failed (network error)'));
    xhr.send(file);
  });
}

/** Assign uploaded clips to scenes in order, creating extra scenes if needed. */
export async function assignStoryClips(
  storyId: string,
  clips: ImportedClipRef[],
): Promise<{ success: boolean; assigned: number; createdScenes: number }> {
  const res = await fetch(`${API_URL}/api/content/story/${encodeURIComponent(storyId)}/clips/assign`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clips }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'Failed to assign clips to scenes');
  return data;
}

/** Remove a scene's clip (the scene and its text stay). */
export async function removeSceneClip(sceneId: string): Promise<void> {
  await updateScene(sceneId, { videoUrl: null } as Partial<EditorScene>);
}

/** Polls scene versions until a new video URL appears (or the timeout passes). */
export async function waitForSceneVideo(
  sceneId: string,
  previousVideoUrl: string | null,
  { timeoutMs = 240000, intervalMs = 8000 }: { timeoutMs?: number; intervalMs?: number } = {},
): Promise<string | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, intervalMs));
    try {
      const versions = await getSceneVersions(sceneId);
      const latest = versions.find((v) => v.videoUrl && v.videoUrl !== previousVideoUrl && v.videoUrl.includes('flow-scene-'));
      if (latest?.videoUrl) return latest.videoUrl;
    } catch {
      // keep polling
    }
  }
  return null;
}

export async function getSceneVersions(sceneId: string): Promise<SceneVersionItem[]> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/versions`);
  if (!res.ok) throw new Error('Failed to get scene versions');
  return res.json();
}

export async function restoreSceneVersion(sceneId: string, versionId: string): Promise<any> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/versions/${versionId}/restore`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error('Failed to restore scene version');
  return res.json();
}

export async function removeSceneVoice(sceneId: string): Promise<any> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/voice`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error('Failed to remove voice narration');
  return res.json();
}

export async function uploadAudioFile(
  file: File,
  category: 'music' | 'narration' | 'sfx' = 'music'
): Promise<{ url: string; filename: string; durationMs: number; name: string }> {
  const base64Data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const base64 = result.split(',')[1] || result;
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

  const res = await fetch(`${API_URL}/api/content/audio/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: file.name,
      fileData: base64Data,
      category,
    }),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to upload audio file');
  }

  const data = await res.json();
  return data.audio;
}

export interface MusicTrackInfo {
  id: string;
  label: string;
  url?: string;
  durationMs?: number;
  isCustom?: boolean;
  isPreset?: boolean;
}

export async function fetchMusicTracks(): Promise<MusicTrackInfo[]> {
  const res = await fetch(`${API_URL}/api/content/music/tracks`);
  if (!res.ok) throw new Error('Failed to fetch music tracks');
  return res.json();
}

export interface SceneBackgroundResult {
  success: boolean;
  sceneId: string;
  background?: {
    imageUrl: string;
    fit: 'cover' | 'contain';
  };
  scene?: EditorScene;
  message?: string;
}

export interface BackgroundImageVersionItem {
  id: string;
  sceneId: string;
  version: number;
  provider: string;
  model?: string | null;
  prompt?: string | null;
  parentVersionId?: string | null;
  localImageId?: string | null;
  storageKey?: string | null;
  imageUrl?: string | null;
  width?: number | null;
  height?: number | null;
  aspectRatio?: string | null;
  providerMetadata?: any;
  status: string;
  createdAt: string;
}

export interface BackgroundImageVersionsResult {
  success: boolean;
  activeVersion: number | null;
  totalVersions: number;
  versions: BackgroundImageVersionItem[];
}

export async function fetchSceneBackgroundVersions(sceneId: string): Promise<BackgroundImageVersionsResult> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/background-versions`);
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to fetch background versions');
  }
  return res.json();
}

export async function restoreSceneBackgroundVersion(
  sceneId: string,
  versionId: string
): Promise<{ success: boolean; scene: any; restoredVersion: BackgroundImageVersionItem; message?: string }> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/background-versions/${versionId}/restore`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to restore background version');
  }
  return res.json();
}

export interface StoryBackgroundImage {
  imageUrl: string;
  sceneId: string;
  sceneTitle: string;
  sceneNumber?: number;
  prompt?: string;
  createdAt?: string;
}

/**
 * Uploads a local PNG/JPEG/WebP file to serve as a scene background.
 */
export async function uploadSceneBackground(
  sceneId: string,
  file: File,
  fit: 'cover' | 'contain' = 'cover',
  source: 'imported' | 'google_flow_manual' | string = 'imported',
  prompt?: string
): Promise<SceneBackgroundResult> {
  const validTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
  if (!validTypes.includes(file.type.toLowerCase())) {
    throw new Error('Only PNG, JPEG, and WebP image formats are supported');
  }
  const MAX_SIZE = 15 * 1024 * 1024; // 15MB limit
  if (file.size > MAX_SIZE) {
    throw new Error(`File size exceeds 15MB limit (${(file.size / (1024 * 1024)).toFixed(1)}MB)`);
  }

  const base64Data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const base64 = result.split(',')[1] || result;
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/background/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: file.name,
      fileData: base64Data,
      fit,
      source,
      prompt,
    }),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to upload background image');
  }

  return res.json();
}

/**
 * Assigns an existing image URL or updates fit mode for a scene background.
 */
export async function setSceneBackground(
  sceneId: string,
  imageUrl: string,
  fit: 'cover' | 'contain' = 'cover',
  meta?: {
    source?: 'ai_generated' | 'imported';
    prompt?: string;
    cameraDirection?: string;
    aspectRatio?: string;
    dimensions?: { width: number; height: number };
  }
): Promise<SceneBackgroundResult> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/background`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageUrl,
      fit,
      ...meta,
    }),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to set scene background');
  }

  return res.json();
}

/**
 * Updates fit mode ('cover' or 'contain') for the active scene background.
 */
export async function updateBackgroundFit(
  sceneId: string,
  fit: 'cover' | 'contain'
): Promise<SceneBackgroundResult> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/background`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fit }),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to update background fit mode');
  }

  return res.json();
}

/**
 * Removes the scene background and restores the default stylized stage.
 */
export async function removeSceneBackground(sceneId: string): Promise<SceneBackgroundResult> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/background`, {
    method: 'DELETE',
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to remove scene background');
  }

  return res.json();
}

/**
 * Fetches all candidate background images created across scenes in a story.
 */
export async function fetchStoryBackgrounds(storyId: string): Promise<StoryBackgroundImage[]> {
  const res = await fetch(`${API_URL}/api/content/story/${storyId}/backgrounds`);
  if (!res.ok) throw new Error('Failed to fetch story backgrounds');
  const data = await res.json();
  return data.backgrounds || [];
}

/**
 * Generates character dialogue audio using Kokoro-82M TTS and derives lip-sync visemes.
 */
export async function generateSceneDialogueAudio(
  sceneId: string,
  payload: {
    dialogueId?: string;
    characterId?: string;
    characterInstanceId?: string;
    characterName: string;
    text: string;
    voice?: string;
    speakingDirection?: string;
    emotion?: string;
    emotionIntensity?: number;
    facialExpression?: string;
    speed?: number;
    startMs?: number;
    effect?: string;
    lang?: string;
    volume?: number;
    provider?: string;
    model?: string;
    allowSimultaneous?: boolean;
    /** True only when this line's voice was chosen for this line alone. */
    voiceOverride?: boolean;
  }
): Promise<{
  success: boolean;
  sceneId: string;
  dialogue: SceneDialogue;
  dialogueLines?: SceneDialogue[];
  scene?: EditorScene;
  scenes?: Array<Pick<EditorScene, 'sceneId' | 'startMs' | 'endMs'> & { estimatedDurationMs?: number }>;
  speechSchedule?: any;
}> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/dialogue/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to generate dialogue audio');
  }

  return res.json();
}

/**
 * Batch generates character dialogue audio for all dialogue lines in a scene.
 */
export async function generateAllSceneDialogueAudios(
  sceneId: string,
  options?: { provider?: string; effect?: string; forceRegenerate?: boolean }
): Promise<{
  success: boolean;
  sceneId: string;
  dialogueLines: SceneDialogue[];
  failedDialogueIds?: string[];
  failures?: Array<{ id: string; error: string }>;
}> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/dialogue/generate-all`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options || {}),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to generate dialogue audios');
  }

  return res.json();
}

/**
 * Removes a dialogue line from a scene.
 */
export async function deleteSceneDialogue(
  sceneId: string,
  dialogueId: string
): Promise<{ success: boolean; sceneId: string; dialogueId: string }> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/dialogue/${dialogueId}`, {
    method: 'DELETE',
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to delete dialogue line');
  }

  return res.json();
}

/**
 * Parses an unstructured raw script into structured draft storyboard scenes for user review.
 */
export async function parseScriptForDraft(payload: {
  rawText: string;
  language?: string;
  title?: string;
  genre?: string;
  visualStyle?: string;
  templateId?: string;
  backgroundMode?: string;
  platform?: string;
  aspectRatio?: string;
  targetAudience?: string;
  targetDuration?: number;
  targetDurationSeconds?: number;
  desiredDurationSeconds?: number;
  storyId?: string;
  existingCharacters?: Array<{ id: string; name: string; species?: string; aliases?: string[] }>;
  aiAssist?: 'auto' | 'always' | 'off';
  voiceEngine?: string;
}): Promise<DraftStoryboardResult & { aiNormalized?: { provider: string; model: string } }> {
  const res = await fetch(`${API_URL}/api/content/story/parse-script`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to parse story script');
  }

  return res.json();
}

/**
 * Commits confirmed/edited draft scenes into an existing story without generating media automatically.
 */
export async function importDraftScenes(
  storyId: string,
  payload: {
    scenes: DraftStoryboardScene[];
    characters?: Array<{ name: string; gender?: string; description?: string; role?: string; species?: string }>;
    importMode?: 'replace' | 'append';
    updateStoryMetadata?: boolean;
    title?: string;
    targetDurationSeconds?: number;
    language?: string;
    platform?: string;
    aspectRatio?: string;
    targetAudience?: string;
    hook?: string;
    callToAction?: string;
    logline?: string;
    lesson?: string;
    genre?: string;
    visualStyle?: string;
    ageGroup?: string;
    originalScript?: string;
    look?: any;
    bibles?: any;
    globalContinuity?: Record<string, any>;
    endScreen?: { text?: string; cta?: string; durationSeconds?: number };
    voiceEngine?: string;
    templateId?: string;
    backgroundMode?: string;
  }
): Promise<{ success: boolean; scenes: EditorScene[]; story?: EditorStory }> {
  const res = await fetch(`${API_URL}/api/content/story/${storyId}/scenes/import-draft`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to import draft scenes');
  }

  return res.json();
}

export async function getAudioPrefs(storyId: string): Promise<{ language?: string; voiceEngine?: string }> {
  const res = await fetch(`${API_URL}/api/content/story/${storyId}/audio-prefs`);
  if (!res.ok) return {};
  return res.json();
}

export async function updateAudioPrefs(
  storyId: string,
  prefs: {
    language?: string;
    voiceEngine?: string;
    characterVoice?: { characterId: string; voiceId: string; provider: string };
  },
): Promise<void> {
  const res = await fetch(`${API_URL}/api/content/story/${storyId}/audio-prefs`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(prefs),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as any).message || `Failed to save audio settings (${res.status})`);
  }
}

export interface SpeechGenJobStatus {
  jobId: string;
  storyId: string;
  status: 'running' | 'done' | 'failed';
  sceneIndex: number;
  scenesTotal: number;
  scenesProcessed: number;
  errors: Array<{ sceneId: string; error: string }>;
}

export async function startGenerateAllStorySpeech(
  storyId: string,
  opts?: { forceRegenerate?: boolean }
): Promise<{ jobId: string; scenesTotal: number; status: string }> {
  const res = await fetch(`${API_URL}/api/content/stories/${storyId}/speech/generate-all`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ forceRegenerate: opts?.forceRegenerate ?? false }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as any).message || `Failed to start story speech generation (${res.status})`);
  }
  return res.json();
}

export async function getGenerateAllStorySpeechStatus(
  storyId: string,
  jobId: string
): Promise<SpeechGenJobStatus> {
  const res = await fetch(`${API_URL}/api/content/stories/${storyId}/speech/generate-all/${jobId}`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as any).message || `Job not found (${res.status})`);
  }
  return res.json();
}

/** @deprecated Use startGenerateAllStorySpeech + poll getGenerateAllStorySpeechStatus */
export async function generateAllStorySpeech(
  storyId: string,
  opts?: { forceRegenerate?: boolean }
): Promise<{ success: boolean; scenesTotal: number; scenesProcessed: number; errors: Array<{ sceneId: string; error: string }> }> {
  const { jobId } = await startGenerateAllStorySpeech(storyId, opts);
  // Poll until done (max 10 min)
  const deadline = Date.now() + 10 * 60 * 1000;
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 2000));
    const status = await getGenerateAllStorySpeechStatus(storyId, jobId);
    if (status.status === 'done' || status.status === 'failed') {
      return {
        success: status.status === 'done' && status.errors.length === 0,
        scenesTotal: status.scenesTotal,
        scenesProcessed: status.scenesProcessed,
        errors: status.errors,
      };
    }
  }
  throw new Error('Speech generation timed out after 10 minutes');
}

/**
 * Generates structured draft storyboard scenes using AI for user review.
 */
export async function generateDraftStory(payload: {
  topic: string;
  ageGroup?: string;
  desiredDurationSeconds?: number;
  language?: string;
  title?: string;
  genre?: string;
  visualStyle?: string;
  templateId?: string;
  backgroundMode?: string;
  lesson?: string;
  sceneCount?: number;
  tone?: string;
  contentRestrictions?: string;
  characterIds?: string[];
}): Promise<DraftStoryboardResult> {
  const res = await fetch(`${API_URL}/api/content/story/generate-draft`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to generate draft story');
  }

  return res.json();
}

/**
 * Creates a brand new story with draft scenes from the Storyboard Review Screen.
 */
export async function createStoryFromDraft(payload: {
  title: string;
  targetDurationSeconds?: number;
  language?: string;
  logline?: string;
  lesson?: string;
  genre?: string;
  visualStyle?: string;
  audience?: string;
  topic?: string;
  /** kokoro or fish_audio: voices for new characters and the narrator. */
  voiceEngine?: string;
  /** Video template the script was written for (e.g. nostalgia-montage). */
  templateId?: string;
  backgroundMode?: string;
  characters?: Array<{
    id?: string;
    name: string;
    species?: string;
    role?: string;
    voice?: string;
    description?: string;
  }>;
  scenes: DraftStoryboardScene[];
} & Pick<DraftStoryboardResult,
  'platform' | 'aspectRatio' | 'targetAudience' | 'hook' | 'callToAction' | 'originalScript'
  | 'look' | 'bibles' | 'globalContinuity' | 'endScreen'>): Promise<{ success: boolean; storyId: string; story: any; scenes: any[] }> {
  const res = await fetch(`${API_URL}/api/content/story/create-from-draft`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to create story from draft');
  }

  return res.json();
}

// =========================================================================
// V2 Visual Bible & Scene Background Prompt Interfaces & Service Calls
// =========================================================================

export interface PromptHistoryEntry {
  id: string;
  version: number;
  prompt: string;
  cameraPerspective?: string;
  aspectRatio?: string;
  locationId?: string;
  timestamp: string;
  isManualEdit?: boolean;
  source?: 'auto_synthesizer' | 'user_edit' | 'google_flow_manual';
  specification?: any;
}

export interface StoryVisualBible {
  version: number;
  updatedAt: string;
  storyId?: string;
  storyTitle?: string;
  createdAt?: string;
  artDirection: {
    primaryStyle?: string;
    style?: string;
    styleDescription?: string;
    renderingTechnique?: string;
    medium?: string;
    detailLevel?: string;
    levelOfDetail?: 'soft' | 'medium' | 'high' | 'intricate' | string;
    targetAgeGroup?: string;
    visualQuality?: string;
    colorPalette?: string;
    textures?: string;
    lightingStyle?: string;
    depthAndPerspective?: string;
    realismOrStylization?: string;
    overallTone?: string;
  };
  worldIdentity: {
    settingType?: string;
    worldDescription?: string;
    geography?: string;
    recurringLocations?: string[] | Record<string, any>;
    recognizableLandmarks?: string[];
    architecture?: string;
    terrainAndVegetation?: string;
    recurringObjects?: string[];
    environmentalDesignRules?: string[];
  };
  lightingAndColorIdentity?: {
    baseColorPalette?: string[];
    dominantMood?: string;
    naturalLightingStyle?: string;
    saturationProfile?: string;
    contrastProfile?: string;
  };
  lightingAndColor?: {
    dominantColors?: string[];
    secondaryColors?: string[];
    lightingQuality?: string;
    contrast?: 'low' | 'medium' | 'high' | string;
    warmth?: 'warm' | 'neutral' | 'cool' | string;
    shadows?: string;
    atmosphericDepth?: string;
  };
  compositionRules?: {
    defaultAspectRatio?: string;
    horizonLinePreference?: string;
    depthLayeringMandate?: string;
    framingStyle?: string;
    negativeSpaceDirective?: string;
    defaultCameraPerspective?: string;
    environmentDepth?: string;
    layers?: {
      foreground?: string;
      middleground?: string;
      background?: string;
    };
    characterPlacementZones?: string[];
    clearingRules?: string;
  };
  exclusionRules?: string[] | {
    negativePrompt?: string;
    prohibitedElements?: string[];
  };
}

export type CanonicalVisualStyleId =
  | 'cinematic'
  | 'cartoon'
  | 'anime'
  | '3d_animation'
  | 'storybook_illustration'
  | 'stylized_realism'
  | 'fantasy_illustration'
  | 'watercolor'
  | 'pixel_art'
  | 'custom';

export type StyleIntensity = 'subtle' | 'balanced' | 'strong';
export type ColorPalettePreset =
  | 'warm'
  | 'cool'
  | 'vibrant'
  | 'pastel'
  | 'natural'
  | 'muted'
  | 'dark_dramatic'
  | 'custom';

export type SceneMoodPreset =
  | 'happy'
  | 'peaceful'
  | 'magical'
  | 'mysterious'
  | 'suspenseful'
  | 'dramatic'
  | 'emotional'
  | 'adventurous'
  | 'custom';

export type LightingPreset =
  | 'soft_daylight'
  | 'bright_daytime'
  | 'golden_hour'
  | 'sunset'
  | 'night'
  | 'moonlight'
  | 'dramatic_cinematic'
  | 'diffused'
  | 'custom';

export type BackgroundComplexity = 'simple' | 'balanced' | 'detailed';

export type CharacterSafeArea =
  | 'open_center'
  | 'open_left'
  | 'open_right'
  | 'open_foreground'
  | 'open_background'
  | 'custom';

export interface VisualStylePreset {
  id: string;
  name: string;
  description: string;
  rendering: string;
  lighting: string;
  texture: string;
  colorPalette: string;
  environmentDetail: string;
  shapes: string;
  depth: string;
  atmosphere: string;
  visualTreatment: string;
  backgroundAesthetics: string;
  negativePrompt: string;
  composition: string;
  tags: string[];
}

export interface ProjectVisualSettings {
  visualStyle: string;
  styleIntensity: StyleIntensity;
  colorPalette: ColorPalettePreset;
  customColorPalette?: string;
  defaultLighting: LightingPreset;
  customLighting?: string;
  backgroundComplexity: BackgroundComplexity;
  aspectRatio: '16:9' | '9:16' | '1:1' | '4:5';
  customStyleInstructions?: string;
}

export interface SceneVisualOverrides {
  visualStyle?: string;
  styleIntensity?: StyleIntensity;
  colorPalette?: ColorPalettePreset;
  customColorPalette?: string;
  mood?: SceneMoodPreset;
  customMood?: string;
  lighting?: LightingPreset;
  customLighting?: string;
  backgroundComplexity?: BackgroundComplexity;
  characterSafeArea?: CharacterSafeArea;
  customStagingArea?: string;
  customInstructions?: string;
  aspectRatio?: string;
}

export interface ResolvedVisualSettings {
  visualStyle: VisualStylePreset;
  isStyleOverridden: boolean;
  styleIntensity: StyleIntensity;
  isIntensityOverridden: boolean;
  colorPalette: ColorPalettePreset;
  customColorPalette?: string;
  isPaletteOverridden: boolean;
  mood: SceneMoodPreset;
  customMood?: string;
  isMoodAutoDetected: boolean;
  lighting: LightingPreset;
  customLighting?: string;
  isLightingOverridden: boolean;
  backgroundComplexity: BackgroundComplexity;
  isComplexityOverridden: boolean;
  characterSafeArea: CharacterSafeArea;
  customStagingArea?: string;
  isStagingOverridden: boolean;
  aspectRatio: string;
  customInstructions?: string;
}

export interface V2PromptGenerateResult {
  success: boolean;
  prompt: string;
  specification?: any;
  resolvedSettings?: ResolvedVisualSettings;
  validation?: {
    valid?: boolean;
    isValid?: boolean;
    warnings?: string[];
    violations?: string[];
    cleanPrompt?: string;
  };
  locationId?: string;
  visualBibleVersion?: number;
  promptEntry?: PromptHistoryEntry;
  totalVersions?: number;
  history?: PromptHistoryEntry[];
}

export async function getStoryVisualBible(storyId: string): Promise<StoryVisualBible> {
  const res = await fetch(`${API_URL}/api/content/stories/${storyId}/visual-bible`);
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to fetch visual bible');
  }
  const data = await res.json();
  return data.visualBible;
}

export async function updateStoryVisualBible(
  storyId: string,
  updates: Partial<StoryVisualBible>
): Promise<StoryVisualBible> {
  const res = await fetch(`${API_URL}/api/content/stories/${storyId}/visual-bible`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to update visual bible');
  }
  const data = await res.json();
  return data.visualBible;
}

export async function getStoryVisualSettings(storyId: string): Promise<{
  settings: ProjectVisualSettings;
  presets: VisualStylePreset[];
}> {
  const res = await fetch(`${API_URL}/api/content/stories/${storyId}/visual-settings`);
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to fetch visual settings');
  }
  const data = await res.json();
  return {
    settings: data.settings,
    presets: data.presets || [],
  };
}

export async function updateStoryVisualSettings(
  storyId: string,
  settings: Partial<ProjectVisualSettings>
): Promise<ProjectVisualSettings> {
  const res = await fetch(`${API_URL}/api/content/stories/${storyId}/visual-settings`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to update visual settings');
  }
  const data = await res.json();
  return data.settings;
}

export async function generateSceneBackgroundPrompt(
  sceneId: string,
  options?: {
    aspectRatio?: string;
    cameraDirection?: string;
    visualStyle?: string;
    styleIntensity?: StyleIntensity;
    colorPalette?: ColorPalettePreset;
    customColorPalette?: string;
    mood?: SceneMoodPreset;
    customMood?: string;
    lighting?: LightingPreset;
    customLighting?: string;
    backgroundComplexity?: BackgroundComplexity;
    characterSafeArea?: CharacterSafeArea;
    customStagingArea?: string;
    customInstructions?: string;
    backgroundMode?: string;
    allowPeople?: boolean;
    overrides?: any;
  }
): Promise<V2PromptGenerateResult> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/background-prompt/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options || {}),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to generate background prompt');
  }
  return res.json();
}

export async function getScenePromptHistory(sceneId: string): Promise<PromptHistoryEntry[]> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/background-prompt/history`);
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to get prompt history');
  }
  const data = await res.json();
  return data.history || [];
}

export async function saveScenePrompt(
  sceneId: string,
  payload: {
    prompt: string;
    cameraPerspective?: string;
    aspectRatio?: string;
    locationId?: string;
  }
): Promise<{
  success: boolean;
  prompt: string;
  validation: any;
  promptEntry: PromptHistoryEntry;
  totalVersions: number;
  history: PromptHistoryEntry[];
}> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/background-prompt/save`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to save prompt');
  }
  return res.json();
}

export async function restoreScenePrompt(
  sceneId: string,
  versionId: string
): Promise<{
  success: boolean;
  prompt: string;
  restoredEntry: PromptHistoryEntry;
  history: PromptHistoryEntry[];
}> {
  const res = await fetch(`${API_URL}/api/content/scenes/${sceneId}/background-prompt/restore`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ versionId }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to restore prompt');
  }
  return res.json();
}

export async function getStoryProductionConfig(
  storyId: string,
): Promise<{ success: boolean; config: import('../types/productionConfig').VideoProductionConfig; capabilities: any[] }> {
  const res = await fetch(`${API_URL}/api/content/stories/${encodeURIComponent(storyId)}/production-config`);
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to load production configuration');
  }
  return res.json();
}

export async function updateStoryProductionConfig(
  storyId: string,
  patch: Omit<Partial<import('../types/productionConfig').VideoProductionConfig>, 'renderSettings'> & {
    renderSettings?: Partial<import('../types/productionConfig').RenderSettingsConfig>;
  },
): Promise<{ success: boolean; config: import('../types/productionConfig').VideoProductionConfig; visualBible: any }> {
  const res = await fetch(`${API_URL}/api/content/stories/${encodeURIComponent(storyId)}/production-config`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to save production configuration');
  }
  return res.json();
}

export interface HookVariant {
  text: string;
  style: 'punch' | 'question' | 'story';
  label: string;
}

export interface SocialMetadata {
  title: string;
  description: string;
  hashtags: string[];
  thumbnailTextSuggestion: string;
}

export async function generateHookVariants(storyId: string): Promise<HookVariant[]> {
  const res = await fetch(`${API_URL}/api/content/story/${storyId}/hook-variants`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || 'Failed to generate hooks');
  const data = await res.json();
  return data.hookVariants;
}

export async function getHookVariants(storyId: string): Promise<HookVariant[]> {
  const res = await fetch(`${API_URL}/api/content/story/${storyId}/hook-variants`);
  if (!res.ok) return [];
  const data = await res.json();
  return data.hookVariants || [];
}

export async function generateSocialMetadata(storyId: string): Promise<SocialMetadata> {
  const res = await fetch(`${API_URL}/api/content/story/${storyId}/social-metadata`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || 'Failed to generate social metadata');
  const data = await res.json();
  return data.socialMetadata;
}

export async function getSocialMetadata(storyId: string): Promise<SocialMetadata | null> {
  const res = await fetch(`${API_URL}/api/content/story/${storyId}/social-metadata`);
  if (!res.ok) return null;
  const data = await res.json();
  return data.socialMetadata;
}


export type QualitySeverity = 'error' | 'warn' | 'info';
export type QualityFix = 'normalize' | 'trim' | 'regenerate' | 'generate_background' | 'edit_scene';

export interface QualityIssue {
  code: string;
  severity: QualitySeverity;
  message: string;
  fix?: QualityFix;
}

export interface QualityClipReport {
  ref: string;
  kind: 'narration' | 'dialogue';
  label: string;
  audioUrl: string;
  text: string;
  provider?: string;
  metrics: {
    durationSec: number;
    integratedLufs: number | null;
    truePeakDb: number | null;
    leadingSilenceSec: number;
    trailingSilenceSec: number;
    longestInternalGapSec: number;
  } | null;
  issues: QualityIssue[];
}

export interface StoryQualityReport {
  storyId: string;
  generatedAt: string;
  aspectRatio: string;
  totalDurationSec: number;
  summary: { errors: number; warnings: number; infos: number; clipsChecked: number };
  story: QualityIssue[];
  scenes: Array<{ sceneId: string; number: number; title: string; issues: QualityIssue[]; clips: QualityClipReport[] }>;
}

export async function getStoryQualityReport(storyId: string): Promise<StoryQualityReport> {
  const res = await fetch(`${API_URL}/api/content/story/${encodeURIComponent(storyId)}/quality-report`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) throw new Error(data.message || `Quality check failed (HTTP ${res.status})`);
  return data.report as StoryQualityReport;
}

export async function fixStoryAudio(
  storyId: string,
  clipRefs: string[],
  action: 'normalize' | 'trim' | 'regenerate',
): Promise<{ success: boolean; results: Array<{ ref: string; success: boolean; error?: string }> }> {
  const res = await fetch(`${API_URL}/api/content/story/${encodeURIComponent(storyId)}/audio/fix`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clipRefs, action }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok && !Array.isArray(data.results)) throw new Error(data.message || `Audio fix failed (HTTP ${res.status})`);
  return data;
}
