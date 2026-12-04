import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { evaluatePose } from '../../animation/vector-animation.engine.js';
import { IntelligentScriptParser } from '../parser/intelligent-script-parser.js';
import { CharacterResolutionService, ResolvedCharacterInfo } from '../character-resolution.service.js';
import { ScenePreparationService } from '../scene-preparation.service.js';
import { StoryImporterService } from '../story-importer.service.js';
import {
  generateAudioAlignedVisemeCues,
  generateVisemeCues,
  parseWavPcmSamples,
  rescaleVisemeCues,
} from '../../audio-generation/viseme-generator.js';
import {
  AudioAlignmentProviderRegistry,
  RhubarbLipSyncAlignmentProvider,
  WavEnergyEnvelopeAlignmentProvider,
  resolveRhubarbRecognizer,
  mapPrestonBlairMouthCode,
} from '../../audio-generation/audio-alignment.provider.js';
import { resolveCanonicalVoiceForCharacter } from '../../audio-generation/language-resolver.service.js';
import { extendSceneWindowsForSpeech } from '../../audio-generation/speech-schedule.types.js';
import { RemotionManifestAdapter } from '../../video-assembly/remotion-manifest.adapter.js';
import { AudioGenerationService } from '../../audio-generation/audio-generation.service.js';
import { TTSProviderFactory } from '../../audio-generation/tts-provider.factory.js';
import {
  calculateRequiredSceneDurationMs,
  buildSpeechTimelineUpdates,
} from '../../audio-generation/speech-schedule.types.js';
import { KokoroTTSProvider } from '../../audio-generation/kokoro-tts.provider.js';
import {
  createStory,
  createScene,
  getSceneBySceneId,
  deleteStory,
} from '../../database/database.service.js';

test('speech schedule expands a scene when measured audio exceeds planned duration', () => {
  assert.deepEqual(
    calculateRequiredSceneDurationMs(30_000, { totalSpeechDurationMs: 35_200 }),
    { durationMs: 35_700, extensionMs: 5_700 },
  );
});

test('speech schedule never shortens a scene and respects the configurable tail buffer', () => {
  assert.deepEqual(
    calculateRequiredSceneDurationMs(40_000, { totalSpeechDurationMs: 25_000 }),
    { durationMs: 40_000, extensionMs: 0 },
  );
  assert.deepEqual(
    calculateRequiredSceneDurationMs(10_000, { totalSpeechDurationMs: 9_600 }, 250),
    { durationMs: 10_000, extensionMs: 0 },
  );
});

test('speech-driven scene extension shifts all later scenes without timeline overlap', () => {
  const timeline = buildSpeechTimelineUpdates(
    [
      { sceneId: 'scene-1', order: 1, startMs: 0, endMs: 30_000 },
      { sceneId: 'scene-2', order: 2, startMs: 30_000, endMs: 55_000 },
      { sceneId: 'scene-3', order: 3, startMs: 55_000, endMs: 80_000 },
    ],
    'scene-1',
    36_000,
  );

  assert.equal(timeline.extensionMs, 6_000);
  assert.deepEqual(timeline.updates, [
    { sceneId: 'scene-1', order: 1, startMs: 0, endMs: 36_000, estimatedDurationMs: 36_000 },
    { sceneId: 'scene-2', order: 2, startMs: 36_000, endMs: 61_000 },
    { sceneId: 'scene-3', order: 3, startMs: 61_000, endMs: 86_000 },
  ]);
  assert.equal(timeline.updates[0].endMs, timeline.updates[1].startMs);
  assert.equal(timeline.updates[1].endMs, timeline.updates[2].startMs);
});

test('ScenePreparationService recognizes narrator aliases without creating a narrator character target', () => {
  const dadaji: ResolvedCharacterInfo = {
    id: 'char-dadaji',
    name: 'Dadaji',
    species: 'human',
    personality: '',
    visualDescription: '',
    distinctiveFeatures: '',
    canonicalAppearance: {},
    isExisting: true,
  };

  const prepared = ScenePreparationService.prepareScenes(
    [{
      sceneNumber: 1,
      title: 'Garden',
      summary: 'Narrator introduction',
      visualDescription: 'A quiet garden',
      location: 'Garden',
      timeOfDay: 'Morning',
      narration: '',
      dialogue: [{
        characterName: 'Narrator (V.O.)',
        text: 'Once upon a time.',
      }],
      characterActions: [],
      charactersPresent: [],
      durationSeconds: 8,
    }],
    new Map([['dadaji', dadaji]]),
    [dadaji],
  );

  const line = prepared[0].animationData.dialogueLines?.[0];
  assert.equal(line?.speakerType, 'narrator');
  assert.equal(line?.characterName, 'Narrator');
  assert.equal(line?.characterId, undefined);
  assert.equal(line?.characterInstanceId, undefined);
  assert.deepEqual(
    prepared[0].animationData.characterInstances.map((instance) => instance.characterId),
    ['char-dadaji'],
    'Narrator labels must not create a fake character rig',
  );
});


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
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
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
  assert.equal(ir.scenes[0].dialogue.length, 0);

  const unresolvedErrors = ir.warnings.filter(
    (w) => w.code === 'UNRESOLVED_SPEAKER' && w.severity === 'error'
  );
  assert.ok(unresolvedErrors.length >= 2);
});

