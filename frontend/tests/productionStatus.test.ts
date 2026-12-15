import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveSceneView, filterSceneViews, countSceneFilters } from '../src/components/production/production.utils.js';

function baseScene(overrides: any = {}): any {
  return {
    id: 's1',
    sceneId: 'scene-1',
    storyId: 'story-1',
    title: 'Scene One',
    number: 1,
    order: 0,
    startMs: 0,
    endMs: 4000,
    narration: '',
    ...overrides,
  };
}

test('image track is missing without any background image', () => {
  const view = deriveSceneView(baseScene());
  assert.equal(view.image.status, 'missing');
});

test('image track is ready from scene.imageUrl', () => {
  const view = deriveSceneView(baseScene({ imageUrl: '/storage/a.png' }));
  assert.equal(view.image.status, 'ready');
  assert.equal(view.image.url, '/storage/a.png');
});

test('image track is missing when the background was explicitly removed, even with a stale imageUrl', () => {
  const view = deriveSceneView(
    baseScene({ imageUrl: '/storage/a.png', animationData: { background: { removed: true } } }),
  );
  assert.equal(view.image.status, 'missing');
});

test('voice track is not-needed with no narration and no dialogue text', () => {
  const view = deriveSceneView(baseScene());
  assert.equal(view.voice.status, 'not-needed');
});

test('voice track is missing when narration text has no audio yet', () => {
  const view = deriveSceneView(baseScene({ narration: 'Once upon a time.' }));
  assert.equal(view.voice.status, 'missing');
});

test('voice track is ready when narration audio is present', () => {
  const view = deriveSceneView(baseScene({ narration: 'Once upon a time.', audioUrl: '/storage/n.mp3' }));
  assert.equal(view.voice.status, 'ready');
});

test('voice track is failed when any dialogue line failed TTS', () => {
  const view = deriveSceneView(
    baseScene({
      animationData: {
        dialogueLines: [
          { id: 'd1', text: 'Hello!', audioStatus: 'failed', audioError: 'Provider error' },
        ],
      },
    }),
  );
  assert.equal(view.voice.status, 'failed');
  assert.equal(view.voice.error, 'Provider error');
});

test('voice track ignores dialogue lines with empty text', () => {
  const view = deriveSceneView(
    baseScene({ animationData: { dialogueLines: [{ id: 'd1', text: '   ' }] } }),
  );
  assert.equal(view.voice.status, 'not-needed');
});

test('animation track is not-needed with no character instances', () => {
  const view = deriveSceneView(baseScene());
  assert.equal(view.animation.status, 'not-needed');
});

test('animation track is ready with at least one character instance', () => {
  const view = deriveSceneView(
    baseScene({ animationData: { characterInstances: [{ id: 'c1' }] } }),
  );
  assert.equal(view.animation.status, 'ready');
});

test('video clip track is optional, not an error, when absent', () => {
  const view = deriveSceneView(baseScene());
  assert.equal(view.video.status, 'optional');
});

test('video clip track is ready when a clip URL is saved', () => {
  const view = deriveSceneView(baseScene({ videoUrl: '/storage/clip.mp4' }));
  assert.equal(view.video.status, 'ready');
});

// ── filterSceneViews ──────────────────────────────────────────────────────────

function readyScene(overrides: any = {}) {
  return deriveSceneView(baseScene({ imageUrl: '/img.png', audioUrl: '/aud.mp3', narration: 'x', ...overrides }));
}

function missingImageScene() {
  return deriveSceneView(baseScene({ narration: 'x', audioUrl: '/aud.mp3' }));
}

function missingVoiceScene() {
  return deriveSceneView(baseScene({ imageUrl: '/img.png', narration: 'x' }));
}

test('filter all returns every view', () => {
  const views = [readyScene(), missingImageScene(), missingVoiceScene()];
  assert.equal(filterSceneViews(views, 'all', '').length, 3);
});

test('filter needs-work returns scenes with missing image or voice', () => {
  const views = [readyScene(), missingImageScene(), missingVoiceScene()];
  assert.equal(filterSceneViews(views, 'needs-work', '').length, 2);
});

test('filter missing-image returns only image-missing/failed scenes', () => {
  const views = [readyScene(), missingImageScene(), missingVoiceScene()];
  const result = filterSceneViews(views, 'missing-image', '');
  assert.equal(result.length, 1);
  assert.equal(result[0].image.status, 'missing');
});

test('filter missing-voice returns only voice-missing/failed scenes', () => {
  const views = [readyScene(), missingImageScene(), missingVoiceScene()];
  const result = filterSceneViews(views, 'missing-voice', '');
  assert.equal(result.length, 1);
  assert.equal(result[0].voice.status, 'missing');
});

test('filter ready returns only fully-ready scenes', () => {
  const views = [readyScene(), missingImageScene(), missingVoiceScene()];
  const result = filterSceneViews(views, 'ready', '');
  assert.equal(result.length, 1);
  assert.equal(result[0].image.status, 'ready');
  assert.equal(result[0].voice.status, 'ready');
});

test('scene search filters by title', () => {
  const a = { ...readyScene(), title: 'Forest' };
  const b = { ...readyScene(), title: 'Castle' };
  const result = filterSceneViews([a, b], 'all', 'fore');
  assert.equal(result.length, 1);
  assert.equal(result[0].title, 'Forest');
});

test('filter exports passes all scenes through (export panel shown by parent)', () => {
  const views = [readyScene(), missingImageScene()];
  assert.equal(filterSceneViews(views, 'exports', '').length, 2);
});

// ── countSceneFilters ─────────────────────────────────────────────────────────

test('countSceneFilters totals match the views', () => {
  const views = [readyScene(), missingImageScene(), missingVoiceScene()];
  const counts = countSceneFilters(views, 2);
  assert.equal(counts.all, 3);
  assert.equal(counts['needs-work'], 2);
  assert.equal(counts['missing-image'], 1);
  assert.equal(counts['missing-voice'], 1);
  assert.equal(counts.ready, 1);
  assert.equal(counts.exports, 2);
});

test('ready count excludes scenes with not-needed voice (voice-only ready)', () => {
  // scene has image ready, no narration → voice is not-needed → should count as ready
  const noVoiceScene = deriveSceneView(baseScene({ imageUrl: '/img.png' }));
  const counts = countSceneFilters([noVoiceScene], 0);
  assert.equal(counts.ready, 1);
});
