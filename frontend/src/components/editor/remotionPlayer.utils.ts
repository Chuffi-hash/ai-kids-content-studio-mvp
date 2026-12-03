export function getRemotionTargetFrame(
  timeMs: number,
  fps: number,
  durationInFrames: number,
): number {
  if (!Number.isFinite(timeMs) || !Number.isFinite(fps) || fps <= 0 || durationInFrames <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(durationInFrames - 1, Math.round((Math.max(0, timeMs) / 1000) * fps)));
}

export function shouldSeekRemotionFrame(
  currentFrame: number,
  targetFrame: number,
  lastEmittedFrame: number,
): boolean {
  return currentFrame !== targetFrame && lastEmittedFrame !== targetFrame;
}

export function remotionFrameToTimeMs(frame: number, fps: number): number {
  if (!Number.isFinite(frame) || !Number.isFinite(fps) || fps <= 0) return 0;
  return Math.max(0, Math.round((frame / fps) * 1000));
}