test('Canonical JSON rejects undeclared speakers (with non-empty or empty characters list) and invalid characterIds', () => {
  const jsonWithEmptyRoster = JSON.stringify({
    title: 'Empty Roster JSON',
    language: 'hi',
    characters: [],
    scenes: [
      {
        sceneNumber: 1,
        title: 'Scene 1',
        charactersPresent: ['GhostCharacter'],
        dialogue: [
          { characterName: 'ArbitrarySpeaker', text: 'Should be rejected' },
          { speakerType: 'narrator', text: 'Valid explicit narrator line' },
        ],
        characterActions: [
          { characterName: 'AnotherGhost', action: 'walk' },
        ],
      },
    ],
  });

  const irEmpty = IntelligentScriptParser.parse(jsonWithEmptyRoster);
  assert.equal(irEmpty.characters.length, 0);
  assert.equal(irEmpty.scenes[0].charactersPresent?.length, 0);
  assert.equal(irEmpty.scenes[0].dialogue.length, 1);
  assert.equal(irEmpty.scenes[0].dialogue[0].speakerType, 'narrator');
  assert.ok(irEmpty.warnings.filter((w) => w.code === 'UNRESOLVED_SPEAKER' && w.severity === 'error').length >= 3);

  const jsonWithBadId = JSON.stringify({
    title: 'JSON Bad ID Test',
    language: 'en',
    characters: [{ name: 'Dadaji', role: 'protagonist' }],
    scenes: [
      {
        sceneNumber: 1,
        title: 'Scene 1',
        dialogue: [
          { characterId: 'non-existent-id', characterName: 'Dadaji', text: 'Hello' },
          { characterName: 'UnlistedStranger', text: 'Also rejected' },
          { speakerType: 'narrator', text: 'Once upon a time.' },
        ],
      },
    ],
  });

  const ir = IntelligentScriptParser.parse(jsonWithBadId, {
    existingCharacters: [{ id: 'char-dadaji-1', name: 'Dadaji', species: 'human' }],
  });

  assert.equal(ir.scenes[0].dialogue.length, 1);
  assert.equal(ir.scenes[0].dialogue[0].speakerType, 'narrator');
  assert.ok(ir.warnings.some((w) => w.code === 'INVALID_CHARACTER_ID' && w.severity === 'error'));
  assert.ok(ir.warnings.some((w) => w.code === 'UNRESOLVED_SPEAKER' && w.severity === 'error'));
});

