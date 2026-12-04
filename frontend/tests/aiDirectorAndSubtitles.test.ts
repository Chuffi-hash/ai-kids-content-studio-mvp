import { register } from 'node:module';

register(
  'data:text/javascript,' +
    encodeURIComponent(
      'export async function load(url, context, nextLoad) { ' +
        'if (url.endsWith(".css")) return { format: "module", shortCircuit: true, source: "export default {};" }; ' +
        'if (url.endsWith("/utils/urlHelper.ts")) return { format: "module", shortCircuit: true, source: "export const getApiUrl = () => \\"http://localhost:5001\\"; export const resolveAssetUrl = (u) => !u ? \\"\\" : (u.startsWith(\\"http://\\") || u.startsWith(\\"https://\\")) ? u : \\"http://localhost:5001\\" + u;" }; ' +
        'return nextLoad(url, context); }'
    )
);

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AIDirectorJobStatus, EditorScene, EditorStory } from '../src/types/editor.js';
import {
  buildRetryDirectorPayload,
  clearStoredDirectorJobId,
  createDirectorIdempotencyKey,
  extractSceneProgressFromStage,
  isDirectorJobActive,
  isDirectorJobTerminal,
  normalizeDirectorLifecycleState,
  readStoredDirectorJobId,
  resolveDirectorStageSteps,
  saveStoredDirectorJobId,
} from '../src/components/story/director.utils.js';
import {
  evaluateDialogueTimingStatus,
  evaluateNarrationTimingStatus,
  getAlignmentStatusPresentation,
  summarizeStorySubtitleDiagnostics,
} from '../src/components/editor/subtitles.utils.js';
import { getDefaultSubtitleThemeForTemplate } from '../src/components/editor/productionOptions.js';

const { default: StoryBuilder } = await import('../src/components/story/StoryBuilder.js');
const { AIDirectorProgressPanel } = await import('../src/components/story/AIDirectorProgressPanel.js');
const { ExportModal } = await import('../src/components/editor/ExportModal.js');
const { PropertiesInspector } = await import('../src/components/editor/PropertiesInspector.js');
const { DialogueInspector } = await import('../src/components/editor/animation/DialogueInspector.js');
const { Timeline } = await import('../src/components/editor/Timeline.js');

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

test('AI Director idempotency keys are unique and retry payload always generates a brand new key', () => {
  const key1 = createDirectorIdempotencyKey();
  const key2 = createDirectorIdempotencyKey();
  assert.notEqual(key1, key2);
  assert.match(key1, /^director-/);

  const retryPayload = buildRetryDirectorPayload({
    request: {
      topic: 'A brave little owl learns to share',
      language: 'hi',
      ageGroup: '4-6',
      audience: 'Preschoolers',
      desiredDurationSeconds: 0,
      sceneCount: 4,
      genre: 'moral',
      visualStyle: 'storybook_illustration',
      lesson: 'Sharing brings joy',
      format: '9:16',
      resolution: '1080p',
      fps: 30,
      ttsProvider: 'kokoro',
      templateId: 'educational',
      subtitleTheme: 'karaoke',
      backgroundMusic: 'gentle-storybook',
      musicVolume: 0.25,
      idempotencyKey: key1,
    },
  });

  assert.equal(retryPayload.topic, 'A brave little owl learns to share');
  assert.equal(retryPayload.format, '9:16');
  assert.equal(retryPayload.desiredDurationSeconds, 0);
  assert.equal(retryPayload.templateId, 'educational');
  assert.equal(retryPayload.subtitleTheme, 'karaoke');
  assert.notEqual(retryPayload.idempotencyKey, key1);
  assert.match(String(retryPayload.idempotencyKey), /^director-/);
});

