import test, { describe, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import { execFile } from 'child_process';
import { FFMPEG_PATH } from '../src/utils/ffmpeg-paths.js';
import {
  analyzeAudioFile,
  evaluateClip,
  normalizeLoudness,
  trimSilence,
  unevenLevelIssues,
  parseAnalysisOutput,
} from '../src/services/quality-check/audio-quality.service.js';

const run = promisify(execFile);

// Speech-like test signal: a 220 Hz tone with 4 Hz amplitude modulation (syllable rhythm).
const speechLike = (seconds: number, gain: number) =>
  `aevalsrc=${gain}*sin(2*PI*220*t)*(0.55+0.45*sin(2*PI*4*t)):s=24000:d=${seconds}`;

async function makeClip(file: string, filter: string, extra: string[] = []) {
  await run(FFMPEG_PATH, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', filter, ...extra, '-ac', '1', '-c:a', 'libmp3lame', '-q:a', '3', file]);
}

const codes = (issues: { code: string }[]) => issues.map((i) => i.code);

describe('audio quality analysis on real ffmpeg-generated clips', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aqc-'));
  const f = (n: string) => path.join(dir, n);

  before(async () => {
    await makeClip(f('normal.mp3'), speechLike(4, 0.25));
    await makeClip(f('quiet.mp3'), speechLike(4, 0.006));
    await makeClip(f('clipped.mp3'), speechLike(4, 1.0), ['-af', 'volume=6']);
    await makeClip(f('lead.mp3'), speechLike(3, 0.25), ['-af', 'adelay=2000']);
  });

  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  test('a normal clip passes', async () => {
    const m = await analyzeAudioFile(f('normal.mp3'));
    assert.ok(m.integratedLufs !== null && m.integratedLufs > -23 && m.integratedLufs < -13, `lufs ${m.integratedLufs}`);
    assert.deepStrictEqual(codes(evaluateClip(m)), []);
  });

  test('a quiet clip is flagged TOO_QUIET', async () => {
    const m = await analyzeAudioFile(f('quiet.mp3'));
    assert.ok(codes(evaluateClip(m)).includes('TOO_QUIET'), JSON.stringify(m));
  });

  test('a clipped clip is flagged CLIPPING', async () => {
    const m = await analyzeAudioFile(f('clipped.mp3'));
    assert.ok(codes(evaluateClip(m)).includes('CLIPPING'), JSON.stringify(m));
  });

  test('2s of leading silence is flagged and measured', async () => {
    const m = await analyzeAudioFile(f('lead.mp3'));
    assert.ok(Math.abs(m.leadingSilenceSec - 2) < 0.15, `leading ${m.leadingSilenceSec}`);
    assert.ok(codes(evaluateClip(m)).includes('LEADING_SILENCE'));
  });

  test('normalize brings a quiet clip to about -16 LUFS', async () => {
    await normalizeLoudness(f('quiet.mp3'), f('quiet.norm.mp3'));
    const m = await analyzeAudioFile(f('quiet.norm.mp3'));
    assert.ok(m.integratedLufs !== null && Math.abs(m.integratedLufs - -16) <= 1.5, `lufs ${m.integratedLufs}`);
    assert.ok(!codes(evaluateClip(m)).includes('TOO_QUIET'));
  });

  test('normalize removes clipping', async () => {
    await normalizeLoudness(f('clipped.mp3'), f('clipped.norm.mp3'));
    const m = await analyzeAudioFile(f('clipped.norm.mp3'));
    assert.ok(!codes(evaluateClip(m)).includes('CLIPPING'), JSON.stringify(m));
  });

  test('trim leaves under 0.3s of leading silence and keeps the speech', async () => {
    const before = await analyzeAudioFile(f('lead.mp3'));
    await trimSilence(f('lead.mp3'), f('lead.trim.mp3'));
    const m = await analyzeAudioFile(f('lead.trim.mp3'));
    assert.ok(m.leadingSilenceSec < 0.3, `leading ${m.leadingSilenceSec}`);
    assert.ok(m.durationSec > before.durationSec - before.leadingSilenceSec - 0.2, `duration ${m.durationSec}`);
  });

  test('speaking-rate check catches audio far too short for its text', () => {
    const m = { durationSec: 1.0, sampleRate: 24000, integratedLufs: -16, truePeakDb: -3, maxVolumeDb: -3, meanVolumeDb: -20, leadingSilenceSec: 0, trailingSilenceSec: 0, longestInternalGapSec: 0, totalSilenceSec: 0 };
    const text = 'दूरदर्शन की आवाज़ पूरे मोहल्ले में गूंजती थी और हम सब ज़मीन पर बैठ जाते थे';
    assert.ok(codes(evaluateClip(m, { text, lang: 'hi' })).includes('SPEECH_TOO_FAST'));
    assert.ok(!codes(evaluateClip({ ...m, durationSec: 4 }, { text, lang: 'hi' })).includes('SPEECH_TOO_FAST'));
  });

  test('uneven levels flag the outlier only', () => {
    const r = unevenLevelIssues([-16, -16.5, -15.8, -24, null]);
    assert.deepStrictEqual(r.map((x) => x?.code ?? null), [null, null, null, 'UNEVEN_LEVEL', null]);
  });

  test('silence running to the end of the file counts as trailing', () => {
    const r = parseAnalysisOutput('[silencedetect] silence_start: 3.5\n', 5);
    assert.strictEqual(r.trailingSilenceSec, 1.5);
  });
});
