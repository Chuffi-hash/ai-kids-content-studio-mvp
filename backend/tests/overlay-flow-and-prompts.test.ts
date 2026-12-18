import 'dotenv/config';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
// @ts-ignore
import ffmpegStatic from '@ffmpeg-installer/ffmpeg';
import { prisma } from '../src/services/database/database.service.js';
import { overlayProcessingIdle } from '../src/services/overlays/overlay-asset.service.js';
import { GoogleFlowCredentialService } from '../src/services/google-flow/google-flow-credential.service.js';
import { overlayRouter } from '../src/routes/overlays.js';

const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-flow-store-'));
process.env.STORAGE_DIR = path.relative(process.cwd(), storage);

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use('/api/overlays', overlayRouter);
const server = app.listen(0);
const base = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/overlays`;

const createdAssetIds: string[] = [];
let originalMetadata: any = {};

// Tiny mock Google Flow worker HTTP server for end-to-end backend overlay Flow tests
const workerJobs = new Map<string, any>();
let lastReceivedWorkerPayload: any = null;
const mockWorkerServer = http.createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk);
  const bodyStr = Buffer.concat(chunks).toString('utf8');
  const url = req.url || '/';

  res.setHeader('Content-Type', 'application/json');

  if (req.method === 'GET' && url === '/session/status') {
    res.end(JSON.stringify({
      session: {
        connected: true,
        browserRunning: true,
        googleAuthenticated: true,
        canPrepareJob: true,
        message: 'Mock worker authenticated',
      },
    }));
    return;
  }

  if (req.method === 'GET' && url === '/health') {
    res.end(JSON.stringify({ ok: true }));
    return;
  }

    const sendJson = (code: number, data: unknown) => {
      res.statusCode = code;
      res.end(JSON.stringify(data));
    };

    if (req.method === 'POST' && url === '/jobs') {
      const parsed = JSON.parse(bodyStr || '{}');
      lastReceivedWorkerPayload = parsed;
      const id = parsed.overlayJobId || `wk-${Date.now()}`;
      const job = {
        id,
        targetType: parsed.targetType,
        status: 'generating',
        message: 'Generating in mock Flow',
        updatedAt: new Date().toISOString(),
      };
      workerJobs.set(id, job);
      return sendJson(202, { job });
    }

    const cancelMatch = url.match(/^\/jobs\/([^/?]+)\/cancel$/);
    if (req.method === 'POST' && cancelMatch) {
      const job = workerJobs.get(cancelMatch[1]);
      if (!job) return sendJson(404, { error: 'Not found' });
      job.status = 'cancelled';
      return sendJson(200, { job });
    }

    const jobMatch = url.match(/^\/jobs\/([^/?]+)$/);
    if (req.method === 'DELETE' && jobMatch) {
      const job = workerJobs.get(jobMatch[1]);
      if (!job) return sendJson(404, { error: 'Not found' });
      job.status = 'cancelled';
      return sendJson(200, { job });
    }
    if (req.method === 'GET' && jobMatch) {
      const job = workerJobs.get(jobMatch[1]);
      if (!job) return sendJson(404, { error: 'Not found' });
      return sendJson(200, { job });
    }

    return sendJson(404, { error: 'Unknown route' });
});

before(async () => {
  originalMetadata = await GoogleFlowCredentialService.readMetadataOnly().catch(() => ({} as any));
  await new Promise<void>((resolve) => mockWorkerServer.listen(0, '127.0.0.1', () => resolve()));
  const mockWorkerUrl = `http://127.0.0.1:${(mockWorkerServer.address() as AddressInfo).port}`;
  await GoogleFlowCredentialService.updateMetadata({ workerUrl: mockWorkerUrl });
});

function sampleGreenClip(): Buffer {
  const file = path.join(storage, 'flow-sample.mp4');
  execFileSync(ffmpegStatic.path, [
    '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=0x00FF00:s=128x128:r=8:d=1', '-f', 'lavfi', '-i', 'color=yellow:s=48x48:r=8:d=1',
    '-filter_complex', '[0][1]overlay=40:40:shortest=1', '-pix_fmt', 'yuv420p', file,
  ]);
  return fs.readFileSync(file);
}

