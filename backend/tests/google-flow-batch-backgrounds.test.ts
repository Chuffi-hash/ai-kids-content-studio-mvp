import test, { describe, before, after, mock } from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import { prisma } from '../src/services/database/database.service.js';
import { GenerationOrchestratorService } from '../src/services/generation-orchestrator/generation-orchestrator.service.js';
import { GoogleFlowCredentialService } from '../src/services/google-flow/google-flow-credential.service.js';

// The real Flow worker drives one browser, so it accepts one job at a time and answers 409 while busy.
describe('Google Flow batch background generation (single-job worker)', () => {
  const stamp = Date.now();
  const storyId = `test-flow-batch-${stamp}`;
  const sceneIds = [1, 2, 3].map((n) => `test-flow-batch-scene-${n}-${stamp}`);
  const JOB_MS = 12000; // longer than the 10s single-scene poll window

  let server: http.Server;
  let workerUrl = '';
  let activeJob: { id: string; doneAt: number | null; sceneId: string } | null = null;
  const jobs = new Map<string, { sceneId: string; doneAt: number | null }>();
  let conflicts = 0;
  let submitted = 0;

  before(async () => {
    server = http.createServer(async (req, res) => {
      const url = new URL(req.url || '/', 'http://x');
      let raw = '';
      for await (const c of req) raw += c;
      const body = raw ? JSON.parse(raw) : {};
      const send = (code: number, data: unknown) => {
        res.writeHead(code, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(data));
      };
      if (activeJob?.doneAt && Date.now() >= activeJob.doneAt) activeJob = null;

      if (req.method === 'POST' && url.pathname === '/jobs') {
        if (activeJob) {
          conflicts++;
          return send(409, { message: 'Another Flow job is active' });
        }
        submitted++;
        const id = `w-${submitted}`;
        jobs.set(id, { sceneId: body.sceneId, doneAt: null });
        activeJob = { id, doneAt: null, sceneId: body.sceneId };
        return send(200, { job: { id } });
      }
      const gen = url.pathname.match(/^\/jobs\/([^/]+)\/generate$/);
      if (req.method === 'POST' && gen) {
        const j = jobs.get(gen[1]);
        if (!j) return send(404, {});
        j.doneAt = Date.now() + JOB_MS;
        if (activeJob?.id === gen[1]) activeJob.doneAt = j.doneAt;
        return send(200, { ok: true });
      }
      const st = url.pathname.match(/^\/jobs\/([^/]+)$/);
      if (req.method === 'GET' && st) {
        const j = jobs.get(st[1]);
        if (!j) return send(404, {});
        const done = j.doneAt !== null && Date.now() >= j.doneAt;
        return send(200, {
          job: {
            id: st[1],
            status: done ? 'completed' : 'generating',
            importResult: done
              ? { success: true, target: 'scene_background', assetId: `asset-${st[1]}`, imageUrl: `/storage/test-${j.sceneId}.png` }
              : undefined,
          },
        });
      }
      send(404, {});
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    workerUrl = `http://127.0.0.1:${(server.address() as any).port}`;

    // Credential lookup reads the user's saved Flow login and writes a token file; keep both untouched.
    mock.method(GoogleFlowCredentialService, 'getOrCreateWorkerCredential', async () => ({
      token: 'test-token',
      metadata: { workerUrl },
    }));
    mock.method(GoogleFlowCredentialService, 'syncLocalWorkerTokenFile', () => {});

    await prisma.story.create({
      data: { storyId, title: 'Batch test', logline: 'batch', lesson: 'batch', visualStyle: 'illustrated_2d', flowProjectId: 'test-project' },
    });
    for (const [i, sceneId] of sceneIds.entries()) {
      await prisma.scene.create({
        data: { sceneId, storyId, number: i + 1, title: `Scene ${i + 1}`, narration: 'A quiet street at dusk.', visualPrompt: 'A quiet street at dusk.' },
      });
    }
  });

  after(async () => {
    mock.restoreAll();
    server.close();
    await prisma.generationJob.deleteMany({ where: { storyId } }).catch(() => {});
    await prisma.image.deleteMany({ where: { sceneId: { in: sceneIds } } }).catch(() => {});
    await prisma.scene.deleteMany({ where: { storyId } }).catch(() => {});
    await prisma.story.deleteMany({ where: { storyId } }).catch(() => {});
  });

  test('generates every missing scene, one job at a time, with no 409 conflicts', async () => {
    const result = await GenerationOrchestratorService.generateAllMissingBackgrounds(storyId, 'google_flow');
    assert.strictEqual(result.total, 3, JSON.stringify(result));
    assert.strictEqual(conflicts, 0, 'worker returned 409 — jobs overlapped');
    assert.strictEqual(result.failed, 0, JSON.stringify(result.results));
    assert.strictEqual(result.generated, 3);
    assert.deepStrictEqual(
      result.results.map((r) => r.imageUrl),
      sceneIds.map((id) => `/storage/test-${id}.png`),
    );
  });
});
