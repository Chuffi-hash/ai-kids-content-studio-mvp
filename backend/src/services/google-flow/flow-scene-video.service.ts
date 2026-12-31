/**
 * Google Flow image-to-video for one scene: the scene still is uploaded as the
 * start frame, Flow runs in Videos mode with a motion prompt, and the clip is
 * saved as scene.videoUrl (export already prefers videoUrl over the still).
 * If Flow fails nothing changes: the scene keeps its still + camera move.
 */
import fs from 'fs';
import path from 'path';
import {
  buildMotionPrompt,
  flowCharacterNamesForShot,
  readReferenceCharacters,
  isDevotionalShot,
} from '../story-generation/genres/cinematic-devotional.js';

export interface FlowSceneVideoRequestInput {
  scene: {
    sceneId: string;
    storyId?: string | null;
    imageUrl?: string | null;
    visualPrompt?: string | null;
    cameraMovement?: string | null;
    cameraDirection?: string | null;
    animationData?: any;
  };
  story?: { storyId?: string; flowProjectId?: string | null; visualBible?: any } | null;
  storyCharacters?: Array<{ id: string; name: string; flowMapping?: { flowCharacterName?: string | null } | null }>;
  templateId?: string;
  /** User-typed motion ("what moves"); otherwise derived from the image prompt. */
  whatMoves?: string;
  aspectRatio?: string;
  storageRoot?: string;
}

export interface FlowSceneVideoRequest {
  targetType: 'background';
  mediaType: 'video';
  storyId?: string;
  sceneId: string;
  prompt: string;
  startFramePath: string;
  aspectRatio: string;
  projectUrl?: string;
  flowCharacterNames?: string[];
}

/** Local file path for a stored image URL (/storage/..., http://host/storage/..., or an absolute path). */
export function resolveStoredFilePath(urlOrPath: string, storageRoot = process.env.STORAGE_DIR || './storage'): string | null {
  const raw = String(urlOrPath || '').trim();
  if (!raw || raw.startsWith('data:')) return null;
  let rel: string | null = null;
  const httpMatch = raw.match(/^https?:\/\/[^/]+\/storage\/(.+)$/i);
  if (httpMatch) rel = httpMatch[1];
  else if (raw.startsWith('/storage/')) rel = raw.slice('/storage/'.length);
  else if (raw.startsWith('storage/')) rel = raw.slice('storage/'.length);
  if (rel !== null) {
    rel = decodeURIComponent(rel.split('?')[0]);
    if (rel.split(/[\\/]/).some((part) => part === '..')) return null;
    return path.resolve(process.cwd(), storageRoot, rel);
  }
  return path.isAbsolute(raw) ? raw : null;
}

function sceneCamera(scene: FlowSceneVideoRequestInput['scene']): string | undefined {
  const anim = scene.animationData || {};
  return (
    scene.cameraMovement ||
    anim.cameraMovement ||
    anim.camera ||
    scene.cameraDirection ||
    undefined
  ) as string | undefined;
}

/** Builds the worker job for a scene image-to-video request. Throws when the scene has no still. */
export function buildFlowSceneVideoRequest(input: FlowSceneVideoRequestInput): FlowSceneVideoRequest {
  const { scene, story } = input;
  if (!scene.imageUrl) {
    throw Object.assign(new Error('Generate the scene image first: it is the start frame of the video.'), { code: 'MISSING_SOURCE_IMAGE' });
  }
  const startFramePath = resolveStoredFilePath(scene.imageUrl, input.storageRoot);
  if (!startFramePath) {
    throw Object.assign(new Error('The scene image is not a local stored file, so it cannot be uploaded as a start frame.'), { code: 'START_FRAME_NOT_LOCAL' });
  }

  const charactersInShot: string[] = Array.isArray(scene.animationData?.charactersInShot)
    ? scene.animationData.charactersInShot
    : [];
  const refs = readReferenceCharacters(story?.visualBible);
  const flowCharacterNames = isDevotionalShot(input.templateId, scene.animationData)
    ? flowCharacterNamesForShot(charactersInShot, refs, input.storyCharacters || [])
    : [];

  const prompt = buildMotionPrompt({
    whatMoves: input.whatMoves,
    imagePrompt: scene.visualPrompt || '',
    camera: sceneCamera(scene),
    characterCount: charactersInShot.length,
    templateId: input.templateId,
  });

  return {
    targetType: 'background',
    mediaType: 'video',
    ...(story?.storyId || scene.storyId ? { storyId: (story?.storyId || scene.storyId) as string } : {}),
    sceneId: scene.sceneId,
    prompt,
    startFramePath,
    aspectRatio: input.aspectRatio || '9:16',
    ...(story?.flowProjectId ? { projectUrl: `https://flow.google.com/project/${story.flowProjectId}` } : {}),
    ...(flowCharacterNames.length ? { flowCharacterNames } : {}),
  };
}

const VIDEO_MIME_EXT: Record<string, string> = { 'video/mp4': 'mp4', 'video/webm': 'webm' };

/** Decodes the worker's data URI and writes the clip under storage/videos. Returns the public URL. */
export async function saveFlowSceneVideoFile(opts: {
  sceneId: string;
  mediaData: string;
  storageRoot?: string;
  now?: number;
}): Promise<{ url: string; filePath: string; bytes: number }> {
  const match = String(opts.mediaData || '').match(/^data:(video\/(?:mp4|webm));base64,(.+)$/s);
  if (!match) throw Object.assign(new Error('mediaData must be a base64 MP4 or WebM data URI.'), { status: 400 });
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length < 1000) throw Object.assign(new Error('Video data is empty or too small.'), { status: 400 });
  const safeScene = String(opts.sceneId).replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `flow-scene-${safeScene}-${opts.now ?? Date.now()}.${VIDEO_MIME_EXT[match[1]]}`;
  const dir = path.resolve(process.cwd(), opts.storageRoot || process.env.STORAGE_DIR || './storage', 'videos');
  await fs.promises.mkdir(dir, { recursive: true });
  const filePath = path.join(dir, filename);
  await fs.promises.writeFile(filePath, buffer);
  return { url: `/storage/videos/${filename}`, filePath, bytes: buffer.length };
}