test('Adapter round trip preserves speakerType, characterId, characterInstanceId, and dialogue IDs from Parser -> DraftStoryboardResult -> ScenePreparation -> RemotionManifest', async () => {
  const jsonPayload = JSON.stringify({
    title: 'Round Trip Story',
    language: 'hi',
    characters: [
      { id: 'char-dadaji', name: 'Dadaji', role: 'protagonist', species: 'human' },
    ],
    scenes: [
      {
        sceneNumber: 1,
        title: 'Garden',
        narration: 'Narrator intro.',
        dialogue: [
          {
            id: 'dlg-custom-narr-1',
            speakerType: 'narrator',
            characterName: 'Narrator',
            text: 'यह कहानी आम के पेड़ की है।',
          },
          {
            id: 'dlg-custom-dadaji-2',
            speakerType: 'character',
            characterId: 'char-dadaji',
            characterInstanceId: 'inst-dadaji-special',
            characterName: 'Dadaji',
            text: 'आओ चुटकी, यहाँ बैठते हैं।',
          },
        ],
      },
    ],
  });

  const existingChars = [{ id: 'char-dadaji', name: 'Dadaji', species: 'human', voice: 'hm_omega' }];
  const ir = IntelligentScriptParser.parse(jsonPayload, { existingCharacters: existingChars });
  assert.equal(ir.scenes[0].dialogue[0].id, 'dlg-custom-narr-1');
  assert.equal(ir.scenes[0].dialogue[0].speakerType, 'narrator');
  assert.equal(ir.scenes[0].dialogue[1].id, 'dlg-custom-dadaji-2');
  assert.equal(ir.scenes[0].dialogue[1].characterId, 'char-dadaji');
  assert.equal(ir.scenes[0].dialogue[1].characterInstanceId, 'inst-dadaji-special');

  // Step 2: Parser IR -> DraftStoryboardResult
  const draft = IntelligentScriptParser.adaptIRToDraftStoryboardResult(ir);
  assert.equal(draft.scenes[0].dialogue[0].id, 'dlg-custom-narr-1');
  assert.equal(draft.scenes[0].dialogue[0].speakerType, 'narrator');
  assert.equal(draft.scenes[0].dialogue[1].id, 'dlg-custom-dadaji-2');
  assert.equal(draft.scenes[0].dialogue[1].characterId, 'char-dadaji');
  assert.equal(draft.scenes[0].dialogue[1].characterInstanceId, 'inst-dadaji-special');

  // Step 3: Draft -> StructuredStory via StoryImporter helper (normalizeParsedJsonStory)
  const structured = (StoryImporterService as any).normalizeParsedJsonStory(draft, { language: 'hi' });
  assert.equal(structured.scenes[0].dialogue[0].id, 'dlg-custom-narr-1');
  assert.equal(structured.scenes[0].dialogue[0].speakerType, 'narrator');
  assert.equal(structured.scenes[0].dialogue[1].id, 'dlg-custom-dadaji-2');
  assert.equal(structured.scenes[0].dialogue[1].characterId, 'char-dadaji');
  assert.equal(structured.scenes[0].dialogue[1].characterInstanceId, 'inst-dadaji-special');

  // Step 4: ScenePreparation (inject matching instance via characterInstances or validate mismatch rejection)
  const roster: ResolvedCharacterInfo[] = [
    { id: 'char-dadaji', name: 'Dadaji', species: 'human', personality: '', visualDescription: '', distinctiveFeatures: '', canonicalAppearance: {}, isExisting: true },
  ];
  const map = new Map<string, ResolvedCharacterInfo>([['dadaji', roster[0]]]);

  // Verify ScenePreparation preserves explicit ID & speakerType when characterInstanceId matches auto-created instance or is omitted
  const preppedNoExplicitInst = ScenePreparationService.prepareScenes(
    [
      {
        ...structured.scenes[0],
        dialogue: structured.scenes[0].dialogue.map((d: any) => ({ ...d, characterInstanceId: undefined })),
      },
    ],
    map,
    roster
  );
  const preppedDlgs = preppedNoExplicitInst[0].animationData.dialogueLines || [];
  assert.equal(preppedDlgs[0].id, 'dlg-custom-narr-1');
  assert.equal(preppedDlgs[0].speakerType, 'narrator');
  assert.equal(preppedDlgs[1].id, 'dlg-custom-dadaji-2');
  assert.equal(preppedDlgs[1].characterId, 'char-dadaji');
  assert.ok(preppedDlgs[1].characterInstanceId);
  assert.deepEqual(preppedDlgs[1].visemeCues, [], 'Draft preparation must not fabricate text-timed mouth shapes');
  assert.equal(preppedDlgs[1].lipSyncMeta?.mode, 'unaligned');

  // Step 5: RemotionManifestAdapter preserves id, speakerType, characterId, characterInstanceId, and flags missing alignment
  const adapter = new RemotionManifestAdapter();
  const manifest = await adapter.buildManifest(
    { storyId: 'rt-story', title: 'Round Trip' },
    [
      {
        sceneId: 'scene-rt-1',
        number: 1,
        title: 'Garden',
        narration: '',
        animationData: {
          ...preppedNoExplicitInst[0].animationData,
          dialogueLines: preppedDlgs.map((d, idx) =>
            idx === 1 ? { ...d, characterInstanceId: 'inst-dadaji-special' } : d
          ),
        },
      },
    ],
    { format: '16:9', fps: 30, embedBase64Images: false, embedBase64Audio: false }
  );

  const mDlgs = manifest.scenes[0].dialogues!;
  assert.equal(mDlgs[0].id, 'dlg-custom-narr-1');
  assert.equal(mDlgs[0].speakerType, 'narrator');
  assert.equal(mDlgs[1].id, 'dlg-custom-dadaji-2');
  assert.equal(mDlgs[1].characterId, 'char-dadaji');
  assert.equal(mDlgs[1].characterInstanceId, 'inst-dadaji-special');
  assert.deepEqual(mDlgs[1].visemeCues, []);
  assert.equal(mDlgs[1].lipSyncMeta?.mode, 'unaligned');
  assert.ok(
    manifest.validationWarnings?.some(
      (w) => w.code === 'MISSING_LIPSYNC_ALIGNMENT' && w.dialogueId === 'dlg-custom-dadaji-2'
    )
  );
});

