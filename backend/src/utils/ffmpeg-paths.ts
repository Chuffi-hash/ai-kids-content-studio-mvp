// @ts-ignore
import ffmpegStatic from '@ffmpeg-installer/ffmpeg';
// @ts-ignore
import ffprobeStatic from '@ffprobe-installer/ffprobe';

// ffmpeg is often not on PATH on Windows machines; always prefer the bundled binaries.
export const FFMPEG_PATH: string = (ffmpegStatic as any)?.path || 'ffmpeg';
export const FFPROBE_PATH: string = (ffprobeStatic as any)?.path || 'ffprobe';
