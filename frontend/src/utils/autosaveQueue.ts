/**
 * Debounced autosave queue for the story editor.
 *
 * Guarantees:
 * - Saves reach the server one at a time, in the order edits were made.
 * - `flush()` saves the pending edit now and resolves once it (and any save
 *   already in flight) has finished, so server-side operations such as split
 *   or merge can run after it without a delayed save overwriting their result.
 * - `discard()` drops a pending edit (used after reloading server state).
 * - A failed save stays pending and is retried by the next flush.
 */

export type AutosaveStatus = 'saving' | 'saved' | 'error';

export interface AutosaveQueueOptions<P> {
  delayMs: number;
  persist: (pending: P, keepalive: boolean) => Promise<unknown>;
  onStatus: (status: AutosaveStatus, error?: string) => void;
  /** Combines a failed save with a newer pending one (the newer one wins by default). */
  mergeAfterFailure?: (failed: P, newer: P) => P;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface AutosaveQueue<P> {
  schedule: (pending: P) => void;
  flush: () => Promise<boolean>;
  discard: () => void;
  /** Sends the pending edit with keepalive without waiting; returns true if there was one. */
  saveOnLeave: () => boolean;
  peek: () => P | null;
  isBusy: () => boolean;
}

export function createAutosaveQueue<P>(options: AutosaveQueueOptions<P>): AutosaveQueue<P> {
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));

  let pending: P | null = null;
  let timer: unknown = null;
  let inFlight: Promise<boolean> | null = null;
  let generation = 0;

  const cancelTimer = () => {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  };

  const flush = async (): Promise<boolean> => {
    cancelTimer();
    while (inFlight) {
      await inFlight;
    }
    const toSave = pending;
    if (toSave === null) return true;
    pending = null;
    const saveGeneration = generation;
    options.onStatus('saving');

    const task = (async () => {
      try {
        await options.persist(toSave, false);
        if (saveGeneration === generation && pending === null) options.onStatus('saved');
        return true;
      } catch (err: any) {
        pending =
          pending === null
            ? toSave
            : options.mergeAfterFailure
              ? options.mergeAfterFailure(toSave, pending)
              : pending;
        options.onStatus('error', err?.message || 'Autosave failed');
        return false;
      }
    })();
    inFlight = task;
    try {
      return await task;
    } finally {
      if (inFlight === task) inFlight = null;
    }
  };

  return {
    schedule(next) {
      generation++;
      pending = next;
      options.onStatus('saving');
      cancelTimer();
      timer = setTimer(() => {
        timer = null;
        void flush();
      }, options.delayMs);
    },
    flush,
    discard() {
      cancelTimer();
      pending = null;
      generation++;
    },
    saveOnLeave() {
      cancelTimer();
      const toSave = pending;
      if (toSave === null) return false;
      pending = null;
      options.persist(toSave, true).catch((err) => console.error('Save on leave failed:', err));
      return true;
    },
    peek: () => pending,
    isBusy: () => inFlight !== null,
  };
}
