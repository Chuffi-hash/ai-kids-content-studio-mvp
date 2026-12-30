import fs from 'fs';
import { buildTransitionFilterGraph, ffmpegSupportsXfade, type FfmpegSegment } from './ffmpeg-transitions.js';
import path from 'path';
import { promisify } from 'util';
import { execFile, spawn } from 'child_process';
import { randomUUID } from 'crypto';
// @ts-ignore
import ffmpegStatic from '@ffmpeg-installer/ffmpeg';
// @ts-ignore
import ffprobeStatic from '@ffprobe-installer/ffprobe';
import { getStoryByStoryId, getScenesByStoryId, getImagesBySceneId, getCharactersByStoryId } from '../database/database.service.js';
import { bindCharacterAssets } from '../animation/character-binding.js';
import { withWalkCutouts } from '../animation/walk-cutouts.js';
import { applyScriptStaging } from '../story-generation/script-staging.js';
import { VectorAnimationEngine } from '../animation/vector-animation.engine.js';
import { AudioGenerationService } from '../audio-generation/audio-generation.service.js';
import { RemotionRenderService } from './remotion-render.service.js';
import type { RenderParityCheck } from './remotion-render-parity.js';
import { calculateExportSceneDurationSeconds, selectExportScenes } from './video-export-timeline.js';

const execFileAsync = promisify(execFile);

export interface ExportJob {
  id: string;
  storyId: string;
  status: 'queued' | 'processing' | 'completed' | 'failed' | 'cancelled';
  progress: number; // 0 - 100
  stage: string;
  downloadUrl?: string;
  filename?: string;
  error?: string;
  renderer?: 'ffmpeg' | 'remotion';
  format?: string;
  outputMetadata?: {
    width: number;
    height: number;
    fps: number;
    durationSec?: number;
    parityCheck?: RenderParityCheck;
    warnings?: string[];
  };
  idempotencyKey?: string;
  createdAt: Date;
  completedAt?: Date;
}

// In-memory registry of export jobs
const jobs = new Map<string, ExportJob>();

export function getExportJobs(): Map<string, ExportJob> {
  return jobs;
}

export class VideoAssemblyService {
  private storageDir: string;
  private exportsDir: string;
  private tempDir: string;
  private jobsFilePath: string;
  private activeFfmpegProcesses = new Map<string, () => Promise<void>>();
  private audioGenerationService = new AudioGenerationService();
  private remotionRenderService = new RemotionRenderService();

  constructor() {
    this.storageDir = process.env.STORAGE_DIR || './storage';
    this.exportsDir = path.join(process.cwd(), this.storageDir, 'exports');
    this.tempDir = path.join(process.cwd(), this.storageDir, 'temp');
    this.jobsFilePath = path.join(this.tempDir, 'export-jobs.json');

    if (!fs.existsSync(this.exportsDir)) {
      fs.mkdirSync(this.exportsDir, { recursive: true });
    }
    if (!fs.existsSync(this.tempDir)) {
      fs.mkdirSync(this.tempDir, { recursive: true });
    }

    this.loadPersistedJobs();
  }

