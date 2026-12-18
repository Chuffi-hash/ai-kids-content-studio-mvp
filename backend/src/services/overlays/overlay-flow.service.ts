import { randomUUID } from 'crypto';
import { GoogleFlowCredentialService } from '../google-flow/google-flow-credential.service.js';
import { GeminiImageProvider } from '../image-generation/providers/gemini-image.provider.js';
import { OverlayError, getOverlayAsset, importOverlay } from './overlay-asset.service.js';
import type { OverlayProcessingOptions } from './overlay-media.js';

export type OverlayFlowJobStage =
  | 'preparing'
  | 'prompt_prepared'
  | 'generation_started'
  | 'generation_completed'
  | 'downloading'
  | 'processing'
  | 'background_removal'
  | 'thumbnail_generation'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface OverlayFlowJob {
  id: string;
  workerJobId?: string;
  status: 'preparing' | 'prompt_ready' | 'generating' | 'output_detected' | 'downloading' | 'processing' | 'completed' | 'failed' | 'cancelled' | 'awaiting_manual_login' | 'awaiting_project_selection';
  stage: OverlayFlowJobStage;
  stageLabel: string;
  message: string;
  error?: string;
  kind: 'still' | 'animated';
  name: string;
  description?: string;
  userPrompt?: string;
  flowPrompt: string;
  aspectRatio: string;
  category?: string;
  subcategory?: string;
  tags?: string[];
  folderId?: string;
  storyId?: string;
  sourceAssetId?: string;
  loop?: boolean;
  durationSeconds?: number;
  processing?: OverlayProcessingOptions;
  projectUrl?: string;
  assetId?: string;
  asset?: any;
  createdAt: string;
  updatedAt: string;
}

const jobs = new Map<string, OverlayFlowJob>();

function extractProjectId(rawUrl?: string): string | undefined {
  if (!rawUrl) return undefined;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.hostname !== 'flow.google.com' && parsed.hostname !== 'labs.google') return undefined;
    const match = parsed.pathname.match(/\/project\/([a-zA-Z0-9_-]+)/);
    return match ? match[1] : undefined;
  } catch {
    return undefined;
  }
}

export function validateFlowProjectUrl(rawUrl?: string): string | undefined {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new OverlayError('Google Flow project URL must be a valid https:// URL', 400);
  }
  if (parsed.protocol !== 'https:' || (parsed.hostname !== 'flow.google.com' && parsed.hostname !== 'labs.google')) {
    throw new OverlayError('Google Flow project URL must point to flow.google.com or labs.google', 400);
  }
  return parsed.toString();
}

export async function getOverlayFlowConfig() {
  const meta = await GoogleFlowCredentialService.readMetadataOnly().catch(() => ({
    workerUrl: process.env.FLOW_WORKER_URL || 'http://127.0.0.1:4177',
    selectedProjectUrl: undefined,
    overlayProjectUrl: undefined,
    overlayProjectId: undefined,
    pairingStatus: 'unpaired' as const,
  }));

  const workerUrl = (meta.workerUrl || process.env.FLOW_WORKER_URL || 'http://127.0.0.1:4177').replace(/\/+$/, '');
  const overlayProjectUrl = meta.overlayProjectUrl || meta.selectedProjectUrl || '';
  const overlayProjectId = meta.overlayProjectId || extractProjectId(overlayProjectUrl) || '';

  let workerOnline = false;
  let browserRunning = false;
  let authenticated = false;
  let canPrepare = false;
  let message = 'Google Flow worker is offline';
  let geminiAvailable = false;

  try {
    const gemini = new GeminiImageProvider();
    geminiAvailable = gemini.isConfigured();
  } catch {}

  try {
    const statusRes = await fetch(`${workerUrl}/session/status`, {
      signal: AbortSignal.timeout(3000),
    });
    if (statusRes.ok) {
      workerOnline = true;
      const statusData = (await statusRes.json().catch(() => ({}))) as any;
      const session = statusData?.session;
      browserRunning = Boolean(session?.browserRunning);
      authenticated = Boolean(session?.googleAuthenticated);
      canPrepare = Boolean(session?.canPrepareJob || (browserRunning && authenticated));
      message = session?.message || (authenticated ? 'Google Flow worker ready' : 'Open Flow browser and sign in');
    } else {
      const healthRes = await fetch(`${workerUrl}/health`, { signal: AbortSignal.timeout(2500) }).catch(() => null);
      if (healthRes?.ok) {
        workerOnline = true;
        message = 'Flow worker running — click Open Flow Browser to sign in';
      }
    }
  } catch {
    workerOnline = false;
  }

  return {
    workerUrl,
    overlayProjectUrl,
    overlayProjectId,
    selectedProjectUrl: meta.selectedProjectUrl || '',
    workerOnline,
    browserRunning,
    authenticated,
    canPrepare,
    geminiAvailable,
    message,
  };
}

