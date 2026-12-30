import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { spawn, execFile } from 'child_process';
// @ts-ignore
import ffmpegStatic from '@ffmpeg-installer/ffmpeg';
// @ts-ignore
import ffprobeStatic from '@ffprobe-installer/ffprobe';
import { RemotionManifest, RemotionManifestAdapter } from './remotion-manifest.adapter.js';
import { RemotionRenderQueue } from './remotion-render-queue.js';
import { verifyRemotionRenderParity, type RenderParityCheck } from './remotion-render-parity.js';

const execFileAsync = promisify(execFile);

export interface RemotionRenderJobOptions {
  jobId: string;
  story: any;
  scenes: any[];
  resolution?: '720p' | '1080p';
  fps?: number;
  format?: '16:9' | '9:16' | '1:1' | '4:5' | 'custom';
  backgroundMusic?: string | null;
  musicVolume?: number;
  selectedSceneIds?: string[];
  targetDurationSec?: number;
  templateId?: string;
  subtitleTheme?: 'classic' | 'karaoke' | 'speech-bubble' | 'minimal' | 'bold' | 'cinematic-serif';
  branding?: any;
  finalOutputPath: string;
  onProgress?: (progress: number, stage: string) => void;
}

export interface RemotionRenderResult {
  outputPath: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  parityCheck: RenderParityCheck;
  /** Things the viewer will miss in the finished video. */
  warnings: string[];
}

export class RemotionRenderService {
  private remotionDir: string;
  private tempDir: string;
  private storageDir: string;
  private adapter: RemotionManifestAdapter;
  private activeProcesses = new Map<string, () => Promise<void>>();
  private cancelledJobs = new Set<string>();

  constructor(options?: { remotionDir?: string; tempDir?: string; storageDir?: string }) {
    if (options?.remotionDir) {
      this.remotionDir = options.remotionDir;
    } else {
      const candidate1 = path.resolve(process.cwd(), 'remotion');
      const candidate2 = path.resolve(process.cwd(), '../remotion');
      this.remotionDir = fs.existsSync(candidate1) ? candidate1 : candidate2;
    }

    const storageDir = options?.storageDir || process.env.STORAGE_DIR || './storage';
    this.storageDir = storageDir;
    this.tempDir = options?.tempDir || path.join(process.cwd(), storageDir, 'temp');
    this.adapter = new RemotionManifestAdapter();

    if (!fs.existsSync(this.tempDir)) {
      fs.mkdirSync(this.tempDir, { recursive: true });
    }
  }

  /**
   * Cancels a running Remotion render or removes it from queue if queued.
   */
  public async cancelJob(jobId: string): Promise<boolean> {
    this.cancelledJobs.add(jobId);
    const queueCancelled = RemotionRenderQueue.getInstance().cancel(jobId);
    const killer = this.activeProcesses.get(jobId);
    if (killer) {
      try {
        await killer();
      } catch (err) {
        console.warn(`[RemotionRender] Error cancelling process for job ${jobId}:`, err);
      }
      this.activeProcesses.delete(jobId);
    }

    // Clean up temporary files on cancellation
    const jobTempDir = path.join(this.tempDir, `remotion-export-${jobId}`);
    try {
      await fs.promises.rm(jobTempDir, { recursive: true, force: true }).catch(() => {});
    } catch {
      // ignore
    }

    // Schedule safe cleanup if the job was cancelled while queued or idle
    if (queueCancelled || !killer) {
      setTimeout(() => {
        this.cancelledJobs.delete(jobId);
      }, 5000).unref?.();
    }

    return Boolean(killer || queueCancelled);
  }

  public isJobCancelled(jobId: string): boolean {
    return this.cancelledJobs.has(jobId);
  }