test('AI Director lifecycle normalization, stage step resolution, and reload recovery work without storing secrets', () => {
  const storage = createMemoryStorage();
  saveStoredDirectorJobId('dir-job-99', storage);
  assert.equal(readStoredDirectorJobId(storage), 'dir-job-99');
  const persisted = JSON.stringify(storage.dump());
  assert.equal(persisted.includes('token'), false);
  assert.equal(persisted.includes('password'), false);
  clearStoredDirectorJobId(storage);
  assert.equal(readStoredDirectorJobId(storage), null);

  assert.deepEqual(extractSceneProgressFromStage('Generating background 2 of 5...'), {
    currentScene: 2,
    totalScenes: 5,
    phase: 'backgrounds',
  });
  assert.deepEqual(extractSceneProgressFromStage('Generating audio for scene 3 of 5...'), {
    currentScene: 3,
    totalScenes: 5,
    phase: 'audio',
  });

  const activeJob: AIDirectorJobStatus = {
    id: 'dir-job-99',
    status: 'processing',
    lifecycleState: 'GENERATING_BACKGROUNDS',
    progress: 38,
    stage: 'Generating background 2 of 5...',
    createdAt: '2026-12-04T10:00:00Z',
    updatedAt: '2026-12-04T10:01:00Z',
  };
  assert.equal(normalizeDirectorLifecycleState(activeJob), 'GENERATING_BACKGROUNDS');
  assert.equal(isDirectorJobActive(activeJob), true);
  assert.equal(isDirectorJobTerminal(activeJob), false);

  const steps = resolveDirectorStageSteps(activeJob);
  const bgStep = steps.find((s) => s.id === 'backgrounds');
  assert.equal(bgStep?.status, 'active');
  assert.equal(bgStep?.detail, 'Scene 2 of 5');
  assert.equal(steps.find((s) => s.id === 'story')?.status, 'completed');

  const completedJob: AIDirectorJobStatus = {
    ...activeJob,
    status: 'completed',
    lifecycleState: 'COMPLETED',
    progress: 100,
    stage: 'Complete',
    storyId: 'story-abc',
    downloadUrl: '/exports/story-abc.mp4',
  };
  assert.equal(isDirectorJobActive(completedJob), false);
  assert.equal(isDirectorJobTerminal(completedJob), true);
  assert.ok(resolveDirectorStageSteps(completedJob).every((s) => s.status === 'completed'));
});

test('StoryBuilder renders Create Complete Video with AI Director alongside draft/import modes and all director fields', () => {
  const html = renderToStaticMarkup(
    React.createElement(StoryBuilder, {
      initialMode: 'director',
      characters: [{ id: 'c1', name: 'Pip' } as any],
      musicTracks: [{ id: 'gentle-storybook', name: 'Gentle Storybook' } as any],
      ttsProviders: [{ id: 'kokoro', name: 'Kokoro-82M', available: true, isFree: true }],
      onGenerate: () => undefined,
      onLaunchDirector: () => undefined,
      onImport: () => undefined,
    }),
  );

  assert.match(html, /Create Complete Video with AI Director/);
  assert.match(html, /Generate Story Draft/);
  assert.match(html, /Import Existing Script/);
  assert.match(html, /Adaptive/);
  assert.match(html, /Speech Bubble|Character Speech Bubble/);
  assert.match(html, /Create Complete Video/);
});

test('AIDirectorProgressPanel enforces active Cancel, failure Retry/Open Partial, and Completed MP4 preview/download', () => {
  const activeHtml = renderToStaticMarkup(
    React.createElement(AIDirectorProgressPanel, {
      job: {
        id: 'dir-1',
        status: 'processing',
        lifecycleState: 'GENERATING_AUDIO',
        progress: 68,
        stage: 'Generating audio for scene 2 of 4...',
        storyId: 'story-1',
        createdAt: '2026-12-04T10:00:00Z',
        updatedAt: '2026-12-04T10:01:00Z',
      },
      onCancel: () => undefined,
      onOpenInEditor: () => undefined,
    }),
  );
  assert.match(activeHtml, /dir-1/);
  assert.match(activeHtml, /Scene 2 of 4/);
  assert.match(activeHtml, /Cancel Generation/);

  const failedHtml = renderToStaticMarkup(
    React.createElement(AIDirectorProgressPanel, {
      job: {
        id: 'dir-1',
        status: 'failed',
        lifecycleState: 'FAILED',
        progress: 45,
        stage: 'Failed during backgrounds',
        error: 'Image worker timeout',
        storyId: 'story-partial-1',
        createdAt: '2026-12-04T10:00:00Z',
        updatedAt: '2026-12-04T10:01:00Z',
      },
      onCancel: () => undefined,
      onRetry: () => undefined,
      onOpenInEditor: () => undefined,
    }),
  );
  assert.doesNotMatch(failedHtml, /Cancel Generation/);
  assert.match(failedHtml, /Retry Generation/);
  assert.match(failedHtml, /Open Partial Story in Editor/);
  assert.match(failedHtml, /Image worker timeout/);

  const completedHtml = renderToStaticMarkup(
    React.createElement(AIDirectorProgressPanel, {
      job: {
        id: 'dir-1',
        status: 'completed',
        lifecycleState: 'COMPLETED',
        progress: 100,
        stage: 'Export finished',
        storyId: 'story-final-1',
        downloadUrl: '/storage/exports/final-movie.mp4',
        createdAt: '2026-12-04T10:00:00Z',
        updatedAt: '2026-12-04T10:03:00Z',
      },
      onOpenInEditor: () => undefined,
    }),
  );
  assert.doesNotMatch(completedHtml, /Cancel Generation/);
  assert.match(completedHtml, /<video[^>]+src="http:\/\/localhost:5001\/storage\/exports\/final-movie\.mp4"/);
  assert.match(completedHtml, /Download Final MP4/);
  assert.match(completedHtml, /Open in Editor/);
});

