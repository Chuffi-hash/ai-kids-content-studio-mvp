import fs from 'fs';
import path from 'path';
import { getStoryByStoryId, getScenesByStoryId, getSceneBySceneId, updateScene } from '../database/database.service.js';
import { StoryContextService } from '../google-flow/story-context.service.js';
import { resolveVideoProductionConfig, outputFormatToAspectRatio } from '../production-config/video-production-config.service.js';
import { getStoryAudioPrefs, containsDevanagari } from '../audio-generation/language-resolver.service.js';
import type { AudioGenerationService } from '../audio-generation/audio-generation.service.js';
import {
  analyzeAudioFile,
  evaluateClip,
  unevenLevelIssues,
  normalizeLoudness,
  trimSilence,
  type AudioMetrics,
  type QualityIssue,
} from './audio-quality.service.js';

export interface ClipReport {
  ref: string;
  kind: 'narration' | 'dialogue';
  label: string;
  audioUrl: string;
  text: string;
  provider?: string;
  metrics: AudioMetrics | null;
  issues: QualityIssue[];
}

export interface SceneReport {
  sceneId: string;
  number: number;
  title: string;
  issues: QualityIssue[];
  clips: ClipReport[];
}

export interface StoryQualityReport {
  storyId: string;
  generatedAt: string;
  aspectRatio: string;
  totalDurationSec: number;
  summary: { errors: number; warnings: number; infos: number; clipsChecked: number };
  story: QualityIssue[];
  scenes: SceneReport[];
}

export const STORY_QC_THRESHOLDS = {
  maxSecondsPerImage: 8,
  hookMaxWords: 14,
  shortsMaxSec: 60,
  targetDurationTolerance: 0.25,
};

const ENGINE_LABEL: Record<string, string> = { edge_tts: 'Edge TTS', kokoro: 'Kokoro', fish_audio: 'Fish Audio', google: 'Google TTS' };

export function resolveStorageFile(audioUrl: string): string {
  const storageDir = process.env.STORAGE_DIR || './storage';
  const m = audioUrl.match(/(?:^|\/)storage\/(.+)$/);
  return m ? path.resolve(process.cwd(), storageDir, m[1]) : path.resolve(audioUrl);
}

function storageUrlFor(filePath: string): string {
  const storageRoot = path.resolve(process.cwd(), process.env.STORAGE_DIR || './storage');
  return '/storage/' + path.relative(storageRoot, filePath).split(path.sep).join('/');
}

const firstSentence = (text: string) => (text.split(/[.!?।॥]/)[0] || '').trim();
const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  }));
  return out;
}

function resolveAspectRatio(story: any): string {
  const config = resolveVideoProductionConfig({ visualStyle: story.visualStyle, visualBible: story.visualBible || {} });
  const bible = (story.visualBible || {}) as any;
  if (bible.productionConfig?.activeOutputFormat) return outputFormatToAspectRatio(config.activeOutputFormat);
  return bible.projectVisualSettings?.aspectRatio
    || bible.scriptProduction?.aspectRatio
    || bible.compositionRules?.defaultAspectRatio
    || bible.aspectRatio
    || outputFormatToAspectRatio(config.activeOutputFormat);
}