test('Remotion manifest rejects unknown legacy visemes and corrects old Rhubarb phoneme claims', async () => {
  const adapter = new RemotionManifestAdapter();
  const manifest = await adapter.buildManifest(
    { storyId: 'legacy-lipsync-story', title: 'Legacy lip sync metadata' },
    [{
      sceneId: 'legacy-lipsync-scene',
      number: 1,
      title: 'Garden',
      narration: '',
      animationData: {
        dialogueLines: [
          {
            id: 'legacy-text-visemes',
            speakerType: 'character',
            characterId: 'char-dadaji',
            characterName: 'Dadaji',
            text: 'Old text-estimated mouth cues',
            startMs: 0,
            durationMs: 1200,
            visemeCues: [{ timeMs: 0, shape: 'open', durationMs: 1200 }],
          },
          {
            id: 'legacy-rhubarb-visemes',
            speakerType: 'character',
            characterId: 'char-dadaji',
            characterName: 'Dadaji',
            text: 'Old Rhubarb mouth cues',
            startMs: 1300,
            durationMs: 1200,
            audioStatus: 'completed',
            visemeCues: [{ timeMs: 0, shape: 'wide', durationMs: 1200 }],
            lipSyncMeta: {
              mode: 'phoneme_aligned',
              provider: 'rhubarb_lip_sync',
              isApproximate: false,
              isPhonemeAligned: true,
              timingSource: 'forced_aligner',
            },
          },
        ],
      },
    }],
    { format: '16:9', fps: 30, embedBase64Images: false, embedBase64Audio: false }
  );

  const dialogueLines = manifest.scenes[0].dialogues || [];
  const unverifiedLegacy = dialogueLines.find((line) => line.id === 'legacy-text-visemes')!;
  assert.deepEqual(unverifiedLegacy.visemeCues, []);
  assert.equal(unverifiedLegacy.lipSyncMeta?.mode, 'unaligned');

  const migratedRhubarb = dialogueLines.find((line) => line.id === 'legacy-rhubarb-visemes')!;
  assert.equal(migratedRhubarb.lipSyncMeta?.mode, 'speech_recognized_visemes');
  assert.equal(migratedRhubarb.lipSyncMeta?.isPhonemeAligned, false);
  assert.equal(migratedRhubarb.lipSyncMeta?.isApproximate, true);
  assert.equal(migratedRhubarb.lipSyncMeta?.timingSource, 'rhubarb_recognizer');
  assert.deepEqual(migratedRhubarb.visemeCues, [{ timeMs: 0, shape: 'wide', durationMs: 1200 }]);

  assert.ok(
    manifest.validationWarnings?.some(
      (warning) => warning.code === 'MISSING_LIPSYNC_ALIGNMENT' && warning.dialogueId === 'legacy-text-visemes'
    )
  );
  assert.ok(
    manifest.validationWarnings?.some(
      (warning) => warning.code === 'APPROXIMATE_LIPSYNC' && warning.dialogueId === 'legacy-rhubarb-visemes'
    )
  );
});

test('ScenePreparationService creates a one-shot eased walk for walking action variants', () => {
  const walker: ResolvedCharacterInfo = {
    id: 'char-walker',
    name: 'Chutki',
    species: 'human',
    personality: '',
    visualDescription: '',
    distinctiveFeatures: '',
    canonicalAppearance: {},
    isExisting: true,
  };

  const prepared = ScenePreparationService.prepareScenes(
    [{
      sceneNumber: 1,
      title: 'Forest path',
      summary: 'Chutki walks along the forest path',
      visualDescription: 'A sunny forest path',
      location: 'Forest',
      timeOfDay: 'Day',
      narration: '',
      dialogue: [],
      characterActions: [{
        characterName: 'Chutki',
        action: 'walking',
        description: 'Chutki is walking toward the right side of the path',
      }],
      charactersPresent: ['Chutki'],
      durationSeconds: 12,
    }],
    new Map([['chutki', walker]]),
    [walker]
  );

  const clip = prepared[0].animationData.animationClips.find(
    (candidate) => candidate.instanceId === prepared[0].animationData.characterInstances[0].instanceId
  );
  assert.ok(clip, 'A character action must produce an animation clip');
  assert.equal(clip.action, 'walk', 'Inflected walking action labels must not fall back to idle');
  assert.equal(clip.motionMode, 'motion_path');
  assert.equal(clip.loop, false, 'A path walk must not loop back to its starting position');
  assert.equal(clip.durationMs, 3000, 'A path walk should finish before the full scene ends');
  assert.equal(clip.motionPath?.startX, prepared[0].animationData.characterInstances[0].x - 120);
  assert.equal(clip.motionPath?.endX, prepared[0].animationData.characterInstances[0].x);
  assert.equal(clip.motionPath?.easing, 'easeInOut');
});

