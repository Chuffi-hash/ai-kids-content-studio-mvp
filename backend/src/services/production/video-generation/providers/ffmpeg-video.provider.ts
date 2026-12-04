import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { promisify } from 'util';
import { execFile } from 'child_process';
// @ts-ignore
import ffmpegStatic from '@ffmpeg-installer/ffmpeg';
// @ts-ignore
import ffprobeStatic from '@ffprobe-installer/ffprobe';
import { VideoGenerationProvider, VideoGenerationInput, VideoGenerationOutput } from '../video-generation.provider.js';

const execFileAsync = promisify(execFile);

function resolveVideoDimensions(resolution?: string): { width: number; height: number } {
  const normalized = String(resolution || '1280x720').trim().toLowerCase();
  const presets: Record<string, { width: number; height: number }> = {
    '720p': { width: 1280, height: 720 },
    '1080p': { width: 1920, height: 1080 },
    '16:9': { width: 1280, height: 720 },
    '9:16': { width: 720, height: 1280 },
    '1:1': { width: 720, height: 720 },
    '4:5': { width: 720, height: 900 },
  };
  const preset = presets[normalized];
  if (preset) return preset;

  const match = normalized.match(/^(\\d{2,5})\\s*[x×]\\s*(\\d{2,5})$/);
  if (!match) throw new Error('Video resolution must be 720p, 1080p, an aspect ratio, or WIDTHxHEIGHT.');
  const width = Math.floor(Number(match[1]) / 2) * 2;
  const height = Math.floor(Number(match[2]) / 2) * 2;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 64 || height < 64 || width > 4096 || height > 4096) {
    throw new Error('Video dimensions must be even values between 64 and 4096 pixels.');
  }
  return { width, height };
}

export class FFmpegVideoProvider implements VideoGenerationProvider {
  private storageDir: string;
  private videosDir: string;

  constructor() {
    this.storageDir = process.env.STORAGE_DIR || './storage';
    this.videosDir = path.join(process.cwd(), this.storageDir, 'videos');
    if (!fs.existsSync(this.videosDir)) {
      fs.mkdirSync(this.videosDir, { recursive: true });
    }
  }

  public static buildZoompanFilter(options: {
    cameraMovement?: string;
    cameraDirection?: string;
    totalFrames: number;
    fps?: number;
    width?: number;
    height?: number;
  }): { zoomExpr: string; xExpr: string; yExpr: string; vf: string } {
    const fps = options.fps || 30;
    const totalFrames = Math.max(1, Math.round(options.totalFrames));
    const width = Math.max(64, Math.floor((options.width || 1280) / 2) * 2);
    const height = Math.max(64, Math.floor((options.height || 720) / 2) * 2);
    const zoomStep = (0.15 / totalFrames).toFixed(6);
    const mov = (options.cameraMovement || '').toLowerCase();
    const cameraDirection = options.cameraDirection;

    let zoomExpr: string;
    let xExpr: string;
    let yExpr: string;

    if (mov.includes('static') || mov.includes('no movement')) {
      zoomExpr = `'1.0'`;
      xExpr = `'iw/2-(iw/zoom/2)'`;
      yExpr = `'ih/2-(ih/zoom/2)'`;
    } else if (mov.includes('zoom out')) {
      zoomExpr = `'max(1.15-${zoomStep}*on,1.0)'`;
      xExpr = `'iw/2-(iw/zoom/2)'`;
      yExpr = `'ih/2-(ih/zoom/2)'`;
    } else if (mov.includes('zoom in')) {
      zoomExpr = `'min(zoom+${zoomStep},1.15)'`;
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
    } else if (cameraDirection && cameraDirection.toLowerCase().includes('pan left-to-right')) {
      zoomExpr = `'1.1'`;
      xExpr = `'(iw-iw/zoom)*(on/${totalFrames})'`;
      yExpr = `'ih/2-(ih/zoom/2)'`;
    } else if (cameraDirection && cameraDirection.toLowerCase().includes('low angle')) {
      zoomExpr = `'1.12'`;
      xExpr = `'iw/2-(iw/zoom/2)'`;
      yExpr = `'(ih-ih/zoom)*(1-on/${totalFrames})'`;
    } else if (cameraDirection && cameraDirection.toLowerCase().includes('high angle')) {
      zoomExpr = `'1.12'`;
      xExpr = `'iw/2-(iw/zoom/2)'`;
      yExpr = `'(ih-ih/zoom)*(on/${totalFrames})'`;
    } else {
      zoomExpr = `'min(zoom+${zoomStep},1.15)'`;
      xExpr = `'iw/2-(iw/zoom/2)'`;
      yExpr = `'ih/2-(ih/zoom/2)'`;
    }

    const vf = `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},zoompan=z=${zoomExpr}:x=${xExpr}:y=${yExpr}:d=${totalFrames}:s=${width}x${height}:fps=${fps},format=yuv420p`;
    return { zoomExpr, xExpr, yExpr, vf };
  }

