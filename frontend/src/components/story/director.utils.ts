import type {
  AIDirectorJobStatus,
  AIDirectorLifecycleState,
  AIDirectorRequestPayload,
} from '../../types/editor';

export const DIRECTOR_ACTIVE_JOB_STORAGE_KEY = 'ai_kids_studio.active_director_job_v1';

const ACTIVE_STATES = new Set<string>([
  'QUEUED',
  'GENERATING_STORY',
  'GENERATING_BACKGROUNDS',
  'GENERATING_AUDIO',
  'RENDER_QUEUED',
  'RENDERING',
]);

const TERMINAL_STATES = new Set<string>([
  'COMPLETED',
  'FAILED',
  'CANCELLED',
]);

export function createDirectorIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `director-${crypto.randomUUID()}`;
  }
  return `director-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizeDirectorLifecycleState(
  job?: Pick<AIDirectorJobStatus, 'lifecycleState' | 'status'> | null,
): AIDirectorLifecycleState {
  const raw = String(job?.lifecycleState || job?.status || 'QUEUED').toUpperCase();
  if (
    raw === 'QUEUED' ||
    raw === 'GENERATING_STORY' ||
    raw === 'GENERATING_BACKGROUNDS' ||
    raw === 'GENERATING_AUDIO' ||
    raw === 'RENDER_QUEUED' ||
    raw === 'RENDERING' ||
    raw === 'COMPLETED' ||
    raw === 'FAILED' ||
    raw === 'CANCELLED'
  ) {
    return raw;
  }
  if (raw === 'PROCESSING') return 'GENERATING_STORY';
  // Unknown states should NOT map to an active state — that would cause the poll
  // loop to run forever. Treat them as terminal failures so the UI unblocks.
  return 'FAILED';
}

export function isDirectorJobActive(
  job?: Pick<AIDirectorJobStatus, 'lifecycleState' | 'status'> | null,
): boolean {
  if (!job) return false;
  return ACTIVE_STATES.has(normalizeDirectorLifecycleState(job));
}

export function isDirectorJobTerminal(
  job?: Pick<AIDirectorJobStatus, 'lifecycleState' | 'status'> | null,
): boolean {
  if (!job) return false;
  return TERMINAL_STATES.has(normalizeDirectorLifecycleState(job));
}

export interface StoredDirectorJobRef {
  jobId: string;
  updatedAt: string;
}

function getSafeSessionStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    // Ignore storage access restrictions in restricted environments.
  }
  return null;
}

export function saveStoredDirectorJobId(
  jobId: string,
  storage: Pick<Storage, 'setItem'> | null = getSafeSessionStorage(),
): void {
  if (!storage || !jobId.trim()) return;
  const record: StoredDirectorJobRef = {
    jobId: jobId.trim(),
    updatedAt: new Date().toISOString(),
  };
  try {
    storage.setItem(DIRECTOR_ACTIVE_JOB_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Ignore quota failures; URL search params also retain the active job ID.
  }
}

export function readStoredDirectorJobId(
  storage: Pick<Storage, 'getItem'> | null = getSafeSessionStorage(),
): string | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(DIRECTOR_ACTIVE_JOB_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.jobId === 'string' && parsed.jobId.trim().length > 0) {
      return parsed.jobId.trim();
    }
  } catch {
    return null;
  }
  return null;
}

export function clearStoredDirectorJobId(
  storage: Pick<Storage, 'removeItem'> | null = getSafeSessionStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(DIRECTOR_ACTIVE_JOB_STORAGE_KEY);
  } catch {
    // Ignore cleanup errors.
  }
}

export interface ExtractedSceneStageProgress {
  currentScene: number;
  totalScenes: number;
  phase: 'backgrounds' | 'audio' | 'render';
}

export function extractSceneProgressFromStage(stage?: string): ExtractedSceneStageProgress | null {
  if (!stage) return null;
  const bgMatch = stage.match(/background\s+(\d+)\s+of\s+(\d+)/i);
  if (bgMatch) {
    return {
      currentScene: Number(bgMatch[1]),
      totalScenes: Number(bgMatch[2]),
      phase: 'backgrounds',
    };
  }
  const audioMatch = stage.match(/audio\s+for\s+scene\s+(\d+)\s+of\s+(\d+)/i);
  if (audioMatch) {
    return {
      currentScene: Number(audioMatch[1]),
      totalScenes: Number(audioMatch[2]),
      phase: 'audio',
    };
  }
  return null;
}

export type DirectorStepVisualState = 'pending' | 'active' | 'completed' | 'failed' | 'cancelled';

export interface DirectorStageStepView {
  id:
    | 'story'
    | 'characters_scenes'
    | 'backgrounds'
    | 'narration'
    | 'dialogues'
    | 'prepare_video'
    | 'rendering'
    | 'terminal';
  label: string;
  status: DirectorStepVisualState;
  detail?: string;
}

function stepOrderForLifecycle(state: AIDirectorLifecycleState, progress: number): number {
  switch (state) {
    case 'QUEUED':
      return 0;
    case 'GENERATING_STORY':
      return progress >= 15 ? 1 : 0;
    case 'GENERATING_BACKGROUNDS':
      return 2;
    case 'GENERATING_AUDIO':
      return progress >= 62 ? 4 : 3;
    case 'RENDER_QUEUED':
      return 5;
    case 'RENDERING':
      return 6;
    case 'COMPLETED':
      return 7;
    case 'FAILED':
    case 'CANCELLED':
      return -1;
  }
}

function inferFailedStepIndex(job: AIDirectorJobStatus): number {
  const stage = (job.stage || '').toLowerCase();
  if (stage.includes('render') || job.exportJobId) return 6;
  if (stage.includes('queued for remotion')) return 5;
  if (stage.includes('dialogue') || stage.includes('audio') || stage.includes('incomplete')) {
    return job.progress >= 62 ? 4 : 3;
  }
  if (stage.includes('background')) return 2;
  if (job.storyId) return 2;
  return 0;
}

export function resolveDirectorStageSteps(job: AIDirectorJobStatus): DirectorStageStepView[] {
  const state = normalizeDirectorLifecycleState(job);
  const sceneProgress = extractSceneProgressFromStage(job.stage);
  const activeIndex =
    state === 'FAILED' || state === 'CANCELLED'
      ? inferFailedStepIndex(job)
      : stepOrderForLifecycle(state, job.progress || 0);

  const defs: Array<{ id: DirectorStageStepView['id']; label: string }> = [
    { id: 'story', label: 'Generating story' },
    { id: 'characters_scenes', label: 'Generating characters & scenes' },
    { id: 'backgrounds', label: 'Generating backgrounds' },
    { id: 'narration', label: 'Generating narration' },
    { id: 'dialogues', label: 'Generating character dialogues' },
    { id: 'prepare_video', label: 'Preparing video' },
    { id: 'rendering', label: 'Rendering with Remotion' },
    {
      id: 'terminal',
      label:
        state === 'FAILED'
          ? 'Failed'
          : state === 'CANCELLED'
            ? 'Cancelled'
            : 'Completed',
    },
  ];

  return defs.map((def, idx) => {
    let status: DirectorStepVisualState = 'pending';
    let detail: string | undefined;

    if (state === 'COMPLETED') {
      status = 'completed';
    } else if (state === 'FAILED' || state === 'CANCELLED') {
      if (idx === defs.length - 1) {
        status = state === 'FAILED' ? 'failed' : 'cancelled';
        detail = job.error || job.stage;
      } else if (idx < activeIndex) {
        status = 'completed';
      } else if (idx === activeIndex) {
        status = state === 'FAILED' ? 'failed' : 'cancelled';
        detail = job.stage;
      }
    } else {
      if (idx < activeIndex) {
        status = 'completed';
      } else if (idx === activeIndex) {
        status = 'active';
        if (idx === 2 && sceneProgress?.phase === 'backgrounds') {
          detail = `Scene ${sceneProgress.currentScene} of ${sceneProgress.totalScenes}`;
        } else if ((idx === 3 || idx === 4) && sceneProgress?.phase === 'audio') {
          detail = `Scene ${sceneProgress.currentScene} of ${sceneProgress.totalScenes}`;
        } else if (idx === 6 && job.exportJob?.stage) {
          detail = job.exportJob.stage;
        }
      }
    }

    return {
      id: def.id,
      label: def.label,
      status,
      detail,
    };
  });
}

export function buildRetryDirectorPayload(
  job: Pick<AIDirectorJobStatus, 'request'>,
  fallback?: Partial<AIDirectorRequestPayload>,
): AIDirectorRequestPayload {
  const source: Partial<AIDirectorRequestPayload> = {
    ...(fallback || {}),
    ...(job.request || {}),
  };
  const { idempotencyKey: _discardedKey, ...withoutOldKey } = source;
  return {
    ...withoutOldKey,
    topic: String(withoutOldKey.topic || '').trim(),
    idempotencyKey: createDirectorIdempotencyKey(),
  };
}