  private resolveLocalPath(urlOrPath: string): string {
    if (urlOrPath.startsWith('/storage/')) {
      const rel = urlOrPath.replace(/^\/storage\//, '');
      return path.resolve(process.cwd(), this.storageDir, rel);
    }
    return path.resolve(urlOrPath);
  }

  /**
   * Renders a complete story into MP4 video using the Remotion React engine.
   * Execution is managed by RemotionRenderQueue to ensure resource-safe concurrency.
   */
  public async renderStoryExport(options: RemotionRenderJobOptions): Promise<RemotionRenderResult> {
    const queue = RemotionRenderQueue.getInstance();
    return queue.enqueue({
      jobId: options.jobId,
      onQueuePositionChange: (pos, total) => {
        options.onProgress?.(0, `Queued for Remotion render (position ${pos} of ${total})...`);
      },
      task: async () => {
        try {
          return await this.executeRenderStoryExport(options);
        } finally {
          // Delay cleanup of cancelledJobs so that all in-flight cancellation checks,
          // process cleanups, and rejection handlers have settled before removing the marker.
          if (this.cancelledJobs.has(options.jobId)) {
            setTimeout(() => {
              this.cancelledJobs.delete(options.jobId);
            }, 5000).unref?.();
          }
        }
      },
    });
  }

  /**
   * Executes the actual Remotion render job, followed by broadcast audio mastering.
   */
  private async executeRenderStoryExport(options: RemotionRenderJobOptions): Promise<RemotionRenderResult> {
    const {
      jobId,
      story,
      scenes,
      resolution = '720p',
      fps = 30,
      format = '16:9',
      backgroundMusic,
      musicVolume = 0.2,
      selectedSceneIds,
      targetDurationSec,
      templateId,
      subtitleTheme,
      finalOutputPath,
      onProgress,
    } = options;

    onProgress?.(5, 'Building Remotion animation manifest...');

    // Resolve channel branding if not explicitly provided
    const storyId = story.storyId || story.id;
    let resolvedBranding = options.branding;
    if (!resolvedBranding && storyId) {
      try {
        const { BrandingService } = await import('../branding/branding.service.js');
        resolvedBranding = await new BrandingService().getBrandingConfig(storyId);
      } catch (bErr) {
        console.warn('[RemotionRender] Notice loading branding for story:', bErr);
      }
    }

    // 1. Build and validate manifest (exclude music from Remotion so speech can be ducked in mastering)
    const manifest: RemotionManifest = await this.adapter.buildManifest(
      story,
      scenes,
      {
        resolution,
        fps,
        format,
        backgroundMusic,
        musicVolume,
        selectedSceneIds,
        targetDurationSec,
        templateId,
        subtitleTheme,
        branding: resolvedBranding,
        embedBase64Images: true,
        embedBase64Audio: true,
        excludeMusicFromRemotion: true,
      }
    );

    // 2. Prepare temp working directory and write manifest.json
    const jobTempDir = path.join(this.tempDir, `remotion-export-${jobId}`);
    await fs.promises.mkdir(jobTempDir, { recursive: true });
    const manifestPath = path.join(jobTempDir, 'manifest.json');
    await fs.promises.writeFile(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');

    const tempOutputPath = path.join(jobTempDir, 'rendered-remotion.mp4');
    const masteredOutputPath = path.join(jobTempDir, 'mastered.mp4');

    try {
      onProgress?.(10, 'Initializing Remotion frame renderer...');

      // 3. Spawn Remotion render process with resource-safe settings and progress streaming
      await this.executeRemotionProcess({
        jobId,
        manifestPath,
        outputPath: tempOutputPath,
        onProgress: (rendered, total, pct) => {
          // Map 0-100% of frame rendering to 10-80% of job progress
          const overallPct = Math.round(10 + pct * 0.70);
          onProgress?.(
            overallPct,
            `Rendering frames with Remotion (frame ${rendered}/${total} — ${pct}%)...`
          );
        },
      });

      onProgress?.(85, 'Mastering audio and mixing soundtrack...');

      const ffmpegPath = (ffmpegStatic as any)?.path || 'ffmpeg';
      const ffprobePath = (ffprobeStatic as any)?.path || 'ffprobe';

      // Probe Remotion rendered video to inspect audio streams
      const { stdout: remotionProbeStdout } = await execFileAsync(ffprobePath, [
        '-v', 'error',
        '-show_entries', 'format=duration:stream=codec_type,codec_name',
        '-of', 'json',
        tempOutputPath,
      ]);
      const remotionProbe = JSON.parse(remotionProbeStdout);
      const hasSpeechAudio = Boolean(
        remotionProbe.streams?.some((s: any) => s.codec_type === 'audio')
      );
      const renderedDurationSec = Number(remotionProbe.format?.duration) || 0;
      const songFilters = buildSongFilters({
        musicStartMs: manifest.musicStartMs,
        musicFadeOutMs: manifest.musicFadeOutMs,
        durationSec: renderedDurationSec,
      });

      // Resolve background music path if specified and not muted (volume > 0)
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
          } else {
            const candidateWav = path.join(process.cwd(), this.storageDir, 'music', `${backgroundMusic}.wav`);
            if (fs.existsSync(candidateWav)) {
              musicPath = candidateWav;
            }
          }
        }
      }

      if (musicPath && fs.existsSync(musicPath) && hasSpeechAudio && normalizedMusicVolume > 0) {
        // Case A: Both speech audio and background music exist -> Sidechain ducking + -16 LUFS loudnorm
        const effectiveMusicVol = normalizedMusicVolume;
        const duckingFilter = [
          `[0:a]aresample=44100,aformat=channel_layouts=stereo,volume=1.0,asplit=2[speech_main][speech_sc_raw]`,
          `[speech_sc_raw]aformat=channel_layouts=stereo[speech_sc]`,
          `[1:a]${songFilters.head}aresample=44100,aformat=channel_layouts=stereo,volume=${effectiveMusicVol.toFixed(2)}[bgm_in]`,
          `[bgm_in][speech_sc]sidechaincompress=threshold=0.03:ratio=4:attack=50:release=400[bgm_ducked]`,
          `[speech_main][bgm_ducked]amix=inputs=2:duration=first:dropout_transition=2,volume=1.5,aformat=channel_layouts=stereo,loudnorm=I=-16:TP=-1.5:LRA=11${songFilters.tail}[aout]`,
        ].join(';');

        await this.executeFfmpegMastering(jobId, ffmpegPath, [
          '-nostdin',
          '-y',
          '-thread_queue_size', '512',
          '-i', tempOutputPath,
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
          masteredOutputPath,
        ]);
      } else if (musicPath && fs.existsSync(musicPath) && !hasSpeechAudio && normalizedMusicVolume > 0) {
        // Case B: Background music only -> normalise BGM to -16 LUFS
        const effectiveMusicVol = normalizedMusicVolume;
        await this.executeFfmpegMastering(jobId, ffmpegPath, [
          '-nostdin',
          '-y',
          '-thread_queue_size', '512',
          '-i', tempOutputPath,
          '-thread_queue_size', '512',
          '-stream_loop', '-1',
          '-i', musicPath,
          '-filter_complex', `[1:a]${songFilters.head}aresample=44100,aformat=channel_layouts=stereo,volume=${effectiveMusicVol.toFixed(2)},loudnorm=I=-16:TP=-1.5:LRA=11${songFilters.tail}[aout]`,
          '-map', '0:v',
          '-map', '[aout]',
          '-c:v', 'copy',
          '-c:a', 'aac',
          '-b:a', '192k',
          '-ar', '44100',
          '-shortest',
          masteredOutputPath,
        ]);
      } else if (hasSpeechAudio) {
        // Case C: Speech audio only -> normalise speech to broadcast -16 LUFS
        await this.executeFfmpegMastering(jobId, ffmpegPath, [
          '-nostdin',
          '-y',
          '-thread_queue_size', '512',
          '-i', tempOutputPath,
          '-filter_complex', '[0:a]aresample=44100,aformat=channel_layouts=stereo,loudnorm=I=-16:TP=-1.5:LRA=11[aout]',
          '-map', '0:v',
          '-map', '[aout]',
          '-c:v', 'copy',
          '-c:a', 'aac',
          '-b:a', '192k',
          '-ar', '44100',
          masteredOutputPath,
        ]);
      } else {
        // Case D: No speech audio and no music -> synthesize silent AAC track so output always has audio stream
        await this.executeFfmpegMastering(jobId, ffmpegPath, [
          '-nostdin',
          '-y',
          '-thread_queue_size', '512',
          '-i', tempOutputPath,
          '-f', 'lavfi',
          '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
          '-map', '0:v',
          '-map', '1:a',
          '-c:v', 'copy',
          '-c:a', 'aac',
          '-b:a', '192k',
          '-ar', '44100',
          '-shortest',
          masteredOutputPath,
        ]);
      }

      if (this.cancelledJobs.has(jobId)) {
        throw new Error(`Remotion render job ${jobId} was cancelled before validation`);
      }

      onProgress?.(92, 'Validating rendered video streams with ffprobe...');

      // 4. Verify rendered video with ffprobe
      const finalToValidate = fs.existsSync(masteredOutputPath) ? masteredOutputPath : tempOutputPath;
      const { stdout: probeStdout } = await execFileAsync(ffprobePath, [
        '-v', 'error',
        '-show_entries', 'format=duration:stream=codec_type,codec_name,width,height,duration,avg_frame_rate,r_frame_rate',
        '-of', 'json',
        finalToValidate,
      ]);

      const probe = JSON.parse(probeStdout);
      const videoStream = probe.streams?.find((s: any) => s.codec_type === 'video');
      const audioStream = probe.streams?.find((s: any) => s.codec_type === 'audio');
      const hasVideoStream = Boolean(videoStream && (videoStream.codec_name === 'h264' || videoStream.codec_name === 'avc1'));
      const hasAudioStream = Boolean(audioStream && audioStream.codec_name === 'aac');
      const videoStreamDurationSec = Number.parseFloat(String(videoStream?.duration || ''));
      const outputDurationSec = Number.isFinite(videoStreamDurationSec) && videoStreamDurationSec > 0
        ? videoStreamDurationSec
        : Number.parseFloat(probe.format?.duration || '0');

      if (!hasVideoStream || !hasAudioStream || !Number.isFinite(outputDurationSec) || outputDurationSec <= 0) {
        throw new Error(
          `Remotion export validation failed: invalid or unplayable MP4 generated (duration: ${outputDurationSec}s, video: ${hasVideoStream}, audio: ${hasAudioStream})`
        );
      }

      const frameRateParts = String(videoStream.avg_frame_rate || videoStream.r_frame_rate || '').split('/');
      const frameRateNumerator = Number(frameRateParts[0]);
      const frameRateDenominator = frameRateParts.length > 1 ? Number(frameRateParts[1]) : 1;
      const actualFrameRate = Number.isFinite(frameRateNumerator)
        && Number.isFinite(frameRateDenominator)
        && frameRateDenominator > 0
        ? frameRateNumerator / frameRateDenominator
        : 0;
      const parityCheck = verifyRemotionRenderParity({
        format: manifest.format,
        resolution: manifest.resolution,
        fps,
        scenes: manifest.scenes,
        actualWidth: Number(videoStream.width),
        actualHeight: Number(videoStream.height),
        actualFrameRate,
        actualDurationSec: outputDurationSec,
      });

      if (!parityCheck.passed) {
        console.error('[RemotionRender] Export parity check failed:', parityCheck.warnings);
      }

      if (this.cancelledJobs.has(jobId)) {
        throw new Error(`Remotion render job ${jobId} was cancelled before final export copying`);
      }

      onProgress?.(96, 'Moving final video to exports storage...');

      // 5. Move mastered file to final destination
      await fs.promises.mkdir(path.dirname(finalOutputPath), { recursive: true });
      await fs.promises.copyFile(finalToValidate, finalOutputPath);

      return {
        outputPath: finalOutputPath,
        width: videoStream.width,
        height: videoStream.height,
        fps,
        durationSec: outputDurationSec,
        parityCheck,
        warnings: (manifest.validationWarnings || []).filter((w) => w.code === 'OVERLAY_UNAVAILABLE').map((w) => w.message),
      };
    } finally {
      this.activeProcesses.delete(jobId);
      // 6. Clean up temporary directory and ensure no output exists if cancelled
      try {
        await fs.promises.rm(jobTempDir, { recursive: true, force: true }).catch(() => {});
        if (this.cancelledJobs.has(jobId) && fs.existsSync(finalOutputPath)) {
          await fs.promises.unlink(finalOutputPath).catch(() => {});
        }
      } catch (cleanupErr) {
        console.warn(`[RemotionRender] Failed to clean up temp dir ${jobTempDir}:`, cleanupErr);
      }
    }
  }

  /**
   * Executes an FFmpeg audio mastering process with cancellation tracking.
   * If the job is cancelled while FFmpeg is running, the process tree is terminated immediately.
   */
  private executeFfmpegMastering(jobId: string, ffmpegPath: string, args: string[]): Promise<void> {
    if (this.cancelledJobs.has(jobId)) {
      return Promise.reject(new Error(`Remotion render job ${jobId} was cancelled before audio mastering`));
    }

    return new Promise((resolve, reject) => {
      const proc = spawn(ffmpegPath, args, { windowsHide: true });
      let stderrOutput = '';

      const killFfmpeg = async () => {
        try {
          proc.kill('SIGKILL');
        } catch {}
        try {
          if (process.platform === 'win32') {
            await execFileAsync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { timeout: 1500 }).catch(() => {});
          } else {
            proc.kill('SIGKILL');
          }
        } catch {
          // ignore
        }
      };

      this.activeProcesses.set(jobId, killFfmpeg);

      proc.stderr.on('data', (chunk: Buffer) => {
        stderrOutput += chunk.toString();
      });

      proc.on('error', (err) => {
        this.activeProcesses.delete(jobId);
        reject(err);
      });

      proc.on('close', (code) => {
        this.activeProcesses.delete(jobId);
        if (this.cancelledJobs.has(jobId)) {
          reject(new Error(`Remotion render job ${jobId} was cancelled during audio mastering`));
        } else if (code === 0) {
          resolve();
        } else {
          reject(new Error(`FFmpeg audio mastering failed with exit code ${code}: ${stderrOutput.slice(-400)}`));
        }
      });
    });
  }

  /**
   * Spawns Remotion CLI renderer in the remotion directory and streams progress.
   * Enforces process timeout and terminates complete process trees on Windows and Linux.
   */
  private executeRemotionProcess(options: {
    jobId: string;
    manifestPath: string;
    outputPath: string;
    onProgress?: (rendered: number, total: number, pct: number) => void;
  }): Promise<void> {
    const { jobId, manifestPath, outputPath, onProgress } = options;
    if (this.cancelledJobs.has(jobId)) {
      return Promise.reject(new Error(`Remotion render job ${jobId} was cancelled before execution`));
    }

    return new Promise((resolve, reject) => {
      const isWin = process.platform === 'win32';
      const localTsxCmd = path.resolve(this.remotionDir, 'node_modules', '.bin', isWin ? 'tsx.cmd' : 'tsx');
      const cmd = fs.existsSync(localTsxCmd) ? localTsxCmd : (isWin ? 'npx.cmd' : 'npx');
      const args = fs.existsSync(localTsxCmd)
        ? ['src/render.ts', manifestPath, outputPath]
        : ['tsx', 'src/render.ts', manifestPath, outputPath];
      const timeoutMs = Number(process.env.REMOTION_RENDER_TIMEOUT_MS) || 600000;

      console.log(`[RemotionRender] Spawning: ${cmd} ${args.join(' ')} in ${this.remotionDir}`);

      const proc = spawn(cmd, args, {
        cwd: this.remotionDir,
        shell: isWin,
        env: {
          ...process.env,
          NODE_ENV: 'production',
          REMOTION_RENDER_TIMEOUT_MS: String(timeoutMs),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let isDone = false;
      let stderrOutput = '';

      const killProcessTree = async () => {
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
          // ignore error if process already exited
        }
      };

      this.activeProcesses.set(jobId, killProcessTree);

      const timer = setTimeout(async () => {
        if (isDone) return;
        isDone = true;
        this.activeProcesses.delete(jobId);
        console.error(`[RemotionRender] Process timed out after ${timeoutMs}ms. Killing process tree...`);
        await killProcessTree();
        reject(new Error(`Remotion render process timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      proc.stdout.on('data', (chunk: Buffer) => {
        const text = chunk.toString();
        const lines = text.split('\n');
        for (const line of lines) {
          const match = line.match(/\[PROGRESS\]\s+(\d+)\s+(\d+)\s+(\d+)/);
          if (match && onProgress) {
            const rendered = parseInt(match[1], 10);
            const total = parseInt(match[2], 10);
            const pct = parseInt(match[3], 10);
            onProgress(rendered, total, pct);
          }
        }
      });

      proc.stderr.on('data', (chunk: Buffer) => {
        stderrOutput += chunk.toString();
      });

      proc.on('error', async (err) => {
        if (isDone) return;
        isDone = true;
        clearTimeout(timer);
        this.activeProcesses.delete(jobId);
        await killProcessTree();
        reject(new Error(`Failed to spawn Remotion render process: ${err.message}`));
      });

      proc.on('close', async (code) => {
        if (isDone) return;
        isDone = true;
        clearTimeout(timer);
        this.activeProcesses.delete(jobId);
        if (this.cancelledJobs.has(jobId)) {
          reject(new Error(`Remotion render job ${jobId} was cancelled during execution`));
        } else if (code === 0) {
          resolve();
        } else {
          await killProcessTree();
          reject(
            new Error(
              `Remotion render process exited with code ${code}. Stderr (last 6000 chars): ${stderrOutput.slice(-6000)}`
            )
          );
        }
      });
    });
  }
}

/**
 * ffmpeg filter pieces for the song track (input is looped with -stream_loop -1).
 * head: skip to the song start point. tail: cut to the video length and fade out.
 */
export function buildSongFilters(opts: {
  musicStartMs?: number;
  musicFadeOutMs?: number;
  durationSec?: number;
}): { head: string; tail: string } {
  const start = Number(opts.musicStartMs);
  const head = Number.isFinite(start) && start > 0
    ? `atrim=start=${(start / 1000).toFixed(3)},asetpts=PTS-STARTPTS,`
    : '';
  const duration = Number(opts.durationSec);
  const fadeSec = Math.max(0, Number(opts.musicFadeOutMs) || 0) / 1000;
  let tail = '';
  if (Number.isFinite(duration) && duration > 0) {
    tail += `,atrim=0:${duration.toFixed(3)}`;
    if (fadeSec > 0) {
      const d = Math.min(fadeSec, duration);
      tail += `,afade=t=out:st=${Math.max(0, duration - d).toFixed(3)}:d=${d.toFixed(3)}`;
    }
  }
  return { head, tail };
}
