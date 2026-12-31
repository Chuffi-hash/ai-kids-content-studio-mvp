/**
 * Importing externally generated video clips (e.g. clips made outside the
 * app, with sound) into a story's scenes, in order, so the existing
 * preview/export pipeline can join them into one finished video.
 *
 * Pure helpers live here so they can be unit-tested without a database.
 */

export const MAX_CLIP_BYTES = 200 * 1024 * 1024; // 200 MB per clip
export const MAX_CLIPS_PER_IMPORT = 50;
export const MIN_SCENE_DURATION_MS = 1500;
export const MAX_SCENE_DURATION_MS = 120_000;
export const DEFAULT_SCENE_DURATION_MS = 5000;

export type ClipFormat = 'mp4' | 'mov' | 'webm';

export interface DetectedClipFormat {
  format: ClipFormat;
  ext: ClipFormat;
  mimeType: string;
}

/**
 * Detect a video container from magic bytes (never trust the extension).
 * MP4/MOV share the ISO-BMFF `ftyp` box; the major brand distinguishes
 * QuickTime (`qt  `) from MP4 brands. WebM is EBML.
 */
export function detectClipFormat(buffer: Buffer): DetectedClipFormat | null {
  if (!buffer || buffer.length < 12) return null;
  // WebM / Matroska EBML header
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return { format: 'webm', ext: 'webm', mimeType: 'video/webm' };
  }
  // ISO-BMFF: bytes 4-7 are "ftyp", bytes 8-11 are the major brand.
  if (buffer[4] === 0x66 && buffer[5] === 0x74 && buffer[6] === 0x79 && buffer[7] === 0x70) {
    const brand = buffer.subarray(8, 12).toString('ascii');
    if (brand.startsWith('qt')) {
      return { format: 'mov', ext: 'mov', mimeType: 'video/quicktime' };
    }
    return { format: 'mp4', ext: 'mp4', mimeType: 'video/mp4' };
  }
  return null;
}

/** Only clips this server stored via the import upload may be assigned. */
export function isImportedClipUrl(url: unknown): url is string {
  return (
    typeof url === 'string' &&
    /^\/storage\/videos\/imported-clip-[a-zA-Z0-9_-]+\.(mp4|mov|webm)$/.test(url)
  );
}

export function clampClipDurationMs(durationMs: unknown): number | null {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs <= 0) {
    return null;
  }
  return Math.min(MAX_SCENE_DURATION_MS, Math.max(MIN_SCENE_DURATION_MS, Math.round(durationMs)));
}

/** "01-kishkindha_army.mp4" -> "Kishkindha army" (fallback: "Imported clip"). */
export function titleFromClipFilename(filename: unknown): string {
  if (typeof filename !== 'string') return 'Imported clip';
  const base = filename.split(/[\\/]/).pop() || '';
  const cleaned = base
    .replace(/\.[a-zA-Z0-9]+$/, '')
    .replace(/^\d+[\s._-]*/, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  if (!cleaned) return 'Imported clip';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export interface ImportableClip {
  url: string;
  filename?: string;
  durationMs?: number | null;
}

export interface ClipAssignmentScene {
  sceneId: string;
  number?: number | null;
  order?: number | null;
  startMs?: number | null;
  endMs?: number | null;
  estimatedDurationMs?: number | null;
}

export interface PlannedClipAssignment {
  clipIndex: number;
  clip: ImportableClip;
  /** Existing scene to attach to, or null when a new scene must be created. */
  sceneId: string | null;
  /** Scene duration after import (clip duration when known). */
  durationMs: number;
  title: string;
}

export interface ClipAssignmentPlan {
  assignments: PlannedClipAssignment[];
  createdCount: number;
  /**
   * Contiguous timeline for every scene after import, in scene order.
   * Existing scenes beyond the imported clips keep their duration but may
   * shift if an earlier scene changed length. New scenes are keyed by
   * `new:<clipIndex>` until the caller creates them.
   */
  timeline: Array<{ key: string; startMs: number; endMs: number; durationMs: number }>;
}

function existingDurationMs(scene: ClipAssignmentScene): number {
  const span = (scene.endMs ?? 0) - (scene.startMs ?? 0);
  if (span > 0) return span;
  if (scene.estimatedDurationMs && scene.estimatedDurationMs > 0) return scene.estimatedDurationMs;
  return DEFAULT_SCENE_DURATION_MS;
}

/**
 * Assign clips to scenes in order: clip 1 -> scene 1, clip 2 -> scene 2, …
 * Extra clips create new scenes at the end. A scene that receives a clip
 * takes the clip's duration (when known) so export does not truncate it.
 */
export function planClipAssignment(
  scenes: ClipAssignmentScene[],
  clips: ImportableClip[],
): ClipAssignmentPlan {
  const assignments: PlannedClipAssignment[] = clips.map((clip, i) => {
    const scene = scenes[i];
    const clipDuration = clampClipDurationMs(clip.durationMs);
    return {
      clipIndex: i,
      clip,
      sceneId: scene ? scene.sceneId : null,
      durationMs: clipDuration ?? (scene ? existingDurationMs(scene) : DEFAULT_SCENE_DURATION_MS),
      title: titleFromClipFilename(clip.filename),
    };
  });

  const timeline: ClipAssignmentPlan['timeline'] = [];
  let cursor = 0;
  const totalScenes = Math.max(scenes.length, clips.length);
  for (let i = 0; i < totalScenes; i++) {
    const assignment = assignments[i];
    const scene = scenes[i];
    const durationMs = assignment
      ? assignment.durationMs
      : existingDurationMs(scene);
    timeline.push({
      key: scene ? scene.sceneId : `new:${i}`,
      startMs: cursor,
      endMs: cursor + durationMs,
      durationMs,
    });
    cursor += durationMs;
  }

  return {
    assignments,
    createdCount: Math.max(0, clips.length - scenes.length),
    timeline,
  };
}

/** Validate an assign request body; returns an error message or null. */
export function validateClipAssignInput(clips: unknown): string | null {
  if (!Array.isArray(clips) || clips.length === 0) {
    return 'clips must be a non-empty array';
  }
  if (clips.length > MAX_CLIPS_PER_IMPORT) {
    return `Import at most ${MAX_CLIPS_PER_IMPORT} clips at a time`;
  }
  for (const clip of clips) {
    if (!clip || typeof clip !== 'object' || !isImportedClipUrl((clip as any).url)) {
      return 'Each clip must be an uploaded clip URL from the import upload endpoint';
    }
  }
  return null;
}