test('Alignment status presentation separates Ready/Disabled/Unavailable without green state on disabled/estimated', () => {
  const ready = getAlignmentStatusPresentation({
    success: true,
    wordAlignment: {
      provider: 'whisperx',
      enabled: true,
      available: true,
      status: 'ready',
      languages: ['en', 'hi'],
      timingSource: 'forced_aligner',
      message: 'WhisperX ready',
    },
    visemeAlignment: {
      provider: 'rhubarb',
      separateFromWordAlignment: true,
      message: 'Visemes drive character mouth shapes separately.',
    },
  });
  assert.equal(ready.status, 'ready');
  assert.equal(ready.tone, 'info');

  const disabled = getAlignmentStatusPresentation({
    success: true,
    wordAlignment: {
      provider: 'whisperx',
      enabled: false,
      available: false,
      status: 'disabled',
      languages: ['en', 'hi'],
      timingSource: 'estimated',
      message: 'Disabled in configuration',
    },
  });
  assert.equal(disabled.status, 'disabled');
  assert.equal(disabled.tone, 'warning');
  assert.match(disabled.badgeText, /Estimated Timing/);
  assert.match(disabled.visemeNote, /separate stream/i);

  const unavailable = getAlignmentStatusPresentation({
    success: true,
    wordAlignment: {
      provider: 'whisperx',
      enabled: true,
      available: false,
      status: 'unavailable',
      languages: ['en', 'hi'],
      timingSource: 'estimated',
      message: 'Binary missing',
    },
  });
  assert.equal(unavailable.status, 'unavailable');
  assert.equal(unavailable.tone, 'warning');
});

test('Narration stale timing persists across textarea blur and estimated timings never show Word aligned', () => {
  const alignedScene: EditorScene = {
    sceneId: 's-1',
    id: 's-1',
    storyId: 'st-1',
    title: 'Scene 1',
    number: 1,
    order: 0,
    narration: 'Updated text saved after blur',
    visualPrompt: 'Forest',
    cameraDirection: 'wide',
    estimatedDurationMs: 4000,
    startMs: 0,
    endMs: 4000,
    audioUrl: '/audio/s1.wav',
    actualAudioDurationMs: 3800,
    characterIds: [],
    animationData: {
      version: 1,
      viewport: { width: 1280, height: 720 },
      characterInstances: [],
      animationClips: [],
      narrationSourceText: 'Original text used for audio',
      narrationWordTimings: [
        { text: 'Original', startMs: 0, endMs: 500 },
        { text: 'text', startMs: 500, endMs: 900 },
      ],
      narrationWordTimingSource: 'forced_aligner',
      narrationWordTimingIsApproximate: false,
      dialogueLines: [
        {
          id: 'dlg-aligned',
          speakerType: 'character',
          characterName: 'Meera',
          text: 'नमस्ते!',
          startMs: 0,
          durationMs: 1200,
          audioUrl: '/audio/d1.wav',
          wordTimings: [{ text: 'नमस्ते!', startMs: 0, endMs: 900 }],
          wordTimingSource: 'forced_aligner',
          wordTimingIsApproximate: false,
        },
        {
          id: 'dlg-est',
          speakerType: 'character',
          characterName: 'Pip',
          text: 'Let us go!',
          startMs: 1300,
          durationMs: 1500,
          audioUrl: '/audio/d2.wav',
          wordTimings: [
            { text: 'Let', startMs: 0, endMs: 400 },
            { text: 'us', startMs: 400, endMs: 800 },
            { text: 'go!', startMs: 800, endMs: 1300 },
          ],
          wordTimingSource: 'estimated',
          wordTimingIsApproximate: true,
        },
      ],
    },
  };

  // Even when draft === scene.narration (i.e. AFTER blur committed the edit), stale check still trips!
  const narrEvalAfterBlur = evaluateNarrationTimingStatus(alignedScene, 'Updated text saved after blur');
  assert.equal(narrEvalAfterBlur.isStale, true);
  assert.equal(narrEvalAfterBlur.tone, 'warning');
  assert.match(narrEvalAfterBlur.badgeLabel, /Stale/i);

  const alignedEval = evaluateDialogueTimingStatus(alignedScene.animationData!.dialogueLines![0]);
  assert.equal(alignedEval.tone, 'aligned');
  assert.equal(alignedEval.badgeLabel, 'Word aligned');

  const estimatedEval = evaluateDialogueTimingStatus(alignedScene.animationData!.dialogueLines![1]);
  assert.equal(estimatedEval.tone, 'estimated');
  assert.equal(estimatedEval.badgeLabel, 'Estimated timing');

  const diagnostics = summarizeStorySubtitleDiagnostics([alignedScene]);
  assert.equal(diagnostics.staleCount, 1);
  assert.equal(diagnostics.alignedCount, 1);
  assert.equal(diagnostics.estimatedCount, 1);

  assert.equal(getDefaultSubtitleThemeForTemplate('educational'), 'karaoke');
  assert.equal(getDefaultSubtitleThemeForTemplate('moral-story'), 'classic');
  assert.equal(getDefaultSubtitleThemeForTemplate('nursery-learning'), 'minimal');
  assert.equal(getDefaultSubtitleThemeForTemplate('kids-story'), 'speech-bubble');
});