test('ScenePreparationService strictly rejects unresolved speaker names, invalid characterIds, and invalid characterInstanceIds', () => {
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
          dialogue: [{ characterName: 'UnresolvedPerson', text: 'Hello' }],
          characterActions: [],
          durationSeconds: 5,
        },
      ],
      map,
      roster
    );
  }, /Unresolved dialogue speaker/i);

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
          dialogue: [
            {
              characterId: 'c-dadaji',
              characterInstanceId: 'non-existent-inst-999',
              characterName: 'Dadaji',
              text: 'Explicit invalid instance ID',
            },
          ],
          characterActions: [],
          charactersPresent: ['Dadaji'],
          durationSeconds: 5,
        },
      ],
      map,
      roster
    );
  }, /invalid characterInstanceId/i);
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

test('Rhubarb selects language-appropriate recognizers and reports recognized mouth cues honestly', async () => {
  const wav = buildSyntheticWavBuffer({
    sampleRate: 16000,
    segments: [
      { durationMs: 300, amplitude: 0 },
      { durationMs: 500, amplitude: 0.6 },
      { durationMs: 250, amplitude: 0 },
      { durationMs: 450, amplitude: 0.5 },
      { durationMs: 300, amplitude: 0 },
    ],
  });

  const parsed = parseWavPcmSamples(wav);
  assert.ok(parsed);
  assert.equal(parsed.sampleRate, 16000);

  assert.equal(resolveRhubarbRecognizer('en'), 'pocketSphinx');
  assert.equal(resolveRhubarbRecognizer('en-US'), 'pocketSphinx');
  assert.equal(resolveRhubarbRecognizer('English'), 'pocketSphinx');
  assert.equal(resolveRhubarbRecognizer('hi'), 'phonetic');
  assert.equal(resolveRhubarbRecognizer('hi-IN'), 'phonetic');
  assert.equal(resolveRhubarbRecognizer('fr-FR'), 'phonetic');

  // Map Rhubarb's basic/extended mouth shapes to the editor's available facial poses.
  assert.equal(mapPrestonBlairMouthCode('X'), 'rest');
  assert.equal(mapPrestonBlairMouthCode('A'), 'closed');
  assert.equal(mapPrestonBlairMouthCode('B'), 'wide');
  assert.equal(mapPrestonBlairMouthCode('C'), 'open');
  assert.equal(mapPrestonBlairMouthCode('D'), 'open');
  assert.equal(mapPrestonBlairMouthCode('E'), 'round');
  assert.equal(mapPrestonBlairMouthCode('F'), 'round');
  assert.equal(mapPrestonBlairMouthCode('G'), 'wide');
  assert.equal(mapPrestonBlairMouthCode('H'), 'open');

  let capturedArgs: string[] = [];
  const rhubarbProvider = new RhubarbLipSyncAlignmentProvider({
    runner: async (args) => {
      capturedArgs = [...args];
      return {
        stdout: JSON.stringify({
          mouthCues: [
            { start: 0.0, end: 0.3, value: 'X' },
            { start: 0.3, end: 0.55, value: 'D' },
            { start: 0.55, end: 0.8, value: 'E' },
            { start: 0.8, end: 1.05, value: 'X' },
            { start: 1.05, end: 1.5, value: 'C' },
            { start: 1.5, end: 1.8, value: 'X' },
          ],
        }),
        stderr: '',
      };
    },
  });

  const englishRes = await AudioAlignmentProviderRegistry.alignAudio(
    { audioBuffer: wav, text: 'Hello friend', lang: 'en', durationMs: 1800 },
    { provider: rhubarbProvider }
  );
  assert.equal(capturedArgs[capturedArgs.indexOf('--recognizer') + 1], 'pocketSphinx');
  assert.ok(capturedArgs.includes('--dialogFile'));
  assert.equal(englishRes.mode, 'speech_recognized_visemes');
  assert.equal(englishRes.isPhonemeAligned, false);
  assert.equal(englishRes.isApproximate, true);
  assert.equal(englishRes.timingSource, 'rhubarb_recognizer');
  assert.match(englishRes.warning || '', /not phoneme\/word forced-alignment/i);
  assert.deepEqual(englishRes.visemeCues[0], { timeMs: 0, shape: 'rest', durationMs: 300 });
  assert.deepEqual(englishRes.visemeCues[1], { timeMs: 300, shape: 'open', durationMs: 250 });
  assert.deepEqual(englishRes.visemeCues[2], { timeMs: 550, shape: 'round', durationMs: 250 });

  const hindiRes = await AudioAlignmentProviderRegistry.alignAudio(
    { audioBuffer: wav, text: 'नमस्ते दोस्त कैसे हो?', lang: 'hi', durationMs: 1800 },
    { provider: rhubarbProvider }
  );
  assert.equal(capturedArgs[capturedArgs.indexOf('--recognizer') + 1], 'phonetic');
  assert.equal(hindiRes.mode, 'speech_recognized_visemes');
  assert.equal(hindiRes.isPhonemeAligned, false);
  assert.equal(hindiRes.isApproximate, true);

  // WAV RMS envelope alignment remains explicitly approximate.
  const wavEnvProvider = new WavEnergyEnvelopeAlignmentProvider();
  const envRes = await AudioAlignmentProviderRegistry.alignAudio(
    { audioBuffer: wav, text: 'नमस्ते दोस्त कैसे हो?', lang: 'hi', durationMs: 1800 },
    { provider: wavEnvProvider }
  );
  assert.equal(envRes.mode, 'audio_envelope_approx');
  assert.equal(envRes.isPhonemeAligned, false);
  assert.equal(envRes.isApproximate, true);
  assert.equal(envRes.timingSource, 'wav_energy_envelope');
  assert.ok(envRes.warning && envRes.warning.includes('Approximate'));

  const cues = envRes.visemeCues;
  const shapeAt = (ms: number) => cues.find((cue) => ms >= cue.timeMs && ms < cue.timeMs + cue.durationMs)?.shape;
  assert.equal(shapeAt(100), 'rest');
  assert.ok(cues.some((cue) => cue.timeMs >= 250 && cue.timeMs < 820 && cue.shape !== 'rest'));
  assert.equal(shapeAt(925), 'rest');
  assert.ok(cues.some((cue) => cue.timeMs >= 1000 && cue.timeMs < 1520 && cue.shape !== 'rest'));
  assert.equal(shapeAt(1650), 'rest');

  const rescaled = rescaleVisemeCues(cues, 2400);
  assert.equal(rescaled[rescaled.length - 1].timeMs + rescaled[rescaled.length - 1].durationMs, 2400);
  assert.deepEqual(generateVisemeCues('', 500), [{ timeMs: 0, shape: 'rest', durationMs: 500 }]);
  assert.ok(generateAudioAlignedVisemeCues('Hello world', 800, wav).length > 0);
});
test('Partial TTS forced regeneration failure clears stale audio, reports failedDialogueIds, marks scene failed, and blocks Remotion export', async () => {
  const storyId = `test-partial-fail-${Date.now()}`;
  const sceneId = `scene-partial-fail-${Date.now()}`;
  const wav = buildSyntheticWavBuffer({
    sampleRate: 24000,
    segments: [{ durationMs: 600, amplitude: 0.4 }],
  });

  const kokoro = TTSProviderFactory.getKokoroProvider();
  const prevAvailable = await kokoro.isAvailable();

  try {
    await createStory({
      id: randomUUID(),
      storyId,
      title: 'Partial Failure Test',
      topic: 'Test',
      ageGroup: '4-7',
      audience: '4-7',
      genre: 'Educational',
      targetDuration: 15,
    });

    await createScene({
      id: randomUUID(),
      sceneId,
      storyId,
      number: 1,
      order: 1,
      title: 'Scene 1',
      narration: '',
      visualPrompt: 'Garden',
      cameraDirection: 'static',
      characterIds: JSON.stringify(['c-dadaji']),
      startMs: 0,
      endMs: 10000,
      estimatedDurationMs: 10000,
      generationStatus: 'completed',
      animationData: {
        version: 1,
        characterInstances: [],
        animationClips: [],
        dialogueLines: [
          {
            id: 'dlg-ok',
            speakerType: 'character',
            characterId: 'c-dadaji',
            characterName: 'Dadaji',
            text: 'Line one succeeds.',
            lang: 'en',
            voice: 'bm_george',
            audioUrl: '/storage/audio/stale-ok.wav',
            audioStatus: 'completed',
            startMs: 250,
            durationMs: 1000,
            visemeCues: [{ timeMs: 0, shape: 'open', durationMs: 1000 }],
          },
          {
            id: 'dlg-fail',
            speakerType: 'character',
            characterId: 'c-dadaji',
            characterName: 'Dadaji',
            text: 'TRIGGERFAILSYNTHESIS',
            lang: 'en',
            voice: 'bm_george',
            audioUrl: '/storage/audio/stale-outdated.wav',
            audioStatus: 'completed',
            startMs: 1600,
            durationMs: 1000,
            visemeCues: [{ timeMs: 0, shape: 'wide', durationMs: 1000 }],
          },
        ],
      },
    });

    kokoro.setMockAvailability(true);
    kokoro.setInferenceRunner(async (params) => {
      if (params.text.includes('TRIGGERFAILSYNTHESIS')) {
        return { success: false, error: 'Simulated Kokoro synthesis outage' };
      }
      await fs.promises.writeFile(params.outputFile, wav);
      return { success: true, sampleRate: 24000 };
    });

    const audioService = new AudioGenerationService();
    const result = await audioService.generateAllSceneDialogues(sceneId, {
      provider: 'kokoro',
      forceRegenerate: true,
    });

    assert.deepEqual(result.failedDialogueIds, ['dlg-fail']);
    assert.equal(result.failures.length, 1);
    assert.equal(result.failures[0].id, 'dlg-fail');

    const okLine = result.find((l) => l.id === 'dlg-ok')!;
    const failLine = result.find((l) => l.id === 'dlg-fail')!;
    assert.equal(okLine.audioStatus, 'completed');
    assert.ok(okLine.audioUrl && !okLine.audioUrl.includes('stale-ok'));

    assert.equal(failLine.audioStatus, 'failed');
    assert.equal(failLine.audioUrl, undefined, 'Stale audioUrl must be cleared on failed regeneration');
    assert.deepEqual(failLine.visemeCues, [], 'Stale visemeCues must be cleared on failed regeneration');
    assert.equal(failLine.lipSyncMeta?.mode, 'unaligned');

    const persistedScene = await getSceneBySceneId(sceneId);
    assert.equal(persistedScene?.generationStatus, 'failed', 'Scene must not remain marked completed on partial TTS failure');

    // Also verify generateSceneSpeechAudio reports failedDialogueIds & success=false on failed line
    const speechRes = await audioService.generateSceneSpeechAudio(sceneId, {
      provider: 'kokoro',
      forceRegenerate: true,
    });
    assert.equal(speechRes.success, false);
    assert.deepEqual(speechRes.failedDialogueIds, ['dlg-fail']);

    // RemotionManifestAdapter must refuse silently exporting stale/failed dialogue artifacts
    const adapter = new RemotionManifestAdapter();
    await assert.rejects(
      () => adapter.buildManifest({ storyId, title: 'Partial Failure Test' }, [persistedScene]),
      /failed TTS status|dlg-fail/i
    );
  } finally {
    kokoro.setInferenceRunner(undefined);
    kokoro.setMockAvailability(prevAvailable ? undefined : false);
    await deleteStory(storyId).catch(() => {});
  }
});

