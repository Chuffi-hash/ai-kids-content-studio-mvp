#!/usr/bin/env node
/**
 * check-script.mjs  — validates a video script JSON before import
 *
 * Usage:
 *   node .claude/skills/video-script/check-script.mjs <file> [--server http://localhost:5001]
 *
 * Exits 0 on clean/warnings-only, 1 on errors.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ── CLI args ────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const serverIdx = args.indexOf('--server');
const serverUrl = serverIdx !== -1 ? args[serverIdx + 1] : null;
const filePath = args.find(a => !a.startsWith('--') && (serverIdx === -1 || a !== args[serverIdx + 1]));

if (!filePath) {
  console.error('Usage: node check-script.mjs <file> [--server http://localhost:5001]');
  process.exit(1);
}

// ── Load template IDs from backend source ───────────────────────────────────
function loadTemplateIds() {
  const backendFile = path.resolve(__dirname, '../../../backend/src/services/production-config/video-production-config.types.ts');
  try {
    const src = fs.readFileSync(backendFile, 'utf8');
    const m = src.match(/VIDEO_TEMPLATE_IDS\s*=\s*\[([^\]]+)\]/);
    if (!m) return null;
    return m[1].match(/'([^']+)'/g)?.map(s => s.replace(/'/g, '')) ?? null;
  } catch {
    return null;
  }
}

const TEMPLATE_IDS = loadTemplateIds() ?? [
  'kids-story','moral-story','educational','nursery-learning','intro-outro',
  'comparison','top-list','did-you-know','quiz-reveal','myth-vs-fact',
  'story-time','motivation','mystery','nostalgia-montage','devotional',
];

const VALID_ASPECT_RATIOS = ['9:16','16:9','1:1','4:5'];
const VALID_VOICE_ENGINES = ['edge','edge_tts','kokoro','elevenlabs','google'];

// Edge Hindi speaking rate calibrated from real generated clips
const EDGE_HI_LETTERS_PER_SEC = 9.44;
const PAUSE_PER_SENTENCE_BOUNDARY = 0.45; // seconds

// ── Load script ──────────────────────────────────────────────────────────────
let raw;
try {
  raw = fs.readFileSync(filePath, 'utf8');
} catch (e) {
  console.error(`ERROR: Cannot read file: ${filePath}`);
  process.exit(1);
}

let script;
try {
  script = JSON.parse(raw);
} catch (e) {
  console.error(`ERROR: Invalid JSON — ${e.message}`);
  process.exit(1);
}

// ── Helpers ──────────────────────────────────────────────────────────────────
const isV2 = script.schemaVersion === '2.0';
const errors = [];
const warnings = [];

function err(msg) { errors.push(`ERROR: ${msg}`); }
function warn(msg) { warnings.push(`WARN:  ${msg}`); }

function countHindi(text) {
  return (text?.match(/[ऀ-ॿ]/g) ?? []).length;
}
function countWords(text) {
  return (text?.trim().split(/\s+/) ?? []).filter(Boolean).length;
}
function estimateDuration(text) {
  if (!text) return 0;
  const letters = countHindi(text);
  const sentences = (text.split(/(?<=[.!?।॥])\s+/) ?? [text]).filter(Boolean).length;
  const pauses = Math.max(0, sentences - 1) * PAUSE_PER_SENTENCE_BOUNDARY;
  return letters / EDGE_HI_LETTERS_PER_SEC + pauses;
}

// ── Top-level required fields ────────────────────────────────────────────────
if (!script.title) {
  if (isV2) warn('Missing top-level "title" — add one before importing');
  else err('Missing top-level "title"');
}

if (isV2) {
  // v2 may omit templateId — just warn
  if (!script.templateId) warn('v2 script has no "templateId" — set it before importing so the right template is applied');
  if (!script.voiceEngine) warn('v2 script has no "voiceEngine" — will default to project setting');
  if (!script.aspectRatio) warn('v2 script has no "aspectRatio"');
} else {
  if (!script.templateId) err('Missing "templateId"');
  if (!script.voiceEngine) err('Missing "voiceEngine"');
  if (!script.aspectRatio) warn('Missing "aspectRatio" — will default to project setting');
  if (!script.language) err('Missing "language"');
}

// ── templateId ───────────────────────────────────────────────────────────────
if (script.templateId && !TEMPLATE_IDS.includes(script.templateId)) {
  err(`Unknown templateId "${script.templateId}". Valid: ${TEMPLATE_IDS.join(', ')}`);
}

// ── voiceEngine ──────────────────────────────────────────────────────────────
if (script.voiceEngine && !VALID_VOICE_ENGINES.includes(script.voiceEngine)) {
  err(`Unknown voiceEngine "${script.voiceEngine}". Valid: ${VALID_VOICE_ENGINES.join(', ')}`);
}

// ── aspectRatio ──────────────────────────────────────────────────────────────
if (script.aspectRatio && !VALID_ASPECT_RATIOS.includes(script.aspectRatio)) {
  err(`Unknown aspectRatio "${script.aspectRatio}". Valid: ${VALID_ASPECT_RATIOS.join(', ')}`);
}

const isShorts = script.aspectRatio === '9:16';

// ── Scenes ───────────────────────────────────────────────────────────────────
if (!Array.isArray(script.scenes) || script.scenes.length === 0) {
  err('Missing or empty "scenes" array');
} else {
  let totalDuration = 0;

  script.scenes.forEach((scene, i) => {
    const n = i + 1;
    const prefix = `Scene ${n}`;

    // Required fields
    if (!scene.id && !scene.sceneId) err(`${prefix}: missing "id" or "sceneId"`);

    // Background prompt checks
    const bg = scene.background?.prompt ?? scene.backgroundPrompt ?? null;
    if (!bg) {
      warn(`${prefix}: no background prompt`);
    } else {
      if (!bg.includes('no text')) warn(`${prefix}: background prompt missing "no text"`);
      if (isShorts && !bg.match(/9:16|vertical/i)) warn(`${prefix}: background prompt missing "9:16" or "vertical" for Shorts`);
      if (!isShorts && !bg.match(/16:9|horizontal|landscape/i) && script.aspectRatio === '16:9') {
        warn(`${prefix}: background prompt missing "16:9" or "horizontal" for landscape`);
      }
    }

    // Narration checks (simple format)
    const narText = typeof scene.narration === 'string' ? scene.narration : (scene.narration?.text ?? scene.narrationText ?? null);
    if (!isV2 && !narText) {
      warn(`${prefix}: missing narration.text`);
    }

    if (narText) {
      const letters = countHindi(narText);
      const duration = estimateDuration(narText);
      totalDuration += duration;

      // Hook check on first scene
      if (i === 0) {
        const words = countWords(narText);
        if (words > 12) {
          warn(`${prefix} (hook): ${words} words — Shorts hooks work best at ≤ 12 words`);
        }
        const greetings = /namaste|नमस्ते|hello|हेलो|दोस्तों,\s*आज|नमस्कार/i;
        if (greetings.test(narText)) {
          warn(`${prefix} (hook): starts with a greeting — hooks should open with surprise or question`);
        }
      }

      // Letter count — skip hard limit for v2 scenes with explicit long duration
      const explicitDur = scene.durationSeconds ?? (scene.durationMs ? scene.durationMs / 1000 : null);
      const longScene = explicitDur && explicitDur > 10;
      if (isShorts && letters > 75 && !longScene && !isV2) {
        err(`${prefix}: ${letters} Hindi letters — Shorts scenes must be ≤ 75`);
      } else if (isShorts && letters > 75 && (longScene || isV2)) {
        warn(`${prefix}: ${letters} Hindi letters — confirm it fits in scene duration`);
      } else if (!isShorts && letters > 140) {
        warn(`${prefix}: ${letters} Hindi letters — consider splitting for readability`);
      }

      // Duration
      if (isShorts && duration > 10) {
        warn(`${prefix}: estimated ~${duration.toFixed(1)} s — may be tight for a Short`);
      }
    }
  });

  // Total Shorts duration
  if (isShorts && totalDuration > 60) {
    err(`Total estimated duration ~${totalDuration.toFixed(1)} s — Shorts must be ≤ 60 s`);
  } else if (isShorts) {
    console.log(`  ℹ  Estimated total duration: ~${totalDuration.toFixed(1)} s (target 45–55 s)`);
  }
}

// ── v2 character checks ───────────────────────────────────────────────────────
if (isV2) {
  const chars = Array.isArray(script.characters) ? script.characters : [];
  const charIds = new Set(chars.map(c => c.characterId).filter(Boolean));

  if (chars.length === 0) {
    warn('v2 script has no "characters" — add at least one for a character-driven story');
  } else {
    chars.forEach((c, i) => {
      const p = `Character ${i + 1} (${c.characterId ?? 'no id'})`;
      if (!c.characterId) err(`${p}: missing "characterId"`);
      if (!c.name) err(`${p}: missing "name"`);
      if (!c.appearance) warn(`${p}: missing "appearance" — Flow needs this to keep the character consistent`);
      if (c.identityLock !== true) warn(`${p}: "identityLock" should be true to fix the character's look`);
    });
  }

  // Edge + multiple speakers
  const speakerCount = charIds.size;
  if ((script.voiceEngine === 'edge' || !script.voiceEngine) && speakerCount >= 3) {
    warn(`${speakerCount} characters with Edge TTS — Edge has only 2 Hindi voices; consider "kokoro"`);
  }

  // Dialogue reference checks
  if (Array.isArray(script.scenes)) {
    script.scenes.forEach((scene, i) => {
      const n = i + 1;
      (scene.dialogueLines ?? []).forEach((dl, j) => {
        if (dl.speaker && !charIds.has(dl.speaker)) {
          err(`Scene ${n} dialogueLine ${j + 1}: speaker "${dl.speaker}" not in characters list`);
        }
      });
      (scene.charactersPresent ?? []).forEach(id => {
        if (!charIds.has(id)) {
          err(`Scene ${n}: charactersPresent references unknown characterId "${id}"`);
        }
      });
    });
  }
}

// ── Print results ─────────────────────────────────────────────────────────────
const file = path.basename(filePath);
console.log(`\nChecking: ${file}`);
console.log(`  Format : ${isV2 ? 'v2.0 (characters)' : 'simple'}`);
console.log(`  Scenes : ${script.scenes?.length ?? 0}`);
if (script.templateId) console.log(`  Template: ${script.templateId}`);
if (script.aspectRatio) console.log(`  Ratio  : ${script.aspectRatio}`);
if (script.voiceEngine) console.log(`  Voice  : ${script.voiceEngine}`);
console.log('');

warnings.forEach(w => console.log(w));
errors.forEach(e => console.log(e));

// ── Server dry-run ────────────────────────────────────────────────────────────
if (serverUrl && errors.length === 0) {
  console.log(`\nDry-run → ${serverUrl}/api/content/story/parse-script`);
  try {
    const { default: https } = await import(serverUrl.startsWith('https') ? 'https' : 'http');
    const payload = JSON.stringify({
      rawText: raw,
      aiAssist: 'off',
      language: script.language ?? 'hi',
      aspectRatio: script.aspectRatio ?? '9:16',
      voiceEngine: script.voiceEngine ?? 'edge',
    });
    await new Promise((resolve, reject) => {
      const url = new URL('/api/content/story/parse-script', serverUrl);
      const req = https.request(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
      }, res => {
        let body = '';
        res.on('data', d => body += d);
        res.on('end', () => {
          try {
            const data = JSON.parse(body);
            if (res.statusCode !== 200) {
              console.log(`  Server error ${res.statusCode}: ${data.message ?? body}`);
            } else {
              console.log(`  Parsed scenes: ${data.scenes?.length ?? '?'}`);
              const parserWarns = data.warnings ?? [];
              if (parserWarns.length) {
                console.log(`  Parser warnings:`);
                parserWarns.forEach(w => console.log(`    - ${w}`));
              } else {
                console.log('  No parser warnings.');
              }
            }
          } catch { console.log(`  Unexpected response: ${body.slice(0, 200)}`); }
          resolve();
        });
      });
      req.on('error', reject);
      req.write(payload);
      req.end();
    });
  } catch (e) {
    console.log(`  Could not reach server: ${e.message}`);
  }
} else if (serverUrl && errors.length > 0) {
  console.log('\nSkipping server dry-run — fix errors first.');
}

// ── Exit ──────────────────────────────────────────────────────────────────────
if (errors.length > 0) {
  console.log(`\n✗ ${errors.length} error(s), ${warnings.length} warning(s)`);
  process.exit(1);
} else if (warnings.length > 0) {
  console.log(`\n✓ No errors. ${warnings.length} warning(s).`);
} else {
  console.log('✓ All checks passed.');
}