async function call(method: string, url: string, body?: unknown) {
  const response = await fetch(base() + url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json: any = await response.json();
  if (json?.id && !url.startsWith('/folders')) createdAssetIds.push(json.id);
  if (json?.asset?.id) createdAssetIds.push(json.asset.id);
  return { status: response.status, json };
}

after(async () => {
  await overlayProcessingIdle();
  if (createdAssetIds.length > 0) {
    await prisma.overlayAsset.deleteMany({ where: { id: { in: createdAssetIds } } });
  }
  await GoogleFlowCredentialService.updateMetadata({
    workerUrl: originalMetadata?.workerUrl || 'http://127.0.0.1:4177',
    overlayProjectUrl: originalMetadata?.overlayProjectUrl,
    overlayProjectId: originalMetadata?.overlayProjectId,
  }).catch(() => {});
  await new Promise<void>((resolve) => mockWorkerServer.close(() => resolve()));
  server.close();
  await prisma.$disconnect();
  fs.rmSync(storage, { recursive: true, force: true });
});

test('Overlay prompt generation lists providers, uses native Gemini when mocked, and never crashes when providers fail', async () => {
  const { status: pStatus, json: pJson } = await call('GET', '/prompt-providers');
  assert.equal(pStatus, 200);
  assert.ok(Array.isArray(pJson.providers));
  assert.deepEqual(pJson.providers.map((p: any) => p.id), ['auto', 'gemini', 'claude', 'openai', 'pollinations', 'ollama']);

  const savedEnv = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    VISUAL_DESCRIBER_API_KEY: process.env.VISUAL_DESCRIBER_API_KEY,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
  };
  const originalFetch = globalThis.fetch;

  try {
    // 1. Force all remote calls to fail and confirm deterministic template fallback succeeds (200 OK)
    process.env.GEMINI_API_KEY = '';
    process.env.VISUAL_DESCRIBER_API_KEY = '';
    process.env.OPENAI_API_KEY = '';
    process.env.ANTHROPIC_API_KEY = '';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const u = String(input);
      if (u.startsWith('http://127.0.0.1:')) return originalFetch(input, init);
      return new Response('upstream unavailable', { status: 503 });
    }) as typeof fetch;

    const fallbackRes = await call('POST', '/generate/prompt', {
      description: 'sparkling golden stars bursting cleanly',
      kind: 'animated',
      loop: true,
      durationSeconds: 3,
      provider: 'auto',
    });
    assert.equal(fallbackRes.status, 200);
    assert.equal(fallbackRes.json.fromFallback, true);
    assert.equal(fallbackRes.json.provider, 'structured-fallback');
    assert.match(fallbackRes.json.flowPrompt, /sparkling golden stars bursting cleanly/i);
    assert.match(fallbackRes.json.flowPrompt, /seamless loop/i);

    // 2. Verify native Gemini path works cleanly when GEMINI_API_KEY is configured
    process.env.GEMINI_API_KEY = 'test-gemini-key-overlay';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const u = String(input);
      if (u.startsWith('http://127.0.0.1:')) return originalFetch(input, init);
      if (u.includes('generativelanguage.googleapis.com')) {
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: '2D flat cartoon red comic heart symbol pulsing gently, isolated centered element, solid pure uniform chroma key green background #00FF00, no text' }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('unexpected', { status: 500 });
    }) as typeof fetch;

    const geminiRes = await call('POST', '/generate/prompt', {
      description: 'cartoon red comic heart',
      kind: 'still',
      provider: 'gemini',
    });
    assert.equal(geminiRes.status, 200);
    assert.equal(geminiRes.json.provider, 'gemini');
    assert.equal(geminiRes.json.fromFallback, false);
    assert.match(geminiRes.json.flowPrompt, /#00FF00/);
  } finally {
    process.env.GEMINI_API_KEY = savedEnv.GEMINI_API_KEY;
    process.env.VISUAL_DESCRIBER_API_KEY = savedEnv.VISUAL_DESCRIBER_API_KEY;
    process.env.OPENAI_API_KEY = savedEnv.OPENAI_API_KEY;
    process.env.ANTHROPIC_API_KEY = savedEnv.ANTHROPIC_API_KEY;
    globalThis.fetch = originalFetch;
  }
});

