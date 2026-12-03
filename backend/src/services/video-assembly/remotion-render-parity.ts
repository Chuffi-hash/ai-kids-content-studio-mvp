export interface RemotionOutputDimensions {
  width: number;
  height: number;
}

export interface RenderParityCheck {
  passed: boolean;
  expected: { width: number; height: number; fps: number; durationSec: number };
  actual: { width: number; height: number; fps: number; durationSec: number };
  checks: {
    dimensions: boolean;
    frameRate: boolean;
    duration: boolean;
  };
  warnings: string[];
}

type TransitionLike = { type?: string; durationMs?: number };
type TimedSceneLike = { durationMs: number; transition?: TransitionLike };

function even(value: number): number {
  return Math.round(value / 2) * 2;
}

export function getExpectedRemotionDimensions(
  format: '16:9' | '9:16' | '1:1' | '4:5' | 'custom',
  resolution: '720p' | '1080p',
): RemotionOutputDimensions {
  const base = resolution === '1080p' ? 1080 : 720;
  switch (format) {
    case '9:16':
      return { width: base, height: even((base * 16) / 9) };
    case '1:1':
      return { width: base, height: base };
    case '4:5':
      return { width: base, height: even((base * 5) / 4) };
    case '16:9':
    case 'custom':
    default:
      return { width: even((base * 16) / 9), height: base };
  }
}

/**
 * The editor and Remotion composition overlap only the visual scene sequences.
 * Audio remains sequential. Consequently, final duration equals the sum of the
 * scene frame durations, even when one or more visual fades overlap.
 */
export function getExpectedRemotionDurationFrames(
  scenes: TimedSceneLike[],
  fps: number,
): number {
  if (!Number.isInteger(fps) || fps < 1 || fps > 60) {
    throw new Error('fps must be an integer between 1 and 60');
  }

  const durations = scenes.map((scene) => Math.max(1, Math.round((scene.durationMs * fps) / 1000)));
  let totalFrames = 0;

  scenes.forEach((scene, index) => {
    const durationFrames = durations[index];
    if (index > 0 && scene.transition?.type === 'fade') {
      const requestedMs = Math.max(100, Math.min(2000, scene.transition.durationMs || 500));
      const requestedFrames = Math.max(1, Math.round((requestedMs * fps) / 1000));
      const overlapFrames = Math.min(
        requestedFrames,
        Math.floor(durations[index - 1] / 2),
        Math.floor(durationFrames / 2),
      );
      // Visual overlap does not shorten the underlying serial audio timeline.
      void overlapFrames;
    }
    totalFrames += durationFrames;
  });

  return Math.max(1, totalFrames);
}

export function parseFrameRate(value: unknown): number {
  if (typeof value !== 'string' || !value.trim()) return 0;
  const parts = value.split('/');
  const numerator = Number(parts[0]);
  const denominator = parts.length > 1 ? Number(parts[1]) : 1;
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return 0;
  return numerator / denominator;
}

export function verifyRemotionRenderParity(input: {
  format: '16:9' | '9:16' | '1:1' | '4:5' | 'custom';
  resolution: '720p' | '1080p';
  fps: number;
  scenes: TimedSceneLike[];
  actualWidth: number;
  actualHeight: number;
  actualFrameRate: number;
  actualDurationSec: number;
}): RenderParityCheck {
  const dimensions = getExpectedRemotionDimensions(input.format, input.resolution);
  const expectedDurationSec = getExpectedRemotionDurationFrames(input.scenes, input.fps) / input.fps;
  const expected = {
    ...dimensions,
    fps: input.fps,
    durationSec: expectedDurationSec,
  };
  const actual = {
    width: input.actualWidth,
    height: input.actualHeight,
    fps: input.actualFrameRate,
    durationSec: input.actualDurationSec,
  };

  const checks = {
    dimensions: actual.width === expected.width && actual.height === expected.height,
    frameRate: Number.isFinite(actual.fps) && Math.abs(actual.fps - expected.fps) <= 0.05,
    duration: Number.isFinite(actual.durationSec)
      && Math.abs(actual.durationSec - expected.durationSec) <= Math.max(0.25, 3 / input.fps),
  };
  const warnings: string[] = [];
  if (!checks.dimensions) warnings.push(`Expected ${expected.width}×${expected.height}, got ${actual.width}×${actual.height}`);
  if (!checks.frameRate) warnings.push(`Expected ${expected.fps} fps, got ${actual.fps || 'unknown'} fps`);
  if (!checks.duration) warnings.push(`Expected about ${expected.durationSec.toFixed(2)}s, got ${actual.durationSec.toFixed(2)}s`);

  return {
    passed: checks.dimensions && checks.frameRate && checks.duration,
    expected,
    actual,
    checks,
    warnings,
  };
}