test('actual dialogue duration extends its scene and ripples every following scene', () => {
  const original = [
    { sceneId: 'scene-1', order: 1, startMs: 0, endMs: 5000, estimatedDurationMs: 5000 },
    { sceneId: 'scene-2', order: 2, startMs: 5000, endMs: 10000, estimatedDurationMs: 5000 },
    { sceneId: 'scene-3', order: 3, startMs: 10000, endMs: 15000, estimatedDurationMs: 5000 },
  ];
  const updated = extendSceneWindowsForSpeech(original, 'scene-1', 7200, 400);
  assert.equal(updated[0].startMs, 0);
  assert.equal(updated[0].endMs, 7600);
  assert.equal(updated[0].estimatedDurationMs, 7600);
  assert.equal(updated[1].startMs, 7600);
  assert.equal(updated[1].endMs, 12600);
  assert.equal(updated[2].startMs, 12600);
  assert.equal(updated[2].endMs, 17600);
  assert.equal(original[1].startMs, 5000, 'Input scene data must not be mutated');
});

test('speech timeline expansion never shrinks an already long enough scene', () => {
  const original = [
    { sceneId: 'scene-1', order: 1, startMs: 0, endMs: 10000, estimatedDurationMs: 10000 },
    { sceneId: 'scene-2', order: 2, startMs: 10000, endMs: 15000, estimatedDurationMs: 5000 },
  ];
  const updated = extendSceneWindowsForSpeech(original, 'scene-1', 4000, 400);
  assert.deepEqual(updated, original);
});