export async function buildStoryQualityReport(storyId: string): Promise<StoryQualityReport> {
  const story = await getStoryByStoryId(storyId);
  if (!story) throw new Error(`Story not found: ${storyId}`);
  const scenes = await getScenesByStoryId(story.storyId);
  const context = await StoryContextService.resolveStoryContext(story.storyId);
  const hasBackground = new Map(context.scenes.map((s: any) => [s.sceneId, Boolean(s.hasBackground)]));
  const prefs = getStoryAudioPrefs(story);
  const expectedEngine = prefs.voiceEngine;
  const aspectRatio = resolveAspectRatio(story);

  const sceneReports: SceneReport[] = [];
  const clipJobs: Array<{ clip: ClipReport; lang: string; file: string }> = [];
  let estimatedTimingScenes = 0;
  let totalMs = 0;

  for (const scene of scenes) {
    const anim = ((scene as any).animationData || {}) as any;
    const issues: QualityIssue[] = [];
    const clips: ClipReport[] = [];
    const sceneMs = Math.max((scene.endMs || 0) - (scene.startMs || 0), scene.estimatedDurationMs || 0, (scene.actualAudioDurationMs || 0) + 500);
    totalMs += sceneMs;

    if (!hasBackground.get(scene.sceneId)) {
      issues.push({ code: 'MISSING_BACKGROUND', severity: 'error', message: 'This scene has no background image.', fix: 'generate_background' });
    }

    const narration = (scene.narration || '').trim();
    const dialogues: any[] = Array.isArray(anim.dialogueLines) ? anim.dialogueLines : [];
    if (!narration && dialogues.length === 0) {
      issues.push({ code: 'SILENT_SCENE', severity: 'info', message: 'No narration or dialogue in this scene.', fix: 'edit_scene' });
    }

    const characterFree = !(Array.isArray(anim.characterInstances) && anim.characterInstances.length > 0);
    if (characterFree && sceneMs / 1000 > STORY_QC_THRESHOLDS.maxSecondsPerImage) {
      issues.push({
        code: 'SLOW_PACING',
        severity: 'warn',
        message: `One still image stays on screen for ${(sceneMs / 1000).toFixed(1)}s. Viewers start scrolling after about ${STORY_QC_THRESHOLDS.maxSecondsPerImage}s; split the scene or shorten the narration.`,
        fix: 'edit_scene',
      });
    }

    const lang = anim.narrationConfig?.lang || prefs.lang || (containsDevanagari(narration) ? 'hi' : 'en');

    if (narration) {
      if (!scene.audioUrl) {
        issues.push({ code: 'MISSING_NARRATION_AUDIO', severity: 'warn', message: 'Narration has no audio yet.', fix: 'regenerate' });
      } else {
        if (typeof anim.narrationSourceText === 'string' && anim.narrationSourceText.trim() !== narration) {
          issues.push({ code: 'STALE_NARRATION_AUDIO', severity: 'warn', message: 'Narration text was edited after its audio was made, so voice and captions no longer match.', fix: 'regenerate' });
        }
        if (anim.narrationWordTimingSource && anim.narrationWordTimingSource !== 'forced_aligner') estimatedTimingScenes++;
        const clip: ClipReport = {
          ref: `${scene.sceneId}:narration`,
          kind: 'narration',
          label: 'Narration',
          audioUrl: scene.audioUrl,
          text: anim.narrationSpokenText || narration,
          provider: anim.narrationProviderUsed,
          metrics: null,
          issues: [],
        };
        if (anim.narrationDurationIsEstimate) {
          clip.issues.push({ code: 'DURATION_ESTIMATED', severity: 'warn', message: 'Clip length could not be measured; scene timing is a guess.', fix: 'regenerate' });
        }
        if (anim.narrationIsFallback && anim.narrationProviderUsed) {
          clip.issues.push({ code: 'VOICE_FALLBACK', severity: 'warn', message: `The chosen voice failed, so ${ENGINE_LABEL[anim.narrationProviderUsed] || anim.narrationProviderUsed} was used instead.`, fix: 'regenerate' });
        } else if (expectedEngine && anim.narrationProviderUsed && anim.narrationProviderUsed !== expectedEngine) {
          clip.issues.push({ code: 'WRONG_VOICE_ENGINE', severity: 'warn', message: `Made with ${ENGINE_LABEL[anim.narrationProviderUsed] || anim.narrationProviderUsed}, but the story uses ${ENGINE_LABEL[expectedEngine]}.`, fix: 'regenerate' });
        }
        clips.push(clip);
        clipJobs.push({ clip, lang, file: resolveStorageFile(scene.audioUrl) });
      }
    }

    dialogues.forEach((line, idx) => {
      const lineId = line.id || `dlg-${scene.number}-${idx + 1}`;
      const label = `${line.characterName || 'Dialogue'} line ${idx + 1}`;
      if (line.audioStatus === 'failed') {
        issues.push({ code: 'DIALOGUE_AUDIO_FAILED', severity: 'error', message: `${label}: voice generation failed (${line.audioError || 'unknown error'}). Export is blocked until it is regenerated.`, fix: 'regenerate' });
        return;
      }
      const url = line.audioUrl || line.url;
      if (!url) {
        if (line.text) issues.push({ code: 'MISSING_DIALOGUE_AUDIO', severity: 'warn', message: `${label} has no audio yet.`, fix: 'regenerate' });
        return;
      }
      const clip: ClipReport = { ref: `${scene.sceneId}:dialogue:${lineId}`, kind: 'dialogue', label, audioUrl: url, text: line.text || '', provider: line.provider, metrics: null, issues: [] };
      if (line.isFallback && line.provider) {
        clip.issues.push({ code: 'VOICE_FALLBACK', severity: 'warn', message: `The chosen voice failed, so ${ENGINE_LABEL[line.provider] || line.provider} was used instead.`, fix: 'regenerate' });
      }
      clips.push(clip);
      clipJobs.push({ clip, lang: line.audioMeta?.lang || lang, file: resolveStorageFile(url) });
    });

    sceneReports.push({ sceneId: scene.sceneId, number: scene.number, title: scene.title, issues, clips });
  }

  await mapLimit(clipJobs, 4, async ({ clip, lang, file }) => {
    if (!fs.existsSync(file) || fs.statSync(file).size === 0) {
      clip.issues.push({ code: 'AUDIO_FILE_MISSING', severity: 'error', message: 'The audio file is missing or empty on disk.', fix: 'regenerate' });
      return;
    }
    try {
      clip.metrics = await analyzeAudioFile(file);
      clip.issues.push(...evaluateClip(clip.metrics, { text: clip.text, lang }));
    } catch (err) {
      clip.issues.push({ code: 'AUDIO_UNREADABLE', severity: 'error', message: `The audio file could not be read: ${(err as Error).message.slice(0, 120)}`, fix: 'regenerate' });
    }
  });

  const uneven = unevenLevelIssues(clipJobs.map((j) => j.clip.metrics?.integratedLufs ?? null));
  uneven.forEach((issue, i) => { if (issue) clipJobs[i].clip.issues.push(issue); });

  const storyIssues: QualityIssue[] = [];
  const firstScene = scenes[0];
  const hook = firstScene?.narration ? firstSentence(firstScene.narration) : '';
  if (hook && wordCount(hook) > STORY_QC_THRESHOLDS.hookMaxWords) {
    storyIssues.push({ code: 'WEAK_HOOK', severity: 'warn', message: `The first sentence has ${wordCount(hook)} words. The first 3 seconds decide whether people keep watching; open with a short, surprising line.`, fix: 'edit_scene' });
  }
  const totalSec = Math.round(totalMs / 1000);
  if (aspectRatio === '9:16' && totalSec > STORY_QC_THRESHOLDS.shortsMaxSec) {
    storyIssues.push({ code: 'TOO_LONG_FOR_SHORTS', severity: 'warn', message: `About ${totalSec}s long. YouTube Shorts and Reels work best under ${STORY_QC_THRESHOLDS.shortsMaxSec}s.`, fix: 'edit_scene' });
  }
  if (story.targetDuration && story.targetDuration > 0) {
    const diff = Math.abs(totalSec - story.targetDuration) / story.targetDuration;
    if (diff > STORY_QC_THRESHOLDS.targetDurationTolerance) {
      storyIssues.push({ code: 'OFF_TARGET_LENGTH', severity: 'info', message: `About ${totalSec}s long; the target was ${story.targetDuration}s.` });
    }
  }
  if (estimatedTimingScenes > 0) {
    storyIssues.push({ code: 'ESTIMATED_CAPTION_TIMING', severity: 'info', message: `${estimatedTimingScenes} scene(s) use estimated caption timing, so word highlights may drift slightly from the voice.` });
  }

  const all = [...storyIssues, ...sceneReports.flatMap((s) => [...s.issues, ...s.clips.flatMap((c) => c.issues)])];
  return {
    storyId: story.storyId,
    generatedAt: new Date().toISOString(),
    aspectRatio,
    totalDurationSec: totalSec,
    summary: {
      errors: all.filter((i) => i.severity === 'error').length,
      warnings: all.filter((i) => i.severity === 'warn').length,
      infos: all.filter((i) => i.severity === 'info').length,
      clipsChecked: clipJobs.length,
    },
    story: storyIssues,
    scenes: sceneReports,
  };
}