test('Dedicated Overlay Flow project config, Flow job lifecycle, flow-import keying, regeneration, and cancellation work end to end', async () => {
  // Reject non-Flow URL
  const badCfg = await call('PUT', '/flow/config', { overlayProjectUrl: 'https://example.com/project/bad' });
  assert.equal(badCfg.status, 400);

  // Accept valid dedicated Flow overlay project URL
  const goodCfg = await call('PUT', '/flow/config', {
    overlayProjectUrl: 'https://flow.google.com/project/overlay-vfx-proj',
  });
  assert.equal(goodCfg.status, 200);
  assert.equal(goodCfg.json.overlayProjectUrl, 'https://flow.google.com/project/overlay-vfx-proj');
  assert.equal(goodCfg.json.overlayProjectId, 'overlay-vfx-proj');
  assert.equal(goodCfg.json.workerOnline, true);
  assert.equal(goodCfg.json.authenticated, true);

  // Seed default folders idempotently
  const seed1 = await call('POST', '/folders/seed-defaults');
  assert.equal(seed1.status, 200);
  assert.ok(seed1.json.folders.some((f: any) => f.name === 'Emotions'));
  assert.ok(seed1.json.folders.some((f: any) => f.name === 'Cartoon Effects'));

  // Start Google Flow animated overlay job
  const startRes = await call('POST', '/generate/flow', {
    flowPrompt: 'Animated golden stars swirling isolated on solid chroma green screen #00FF00',
    userPrompt: 'swirling stars',
    name: 'Swirling Stars Flow Test',
    kind: 'animated',
    aspectRatio: '1:1',
    loop: true,
    durationSeconds: 3,
    tags: ['vfx', 'stars'],
  });
  assert.equal(startRes.status, 202);
  assert.equal(startRes.json.success, true);
  const jobId = startRes.json.job.id;
  assert.ok(lastReceivedWorkerPayload);
  assert.equal(lastReceivedWorkerPayload.targetType, 'overlay');
  assert.equal(lastReceivedWorkerPayload.pageRole, 'overlay');
  assert.equal(lastReceivedWorkerPayload.mediaType, 'video');
  assert.equal(lastReceivedWorkerPayload.projectUrl, 'https://flow.google.com/project/overlay-vfx-proj');

  // Simulate worker delivering the downloaded media via /api/overlays/flow-import
  const clipDataUri = `data:video/mp4;base64,${sampleGreenClip().toString('base64')}`;
  const importRes = await call('POST', '/flow-import', {
    overlayJobId: jobId,
    mediaType: 'video',
    mimeType: 'video/mp4',
    mediaData: clipDataUri,
    flowPrompt: startRes.json.job.flowPrompt,
    name: 'Swirling Stars Flow Test',
    googleFlowProjectId: 'overlay-vfx-proj',
    aspectRatio: '1:1',
  });
  assert.equal(importRes.status, 202);
  const assetId = importRes.json.asset.id;
  await overlayProcessingIdle();

  // Polling Flow job reports completed with linked transparent asset
  const pollRes = await call('GET', `/generate/flow/${jobId}`);
  assert.equal(pollRes.status, 200);
  assert.equal(pollRes.json.job.status, 'completed');
  assert.equal(pollRes.json.job.assetId, assetId);
  assert.equal(pollRes.json.job.asset.hasTransparency, true);
  assert.equal(pollRes.json.job.asset.generation.provider, 'google_flow');

  // Regenerate from existing overlay starts a linked Flow job with sourceAssetId
  const regenRes = await call('POST', `/${assetId}/regenerate`, { provider: 'google_flow' });
  assert.equal(regenRes.status, 202);
  assert.equal(regenRes.json.mode, 'flow_job');
  assert.equal(regenRes.json.job.sourceAssetId, assetId);

  // Cancel regeneration job cleanly
  const cancelRes = await call('DELETE', `/generate/flow/${regenRes.json.job.id}`);
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.json.job.status, 'cancelled');
});
