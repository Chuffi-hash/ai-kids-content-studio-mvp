/**
 * Song + whole-video title helpers for song-only reels (e.g. Cinematic Devotional).
 * Kept pure so they can be unit-tested without rendering.
 */

/** Title stays inside the top 18% of the frame (genre safe zone). */
export const TITLE_SAFE_TOP_FRACTION = 0.18;

/** Frame offset into the song file where playback starts. */
export function musicStartFrame(musicStartMs: number | undefined, fps: number): number {
  if (typeof musicStartMs !== 'number' || !Number.isFinite(musicStartMs) || musicStartMs <= 0) return 0;
  return Math.round((musicStartMs / 1000) * fps);
}

/**
 * Song volume at a frame: full base volume, then a linear fade to 0 over the
 * last `fadeOutMs` of the video. No fade when fadeOutMs is unset or 0.
 */
export function musicVolumeAt(
  frame: number,
  totalFrames: number,
  fps: number,
  baseVolume: number,
  fadeOutMs?: number,
): number {
  const base = Math.max(0, Math.min(1, Number.isFinite(baseVolume) ? baseVolume : 0.2));
  if (!fadeOutMs || fadeOutMs <= 0 || totalFrames <= 0) return base;
  const fadeFrames = Math.max(1, Math.round((fadeOutMs / 1000) * fps));
  const fadeStart = Math.max(0, totalFrames - fadeFrames);
  if (frame < fadeStart) return base;
  const remaining = Math.max(0, totalFrames - frame);
  return base * Math.min(1, remaining / fadeFrames);
}

/** Title box geometry (px) for a frame size, kept inside the top safe zone. */
export function titleLayout(width: number, height: number, fontSize?: number) {
  const zone = Math.round(height * TITLE_SAFE_TOP_FRACTION);
  const size = Math.round(fontSize && fontSize > 0 ? fontSize : Math.min(width * 0.075, zone * 0.4));
  const top = Math.round(zone * 0.3);
  return { top, fontSize: size, maxWidth: Math.round(width * 0.86), zoneBottom: zone };
}
