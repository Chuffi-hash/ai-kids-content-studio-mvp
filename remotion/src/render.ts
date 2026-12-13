import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { bundle } from '@remotion/bundler';
import { getCompositions, makeCancelSignal, renderMedia } from '@remotion/renderer';
import { dimensions, frames, validateManifest, VideoManifest } from './manifest.js';

export interface RenderRemotionOptions {
  manifest: VideoManifest;
  outputFile: string;
  publicDir?: string;
  onProgress?: (renderedFrames: number, totalFrames: number, progressPct: number) => void;
  concurrency?: number;
  timeoutMs?: number;
}

export interface RenderRemotionResult {
  outputFile: string;
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  durationMs: number;
}

/**
 * Programmatic rendering function for Remotion video export.
 */
export async function renderRemotionVideo(
  options: RenderRemotionOptions
): Promise<RenderRemotionResult> {
  const { manifest: rawManifest, outputFile, publicDir, onProgress, concurrency, timeoutMs = 300000 } = options;
  const manifest = validateManifest(rawManifest);

  const fps = manifest.fps ?? 30;
  const dims = (manifest.width && manifest.height)
    ? { width: manifest.width, height: manifest.height }
    : dimensions(manifest.format, manifest.resolution);
  const width = dims.width;
  const height = dims.height;

  const durationInFrames = manifest.scenes.reduce(
    (n, s) => n + frames(s.durationMs, fps),
    0
  );
  const durationMs = manifest.scenes.reduce((n, s) => n + s.durationMs, 0);

  const entryPoint = fileURLToPath(new URL('./index.ts', import.meta.url));
  const resolvedPublicDir = publicDir
    ? path.resolve(publicDir)
    : path.resolve(path.dirname(entryPoint), '../public');

  // If silentAudioSrc is requested, ensure silent audio asset exists in public directory
  if (manifest.silentAudioSrc) {
    await fs.mkdir(resolvedPublicDir, { recursive: true });
    const silentPath = path.join(resolvedPublicDir, manifest.silentAudioSrc);
    if (!(await fs.stat(silentPath).catch(() => null))?.isFile()) {
      const sampleRate = 44100;
      const dataSize = sampleRate * 2 * 2;
      const silence = Buffer.alloc(44 + dataSize);
      silence.write('RIFF', 0);
      silence.writeUInt32LE(36 + dataSize, 4);
      silence.write('WAVE', 8);
      silence.write('fmt ', 12);
      silence.writeUInt32LE(16, 16);
      silence.writeUInt16LE(1, 20);
      silence.writeUInt16LE(2, 22);
      silence.writeUInt32LE(sampleRate, 24);
      silence.writeUInt32LE(sampleRate * 4, 28);
      silence.writeUInt16LE(4, 32);
      silence.writeUInt16LE(16, 34);
      silence.write('data', 36);
      silence.writeUInt32LE(dataSize, 40);
      await fs.writeFile(silentPath, silence);
    }
  }

  // Bundle the Remotion composition
  const serveUrl = await bundle({
    entryPoint,
    publicDir: resolvedPublicDir,
    webpackOverride: (config) => ({
      ...config,
      resolve: {
        ...config.resolve,
        extensions: ['.ts', '.tsx', '.js', '.jsx', '.json'],
      },
    }),
  });

  const resolvedBrowser = (() => {
    const candidates = [
      process.env.PUPPETEER_EXECUTABLE_PATH,
      process.env.CHROME_PATH,
      process.env.CHROME_BIN,
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      '/usr/bin/google-chrome',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ].filter(Boolean) as string[];
    for (const c of candidates) {
      if (fsSync.existsSync(c)) {
        return c;
      }
    }
    return undefined;
  })();

  const { cancelSignal, cancel } = makeCancelSignal();

  try {
    // Manifests embed images and audio as data URIs, so each tab needs well over Remotion's default 30s to load.
    const pageTimeoutMs = Number(process.env.REMOTION_PAGE_TIMEOUT_MS) || 120000;
    const compositions = await getCompositions(serveUrl, {
      inputProps: { manifest },
      browserExecutable: resolvedBrowser,
      timeoutInMilliseconds: pageTimeoutMs,
    });
    const composition = compositions.find((c) => c.id === 'StoryVideo');
    if (!composition) throw new Error('StoryVideo composition not found');

    const absOutput = path.resolve(outputFile);
    await fs.mkdir(path.dirname(absOutput), { recursive: true });

    // Resource-safe concurrency: env override, else bounded by CPU (leave headroom for ffmpeg) and by free
    // memory, since every tab holds the whole manifest with its embedded media.
    const memoryBoundTabs = Math.floor(os.freemem() / (1.5 * 1024 ** 3));
    const safeConcurrency =
      concurrency
      || (process.env.REMOTION_CONCURRENCY ? Number(process.env.REMOTION_CONCURRENCY) : 0)
      || Math.max(1, Math.min(8, os.cpus().length - 4, memoryBoundTabs));
    process.stdout.write(`REMOTION_CONCURRENCY:${safeConcurrency}\n`);

    let timer: NodeJS.Timeout | null = null;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        try {
          cancel();
        } catch {
          // ignore error on cancel
        }
        reject(new Error(`Remotion render timed out after ${timeoutMs / 1000}s`));
      }, timeoutMs);
    });

    const renderPromise = renderMedia({
      serveUrl,
      browserExecutable: resolvedBrowser,
      composition: {
        ...composition,
        fps,
        width,
        height,
        durationInFrames,
      },
      codec: 'h264',
      audioCodec: 'aac',
      // veryfast preset + CRF 23 gives 3–4× smaller file with no visible quality loss on still-image montage.
      x264Preset: 'veryfast',
      crf: 23,
      outputLocation: absOutput,
      inputProps: { manifest },
      cancelSignal,
      concurrency: safeConcurrency,
      timeoutInMilliseconds: pageTimeoutMs,
      chromiumOptions: {
        disableWebSecurity: true,
        ignoreCertificateErrors: true,
      },
      onProgress: ({ renderedFrames, progress }) => {
        const pct = Math.round((progress ?? (renderedFrames / durationInFrames)) * 100);
        process.stdout.write(`REMOTION_PROGRESS:${pct}\n`);
        if (onProgress) {
          onProgress(renderedFrames, durationInFrames, pct);
        }
      },
    });

    try {
      await Promise.race([renderPromise, timeoutPromise]);
    } catch (err) {
      try {
        cancel();
      } catch {
        // ignore
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }

    return {
      outputFile: absOutput,
      width,
      height,
      fps,
      durationInFrames,
      durationMs,
    };
  } finally {
    // Cleanup temporary bundled directory if bundle was created in temp
    if (serveUrl && serveUrl.startsWith('file://')) {
      try {
        const bundleDir = path.dirname(fileURLToPath(serveUrl));
        await fs.rm(bundleDir, { recursive: true, force: true }).catch(() => {});
      } catch {
        // ignore
      }
    }
  }
}

