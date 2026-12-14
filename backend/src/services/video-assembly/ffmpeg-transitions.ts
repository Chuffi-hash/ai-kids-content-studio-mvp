import { spawnSync } from 'child_process';

/**
 * FFmpeg parity for scene transitions (the Remotion renderer is the reference).
 *
 * Same model as Remotion: a scene's transition is how it is ENTERED, the
 * incoming scene is held on its first frame while it overlaps the outgoing
 * scene, so the TOTAL DURATION and AUDIO TIMING do not change. Audio streams are
 * only concatenated, never cross-faded.
 *
 * Known differences from Remotion: xfade has fixed linear timing (no
 * ease-in-out), no motion blur, and the whole scene moves (Remotion keeps
 * branding fixed). Cut transitions are plain concatenation.
 */

export interface FfmpegTransitionInput {
  type?: string;
  durationMs?: number;
  direction?: string;
}

export interface FfmpegSegment {
  durationSec: number;
  /** Transition into this segment; null/undefined = hard cut. Ignored for segment 0. */
  transition?: FfmpegTransitionInput | null;
}

const SLIDE_FRACTION = 0.4;

export function resolveFfmpegTransition(
  t: FfmpegTransitionInput | null | undefined,
  outgoingSec: number,
  incomingSec: number
): { name: string; durationSec: number } | null {
  if (!t || !t.type || t.type === 'cut') return null;
  const isSlide = t.type === 'slide';
  const raw = Number(t.durationMs);
  const ms = Number.isFinite(raw) && raw > 0 ? raw : isSlide ? 500 : 200;
  const clampedMs = isSlide ? Math.max(200, Math.min(1200, ms)) : Math.max(50, Math.min(2000, ms));
  const cap = (isSlide ? SLIDE_FRACTION : 0.5) * Math.min(outgoingSec, incomingSec);
  const durationSec = Math.min(clampedMs / 1000, cap);
  if (durationSec < 0.05) return null;
  if (!isSlide) return { name: 'fade', durationSec };
  const dir = ({ left: 'slideleft', right: 'slideright', up: 'slideup', down: 'slidedown' } as Record<string, string>)[t.direction || 'left'] || 'slideleft';
  return { name: dir, durationSec };
}

/** Returns null when every boundary is a cut (use the plain concat demuxer instead). */
export function buildTransitionFilterGraph(segments: FfmpegSegment[], fps: number): { filter: string; videoLabel: string; audioLabel: string } | null {
  const resolved = segments.map((s, i) => (i === 0 ? null : resolveFfmpegTransition(s.transition, segments[i - 1].durationSec, s.durationSec)));
  if (!resolved.some(Boolean)) return null;

  const parts: string[] = [];
  segments.forEach((_, i) => {
    parts.push(`[${i}:v]fps=${fps},format=yuv420p,setsar=1,settb=AVTB[v${i}]`);
  });

  let cur = 'v0';
  let accSec = segments[0].durationSec; // length of the chain so far
  for (let i = 1; i < segments.length; i++) {
    const tr = resolved[i];
    const out = `c${i}`;
    if (!tr) {
      parts.push(`[${cur}][v${i}]concat=n=2:v=1:a=0[${out}]`);
      accSec += segments[i].durationSec;
    } else {
      const d = tr.durationSec.toFixed(3);
      // Hold the incoming first frame for d so the overlap does not shorten the video.
      parts.push(`[v${i}]tpad=start_mode=clone:start_duration=${d}[p${i}]`);
      parts.push(`[${cur}][p${i}]xfade=transition=${tr.name}:duration=${d}:offset=${(accSec - tr.durationSec).toFixed(3)}[${out}]`);
      accSec += segments[i].durationSec;
    }
    cur = out;
  }

  const audioIns = segments.map((_, i) => `[${i}:a]`).join('');
  parts.push(`${audioIns}concat=n=${segments.length}:v=0:a=1[aout]`);
  return { filter: parts.join(';'), videoLabel: cur, audioLabel: 'aout' };
}

const xfadeSupport = new Map<string, boolean>();

/** xfade needs FFmpeg 4.3+. Older builds (like the 2018 one bundled by ffmpeg-installer) lack it. */
export function ffmpegSupportsXfade(ffmpegPath: string): boolean {
  const cached = xfadeSupport.get(ffmpegPath);
  if (cached !== undefined) return cached;
  let ok = false;
  try {
    const r = spawnSync(ffmpegPath, ['-hide_banner', '-filters'], { encoding: 'utf8' });
    ok = r.status === 0 && /\bxfade\b/.test(r.stdout || '');
  } catch {
    ok = false;
  }
  xfadeSupport.set(ffmpegPath, ok);
  return ok;
}
