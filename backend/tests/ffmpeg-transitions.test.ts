import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync, spawnSync } from 'child_process';
import { buildTransitionFilterGraph, resolveFfmpegTransition, ffmpegSupportsXfade } from '../src/services/video-assembly/ffmpeg-transitions.js';
// @ts-ignore
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg';

test('all cuts (or missing) returns null so the plain concat is used', () => {
  assert.equal(buildTransitionFilterGraph([{ durationSec: 2 }, { durationSec: 2, transition: { type: 'cut' } }, { durationSec: 2 }], 30), null);
});

test('slide direction maps to xfade names and duration is clamped to 40% of the shorter scene', () => {
  assert.equal(resolveFfmpegTransition({ type: 'slide', direction: 'left', durationMs: 500 }, 4, 4)?.name, 'slideleft');
  assert.equal(resolveFfmpegTransition({ type: 'slide', direction: 'up', durationMs: 500 }, 4, 4)?.name, 'slideup');
  assert.equal(resolveFfmpegTransition({ type: 'slide', direction: 'left', durationMs: 1200 }, 1, 4)?.durationSec, 0.4);
  assert.equal(resolveFfmpegTransition({ type: 'fade', durationMs: 300 }, 4, 4)?.name, 'fade');
  assert.equal(resolveFfmpegTransition({ type: 'cut' }, 4, 4), null);
});

test('real FFmpeg join keeps the total duration equal to the sum of scenes and keeps audio', { skip: !ffmpegSupportsXfade(ffmpegInstaller.path) && 'bundled FFmpeg has no xfade (needs 4.3+)' }, () => {
  const ffmpeg: string = ffmpegInstaller.path;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xfade-'));
  try {
    const colors = ['red', 'green', 'blue'];
    const files = colors.map((c, i) => {
      const f = path.join(dir, `s${i}.mp4`);
      execFileSync(ffmpeg, ['-y', '-f', 'lavfi', '-i', `color=c=${c}:s=320x180:r=30:d=2`, '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', f], { stdio: 'ignore' });
      return f;
    });
    const g = buildTransitionFilterGraph(
      [{ durationSec: 2 }, { durationSec: 2, transition: { type: 'slide', direction: 'left', durationMs: 500 } }, { durationSec: 2, transition: { type: 'fade', durationMs: 300 } }],
      30
    )!;
    const out = path.join(dir, 'out.mp4');
    const run = spawnSync(ffmpeg, ['-y', ...files.flatMap((f) => ['-i', f]), '-filter_complex', g.filter, '-map', '['+g.videoLabel+']', '-map', '['+g.audioLabel+']', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', out], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr.slice(-600));
    const probe = spawnSync(ffmpeg, ['-i', out], { encoding: 'utf8' }).stderr;
    const m = probe.match(/Duration: (\d+):(\d+):(\d+\.\d+)/);
    assert.ok(m, 'no duration');
    const sec = +m[1] * 3600 + +m[2] * 60 + +m[3];
    assert.ok(Math.abs(sec - 6) < 0.15, 'duration ' + sec);
    assert.match(probe, /Audio: aac/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
