import test from 'node:test';
import assert from 'node:assert/strict';
import { IntelligentScriptParser } from '../parser/intelligent-script-parser.js';
import { CharacterResolutionService, ResolvedCharacterInfo } from '../character-resolution.service.js';
import { ScenePreparationService } from '../scene-preparation.service.js';
import {
  generateAudioAlignedVisemeCues,
  generateVisemeCues,
  parseWavPcmSamples,
  rescaleVisemeCues,
} from '../../audio-generation/viseme-generator.js';
import { resolveCanonicalVoiceForCharacter } from '../../audio-generation/language-resolver.service.js';

function buildSyntheticWavBuffer(params: {
  sampleRate?: number;
  segments: Array<{ durationMs: number; amplitude: number; freqHz?: number }>;
}): Buffer {
  const sampleRate = params.sampleRate || 16000;
  const totalSamples = params.segments.reduce(
    (sum, s) => sum + Math.round((s.durationMs / 1000) * sampleRate),
    0
  );
  const dataSize = totalSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);

  let sampleOffset = 0;
  for (const seg of params.segments) {
    const count = Math.round((seg.durationMs / 1000) * sampleRate);
    const freq = seg.freqHz || 220;
    for (let i = 0; i < count; i++) {
      const val = seg.amplitude > 0
        ? Math.sin((2 * Math.PI * freq * i) / sampleRate) * seg.amplitude
        : 0;
      const pcm = Math.max(-32768, Math.min(32767, Math.round(val * 32767)));
      buf.writeInt16LE(pcm, 44 + (sampleOffset + i) * 2);
    }
    sampleOffset += count;
  }

  return buf;
}

test('IntelligentScriptParser attributes Dadaji, Chutki, and Narrator lines strictly with distinct voices', () => {
  const script = `Title: आम का पेड़
Language: hi

## Characters
- Dadaji (protagonist): Elderly grandfather
- Chutki (protagonist): Curious young girl

## Scene 1: बगीचे में (15s)
Visual: Sunny mango orchard

NARRATOR
एक सुंदर सुबह दादाजी और चुटकी बगीचे में टहल रहे थे।

DADAJI
Speaking Emotion: cheerful
चुटकी बेटा, देखो यह आम का पेड़ कितना बड़ा है!

Chutki (excited): "वाह दादाजी! इस पर तो बहुत सारे आम लगे हैं!"
`;

  const ir = IntelligentScriptParser.parse(script);
  assert.equal(ir.scenes.length, 1);
  const dialogue = ir.scenes[0].dialogue;
  assert.equal(dialogue.length, 3);

  assert.equal(dialogue[0].speakerType, 'narrator');
  assert.equal(dialogue[0].characterName, 'Narrator');
  assert.match(dialogue[0].text, /एक सुंदर सुबह/);

  assert.equal(dialogue[1].speakerType, 'character');
  assert.equal(dialogue[1].characterName, 'Dadaji');
  assert.equal(dialogue[1].emotion, 'cheerful');

  assert.equal(dialogue[2].speakerType, 'character');
  assert.equal(dialogue[2].characterName, 'Chutki');
  assert.equal(dialogue[2].emotion, 'excited');

  // Distinct Hindi voices for Dadaji, Chutki, and Narrator
  assert.notEqual(dialogue[1].voice, dialogue[2].voice);
  assert.equal(resolveCanonicalVoiceForCharacter('Dadaji', 'hi'), 'hm_omega');
  assert.equal(resolveCanonicalVoiceForCharacter('Chutki', 'hi'), 'hf_beta');
  assert.equal(resolveCanonicalVoiceForCharacter('Narrator', 'hi'), 'hf_alpha');
});

test('IntelligentScriptParser emits UNRESOLVED_SPEAKER error on unlabelled quotes or undeclared speakers instead of defaulting to Narrator', () => {
  const script = `Title: Strict Test
Language: en

## Characters
- Dadaji (protagonist): Grandfather

## Scene 1: Garden (10s)
"Where did this unlabelled line come from?"
Stranger: "I am not in the character roster."
`;

  const ir = IntelligentScriptParser.parse(script);
  const dialogue = ir.scenes[0].dialogue;
  assert.equal(dialogue.length, 0);

  const unresolvedErrors = ir.warnings.filter(
    (w) => w.code === 'UNRESOLVED_SPEAKER' && w.severity === 'error'
  );
  assert.ok(unresolvedErrors.length >= 2);
});

test('IntelligentScriptParser canonical JSON rejects invalid characterId without falling back to Narrator', () => {
  const jsonScript = JSON.stringify({
    title: 'JSON Test',
    language: 'en',
    characters: [{ name: 'Dadaji', role: 'protagonist' }],
    scenes: [
      {
        sceneNumber: 1,
        title: 'Scene 1',
        dialogue: [
          { characterId: 'non-existent-id', characterName: 'Dadaji', text: 'Hello' },
          { speakerType: 'narrator', text: 'Once upon a time.' },
        ],
      },
    ],
  });

  const ir = IntelligentScriptParser.parse(jsonScript, {
    existingCharacters: [{ id: 'char-dadaji-1', name: 'Dadaji', species: 'human' }],
  });

  assert.equal(ir.scenes[0].dialogue.length, 1);
  assert.equal(ir.scenes[0].dialogue[0].speakerType, 'narrator');
  assert.ok(ir.warnings.some((w) => w.code === 'INVALID_CHARACTER_ID' && w.severity === 'error'));
});