  private loadPersistedJobs(): void {
    try {
      if (fs.existsSync(this.jobsFilePath)) {
        const raw = fs.readFileSync(this.jobsFilePath, 'utf-8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            // If the job was interrupted by a server restart, mark as failed rather than hanging indefinitely
            if (item.status === 'queued' || item.status === 'processing') {
              item.status = 'failed';
              item.stage = 'Interrupted: Server restarted during video export';
              item.error = 'Server restarted while export was processing';
              item.completedAt = new Date();
            }
            jobs.set(item.id, {
              ...item,
              createdAt: new Date(item.createdAt),
              completedAt: item.completedAt ? new Date(item.completedAt) : undefined,
            });
          }
        }
      }
    } catch (err) {
      console.warn('[VideoAssembly] Could not load persisted export jobs:', err);
    }
  }

  public persistJobs(): void {
    try {
      const arr = Array.from(jobs.values()).slice(-100);
      fs.writeFileSync(this.jobsFilePath, JSON.stringify(arr, null, 2), 'utf-8');
    } catch (err) {
      console.warn('[VideoAssembly] Could not persist export jobs to disk:', err);
    }
  }

  /**
   * Starts a background video assembly export job.
   * Includes duplicate check to avoid spinning up redundant heavy renders.
   */
  startExportJob(options: {
    storyId: string;
    resolution?: '1080p' | '720p';
    fps?: number;
    backgroundMusic?: string | null;
    musicVolume?: number;
    format?: '16:9' | '9:16' | '1:1' | '4:5' | 'custom';
    selectedSceneIds?: string[];
    targetDurationSec?: number;
    renderer?: 'ffmpeg' | 'remotion';
    templateId?: string;
    subtitleTheme?: 'classic' | 'karaoke' | 'speech-bubble' | 'minimal' | 'bold' | 'cinematic-serif';
    idempotencyKey?: string;
  }): ExportJob {
    const {
      storyId,
      resolution = '720p',
      fps = 30,
      backgroundMusic,
      musicVolume = 0.2,
      format = '16:9',
      selectedSceneIds,
      targetDurationSec,
      renderer = 'ffmpeg',
      templateId = 'kids-story',
      subtitleTheme,
      idempotencyKey,
    } = options;

    // Idempotency keys identify one logical export permanently, including after
    // completion. This makes retries safe when the client lost the first response.
    const existingByIdempotencyKey = idempotencyKey
      ? Array.from(jobs.values()).find((j) => j.idempotencyKey === idempotencyKey)
      : undefined;
    if (existingByIdempotencyKey) {
      console.log(`[VideoAssembly] Returning idempotent export job ${existingByIdempotencyKey.id} for story ${storyId} (${format})`);
      return existingByIdempotencyKey;
    }

    // Keep the older active-job guard for callers that do not provide an
    // idempotency key. A new, explicitly keyed variation batch is intentional.
    const existingActive = idempotencyKey
      ? undefined
      : Array.from(jobs.values()).find((j) =>
          (j.status === 'queued' || j.status === 'processing')
          && j.storyId === storyId
          && j.renderer === renderer
          && j.format === format
        );

    if (existingActive) {
      console.log(`[VideoAssembly] Returning existing active job ${existingActive.id} for story ${storyId} (${format})`);
      return existingActive;
    }

    const jobId = randomUUID();

    const job: ExportJob = {
      id: jobId,
      storyId,
      status: 'queued',
      progress: 0,
      stage: 'Queued for export...',
      renderer,
      format,
      idempotencyKey,
      createdAt: new Date(),
    };

    jobs.set(jobId, job);
    this.persistJobs();

    // Run assembly asynchronously
    this.processExport({
      jobId,
      storyId,
      resolution,
      fps,
      backgroundMusic,
      musicVolume,
      format,
      selectedSceneIds,
      targetDurationSec,
      renderer,
      templateId,
      subtitleTheme,
    }).catch((err) => {
      if ((job.status as string) === 'cancelled') return;
      console.error(`[VideoAssembly] Unhandled error in job ${jobId}:`, err);
      job.status = 'failed';
      job.error = err.message || String(err);
      job.completedAt = new Date();
      this.persistJobs();
    });

    return job;
  }

  /**
   * Cancels a queued or processing export job and releases all resources.
   */
  public async cancelExportJob(jobId: string): Promise<boolean> {
    const job = jobs.get(jobId);
    if (!job) return false;
    if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
      return false;
    }

    console.log(`[VideoAssembly] Cancelling export job ${jobId} (status: ${job.status}, renderer: ${job.renderer})...`);

    job.status = 'cancelled';
    job.stage = 'Export cancelled by user';
    job.completedAt = new Date();

    if (job.renderer === 'remotion') {
      await this.remotionRenderService.cancelJob(jobId);
    } else {
      const killer = this.activeFfmpegProcesses.get(jobId);
      if (killer) {
        try {
          await killer();
        } catch (err) {
          console.warn(`[VideoAssembly] Error cancelling FFmpeg process for job ${jobId}:`, err);
        }
        this.activeFfmpegProcesses.delete(jobId);
      }
    }

    // Clean up temporary job directories and any partial files
    const jobTempDir = path.join(this.tempDir, `export-${jobId}`);
    const remotionJobTempDir = path.join(this.tempDir, `remotion-export-${jobId}`);
    try {
      await fs.promises.rm(jobTempDir, { recursive: true, force: true }).catch(() => {});
      await fs.promises.rm(remotionJobTempDir, { recursive: true, force: true }).catch(() => {});
      if (job.filename) {
        const finalPath = path.join(this.exportsDir, job.filename);
        if (fs.existsSync(finalPath)) {
          await fs.promises.unlink(finalPath).catch(() => {});
        }
      }
    } catch {
      // ignore
    }

    this.persistJobs();
    return true;
  }

  /**
   * Executes an external process (FFmpeg or FFprobe) with process tree tracking and cancellation support.
   * On cancellation, terminates the entire process tree safely on both Windows and Linux.
   */
  private runTrackedProcess(
    jobId: string,
    cmdPath: string,
    args: string[]
  ): Promise<{ stdout: string; stderr: string }> {
    const job = jobs.get(jobId);
    if (!job || (job.status as string) === 'cancelled') {
      return Promise.reject(new Error(`Export job ${jobId} was cancelled before process execution`));
    }

    return new Promise((resolve, reject) => {
      const isWin = process.platform === 'win32';
      const proc = spawn(cmdPath, args, { windowsHide: true });
      let stdout = '';
      let stderr = '';
      let isDone = false;

      const killTree = async () => {
        if (!proc.pid) return;
        try {
          proc.kill('SIGKILL');
        } catch {}
        try {
          if (isWin) {
            await execFileAsync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { timeout: 1500 }).catch(() => {});
          } else {
            try {
              process.kill(-proc.pid, 'SIGKILL');
            } catch {
              proc.kill('SIGKILL');
            }
          }
        } catch {
          // ignore
        }
      };

      this.activeFfmpegProcesses.set(jobId, killTree);

      proc.stdout?.on('data', (chunk: Buffer) => {
        stdout += chunk.toString();
      });

      proc.stderr?.on('data', (chunk: Buffer) => {
        stderr += chunk.toString();
      });

      proc.on('error', (err) => {
        if (isDone) return;
        isDone = true;
        this.activeFfmpegProcesses.delete(jobId);
        reject(err);
      });

      const finish = (code: number | null) => {
        if (isDone) return;
        isDone = true;
        this.activeFfmpegProcesses.delete(jobId);
        const currentJob = jobs.get(jobId);
        if (currentJob && (currentJob.status as string) === 'cancelled') {
          reject(new Error(`Export job ${jobId} was cancelled during process execution`));
        } else if (code === 0) {
          resolve({ stdout, stderr });
        } else {
          reject(new Error(`Process ${path.basename(cmdPath)} exited with code ${code}: ${stderr.slice(-400)}`));
        }
      };

      proc.on('exit', (code) => finish(code));
      proc.on('close', (code) => finish(code));
    });
  }

  /**
   * Gets current status of an export job.
   */
  getJob(jobId: string): ExportJob | undefined {
    return jobs.get(jobId);
  }

  /**
   * Lists export jobs for a story, newest first.
   */
  getJobsByStory(storyId: string): ExportJob[] {
    return Array.from(jobs.values())
      .filter((j) => j.storyId === storyId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  /**
   * Executes the full video assembly pipeline using FFmpeg or Remotion.
   */
  private async processExport(options: {
    jobId: string;
    storyId: string;
    resolution: '1080p' | '720p';
    fps: number;
    backgroundMusic?: string | null;
    musicVolume?: number;
    format?: '16:9' | '9:16' | '1:1' | '4:5' | 'custom';
    selectedSceneIds?: string[];
    targetDurationSec?: number;
    renderer?: 'ffmpeg' | 'remotion';
    templateId?: string;
    subtitleTheme?: 'classic' | 'karaoke' | 'speech-bubble' | 'minimal' | 'bold' | 'cinematic-serif';
  }): Promise<void> {
    const {
      jobId,
      storyId,
      resolution,
      fps,
      backgroundMusic,
      musicVolume = 0.2,
      format = '16:9',
      selectedSceneIds,
      targetDurationSec,
      renderer = 'ffmpeg',
      templateId = 'kids-story',
      subtitleTheme,
    } = options;

    const job = jobs.get(jobId);
    if (!job) return;

    if (renderer === 'remotion') {
      await this.processRemotionExport(options, job);
      return;
    }

    job.status = 'processing';
    job.progress = 5;
    job.stage = 'Loading story and scene data...';

    const story = await getStoryByStoryId(storyId);
    if (!story) {
      throw new Error(`Story not found: ${storyId}`);
    }

    const allScenes = await this.loadStagedScenes(story);

    const scenes = selectExportScenes(allScenes, selectedSceneIds);

    const jobTempDir = path.join(this.tempDir, `export-${jobId}`);
    await fs.promises.mkdir(jobTempDir, { recursive: true });

    let width = 1280;
    let height = 720;
    if (format === '9:16') {
      width = resolution === '1080p' ? 1080 : 720;
      height = resolution === '1080p' ? 1920 : 1280;
    } else if (format === '1:1') {
      width = resolution === '1080p' ? 1080 : 720;
      height = resolution === '1080p' ? 1080 : 720;
    } else if (format === '4:5') {
      width = resolution === '1080p' ? 1080 : 720;
      height = resolution === '1080p' ? 1350 : 900;
    } else {
      width = resolution === '1080p' ? 1920 : 1280;
      height = resolution === '1080p' ? 1080 : 720;
    }

    // Ensure width and height are always even integers for H.264/yuv420p encoder compatibility
    width = Math.round(width / 2) * 2;
    height = Math.round(height / 2) * 2;

    const scenesWithLibraryOverlays = scenes
      .filter((scene: any) => scene.animationData?.overlays?.some((o: any) => o?.type === 'asset' && o.visible !== false))
      .map((scene: any) => scene.number);
    if (scenesWithLibraryOverlays.length > 0) {
      job.outputMetadata = {
        width,
        height,
        fps,
        warnings: [`The FFmpeg export cannot draw library overlays, so they are missing from scene ${scenesWithLibraryOverlays.join(', ')}. Export with Remotion to include them.`],
      };
    }

    const ffmpegPath = ffmpegStatic?.path || 'ffmpeg';

    try {
      const assembledPath = path.join(jobTempDir, 'assembled.mp4');
      const segmentFiles: string[] = [];
      const segmentMeta: FfmpegSegment[] = [];

      for (let i = 0; i < scenes.length; i++) {
        const scene = scenes[i];
        const sceneNum = i + 1;

        job.progress = Math.round(10 + (i / scenes.length) * 65);
        job.stage = `Rendering scene ${sceneNum} of ${scenes.length}: "${scene.title}"...`;

        // Include the zero-based timeline span, measured narration, and final dialogue endpoint.
        // Reject over-limit scenes instead of silently truncating their audio.
        const durationSec = calculateExportSceneDurationSeconds(scene as any);

        // Check if pre-rendered video clip exists
        let videoClipPath = '';
        if (scene.videoUrl) {
          videoClipPath = this.resolveLocalPath(scene.videoUrl);
        }

        // Resolve visual asset (respecting explicit background removal)
        let imagePath = '';
        const isBgExplicitlyRemoved = Boolean((scene as any).animationData?.background?.removed);
        if (!isBgExplicitlyRemoved) {
          if (scene.imageUrl) {
            imagePath = this.resolveLocalPath(scene.imageUrl);
          } else {
            // Check images table for this scene
            const images = await getImagesBySceneId(scene.sceneId);
            if (images.length > 0 && images[0].imageUrl) {
              imagePath = this.resolveLocalPath(images[0].imageUrl);
            }
          }
        }

        // Resolve audio asset
        let audioPath = '';
        if (scene.audioUrl) {
          audioPath = this.resolveLocalPath(scene.audioUrl);
          if (!fs.existsSync(audioPath)) {
            console.warn(`[VideoAssembly] Audio file for scene ${scene.number || i + 1} not found at: ${audioPath}`);
          }
        }

        // Auto-generate missing narration audio on the fly if needed
        if (scene.narration && (!audioPath || !fs.existsSync(audioPath))) {
          try {
            console.log(`[VideoAssembly] Auto-generating missing narration audio for scene ${scene.number || i + 1}...`);
            const narrResult = await this.audioGenerationService.generateNarrationAudio({
              sceneId: scene.sceneId || scene.id,
              narration: scene.narration,
            });
            if (narrResult?.audioUrl) {
              scene.audioUrl = narrResult.audioUrl;
              audioPath = this.resolveLocalPath(narrResult.audioUrl);
            }
          } catch (narrErr) {
            console.warn(`[VideoAssembly] Auto-generation of narration audio for scene ${scene.number || i + 1} notice:`, narrErr);
          }
        }

        const segmentPath = path.join(jobTempDir, `scene-${i}.mp4`);

        // Auto-generate missing dialogue audio files on the fly if needed
        if ((scene.id || scene.sceneId) && Array.isArray((scene as any).animationData?.dialogueLines)) {
          const existingFailed = (scene as any).animationData.dialogueLines
            .filter((d: any) => d.audioStatus === 'failed')
            .map((d: any) => d.id || d.characterName);
          if (existingFailed.length > 0) {
            throw new Error(
              `Cannot export scene ${scene.number || i + 1}: dialogue lines have failed TTS status (${existingFailed.join(', ')}). Regenerate audio before exporting.`,
            );
          }

          const hasUnbuiltDialogue = (scene as any).animationData.dialogueLines.some((d: any) => {
            if (!d.text || !d.text.trim()) return false;
            if (!d.audioUrl) return true;
            return !fs.existsSync(this.resolveLocalPath(d.audioUrl));
          });
          if (hasUnbuiltDialogue) {
            console.log(`[VideoAssembly] Auto-generating missing dialogue audio for scene ${scene.number || i + 1}...`);
            const genLines = await this.audioGenerationService.generateAllSceneDialogues(scene.sceneId || scene.id);
            if (genLines.failedDialogueIds?.length > 0) {
              throw new Error(
                `Cannot export scene ${scene.number || i + 1}: dialogue audio generation failed for IDs [${genLines.failedDialogueIds.join(', ')}].`,
              );
            }
            if (genLines && genLines.length > 0) {
              (scene as any).animationData.dialogueLines = genLines;
            }
          }
        }

        // Collect valid dialogue audio files for the scene
        const dialogueAudios: Array<{ path: string; startMs: number; volume?: number }> = [];
        if (Array.isArray((scene as any).animationData?.dialogueLines)) {
          for (const line of (scene as any).animationData.dialogueLines) {
            if (line.audioUrl) {
              const resolved = this.resolveLocalPath(line.audioUrl);
              if (fs.existsSync(resolved)) {
                dialogueAudios.push({
                  path: resolved,
                  startMs: Math.max(0, line.startMs || 0),
                  volume: typeof line.volume === 'number' && Number.isFinite(line.volume) ? line.volume : 1.0,
                });
              }
            }
          }
        }

        // Case 0: Vector character animation exists
        if ((scene as any).animationData && (scene as any).animationData.characterInstances?.length > 0) {
          const effectiveBg = isBgExplicitlyRemoved
            ? { imageUrl: '', fit: 'cover', removed: true }
            : (scene as any).animationData.background?.imageUrl &&
              fs.existsSync(this.resolveLocalPath((scene as any).animationData.background.imageUrl))
                ? (scene as any).animationData.background
                : imagePath && fs.existsSync(imagePath)
                  ? {
                      imageUrl: imagePath,
                      fit: (scene as any).animationData.background?.fit || 'cover',
                      removed: false,
                    }
                  : (scene as any).animationData.background;

          await this.renderVectorAnimationSceneSegment({
            jobId,
            ffmpegPath,
            animationData: {
              ...(scene as any).animationData,
              background: effectiveBg,
            },
            audioPath: audioPath && fs.existsSync(audioPath) ? audioPath : null,
            dialogueAudios,
            durationSec,
            width,
            height,
            fps,
            activeFormat: format,
            outputPath: segmentPath,
            jobTempDir,
            sceneIndex: i,
            onProgress: (frameIndex: number, totalFrames: number) => {
              const baseProgress = 10 + (i / scenes.length) * 65;
              const sceneSpan = (1 / scenes.length) * 65;
              job.progress = Math.round(baseProgress + (frameIndex / totalFrames) * sceneSpan);
              job.stage = `Rendering scene ${sceneNum} of ${scenes.length}: "${scene.title}" (frame ${frameIndex + 1}/${totalFrames})...`;
            },
          });
        }
        // Case 1: Pre-rendered video clip exists
        else if (videoClipPath && fs.existsSync(videoClipPath)) {
          await this.renderVideoClipSceneSegment({
            jobId,
            ffmpegPath,
            videoPath: videoClipPath,
            audioPath: audioPath && fs.existsSync(audioPath) ? audioPath : null,
            dialogueAudios,
            durationSec,
            width,
            height,
            fps,
            outputPath: segmentPath,
          });
        }
        // Case 2: Valid image exists
        else if (imagePath && fs.existsSync(imagePath)) {
          await this.renderImageSceneSegment({
            jobId,
            ffmpegPath,
            imagePath,
            audioPath: audioPath && fs.existsSync(audioPath) ? audioPath : null,
            dialogueAudios,
            durationSec,
            width,
            height,
            fps,
            cameraMovement: (scene as any).animationData?.cameraMovement || (scene as any).cameraMovement,
            outputPath: segmentPath,
          });
        } else {
          // Case 3: No media, render a stylized card placeholder with scene info
          await this.renderCardSceneSegment({
            jobId,
            ffmpegPath,
            title: scene.title || `Scene ${sceneNum}`,
            narration: scene.narration || '',
            audioPath: audioPath && fs.existsSync(audioPath) ? audioPath : null,
            dialogueAudios,
            durationSec,
            width,
            height,
            fps,
            outputPath: segmentPath,
          });
        }

        if ((job.status as string) === 'cancelled') return;
        segmentFiles.push(segmentPath);
        // Only transitions the user/director explicitly stored are applied here; scenes without one stay hard cuts.
        segmentMeta.push({ durationSec, transition: (scene as any).animationData?.transition ?? null });
      }

      if ((job.status as string) === 'cancelled') return;

      // Step 2: Concatenate segments
      job.progress = 80;
      job.stage = 'Assembling final video timeline...';

      const concatListPath = path.join(jobTempDir, 'concat_list.txt');
      const concatContent = segmentFiles
        .map((file) => `file '${file.replace(/\\/g, '/')}'`)
        .join('\n');
      await fs.promises.writeFile(concatListPath, concatContent, 'utf-8');

      const transitionGraph = buildTransitionFilterGraph(segmentMeta, fps);
      if (transitionGraph && !ffmpegSupportsXfade(ffmpegPath)) {
        console.warn('[VideoAssembly] This FFmpeg build has no xfade filter (needs 4.3+); scene transitions fall back to hard cuts. Use the Remotion renderer for transitions.');
      }
      let joinedWithTransitions = false;
      if (transitionGraph && segmentFiles.length > 1 && ffmpegSupportsXfade(ffmpegPath)) {
        try {
          await this.runTrackedProcess(jobId, ffmpegPath, [
            '-nostdin',
            '-y',
            ...segmentFiles.flatMap((file) => ['-i', file]),
            '-filter_complex', transitionGraph.filter,
            '-map', `[${transitionGraph.videoLabel}]`,
            '-map', `[${transitionGraph.audioLabel}]`,
            '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p',
            '-c:a', 'aac', '-b:a', '192k',
            assembledPath,
          ]);
          joinedWithTransitions = true;
        } catch (transitionErr) {
          if ((job.status as string) === 'cancelled') return;
          console.warn('[VideoAssembly] Transition join failed, falling back to hard cuts:', transitionErr);
        }
      }

      // Use concat demuxer to concatenate all scene videos with process tracking
      if (!joinedWithTransitions) await this.runTrackedProcess(jobId, ffmpegPath, [
        '-nostdin',
        '-y',
        '-f', 'concat',
        '-safe', '0',
        '-i', concatListPath,
        '-c', 'copy',
        assembledPath,
      ]);

      if ((job.status as string) === 'cancelled') return;

      job.progress = 90;
      job.stage = 'Finalizing export format and master audio...';

      const timestamp = Date.now();
      const cleanTitle = (story.title || 'story')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 30);
      const formatTag = format === '9:16' ? 'reel-9x16' : (format === '1:1' ? 'square-1x1' : (format === '4:5' ? 'portrait-4x5' : 'landscape-16x9'));
      const finalFilename = `${cleanTitle}-${formatTag}-${timestamp}.mp4`;
      const finalOutputPath = path.join(this.exportsDir, finalFilename);

      // Check if background soundtrack should be mixed in (skip cleanly if muted to 0)
      const normalizedMusicVolume =
        typeof musicVolume === 'number' && Number.isFinite(musicVolume)
          ? Math.max(0, Math.min(1, musicVolume))
          : 0.2;
      let musicPath: string | null = null;
      if (normalizedMusicVolume > 0 && backgroundMusic && backgroundMusic !== 'none') {
        if (backgroundMusic.startsWith('/storage/')) {
          musicPath = this.resolveLocalPath(backgroundMusic);
        } else if (fs.existsSync(backgroundMusic)) {
          musicPath = backgroundMusic;
        } else {
          const candidate = path.join(process.cwd(), this.storageDir, 'music', `${backgroundMusic}.mp3`);
          if (fs.existsSync(candidate)) {
            musicPath = candidate;
          }
        }
      }

      if (musicPath && fs.existsSync(musicPath) && normalizedMusicVolume > 0) {
        job.stage = 'Mixing soundtrack with audio ducking and mastering output audio...';
        const effectiveMusicVol = normalizedMusicVolume;
        const duckingFilter = [
          `[0:a]aresample=44100,aformat=channel_layouts=stereo,volume=1.0,asplit=2[speech_main][speech_sc_raw]`,
          `[speech_sc_raw]aformat=channel_layouts=stereo[speech_sc]`,
          `[1:a]aresample=44100,aformat=channel_layouts=stereo,volume=${effectiveMusicVol.toFixed(2)}[bgm_in]`,
          `[bgm_in][speech_sc]sidechaincompress=threshold=0.03:ratio=4:attack=50:release=400[bgm_ducked]`,
          `[speech_main][bgm_ducked]amix=inputs=2:duration=first:dropout_transition=2,volume=1.5,aformat=channel_layouts=stereo,loudnorm=I=-16:TP=-1.5:LRA=11[aout]`,
        ].join(';');

        await this.runTrackedProcess(jobId, ffmpegPath, [
          '-nostdin',
          '-y',
          '-thread_queue_size', '512',
          '-i', assembledPath,
          '-thread_queue_size', '512',
          '-stream_loop', '-1',
          '-i', musicPath,
          '-filter_complex', duckingFilter,
          '-map', '0:v',
          '-map', '[aout]',
          '-c:v', 'copy',
          '-c:a', 'aac',
          '-b:a', '192k',
          '-ar', '44100',
          finalOutputPath,
        ]);
      } else {
        job.stage = 'Mastering audio to broadcast standard (-16 LUFS)...';
        await this.runTrackedProcess(jobId, ffmpegPath, [
          '-nostdin',
          '-y',
          '-thread_queue_size', '512',
          '-i', assembledPath,
          '-filter_complex', '[0:a]aresample=44100,aformat=channel_layouts=stereo,loudnorm=I=-16:TP=-1.5:LRA=11[aout]',
          '-map', '0:v',
          '-map', '[aout]',
          '-c:v', 'copy',
          '-c:a', 'aac',
          '-b:a', '192k',
          '-ar', '44100',
          finalOutputPath,
        ]);
      }

      if ((job.status as string) === 'cancelled') {
        if (fs.existsSync(finalOutputPath)) {
          await fs.promises.unlink(finalOutputPath).catch(() => {});
        }
        return;
      }

      // Do not report success unless a non-empty output file exists and ffprobe can read it.
      const outputStat = await fs.promises.stat(finalOutputPath).catch(() => null);
      if (!outputStat || !outputStat.isFile() || outputStat.size === 0) {
        throw new Error('Video export did not produce a non-empty MP4 file.');
      }

      const ffprobePath = ffprobeStatic?.path || 'ffprobe';
      const { stdout: probeStdout } = await this.runTrackedProcess(jobId, ffprobePath, [
        '-v', 'error',
        '-show_entries', 'format=duration:stream=codec_type,codec_name',
        '-of', 'json',
        finalOutputPath,
      ]);
      const probe = JSON.parse(probeStdout);
      const hasVideoStream = probe.streams?.some(
        (stream: any) => stream.codec_type === 'video' && stream.codec_name === 'h264'
      );
      const hasAudioStream = probe.streams?.some(
        (stream: any) => stream.codec_type === 'audio' && stream.codec_name === 'aac'
      );
      const outputDurationSec = Number.parseFloat(probe.format?.duration || '0');
      if (!hasVideoStream || !hasAudioStream || !Number.isFinite(outputDurationSec) || outputDurationSec <= 0) {
        throw new Error('Export validation failed: expected playable H.264 video and AAC audio streams.');
      }

      if ((job.status as string) === 'cancelled') {
        if (fs.existsSync(finalOutputPath)) {
          await fs.promises.unlink(finalOutputPath).catch(() => {});
        }
        return;
      }

      const downloadUrl = `/storage/exports/${finalFilename}`;

      job.status = 'completed';
      job.progress = 100;
      job.stage = 'Export completed successfully!';
      job.downloadUrl = downloadUrl;
      job.filename = finalFilename;
      job.completedAt = new Date();
      this.persistJobs();

      console.log(`[VideoAssembly] Export job ${jobId} completed successfully: ${downloadUrl}`);
    } catch (error: any) {
      if ((job.status as string) === 'cancelled') {
        console.log(`[VideoAssembly] Export job ${jobId} terminated after cancellation: ${error.message}`);
        return;
      }
      console.error(`[VideoAssembly] Export job ${jobId} failed:`, error);
      job.status = 'failed';
      job.error = error.message || 'Video assembly failed';
      job.completedAt = new Date();
      this.persistJobs();
    } finally {
      this.activeFfmpegProcesses.delete(jobId);
      // Clean up temp directory
      try {
        await fs.promises.rm(jobTempDir, { recursive: true, force: true });
        if ((job.status as string) === 'cancelled') {
          const finalCandidate = path.join(this.exportsDir, (job.filename || ''));
          if (job.filename && fs.existsSync(finalCandidate)) {
            await fs.promises.unlink(finalCandidate).catch(() => {});
          }
        }
      } catch (cleanupErr) {
        console.warn(`[VideoAssembly] Failed to clean up temp dir ${jobTempDir}:`, cleanupErr);
      }
    }
  }

  /**
   * Executes the video assembly export using the Remotion React frame renderer.
   */
  private async processRemotionExport(
    options: {
      jobId: string;
      storyId: string;
      resolution: '1080p' | '720p';
      fps: number;
      backgroundMusic?: string | null;
      musicVolume?: number;
      format?: '16:9' | '9:16' | '1:1' | '4:5' | 'custom';
      selectedSceneIds?: string[];
      targetDurationSec?: number;
      templateId?: string;
      subtitleTheme?: 'classic' | 'karaoke' | 'speech-bubble' | 'minimal' | 'bold' | 'cinematic-serif';
    },
    job: ExportJob
  ): Promise<void> {
    const {
      jobId,
      storyId,
      resolution,
      fps,
      backgroundMusic,
      musicVolume = 0.2,
      format = '16:9',
      selectedSceneIds,
      targetDurationSec,
      templateId = 'kids-story',
      subtitleTheme,
    } = options;

    let finalOutputPath = '';
    try {
      if ((job.status as string) === 'cancelled') return;
      job.status = 'processing';
      job.progress = 5;
      job.stage = 'Loading story and scene data for Remotion...';

      const story = await getStoryByStoryId(storyId);
      if (!story) {
        throw new Error(`Story not found: ${storyId}`);
      }

      const allScenes = await this.loadStagedScenes(story);

      const scenes = selectExportScenes(allScenes, selectedSceneIds);

      if ((job.status as string) === 'cancelled') return;

      // Auto-generate missing narration audio and dialogue audio if needed
      for (let i = 0; i < scenes.length; i++) {
        if ((job.status as string) === 'cancelled') return;
        const scene = scenes[i];
        let audioPath = '';
        if (scene.audioUrl) {
          audioPath = this.resolveLocalPath(scene.audioUrl);
        }

        if (scene.narration && (!audioPath || !fs.existsSync(audioPath))) {
          try {
            console.log(`[VideoAssembly:Remotion] Auto-generating missing narration audio for scene ${scene.number || i + 1}...`);
            const narrResult = await this.audioGenerationService.generateNarrationAudio({
              sceneId: scene.sceneId || scene.id,
              narration: scene.narration,
            });
            if (narrResult?.audioUrl) {
              scene.audioUrl = narrResult.audioUrl;
            }
          } catch (narrErr) {
            console.warn(`[VideoAssembly:Remotion] Narration audio notice:`, narrErr);
          }
        }

        if ((job.status as string) === 'cancelled') return;

        if ((scene.id || scene.sceneId) && Array.isArray((scene as any).animationData?.dialogueLines)) {
          const existingFailed = (scene as any).animationData.dialogueLines
            .filter((d: any) => d.audioStatus === 'failed')
            .map((d: any) => d.id || d.characterName);
          if (existingFailed.length > 0) {
            throw new Error(
              `Cannot export scene ${scene.number || i + 1}: dialogue lines have failed TTS status (${existingFailed.join(', ')}). Regenerate audio before exporting.`,
            );
          }

          const hasUnbuiltDialogue = (scene as any).animationData.dialogueLines.some((d: any) => {
            if (!d.text || !d.text.trim()) return false;
            if (!d.audioUrl) return true;
            return !fs.existsSync(this.resolveLocalPath(d.audioUrl));
          });
          if (hasUnbuiltDialogue) {
            console.log(`[VideoAssembly:Remotion] Auto-generating missing dialogue audio for scene ${scene.number || i + 1}...`);
            const genLines = await this.audioGenerationService.generateAllSceneDialogues(scene.sceneId || scene.id);
            if (genLines.failedDialogueIds?.length > 0) {
              throw new Error(
                `Cannot export scene ${scene.number || i + 1}: dialogue audio generation failed for IDs [${genLines.failedDialogueIds.join(', ')}].`,
              );
            }
            if (genLines && genLines.length > 0) {
              (scene as any).animationData.dialogueLines = genLines;
            }
          }
        }
      }

      if ((job.status as string) === 'cancelled') return;

      const timestamp = Date.now();
      const cleanTitle = (story.title || 'story')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 30);
      const formatTag = format === '9:16' ? 'reel-9x16' : (format === '1:1' ? 'square-1x1' : (format === '4:5' ? 'portrait-4x5' : 'landscape-16x9'));
      const finalFilename = `${cleanTitle}-${formatTag}-remotion-${timestamp}.mp4`;
      finalOutputPath = path.join(this.exportsDir, finalFilename);

      job.stage = 'Rendering and validating the final MP4...';
      const renderResult = await this.remotionRenderService.renderStoryExport({
        jobId,
        story,
        scenes,
        resolution,
        fps,
        format,
        backgroundMusic,
        musicVolume,
        selectedSceneIds,
        targetDurationSec,
        templateId,
        subtitleTheme,
        finalOutputPath,
        onProgress: (progress, stage) => {
          job.progress = progress;
          job.stage = stage;
        },
      });

      if ((job.status as string) === 'cancelled') {
        if (fs.existsSync(finalOutputPath)) {
          await fs.promises.unlink(finalOutputPath).catch(() => {});
        }
        return;
      }

      job.outputMetadata = {
        width: renderResult.width,
        height: renderResult.height,
        fps: renderResult.fps,
        durationSec: renderResult.durationSec,
        parityCheck: renderResult.parityCheck,
        warnings: renderResult.warnings,
      };
      if (!renderResult.parityCheck.passed) {
        if (fs.existsSync(finalOutputPath)) {
          await fs.promises.unlink(finalOutputPath).catch(() => {});
        }
        throw new Error(`Export parity verification failed: ${renderResult.parityCheck.warnings.join('; ')}`);
      }

      const downloadUrl = `/storage/exports/${finalFilename}`;
      job.status = 'completed';
      job.progress = 100;
      job.stage = 'Remotion export completed and MP4 parity verified.';
      job.downloadUrl = downloadUrl;
      job.filename = finalFilename;
      job.completedAt = new Date();
      this.persistJobs();

      console.log(`[VideoAssembly] Remotion export job ${jobId} completed successfully: ${downloadUrl}`);
    } catch (error: any) {
      if ((job.status as string) === 'cancelled') {
        if (finalOutputPath && fs.existsSync(finalOutputPath)) {
          await fs.promises.unlink(finalOutputPath).catch(() => {});
        }
        return;
      }
      console.error(`[VideoAssembly] Remotion export job ${jobId} failed:`, error);
      job.status = 'failed';
      job.error = error.message || 'Remotion video assembly failed';
      job.completedAt = new Date();
      this.persistJobs();
    }
  }

  /** Scenes with the characters' current pictures and script staging, exactly as the editor shows them. */
  private async loadStagedScenes(story: any): Promise<any[]> {
    const { storyId } = story;
    const scenes = await getScenesByStoryId(storyId, false);
    if (!scenes || scenes.length === 0) {
      throw new Error('This story has no scenes to export. Generate scenes first.');
    }
    const characters = await withWalkCutouts(await getCharactersByStoryId(storyId));
    return scenes.map((s: any) => ({
      ...s,
      animationData: s.animationData
        ? applyScriptStaging(
            bindCharacterAssets(JSON.parse(JSON.stringify(s.animationData)), characters),
            { storyId, originalScript: story.originalScript, sceneNumber: s.number, characters },
          )
        : s.animationData,
    }));
  }

  /**
   * Builds FFmpeg audio input arguments, filtergraph, and stream mappings
   * for mixing narration and character dialogue lines into any scene video segment.
   */
  private buildAudioMixFfmpegArgs(options: {
    videoInputCount: number;
    audioPath: string | null;
    dialogueAudios: Array<{ path: string; startMs: number; volume?: number }>;
    durationSec: number;
    videoFilter?: string;
  }): {
    audioInputArgs: string[];
    filterComplexArgs: string[];
    mapArgs: string[];
  } {
    const { videoInputCount, audioPath, dialogueAudios, durationSec, videoFilter } = options;
    const hasNarration = Boolean(audioPath && fs.existsSync(audioPath));
    const hasDialogue = dialogueAudios.length > 0;
    const safeDurationStr = Math.max(0.1, durationSec).toFixed(3);
    const wholeSamples = Math.round(Math.max(0.1, durationSec) * 44100);

    const filterParts: string[] = [];
    if (videoFilter) {
      filterParts.push(`[0:v]${videoFilter}[vout]`);
    }

    if (hasNarration && hasDialogue) {
      const audioInputArgs = [
        '-thread_queue_size', '512',
        '-i', audioPath!,
        ...dialogueAudios.flatMap((d) => ['-thread_queue_size', '512', '-i', d.path])
      ];
      filterParts.push(`[${videoInputCount}:a]volume=1.0,aresample=44100,aformat=channel_layouts=stereo[a_narr]`);
      const mixInputs: string[] = ['[a_narr]'];

      dialogueAudios.forEach((d, idx) => {
        const inputIdx = videoInputCount + 1 + idx;
        const safeDelay = Math.max(1, d.startMs || 0);
        const vol = typeof d.volume === 'number' && Number.isFinite(d.volume) ? Math.max(0, Math.min(2.0, d.volume)) : 1.0;
        const label = `[a_dlg${idx}]`;
        filterParts.push(`[${inputIdx}:a]adelay=${safeDelay}|${safeDelay},volume=${vol.toFixed(2)},aresample=44100,aformat=channel_layouts=stereo${label}`);
        mixInputs.push(label);
      });

      filterParts.push(
        `${mixInputs.join('')}amix=inputs=${mixInputs.length}:dropout_transition=0:duration=longest,volume=${mixInputs.length},alimiter=limit=0.95,apad=whole_len=${wholeSamples},atrim=0:${safeDurationStr},aresample=44100,aformat=channel_layouts=stereo[aout]`
      );

      return {
        audioInputArgs,
        filterComplexArgs: ['-filter_complex', filterParts.join(';')],
        mapArgs: ['-map', videoFilter ? '[vout]' : '0:v', '-map', '[aout]'],
      };
    } else if (hasNarration && !hasDialogue) {
      const audioInputArgs = ['-thread_queue_size', '512', '-i', audioPath!];
      filterParts.push(`[${videoInputCount}:a]volume=1.0,apad=whole_len=${wholeSamples},atrim=0:${safeDurationStr},aresample=44100,aformat=channel_layouts=stereo[aout]`);
      return {
        audioInputArgs,
        filterComplexArgs: ['-filter_complex', filterParts.join(';')],
        mapArgs: ['-map', videoFilter ? '[vout]' : '0:v', '-map', '[aout]'],
      };
    } else if (!hasNarration && hasDialogue) {
      const audioInputArgs = dialogueAudios.flatMap((d) => ['-thread_queue_size', '512', '-i', d.path]);
      const mixInputs: string[] = [];

      dialogueAudios.forEach((d, idx) => {
        const inputIdx = videoInputCount + idx;
        const safeDelay = Math.max(1, d.startMs || 0);
        const vol = typeof d.volume === 'number' && Number.isFinite(d.volume) ? Math.max(0, Math.min(2.0, d.volume)) : 1.0;
        const label = `[a_dlg${idx}]`;
        filterParts.push(`[${inputIdx}:a]adelay=${safeDelay}|${safeDelay},volume=${vol.toFixed(2)},aresample=44100,aformat=channel_layouts=stereo${label}`);
        mixInputs.push(label);
      });

      if (dialogueAudios.length === 1) {
        filterParts.push(`[a_dlg0]apad=whole_len=${wholeSamples},atrim=0:${safeDurationStr},aresample=44100,aformat=channel_layouts=stereo[aout]`);
      } else {
        filterParts.push(
          `${mixInputs.join('')}amix=inputs=${mixInputs.length}:dropout_transition=0:duration=longest,volume=${mixInputs.length},alimiter=limit=0.95,apad=whole_len=${wholeSamples},atrim=0:${safeDurationStr},aresample=44100,aformat=channel_layouts=stereo[aout]`
        );
      }

      return {
        audioInputArgs,
        filterComplexArgs: ['-filter_complex', filterParts.join(';')],
        mapArgs: ['-map', videoFilter ? '[vout]' : '0:v', '-map', '[aout]'],
      };
    } else {
      const audioInputArgs = [
        '-thread_queue_size', '512',
        '-f', 'lavfi',
        '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
      ];
      filterParts.push(`[${videoInputCount}:a]atrim=0:${safeDurationStr},aresample=44100,aformat=channel_layouts=stereo[aout]`);
      return {
        audioInputArgs,
        filterComplexArgs: ['-filter_complex', filterParts.join(';')],
        mapArgs: ['-map', videoFilter ? '[vout]' : '0:v', '-map', '[aout]'],
      };
    }
  }


  /**
   * Renders an individual scene segment from vector animation data using Resvg and FFmpeg
   */
  private async renderVectorAnimationSceneSegment(options: {
    jobId: string;
    ffmpegPath: string;
    animationData: any;
    audioPath: string | null;
    dialogueAudios?: Array<{ path: string; startMs: number; volume?: number }>;
    durationSec: number;
    width: number;
    height: number;
    fps: number;
    activeFormat?: string;
    outputPath: string;
    jobTempDir: string;
    sceneIndex: number;
    onProgress?: (frameIndex: number, totalFrames: number) => void;
  }): Promise<void> {
    const {
      jobId,
      ffmpegPath,
      animationData,
      audioPath,
      dialogueAudios: passedDialogueAudios,
      durationSec,
      width,
      height,
      fps,
      activeFormat,
      outputPath,
      jobTempDir,
      sceneIndex,
      onProgress,
    } = options;

    const framesDir = path.join(jobTempDir, `frames-scene-${sceneIndex}`);
    await fs.promises.mkdir(framesDir, { recursive: true });

    const totalFrames = Math.max(1, Math.round(durationSec * fps));
    const engine = new VectorAnimationEngine();

    // Render each frame deterministically
    for (let f = 0; f < totalFrames; f++) {
      const currentJob = jobs.get(jobId);
      if (currentJob && (currentJob.status as string) === 'cancelled') {
        throw new Error(`Export job ${jobId} was cancelled during frame generation`);
      }
      if (onProgress && (f % 5 === 0 || f === totalFrames - 1)) {
        onProgress(f, totalFrames);
      }
      const timestampSec = f / fps;
      const svgXml = engine.generateSvgFrame({
        animationData,
        timestampSec,
        durationSec,
        width,
        height,
        activeFormat: activeFormat as any,
        resolveLocalPath: (url: string) => this.resolveLocalPath(url),
      });

      const pngBuffer = engine.rasterizeSvgToPng(svgXml, width);
      const frameFilename = `frame_${String(f).padStart(5, '0')}.png`;
      await fs.promises.writeFile(path.join(framesDir, frameFilename), pngBuffer);
    }

    // Collect valid dialogue audio files
    const dialogueAudios = passedDialogueAudios ? [...passedDialogueAudios] : [];
    if (!passedDialogueAudios && Array.isArray(animationData.dialogueLines)) {
      for (const line of animationData.dialogueLines) {
        if (line.audioUrl) {
          const resolved = this.resolveLocalPath(line.audioUrl);
          if (fs.existsSync(resolved)) {
            dialogueAudios.push({
              path: resolved,
              startMs: Math.max(0, line.startMs || 0),
              volume: typeof line.volume === 'number' && Number.isFinite(line.volume) ? line.volume : 1.0,
            });
          }
        }
      }
    }

    const framePattern = path.join(framesDir, 'frame_%05d.png');
    const { audioInputArgs, filterComplexArgs, mapArgs } = this.buildAudioMixFfmpegArgs({
      videoInputCount: 1,
      audioPath,
      dialogueAudios,
      durationSec,
    });

    const args: string[] = [
      '-nostdin',
      '-y',
      '-thread_queue_size', '512',
      '-framerate', String(fps),
      '-i', framePattern,
      ...audioInputArgs,
      ...filterComplexArgs,
      ...mapArgs,
      '-t', String(durationSec),
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-ar', '44100',
      '-ac', '2',
      '-pix_fmt', 'yuv420p',
      outputPath,
    ];

    await this.runTrackedProcess(jobId, ffmpegPath, args);
  }

  /**
   * Renders a scene segment from a pre-rendered video clip
   */
  private async renderVideoClipSceneSegment(options: {
    jobId: string;
    ffmpegPath: string;
    videoPath: string;
    audioPath: string | null;
    dialogueAudios?: Array<{ path: string; startMs: number; volume?: number }>;
    durationSec: number;
    width: number;
    height: number;
    fps: number;
    outputPath: string;
  }): Promise<void> {
    const {
      jobId,
      ffmpegPath,
      videoPath,
      audioPath,
      dialogueAudios = [],
      durationSec,
      width,
      height,
      fps,
      outputPath,
    } = options;

    const vf = `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,format=yuv420p`;
    const { audioInputArgs, filterComplexArgs, mapArgs } = this.buildAudioMixFfmpegArgs({
      videoInputCount: 1,
      audioPath,
      dialogueAudios,
      durationSec,
      videoFilter: vf,
    });

    const args: string[] = [
      '-nostdin',
      '-y',
      '-thread_queue_size', '512',
      '-stream_loop', '-1',
      '-i', videoPath,
      ...audioInputArgs,
      ...filterComplexArgs,
      ...mapArgs,
      '-t', String(durationSec),
      '-r', String(fps),
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-ar', '44100',
      '-ac', '2',
      '-pix_fmt', 'yuv420p',
      outputPath,
    ];

    await this.runTrackedProcess(jobId, ffmpegPath, args);
  }

  /**
   * Renders an individual scene segment from an image and optional audio
   */
  private async renderImageSceneSegment(options: {
    jobId: string;
    ffmpegPath: string;
    imagePath: string;
    audioPath: string | null;
    dialogueAudios?: Array<{ path: string; startMs: number; volume?: number }>;
    durationSec: number;
    width: number;
    height: number;
    fps: number;
    cameraMovement?: string;
    outputPath: string;
  }): Promise<void> {
    const {
      jobId,
      ffmpegPath,
      imagePath,
      audioPath,
      dialogueAudios = [],
      durationSec,
      width,
      height,
      fps,
      cameraMovement,
      outputPath,
    } = options;

    const totalFrames = Math.max(fps * 2, Math.round(durationSec * fps));
    const zoomStep = (0.15 / totalFrames).toFixed(6);
    const mov = (cameraMovement || '').toLowerCase();

    let vf: string;
    if (mov && !mov.includes('static') && !mov.includes('no movement')) {
      let zoomExpr: string;
      let xExpr: string;
      let yExpr: string;

      if (mov.includes('zoom out')) {
        zoomExpr = `'max(1.15-${zoomStep}*on,1.0)'`;
        xExpr = `'iw/2-(iw/zoom/2)'`;
        yExpr = `'ih/2-(ih/zoom/2)'`;
      } else if (mov.includes('pan left')) {
        zoomExpr = `'1.15'`;
        xExpr = `'(iw-iw/zoom)*(1-on/${totalFrames})'`;
        yExpr = `'ih/2-(ih/zoom/2)'`;
      } else if (mov.includes('pan right')) {
        zoomExpr = `'1.15'`;
        xExpr = `'(iw-iw/zoom)*(on/${totalFrames})'`;
        yExpr = `'ih/2-(ih/zoom/2)'`;
      } else if (mov.includes('tilt up')) {
        zoomExpr = `'1.15'`;
        xExpr = `'iw/2-(iw/zoom/2)'`;
        yExpr = `'(ih-ih/zoom)*(1-on/${totalFrames})'`;
      } else if (mov.includes('tilt down')) {
        zoomExpr = `'1.15'`;
        xExpr = `'iw/2-(iw/zoom/2)'`;
        yExpr = `'(ih-ih/zoom)*(on/${totalFrames})'`;
      } else {
        // slow zoom in
        zoomExpr = `'min(zoom+${zoomStep},1.15)'`;
        xExpr = `'iw/2-(iw/zoom/2)'`;
        yExpr = `'ih/2-(ih/zoom/2)'`;
      }
      vf = `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},zoompan=z=${zoomExpr}:x=${xExpr}:y=${yExpr}:d=${totalFrames}:s=${width}x${height}:fps=${fps},format=yuv420p`;
    } else {
      vf = `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,format=yuv420p`;
    }

    const { audioInputArgs, filterComplexArgs, mapArgs } = this.buildAudioMixFfmpegArgs({
      videoInputCount: 1,
      audioPath,
      dialogueAudios,
      durationSec,
      videoFilter: vf,
    });

    const args: string[] = [
      '-nostdin',
      '-y',
      '-thread_queue_size', '512',
      '-loop', '1',
      '-i', imagePath,
      ...audioInputArgs,
      ...filterComplexArgs,
      ...mapArgs,
      '-t', String(durationSec),
      '-r', String(fps),
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-ar', '44100',
      '-ac', '2',
      '-pix_fmt', 'yuv420p',
      outputPath,
    ];

    await this.runTrackedProcess(jobId, ffmpegPath, args);
  }

  /**
   * Renders a clean card scene segment when no image is available
   */
  private async renderCardSceneSegment(options: {
    jobId: string;
    ffmpegPath: string;
    title: string;
    narration: string;
    audioPath: string | null;
    dialogueAudios?: Array<{ path: string; startMs: number; volume?: number }>;
    durationSec: number;
    width: number;
    height: number;
    fps: number;
    outputPath: string;
  }): Promise<void> {
    const {
      jobId,
      ffmpegPath,
      audioPath,
      dialogueAudios = [],
      durationSec,
      width,
      height,
      fps,
      outputPath,
    } = options;

    const { audioInputArgs, filterComplexArgs, mapArgs } = this.buildAudioMixFfmpegArgs({
      videoInputCount: 1,
      audioPath,
      dialogueAudios,
      durationSec,
    });

    const args: string[] = [
      '-nostdin',
      '-y',
      '-thread_queue_size', '512',
      '-f', 'lavfi',
      '-i', `color=c=0x18181b:s=${width}x${height}:d=${durationSec}:r=${fps}`,
      ...audioInputArgs,
      ...filterComplexArgs,
      ...mapArgs,
      '-t', String(durationSec),
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-ar', '44100',
      '-ac', '2',
      '-pix_fmt', 'yuv420p',
      outputPath,
    ];

    await this.runTrackedProcess(jobId, ffmpegPath, args);
  }

  private resolveLocalPath(urlPath: string): string {
    if (urlPath.startsWith('/storage/')) {
      return path.join(process.cwd(), urlPath.replace(/^\//, ''));
    }
    const match = urlPath.match(/\/storage\/(.+)$/);
    if (match) {
      return path.join(process.cwd(), this.storageDir, match[1]);
    }
    return path.resolve(urlPath);
  }
}