export async function updateOverlayFlowConfig(input: { overlayProjectUrl?: string | null }) {
  const cleaned = validateFlowProjectUrl(input.overlayProjectUrl ?? undefined);
  const projectId = extractProjectId(cleaned);
  await GoogleFlowCredentialService.updateMetadata({
    overlayProjectUrl: cleaned ?? undefined,
    overlayProjectId: projectId ?? undefined,
  });
  return getOverlayFlowConfig();
}

function mapWorkerStatusToStage(workerStatus: string): {
  status: OverlayFlowJob['status'];
  stage: OverlayFlowJobStage;
  stageLabel: string;
} {
  switch (workerStatus) {
    case 'awaiting_manual_login':
      return { status: 'awaiting_manual_login', stage: 'preparing', stageLabel: 'Sign in required in Flow browser' };
    case 'awaiting_project_selection':
      return { status: 'awaiting_project_selection', stage: 'preparing', stageLabel: 'Select Flow project' };
    case 'prompt_ready':
    case 'prompt_filled':
      return { status: 'prompt_ready', stage: 'prompt_prepared', stageLabel: 'Prompt prepared in Google Flow' };
    case 'agent_prompt_submitted':
    case 'generation_submitted':
    case 'awaiting_manual_generate':
    case 'awaiting_agent_confirmation':
    case 'generating':
      return { status: 'generating', stage: 'generation_started', stageLabel: 'Generating in Google Flow' };
    case 'output_detected':
      return { status: 'output_detected', stage: 'generation_completed', stageLabel: 'Generation completed — capturing output' };
    case 'downloading':
      return { status: 'downloading', stage: 'downloading', stageLabel: 'Downloading generated asset' };
    case 'importing':
      return { status: 'processing', stage: 'processing', stageLabel: 'Importing & removing background' };
    case 'completed':
      return { status: 'completed', stage: 'completed', stageLabel: 'Asset saved to Overlay Library' };
    case 'cancelled':
      return { status: 'cancelled', stage: 'cancelled', stageLabel: 'Cancelled' };
    case 'failed':
    case 'prompt_editor_not_found':
      return { status: 'failed', stage: 'failed', stageLabel: 'Generation failed' };
    default:
      return { status: 'preparing', stage: 'preparing', stageLabel: 'Preparing Google Flow job' };
  }
}