test('CharacterResolutionService does not confuse similar character names or fall back across IDs', () => {
  const roster: ResolvedCharacterInfo[] = [
    { id: 'c1', name: 'Chutki', species: 'human', personality: '', visualDescription: '', distinctiveFeatures: '', canonicalAppearance: {}, isExisting: true },
    { id: 'c2', name: "Chutki's Friend", species: 'human', personality: '', visualDescription: '', distinctiveFeatures: '', canonicalAppearance: {}, isExisting: true },
    { id: 'c3', name: 'Raju', species: 'human', personality: '', visualDescription: '', distinctiveFeatures: '', canonicalAppearance: {}, isExisting: true },
  ];

  assert.equal(CharacterResolutionService.findMatchingCharacter('Chutki', roster)?.id, 'c1');
  assert.equal(CharacterResolutionService.findMatchingCharacter("Chutki's Friend", roster)?.id, 'c2');
  assert.equal(CharacterResolutionService.findMatchingCharacter('Raj', roster), undefined);
  assert.equal(CharacterResolutionService.findMatchingCharacter('Chutki', roster, 'missing-id'), undefined);
  assert.equal(CharacterResolutionService.findMatchingCharacter('Wrong Name', roster, 'c2')?.id, 'c2');
});

test('ScenePreparationService rejects missing speakers and invalid characterIds cleanly', () => {
  const roster: ResolvedCharacterInfo[] = [
    { id: 'c-dadaji', name: 'Dadaji', species: 'human', personality: '', visualDescription: '', distinctiveFeatures: '', canonicalAppearance: {}, isExisting: true },
  ];
  const map = new Map<string, ResolvedCharacterInfo>([['dadaji', roster[0]]]);

  assert.throws(() => {
    ScenePreparationService.prepareScenes(
      [
        {
          sceneNumber: 1,
          title: 'S1',
          summary: 'S1',
          visualDescription: 'Garden',
          location: 'Garden',
          timeOfDay: 'Day',
          narration: '',
          dialogue: [{ characterName: '', text: 'Missing speaker' }],
          characterActions: [],
          durationSeconds: 5,
        },
      ],
      map,
      roster
    );
  }, /no explicit speaker/i);

  assert.throws(() => {
    ScenePreparationService.prepareScenes(
      [
        {
          sceneNumber: 1,
          title: 'S1',
          summary: 'S1',
          visualDescription: 'Garden',
          location: 'Garden',
          timeOfDay: 'Day',
          narration: '',
          dialogue: [{ characterId: 'bad-id', characterName: 'Dadaji', text: 'Bad ID' }],
          characterActions: [],
          durationSeconds: 5,
        },
      ],
      map,
      roster
    );
  }, /invalid characterId/i);
});

test('generateAudioAlignedVisemeCues aligns mouth activity to real WAV speech envelopes and rests during silences', () => {
  const wav = buildSyntheticWavBuffer({
    sampleRate: 16000,
    segments: [
      { durationMs: 300, amplitude: 0 },     // leading silence
      { durationMs: 500, amplitude: 0.6 },   // first spoken phrase
      { durationMs: 250, amplitude: 0 },     // mid pause
      { durationMs: 450, amplitude: 0.5 },   // second spoken phrase
      { durationMs: 300, amplitude: 0 },     // trailing silence
    ],
  });

  const parsed = parseWavPcmSamples(wav);
  assert.ok(parsed);
  assert.equal(parsed.sampleRate, 16000);

  const totalDurationMs = 1800;
  const cues = generateAudioAlignedVisemeCues('नमस्ते दोस्त, कैसे हो?', totalDurationMs, wav);
  assert.ok(cues.length >= 5);

  const shapeAt = (ms: number) => {
    const found = cues.find((c) => ms >= c.timeMs && ms < c.timeMs + c.durationMs);
    return found?.shape;
  };

  assert.equal(shapeAt(100), 'rest');
  assert.ok(cues.some((c) => c.timeMs >= 250 && c.timeMs < 820 && c.shape !== 'rest'));
  assert.equal(shapeAt(925), 'rest');
  assert.ok(cues.some((c) => c.timeMs >= 1000 && c.timeMs < 1520 && c.shape !== 'rest'));
  assert.equal(shapeAt(1650), 'rest');

  // Verify no cue overflows totalDurationMs
  const last = cues[cues.length - 1];
  assert.ok(last.timeMs + last.durationMs <= totalDurationMs + 1);

  // Verify rescaling preserves total duration
  const rescaled = rescaleVisemeCues(cues, 2400);
  const rescaledEnd = rescaled[rescaled.length - 1].timeMs + rescaled[rescaled.length - 1].durationMs;
  assert.equal(rescaledEnd, 2400);

  // Empty text returns rest
  const emptyCues = generateVisemeCues('', 500);
  assert.deepEqual(emptyCues, [{ timeMs: 0, shape: 'rest', durationMs: 500 }]);
});