test('PropertiesInspector, DialogueInspector, ExportModal, and Timeline render alignment status & stale warnings cleanly', () => {
  const mockScene: EditorScene = {
    sceneId: 's-ui',
    id: 's-ui',
    storyId: 'st-ui',
    title: 'Scene One',
    number: 1,
    order: 0,
    narration: 'Edited narration after blur',
    visualPrompt: 'Garden',
    cameraDirection: 'wide',
    estimatedDurationMs: 8000,
    startMs: 0,
    endMs: 8000,
    audioUrl: '/uploads/narr.wav',
    actualAudioDurationMs: 4100,
    characterIds: ['c1'],
    animationData: {
      version: 1,
      viewport: { width: 1280, height: 720 },
      characterInstances: [],
      animationClips: [],
      narrationSourceText: 'Original narration before edit',
      narrationWordTimings: [{ text: 'Original', startMs: 0, endMs: 500 }],
      narrationWordTimingSource: 'forced_aligner',
      narrationWordTimingIsApproximate: false,
      // Scenes with generated audio carry the stored speech schedule the backend writes;
      // the timeline places clips from it, exactly as export does.
      speechSchedule: {
        version: 1, initialPauseMs: 250, speechGapMs: 350,
        narrationStartMs: 250, narrationDurationMs: 4100,
        items: [{ id: 'dlg-1', type: 'dialogue', speakerId: 'dlg-1', speakerName: 'dlg-1', startMs: 200, durationMs: 2600, endMs: 2800 }, { id: 'dlg-2', type: 'dialogue', speakerId: 'dlg-2', speakerName: 'dlg-2', startMs: 3200, durationMs: 2600, endMs: 5800 }],
        totalSpeechDurationMs: 5800, hasUnintendedOverlap: false, overlaps: [],
      },
      dialogueLines: [
        {
          id: 'dlg-1',
          speakerType: 'character',
          characterName: 'Pip',
          text: 'नमस्ते दोस्त',
          lang: 'hi',
          startMs: 200,
          durationMs: 2600,
          audioUrl: '/uploads/dlg1.wav',
          wordTimings: [{ text: 'नमस्ते', startMs: 0, endMs: 700 }],
          wordTimingSource: 'estimated',
          wordTimingIsApproximate: true,
        },
        {
          id: 'dlg-2',
          speakerType: 'narrator',
          characterName: 'Narrator',
          text: 'And so they walked home.',
          lang: 'en-us',
          startMs: 3200,
          durationMs: 2600,
          audioUrl: '/uploads/dlg2.wav',
          wordTimings: [{ text: 'And', startMs: 0, endMs: 300 }],
          wordTimingSource: 'forced_aligner',
          wordTimingIsApproximate: false,
        },
      ],
    },
  };

  const disabledStatus = {
    success: true,
    wordAlignment: {
      provider: 'whisperx',
      enabled: false,
      available: false,
      status: 'disabled' as const,
      languages: ['en', 'hi'],
      timingSource: 'estimated',
      message: 'WhisperX alignment disabled',
    },
  };

  const propHtml = renderToStaticMarkup(
    React.createElement(PropertiesInspector, {
      isOpen: true,
      scene: mockScene,
      characters: [],
      playheadMs: 0,
      storyId: 'st-ui',
      activeInspectorTab: 'narration',
      wordAlignmentStatus: disabledStatus,
      onUpdateScene: () => undefined,
      onGenerateImage: async () => undefined,
      onGenerateVoice: async () => undefined,
      onGenerateVideo: async () => undefined,
      onSplitScene: () => undefined,
      onDuplicateScene: () => undefined,
      onDeleteScene: () => undefined,
      versions: [],
      onRestoreVersion: () => undefined,
    }),
  );
  assert.match(propHtml, /Stale narration timing/);
  assert.match(propHtml, /Narration speech or voice settings changed/);

  const dlgListHtml = renderToStaticMarkup(
    React.createElement(DialogueInspector, {
      scene: mockScene,
      characters: [{ id: 'c1', name: 'Pip' } as any],
      selectedDialogueId: null,
      alignmentStatus: disabledStatus,
      onSelectDialogue: () => undefined,
      onUpdateDialogue: () => undefined,
      onDeleteDialogue: async () => undefined,
      onAddDialogue: () => undefined,
    }),
  );
  assert.match(dlgListHtml, /Word Alignment \(Subtitles\)/);
  assert.match(dlgListHtml, /Estimated timing/);
  assert.match(dlgListHtml, /Word aligned/);
  assert.match(dlgListHtml, /Narrator/);

  const story: EditorStory = {
    storyId: 'st-ui',
    id: 'st-ui',
    title: 'Parity Story',
    scenes: [mockScene],
    characters: [],
    totalDurationMs: 4500,
  };
  const exportHtml = renderToStaticMarkup(
    React.createElement(ExportModal, {
      isOpen: true,
      onClose: () => undefined,
      story,
      totalDurationMs: 4500,
      selectedMusic: null,
      musicVolume: 0.2,
      initialFormat: '9:16',
      alignmentStatus: disabledStatus,
      subtitleTheme: 'karaoke',
      templateId: 'educational',
      onExportSuccess: () => undefined,
    }),
  );
  assert.match(exportHtml, /Word Alignment &amp; Subtitle Check/);
  assert.match(exportHtml, /1 Estimated Timing/);
  assert.match(exportHtml, /1 Word Aligned/);
  assert.match(exportHtml, /1 Stale After Edit/);

  const timelineHtml = renderToStaticMarkup(
    React.createElement(Timeline, {
      scenes: [mockScene],
      activeSceneId: 's-ui',
      onSelectScene: () => undefined,
      playheadMs: 0,
      onSeek: () => undefined,
      totalDurationMs: 8000,
      onUpdateScenes: () => undefined,
      onAddScene: () => undefined,
      onSplitScene: () => undefined,
      onMergeScenes: () => undefined,
    }),
  );
  assert.match(timelineHtml, />STALE</);
  assert.match(timelineHtml, />ALIGNED</);
  assert.match(timelineHtml, />EST</);
});

test('Light mode, dark mode, and responsive CSS rules cover AI Director and subtitle timing badges cleanly', () => {
  const storyCss = fs.readFileSync(
    path.resolve(import.meta.dirname, '../src/components/story/story.css'),
    'utf8',
  );
  const editorCss = fs.readFileSync(
    path.resolve(import.meta.dirname, '../src/components/editor/editor.css'),
    'utf8',
  );

  assert.match(storyCss, /\.director-progress-card/);
  assert.match(storyCss, /\[data-theme="dark"\] \.director-recovery-message|body:not\(\.theme-light\) \.director-recovery-message/);
  assert.match(storyCss, /@media\s*\(max-width:\s*900px\)/);
  assert.match(storyCss, /@media\s*\(max-width:\s*600px\)/);

  assert.match(editorCss, /\.ed-timing-badge\.aligned/);
  assert.match(editorCss, /\.ed-timing-badge\.estimated/);
  assert.match(editorCss, /\[data-theme="light"\] \.ed-timing-badge\.estimated/);
  assert.match(editorCss, /\[data-theme="light"\] \.ed-remotion-meta-strip/);
});