test('directional turn clips rotate from front through side to back and persist the final facing', () => {
  const instance: any = {
    instanceId: 'turner-1',
    characterId: 'bear',
    name: 'Bear',
    x: 640,
    y: 520,
    scale: 1,
    rotation: 0,
    flipX: false,
    facingDirection: 'front',
    appearance: { species: 'bear' },
  };
  const turn: any = {
    clipId: 'turn-1',
    instanceId: instance.instanceId,
    action: 'turn',
    startMs: 0,
    durationMs: 1600,
    loop: false,
    facingDirection: 'back',
  };

  assert.equal(evaluatePose(instance, [turn], 0).facingDirection, 'front');
  assert.equal(evaluatePose(instance, [turn], 800).facingDirection, 'right');
  assert.equal(evaluatePose(instance, [turn], 1600).facingDirection, 'back');
  assert.equal(evaluatePose(instance, [turn], 1900).facingDirection, 'back');
});

test('walk clips face the travel direction and produce an alternating limb gait', () => {
  const instance: any = {
    instanceId: 'walker-1',
    characterId: 'bear',
    name: 'Bear',
    x: 640,
    y: 520,
    scale: 1,
    rotation: 0,
    flipX: false,
    facingDirection: 'front',
    appearance: { species: 'bear' },
  };
  const walk: any = {
    clipId: 'walk-1',
    instanceId: instance.instanceId,
    action: 'walk',
    startMs: 0,
    durationMs: 3000,
    loop: false,
    motionMode: 'motion_path',
    motionPath: { startX: 760, startY: 520, endX: 640, endY: 520, easing: 'linear' },
  };

  const pose = evaluatePose(instance, [walk], 350);
  assert.equal(pose.facingDirection, 'left');
  assert.equal(pose.flipX, true);
  assert.ok(Math.abs(pose.leftLegAngle) > 5);
  assert.ok(Math.abs(pose.rightLegAngle) > 5);
  assert.ok(Math.sign(pose.leftLegAngle) !== Math.sign(pose.rightLegAngle));
});