// CLI entrypoint
async function main() {
  const [manifestFile, outputFile, publicDirArg] = process.argv.slice(2);
  if (!manifestFile || !outputFile) {
    console.error('Usage: render <manifest.json> <output.mp4> [public-assets-directory]');
    process.exit(1);
  }

  const rawJson = await fs.readFile(manifestFile, 'utf8');
  const manifest = JSON.parse(rawJson);
  const publicDir = publicDirArg ? path.resolve(publicDirArg) : undefined;

  console.log(`Starting Remotion render for ${outputFile}...`);
  const timeoutMs = process.env.REMOTION_RENDER_TIMEOUT_MS
    ? Number(process.env.REMOTION_RENDER_TIMEOUT_MS)
    : 600000;
  const result = await renderRemotionVideo({
    manifest,
    outputFile,
    publicDir,
    timeoutMs,
    onProgress: (rendered, total, pct) => {
      console.log(`[PROGRESS] ${rendered} ${total} ${pct}`);
      if (rendered % 15 === 0 || rendered === total) {
        console.log(`Rendering progress: ${rendered}/${total} frames (${pct}%)`);
      }
    },
  });

  console.log(
    `Rendered ${result.outputFile} (${result.width}x${result.height}, ${result.fps}fps, ${result.durationInFrames} frames)`
  );
}

main().catch((error) => {
  console.error('[RemotionRenderer] Render failed:', error);
  process.exitCode = 1;
});
