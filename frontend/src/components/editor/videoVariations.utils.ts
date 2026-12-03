import type { ExportJobStatus } from '../../types/editor';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const STORAGE_PREFIX = 'ai-media-studio:video-variations:v1:';
const VALID_STATUSES = ['queued', 'processing', 'completed', 'failed', 'cancelled'];

function resolveStorage(storage?: KeyValueStorage): KeyValueStorage | undefined {
  if (storage) return storage;
  if (typeof window === 'undefined') return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function storageKey(storyId: string): string {
  return `${STORAGE_PREFIX}${encodeURIComponent(storyId)}`;
}

function isStoredJob(value: unknown, storyId: string): value is ExportJobStatus {
  if (!value || typeof value !== 'object') return false;
  const job = value as Partial<ExportJobStatus>;
  return typeof job.id === 'string'
    && job.id.length > 0
    && job.storyId === storyId
    && typeof job.status === 'string'
    && VALID_STATUSES.includes(job.status)
    && typeof job.progress === 'number'
    && Number.isFinite(job.progress)
    && typeof job.stage === 'string';
}

/** Read only this story's export jobs. Stored data contains job status, not credentials. */
export function readStoredVideoVariationJobs(
  storyId: string,
  storage?: KeyValueStorage,
): ExportJobStatus[] {
  const target = resolveStorage(storage);
  if (!target || !storyId) return [];
  try {
    const raw = target.getItem(storageKey(storyId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const unique = new Map<string, ExportJobStatus>();
    for (const item of parsed) {
      if (isStoredJob(item, storyId)) unique.set(item.id, item);
    }
    return Array.from(unique.values()).slice(-20);
  } catch {
    return [];
  }
}

/** Persist recent job statuses so closing/reopening the export dialog does not lose results. */
export function writeStoredVideoVariationJobs(
  storyId: string,
  jobs: ExportJobStatus[],
  storage?: KeyValueStorage,
): void {
  const target = resolveStorage(storage);
  if (!target || !storyId) return;
  try {
    const safeJobs = jobs.filter((job) => isStoredJob(job, storyId)).slice(-20);
    if (safeJobs.length === 0) {
      target.removeItem(storageKey(storyId));
    } else {
      target.setItem(storageKey(storyId), JSON.stringify(safeJobs));
    }
  } catch {
    // Private browsing or quota restrictions must not block an export.
  }
}

export function createVideoVariationBatchKey(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  const fallback = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `video-variations:${uuid || fallback}`;
}