test('ScenePreparationService preserves compound walk, turn and wave action order for one character', () => {
  const walker: ResolvedCharacterInfo = {
    id: 'char-sequence-walker',
    name: 'Chutki',
    species: 'human',
    personality: '',
    visualDescription: '',
    distinctiveFeatures: '',
    canonicalAppearance: {},
    isExisting: true,
  };

  const prepared = ScenePreparationService.prepareScenes(
    [{
      sceneNumber: 1,
      title: 'Forest Gate',
      summary: 'Chutki approaches the gate and greets the viewer',
      visualDescription: 'A forest path ending at an old wooden gate',
      location: 'Forest',
      timeOfDay: 'Day',
      narration: '',
      dialogue: [],
      characterActions: [
        { characterName: 'Chutki', action: 'walk', description: 'walks toward the gate on the right' },
        { characterName: 'Chutki', action: 'turn', description: 'turns around to face the camera' },
        { characterName: 'Chutki', action: 'wave', description: 'waves goodbye' },
      ],
      charactersPresent: ['Chutki'],
      durationSeconds: 12,
    }],
    new Map([['chutki', walker]]),
    [walker],
  );

  const instanceId = prepared[0].animationData.characterInstances[0].instanceId;
  const clips = prepared[0].animationData.animationClips
    .filter((clip) => clip.instanceId === instanceId)
    .sort((a, b) => a.startMs - b.startMs);

  assert.deepEqual(clips.map((clip) => clip.action), ['walk', 'turn', 'wave']);
  assert.ok(clips[0].startMs < clips[1].startMs && clips[1].startMs < clips[2].startMs);
  assert.equal(clips[0].motionMode, 'motion_path');
  assert.equal(clips[0].loop, false);
  assert.equal(clips[1].facingDirection, 'front');
  assert.equal(clips[2].loop, true, 'The final wave can hold as a looping end pose');
});