async function fetchWorkerWithSelfHeal(
  workerUrl: string,
  endpoint: string,
  token: string,
  body?: unknown,
  method = 'POST',
): Promise<Response> {
  const send = async () =>
    fetch(`${workerUrl}${endpoint}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(45_000),
    });

  let res = await send();
  if (res.status === 401 && token) {
    try {
      GoogleFlowCredentialService.syncLocalWorkerTokenFile(token);
      await GoogleFlowCredentialService.provisionWorker(workerUrl);
      res = await send();
    } catch {}
  }
  return res;
}

export async function startOverlayFlowGeneration(input: {
  flowPrompt: string;
  userPrompt?: string;
  description?: string;
  name?: string;
  kind: 'still' | 'animated';
  aspectRatio?: string;
  loop?: boolean;
  durationSeconds?: number;
  category?: string;
  subcategory?: string;
  tags?: string[];
  folderId?: string;
  storyId?: string;
  sourceAssetId?: string;
  projectUrl?: string;
  processing?: OverlayProcessingOptions;
  prepareOnly?: boolean;
}): Promise<OverlayFlowJob> {
  const { token, metadata } = await GoogleFlowCredentialService.getOrCreateWorkerCredential();
  const workerUrl = (metadata?.workerUrl || process.env.FLOW_WORKER_URL || 'http://127.0.0.1:4177').replace(/\/+$/, '');
  GoogleFlowCredentialService.syncLocalWorkerTokenFile(token, metadata?.profileDir);

  const projectUrl =
    validateFlowProjectUrl(input.projectUrl) ||
    validateFlowProjectUrl(metadata?.overlayProjectUrl) ||
    validateFlowProjectUrl(metadata?.selectedProjectUrl);

  const jobId = `job-ov-${Date.now()}-${randomUUID().slice(0, 6)}`;
  const job: OverlayFlowJob = {
    id: jobId,
    status: 'preparing',
    stage: 'preparing',
    stageLabel: 'Preparing Google Flow workspace...',
    message: 'Connecting to Google Flow overlay worker tab.',
    kind: input.kind,
    name: input.name?.trim() || input.description?.slice(0, 60) || 'Google Flow overlay',
    description: input.description,
    userPrompt: input.userPrompt,
    flowPrompt: input.flowPrompt,
    aspectRatio: input.aspectRatio || '1:1',
    category: input.category,
    subcategory: input.subcategory,
    tags: input.tags,
    folderId: input.folderId,
    storyId: input.storyId,
    sourceAssetId: input.sourceAssetId,
    loop: input.loop,
    durationSeconds: input.durationSeconds,
    processing: input.processing || { background: 'auto' },
    projectUrl,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  jobs.set(jobId, job);

  let createRes: Response;
  try {
    createRes = await fetchWorkerWithSelfHeal(
      workerUrl,
      '/jobs',
      token,
      {
        targetType: 'overlay',
        pageRole: 'overlay',
        overlayJobId: job.id,
        overlayName: job.name,
        mediaType: input.kind === 'animated' ? 'video' : 'still',
        description: job.description,
        userPrompt: job.userPrompt,
        category: job.category,
        subcategory: job.subcategory,
        tags: job.tags,
        folderId: job.folderId,
        storyId: job.storyId,
        aspectRatio: job.aspectRatio,
        loop: job.loop,
        durationSeconds: job.durationSeconds,
        processing: job.processing,
        projectUrl,
        prompt: job.flowPrompt,
        cancelPrevious: true,
      },
      'POST',
    );
  } catch (netErr: any) {
    job.status = 'failed';
    job.stage = 'failed';
    job.stageLabel = 'Flow worker unreachable';
    job.error = `Cannot reach Google Flow worker at ${workerUrl}: ${netErr?.message || String(netErr)}`;
    job.message = job.error;
    job.updatedAt = new Date().toISOString();
    throw new OverlayError(job.error, 502);
  }

  const createdPayload = (await createRes.json().catch(() => ({}))) as any;
  if (!createRes.ok || !createdPayload?.job) {
    const rawMsg = createdPayload?.message || `Flow worker returned HTTP ${createRes.status}`;
    job.status = 'failed';
    job.stage = 'failed';
    job.stageLabel = 'Preparation failed';
    job.error = rawMsg;
    job.message = rawMsg;
    job.updatedAt = new Date().toISOString();
    throw new OverlayError(rawMsg, createRes.status >= 400 && createRes.status < 500 ? createRes.status : 502);
  }

  const workerJob = createdPayload.job;
  job.workerJobId = workerJob.id;

  const mapped = mapWorkerStatusToStage(workerJob.status);
  job.status = mapped.status;
  job.stage = mapped.stage;
  job.stageLabel = mapped.stageLabel;
  job.message = workerJob.message || mapped.stageLabel;
  job.updatedAt = new Date().toISOString();

  if (workerJob.status === 'awaiting_manual_login' || workerJob.status === 'awaiting_project_selection' || input.prepareOnly) {
    return job;
  }

  if (workerJob.status === 'prompt_ready') {
    const genRes = await fetchWorkerWithSelfHeal(
      workerUrl,
      `/jobs/${encodeURIComponent(workerJob.id)}/generate`,
      token,
      { confirmGenerate: true, referenceConfirmed: true },
      'POST',
    );
    const genPayload = (await genRes.json().catch(() => ({}))) as any;
    if (!genRes.ok) {
      const msg = genPayload?.message || 'Failed to submit prompt in Google Flow';
      job.status = 'failed';
      job.stage = 'failed';
      job.error = msg;
      job.message = msg;
      job.updatedAt = new Date().toISOString();
      throw new OverlayError(msg, genRes.status >= 400 && genRes.status < 500 ? genRes.status : 502);
    }
    const genJob = genPayload.job || workerJob;
    const afterGen = mapWorkerStatusToStage(genJob.status);
    job.status = afterGen.status;
    job.stage = afterGen.stage;
    job.stageLabel = afterGen.stageLabel;
    job.message = genJob.message || afterGen.stageLabel;
    job.updatedAt = new Date().toISOString();
  }

  return job;
}

export async function getOverlayFlowJob(jobId: string): Promise<OverlayFlowJob | null> {
  const job = jobs.get(jobId);
  if (!job) return null;

  // Refresh linked asset status while background processing / keying is running
  if (job.assetId) {
    try {
      const freshAsset = await getOverlayAsset(job.assetId);
      job.asset = freshAsset;
      if (freshAsset.status === 'processing') {
        job.status = 'processing';
        job.stage = 'background_removal';
        job.stageLabel = 'Removing background & generating thumbnail...';
        job.message = 'Processing transparency, probing format, and rendering preview';
      } else if (freshAsset.status === 'failed') {
        job.status = 'failed';
        job.stage = 'failed';
        job.stageLabel = 'Background processing failed';
        job.error = freshAsset.statusReason || 'Overlay media processing failed';
        job.message = job.error;
      } else {
        job.status = 'completed';
        job.stage = 'completed';
        job.stageLabel = 'Asset saved to Overlay Library';
        job.message = freshAsset.hasTransparency
          ? 'Transparent overlay saved and ready for editor & Remotion'
          : 'Overlay saved to library';
      }
      job.updatedAt = new Date().toISOString();
      return job;
    } catch {}
  }

  if (
    job.workerJobId &&
    !['completed', 'failed', 'cancelled'].includes(job.status)
  ) {
    try {
      const { token, metadata } = await GoogleFlowCredentialService.getOrCreateWorkerCredential();
      const workerUrl = (metadata?.workerUrl || process.env.FLOW_WORKER_URL || 'http://127.0.0.1:4177').replace(/\/+$/, '');
      const res = await fetchWorkerWithSelfHeal(
        workerUrl,
        `/jobs/${encodeURIComponent(job.workerJobId)}`,
        token,
        undefined,
        'GET',
      );
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as any;
        const wJob = data?.job;
        if (wJob) {
          const mapped = mapWorkerStatusToStage(wJob.status);
          if (wJob.importResult?.id && !job.assetId) {
            job.assetId = wJob.importResult.id;
            const fresh = await getOverlayAsset(wJob.importResult.id).catch(() => wJob.importResult);
            job.asset = fresh;
            job.status = fresh?.status === 'processing' ? 'processing' : 'completed';
            job.stage = fresh?.status === 'processing' ? 'background_removal' : 'completed';
            job.stageLabel = fresh?.status === 'processing'
              ? 'Removing background & generating thumbnail...'
              : 'Asset saved to Overlay Library';
          } else if (!job.assetId) {
            job.status = mapped.status;
            job.stage = mapped.stage;
            job.stageLabel = mapped.stageLabel;
          }
          if (wJob.error) {
            job.error = wJob.error;
          }
          if (wJob.message && !job.assetId) {
            job.message = wJob.message;
          }
          job.updatedAt = new Date().toISOString();
        }
      }
    } catch {}
  }

  return job;
}

export async function cancelOverlayFlowJob(jobId: string): Promise<OverlayFlowJob | null> {
  const job = jobs.get(jobId);
  if (!job) return null;
  if (job.workerJobId) {
    try {
      const { token, metadata } = await GoogleFlowCredentialService.getOrCreateWorkerCredential();
      const workerUrl = (metadata?.workerUrl || process.env.FLOW_WORKER_URL || 'http://127.0.0.1:4177').replace(/\/+$/, '');
      await fetchWorkerWithSelfHeal(
        workerUrl,
        `/jobs/${encodeURIComponent(job.workerJobId)}`,
        token,
        undefined,
        'DELETE',
      );
    } catch {}
  }
  job.status = 'cancelled';
  job.stage = 'cancelled';
  job.stageLabel = 'Cancelled';
  job.message = 'Generation cancelled by user';
  job.updatedAt = new Date().toISOString();
  return job;
}

function decodeMediaDataUri(mediaData: string): Buffer {
  if (!mediaData || typeof mediaData !== 'string') {
    throw new OverlayError('mediaData is required for Flow overlay import', 400);
  }
  const commaIdx = mediaData.indexOf(',');
  const base64 = mediaData.startsWith('data:') && commaIdx >= 0 ? mediaData.slice(commaIdx + 1) : mediaData;
  const buf = Buffer.from(base64, 'base64');
  if (buf.length === 0) throw new OverlayError('Imported overlay buffer is empty', 400);
  return buf;
}

export async function importFromFlowWorker(body: Record<string, any>) {
  const trackedJob = body.overlayJobId ? jobs.get(String(body.overlayJobId)) : undefined;
  const buf = decodeMediaDataUri(body.mediaData || body.imageData || '');

  const asset = await importOverlay({
    data: buf,
    name: body.name || trackedJob?.name || 'Google Flow overlay',
    description: body.description ?? trackedJob?.description,
    category: body.category ?? trackedJob?.category,
    subcategory: body.subcategory ?? trackedJob?.subcategory,
    tags: Array.isArray(body.tags)
      ? body.tags
      : trackedJob?.tags || ['google-flow'],
    folderId: body.folderId ?? trackedJob?.folderId,
    loop: typeof body.loop === 'boolean' ? body.loop : trackedJob?.loop,
    storyId: body.storyId ?? trackedJob?.storyId,
    sourceAssetId: trackedJob?.sourceAssetId,
    processing: body.processing ?? trackedJob?.processing ?? { background: 'auto' },
    generation: {
      provider: 'google_flow',
      project: 'overlay_project',
      projectUrl: body.googleFlowProjectId
        ? `https://flow.google.com/project/${body.googleFlowProjectId}`
        : trackedJob?.projectUrl || null,
      originalPrompt: body.userPrompt || body.description || trackedJob?.userPrompt || '',
      generatedPrompt: body.flowPrompt || trackedJob?.flowPrompt || '',
      aspectRatio: body.aspectRatio || trackedJob?.aspectRatio || '1:1',
    },
  });

  if (trackedJob) {
    trackedJob.assetId = asset.id;
    trackedJob.asset = asset;
    trackedJob.status = 'processing';
    trackedJob.stage = 'background_removal';
    trackedJob.stageLabel = 'Removing background & generating thumbnail...';
    trackedJob.message = 'Asset received from Google Flow — processing transparency & thumbnails';
    trackedJob.updatedAt = new Date().toISOString();
  }

  return asset;
}