export type AudioFixAction = 'normalize' | 'trim' | 'regenerate';

export interface AudioFixResult {
  ref: string;
  success: boolean;
  audioUrl?: string;
  error?: string;
}

function shiftTimings<T extends { startMs?: number; endMs?: number; start?: number; end?: number }>(items: T[] | undefined, deltaMs: number): T[] | undefined {
  if (!Array.isArray(items) || deltaMs === 0) return items;
  const shift = (v: unknown) => (typeof v === 'number' ? Math.max(0, v - deltaMs) : v);
  return items.map((it) => ({ ...it, startMs: shift(it.startMs), endMs: shift(it.endMs), ...(typeof it.start === 'number' ? { start: Math.max(0, it.start - deltaMs / 1000), end: Math.max(0, (it.end ?? 0) - deltaMs / 1000) } : {}) }) as T);
}

/**
 * Applies a fix to clips. Normalize and trim write a new file next to the old one (the old file is kept),
 * point the scene at it, and rebuild the scene's speech timeline. Regenerate re-voices the whole scene.
 */
export async function applyAudioFix(
  storyId: string,
  refs: string[],
  action: AudioFixAction,
  audioService: AudioGenerationService,
): Promise<AudioFixResult[]> {
  const results: AudioFixResult[] = [];
  const touchedScenes = new Set<string>();
  const regenerateScenes = new Set<string>();

  for (const ref of refs) {
    const [sceneId, kind, lineId] = ref.split(':');
    try {
      const scene = await getSceneBySceneId(sceneId);
      if (!scene || scene.storyId !== storyId) throw new Error('Scene not found in this story');

      if (action === 'regenerate') {
        regenerateScenes.add(sceneId);
        results.push({ ref, success: true });
        continue;
      }

      const anim = { ...(((scene as any).animationData || {}) as any) };
      const lines: any[] = Array.isArray(anim.dialogueLines) ? [...anim.dialogueLines] : [];
      const lineIdx = kind === 'dialogue' ? lines.findIndex((l, i) => (l.id || `dlg-${scene.number}-${i + 1}`) === lineId) : -1;
      const audioUrl = kind === 'narration' ? scene.audioUrl : lines[lineIdx]?.audioUrl || lines[lineIdx]?.url;
      if (!audioUrl) throw new Error('Clip has no audio');

      const src = resolveStorageFile(audioUrl);
      const ext = path.extname(src) || '.mp3';
      const out = path.join(path.dirname(src), `${path.basename(src, ext).replace(/-(norm|trim)-\d+$/, '')}-${action === 'normalize' ? 'norm' : 'trim'}-${Date.now()}${ext}`);

      const before = action === 'trim' ? await analyzeAudioFile(src) : null;
      if (action === 'normalize') await normalizeLoudness(src, out);
      else await trimSilence(src, out);
      const after = await analyzeAudioFile(out);
      const newUrl = storageUrlFor(out);
      const durationMs = Math.round(after.durationSec * 1000);
      const shiftMs = before ? Math.round((before.leadingSilenceSec - after.leadingSilenceSec) * 1000) : 0;

      if (kind === 'narration') {
        anim.narrationWordTimings = shiftTimings(anim.narrationWordTimings, shiftMs);
        anim.narrationDurationIsEstimate = false;
        await updateScene(sceneId, { audioUrl: newUrl, actualAudioDurationMs: durationMs, animationData: anim });
      } else {
        const line = { ...lines[lineIdx] };
        line.audioUrl = newUrl;
        if (line.url) line.url = newUrl;
        line.durationMs = durationMs;
        line.wordTimings = shiftTimings(line.wordTimings, shiftMs);
        line.visemeCues = shiftTimings(line.visemeCues, shiftMs);
        lines[lineIdx] = line;
        anim.dialogueLines = lines;
        await updateScene(sceneId, { animationData: anim });
      }
      touchedScenes.add(sceneId);
      results.push({ ref, success: true, audioUrl: newUrl });
    } catch (err) {
      results.push({ ref, success: false, error: (err as Error).message });
    }
  }

  for (const sceneId of regenerateScenes) {
    try {
      const r = await audioService.generateSceneSpeechAudio(sceneId, { forceRegenerate: true });
      if (r.partialFailures.length > 0) {
        for (const res of results) {
          if (res.ref.startsWith(`${sceneId}:`)) {
            res.success = false;
            res.error = r.partialFailures.map((f) => f.error).join('; ');
          }
        }
      }
    } catch (err) {
      for (const res of results) if (res.ref.startsWith(`${sceneId}:`)) { res.success = false; res.error = (err as Error).message; }
    }
  }
  // Keeps existing audio, re-measures durations and rebuilds the scene's speech timeline.
  for (const sceneId of touchedScenes) {
    if (!regenerateScenes.has(sceneId)) await audioService.generateSceneSpeechAudio(sceneId);
  }
  return results;
}