  async generateVideo(input: VideoGenerationInput): Promise<VideoGenerationOutput> {
    const { imageUrl, duration = 4, audioUrl, cameraDirection, cameraMovement } = input;

    if (!imageUrl) {
      throw new Error('FFmpegVideoProvider: imageUrl is required to render a video clip');
    }

    const { width, height } = resolveVideoDimensions(input.resolution);
    const fps = input.fps ?? 30;
    if (!Number.isInteger(fps) || fps < 1 || fps > 60) {
      throw new Error('FFmpegVideoProvider: fps must be an integer between 1 and 60');
    }
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new Error('FFmpegVideoProvider: duration must be a positive finite number');
    }
    const clipDuration = Math.max(1.5, Math.min(60, duration));

    // Resolve local image path
    let localImagePath = '';
    let temporaryImagePath: string | null = null;
    if (imageUrl.startsWith('/storage/')) {
      localImagePath = path.join(process.cwd(), imageUrl.replace(/^\//, ''));
    } else if (imageUrl.startsWith('http://') || imageUrl.startsWith('https://')) {
      const storageMatch = imageUrl.match(/\/storage\/(.+)$/);
      if (storageMatch) {
        localImagePath = path.join(process.cwd(), this.storageDir, storageMatch[1]);
      } else {
        const res = await fetch(imageUrl);
        if (!res.ok) {
          throw new Error(`Failed to fetch remote image from ${imageUrl}`);
        }
        const buffer = Buffer.from(await res.arrayBuffer());
        const tempFilename = `temp-img-${randomUUID()}.img`;
        localImagePath = path.join(this.videosDir, tempFilename);
        temporaryImagePath = localImagePath;
        await fs.promises.writeFile(localImagePath, buffer);
      }
    } else {
      localImagePath = path.resolve(imageUrl);
    }

    if (!fs.existsSync(localImagePath)) {
      throw new Error(`Source image file does not exist at path: ${localImagePath}`);
    }

    // Resolve local audio path if provided
    let localAudioPath: string | null = null;
    if (audioUrl) {
      if (audioUrl.startsWith('/storage/')) {
        const p = path.join(process.cwd(), audioUrl.replace(/^\//, ''));
        if (fs.existsSync(p)) localAudioPath = p;
      } else if (audioUrl.startsWith('http://') || audioUrl.startsWith('https://')) {
        const match = audioUrl.match(/\/storage\/(.+)$/);
        if (match) {
          const p = path.join(process.cwd(), this.storageDir, match[1]);
          if (fs.existsSync(p)) localAudioPath = p;
        }
      } else if (fs.existsSync(path.resolve(audioUrl))) {
        localAudioPath = path.resolve(audioUrl);
      }
    }

    const outputFilename = `scene-clip-${randomUUID()}.mp4`;
    const outputPath = path.join(this.videosDir, outputFilename);

    const ffmpegPath = ffmpegStatic?.path || 'ffmpeg';
    const totalFrames = Math.max(fps, Math.round(clipDuration * fps));

    console.log(`[FFmpegVideoProvider] Rendering Ken Burns clip from image: ${localImagePath} -> ${outputPath} (${clipDuration}s)`);


    const { vf } = FFmpegVideoProvider.buildZoompanFilter({
      cameraMovement,
      cameraDirection,
      totalFrames,
      fps,
      width,
      height,
    });

    const args: string[] = ['-y', '-i', localImagePath];

    if (localAudioPath) {
      args.push('-i', localAudioPath);
    } else {
      // Silent stereo fallback stream
      args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
    }

    args.push(
      '-vf', vf,
      '-t', String(clipDuration),
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-ar', '44100',
      '-ac', '2',
      '-movflags', '+faststart',
      outputPath
    );

    try {
      await execFileAsync(ffmpegPath, args);
      console.log(`[FFmpegVideoProvider] Successfully rendered ${outputFilename}`);
    } catch (err: any) {
      console.error(`[FFmpegVideoProvider] FFmpeg render error:`, err);
      if (temporaryImagePath) await fs.promises.unlink(temporaryImagePath).catch(() => {});
      throw new Error(`Video rendering failed: ${err.message || String(err)}`);
    }

    // Verify output with ffprobe to determine exact duration
    let actualDuration = clipDuration;
    try {
      const { stdout } = await execFileAsync(ffprobeStatic?.path || 'ffprobe', [
        '-v', 'error',
        '-show_entries', 'format=duration',
        '-of', 'json',
        outputPath,
      ]);
      const probe = JSON.parse(stdout);
      actualDuration = parseFloat(probe.format?.duration || String(clipDuration));
    } catch (probeErr) {
      console.warn('[FFmpegVideoProvider] FFprobe failed to verify duration:', probeErr);
    } finally {
      if (temporaryImagePath) await fs.promises.unlink(temporaryImagePath).catch(() => {});
    }

    return {
      url: `/storage/videos/${outputFilename}`,
      duration: actualDuration,
      motionType: 'ken-burns',
      provider: 'ffmpeg',
    };
  }
}