export async function regenerateOverlayFromAsset(
  id: string,
  options: {
    provider?: 'google_flow' | 'gemini';
    flowPrompt?: string;
    aspectRatio?: '1:1' | '16:9' | '9:16' | '4:3' | '3:4' | '4:5';
    kind?: 'still' | 'animated';
    processing?: OverlayProcessingOptions;
    storyId?: string;
  } = {},
) {
  const existing = await getOverlayAsset(id);
  const gen = (existing.generation && typeof existing.generation === 'object' ? existing.generation : {}) as Record<string, any>;
  const prompt = (options.flowPrompt || gen.generatedPrompt || gen.prompt || existing.description || existing.name || '').trim();
  if (!prompt || prompt.length < 5) {
    throw new OverlayError('This overlay does not have a saved prompt to regenerate from. Edit or write a new prompt.', 400);
  }

  const targetProvider = options.provider || (gen.provider === 'gemini' ? 'gemini' : 'google_flow');
  if (targetProvider === 'gemini') {
    const gemini = new GeminiImageProvider();
    if (!gemini.isConfigured()) {
      throw new OverlayError('GEMINI_API_KEY is not configured — switch provider to Google Flow or configure GEMINI_API_KEY', 503);
    }
    const { imageBuffer } = await gemini.generateImage({
      prompt,
      aspectRatio: options.aspectRatio || (gen.aspectRatio as any) || '1:1',
    });
    const asset = await importOverlay({
      data: imageBuffer,
      name: `${existing.name} (Regenerated)`,
      description: existing.description,
      category: existing.category,
      subcategory: existing.subcategory,
      tags: Array.isArray(existing.tags) ? existing.tags : [],
      folderId: existing.folderId,
      storyId: options.storyId,
      sourceAssetId: existing.id,
      processing: options.processing || (existing.processing as any),
      generation: {
        ...gen,
        provider: 'gemini',
        model: gemini.getModel(),
        generatedPrompt: prompt,
      },
    });
    return { mode: 'direct' as const, asset };
  }

  const kind: 'still' | 'animated' =
    options.kind || (existing.format === 'webm' || existing.format === 'mp4' || existing.format === 'gif' ? 'animated' : 'still');
  const job = await startOverlayFlowGeneration({
    flowPrompt: prompt,
    userPrompt: gen.originalPrompt || existing.description || undefined,
    description: existing.description || undefined,
    name: `${existing.name} (Regenerated)`,
    kind,
    aspectRatio: options.aspectRatio || (gen.aspectRatio as any) || '1:1',
    loop: existing.loop,
    category: existing.category || undefined,
    subcategory: existing.subcategory || undefined,
    tags: Array.isArray(existing.tags) ? existing.tags : [],
    folderId: existing.folderId || undefined,
    storyId: options.storyId,
    sourceAssetId: existing.id,
    processing: options.processing || (existing.processing as any),
  });
  return { mode: 'flow_job' as const, job };
}
