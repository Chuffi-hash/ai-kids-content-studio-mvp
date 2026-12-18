import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FlowBrowserWorker,
  FLOW_TAB_ROLES,
  getJobPageRole,
} from '../src/flow-browser.mjs';
import { detectMediaType } from '../src/image-validation.mjs';

function createMockPage(initialUrl = 'https://flow.google.com/project/default-proj') {
  let currentUrl = initialUrl;
  let closed = false;
  const sessionStorageMap = new Map();
  const listeners = new Map();
  const calls = { goto: [], bringToFront: 0 };

  const page = {
    calls,
    url: () => currentUrl,
    goto: async (targetUrl) => {
      calls.goto.push(targetUrl);
      currentUrl = targetUrl;
    },
    isClosed: () => closed,
    close: async () => {
      closed = true;
      for (const cb of listeners.get('close') || []) cb();
    },
    mainFrame: () => page,
    on: (evt, cb) => {
      if (!listeners.has(evt)) listeners.set(evt, []);
      listeners.get(evt).push(cb);
    },
    evaluate: async (fn, arg) => {
      if (typeof fn !== 'function') return null;
      const codeStr = fn.toString();
      if (codeStr.includes('sessionStorage.setItem')) {
        sessionStorageMap.set(arg.key, arg.val);
        return undefined;
      }
      if (codeStr.includes('sessionStorage.getItem')) {
        return sessionStorageMap.get(arg) || null;
      }
      return fn(arg);
    },
    bringToFront: async () => {
      calls.bringToFront += 1;
    },
    getByRole: () => ({
      count: async () => 0,
      first: () => ({ click: async () => {} }),
    }),
    getByPlaceholder: () => ({
      count: async () => 0,
      first: () => ({ click: async () => {} }),
    }),
    locator: () => ({
      count: async () => 0,
      first: () => ({ count: async () => 0 }),
    }),
    mouse: { move: async () => {}, click: async () => {} },
    keyboard: { press: async () => {}, type: async () => {} },
  };
  return page;
}

function createWorker() {
  const pageBg = createMockPage('https://flow.google.com/project/bg-proj');
  const pageChar = createMockPage('https://flow.google.com/project/char-proj/character/char-1');
  const pageOverlay = createMockPage('https://flow.google.com/project/overlay-proj');

  const pages = [pageBg, pageChar, pageOverlay];
  const context = {
    pages: () => pages.filter((p) => !p.isClosed()),
    newPage: async () => {
      const p = createMockPage('about:blank');
      pages.push(p);
      return p;
    },
    close: async () => {},
  };

  const worker = new FlowBrowserWorker({
    profileDir: 'test-profile-overlay',
    backendUrl: 'http://127.0.0.1:5001',
  });
  worker.context = context;
  worker.page = pageBg;
  worker.registerFlowPage(pageBg, { role: FLOW_TAB_ROLES.BACKGROUND, projectId: 'bg-proj' });
  worker.registerFlowPage(pageChar, { role: FLOW_TAB_ROLES.CHARACTER, projectId: 'char-proj' });
  worker.registerFlowPage(pageOverlay, { role: FLOW_TAB_ROLES.OVERLAY, projectId: 'overlay-proj' });
  worker.sessionState = {
    browserRunning: true,
    flowPageOpen: true,
    googleAuthenticated: true,
    manualLoginRequired: false,
    googleSigninBlocked: false,
    projectSelected: true,
    authenticationStatus: 'authenticated',
    lastError: '',
  };
  return { worker, pageBg, pageChar, pageOverlay };
}

test('FLOW_TAB_ROLES.OVERLAY isolates overlay jobs onto their own tab without affecting background or character tabs', async () => {
  assert.equal(FLOW_TAB_ROLES.OVERLAY, 'overlay');
  assert.equal(getJobPageRole({ targetType: 'overlay' }), 'overlay');
  assert.equal(getJobPageRole({ assetType: 'overlay' }), 'overlay');

  const { worker, pageBg, pageChar, pageOverlay } = createWorker();

  const resolvedOverlayPage = await worker.resolveJobPage({
    id: 'ov-job-1',
    targetType: 'overlay',
    googleFlowProjectId: 'overlay-proj',
  });
  assert.equal(resolvedOverlayPage, pageOverlay);
  assert.notEqual(resolvedOverlayPage, pageBg);
  assert.notEqual(resolvedOverlayPage, pageChar);

  const status = await worker.getSessionStatus();
  assert.ok(status.tabs.overlay, 'session status includes dedicated overlay tab');
  assert.equal(status.tabs.overlay.open, true);
  assert.equal(status.tabs.overlay.url, 'https://flow.google.com/project/overlay-proj');
  assert.equal(pageBg.url(), 'https://flow.google.com/project/bg-proj');
  assert.equal(pageChar.url(), 'https://flow.google.com/project/char-proj/character/char-1');
});

test('createJob accepts overlay jobs for still and video VFX without characterId/sceneId and preserves overlay metadata', async () => {
  const { worker } = createWorker();

  const created = worker.createJob({
    overlayJobId: 'ov-flow-1',
    targetType: 'overlay',
    mediaType: 'video',
    prompt: 'Sparkling cartoon stars on pure chroma green screen #00FF00',
    projectUrl: 'https://flow.google.com/project/overlay-vfx',
    aspectRatio: '1:1',
    loop: true,
    durationSeconds: 3,
    name: 'Sparkling Stars',
    folderId: 'folder-particles',
    tags: ['stars', 'loop'],
  });

  assert.equal(created.overlayJobId, 'ov-flow-1');
  assert.equal(created.targetType, 'overlay');
  assert.equal(created.pageRole, 'overlay');
  assert.equal(created.mediaType, 'video');
  assert.equal(created.overlayName, 'Sparkling Stars');
  assert.equal(created.folderId, 'folder-particles');
  assert.deepEqual(created.tags, ['stars', 'loop']);
  assert.equal(created.projectUrl, 'https://flow.google.com/project/overlay-vfx');
  assert.equal(created.googleFlowProjectId, 'overlay-vfx');
});

test('detectMediaType identifies still PNG/JPEG/WebP and animated WebM/MP4/GIF overlay signatures', () => {
  assert.deepEqual(
    detectMediaType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])),
    { kind: 'image', mimeType: 'image/png', extension: 'png' },
  );
  assert.deepEqual(
    detectMediaType(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x93, 0x42, 0x82, 0x88, 0x77, 0x65, 0x62, 0x6d])),
    { kind: 'video', mimeType: 'video/webm', extension: 'webm' },
  );
  assert.deepEqual(
    detectMediaType(Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32])),
    { kind: 'video', mimeType: 'video/mp4', extension: 'mp4' },
  );
  assert.deepEqual(
    detectMediaType(Buffer.from('GIF89a......')),
    { kind: 'animated_image', mimeType: 'image/gif', extension: 'gif' },
  );
});
