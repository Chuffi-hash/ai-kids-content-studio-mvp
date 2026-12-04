import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createAutosaveQueue, type AutosaveStatus } from '../src/utils/autosaveQueue';

type Pending = { label: string; reconcileSceneSet?: boolean };

function setup(persistImpl?: (p: Pending, keepalive: boolean) => Promise<unknown>) {
  const timers = new Map<number, () => void>();
  let nextId = 1;
  const persisted: Array<{ label: string; keepalive: boolean; reconcile?: boolean }> = [];
  const statuses: AutosaveStatus[] = [];
  const queue = createAutosaveQueue<Pending>({
    delayMs: 800,
    persist: (p, keepalive) => {
      persisted.push({ label: p.label, keepalive, reconcile: p.reconcileSceneSet });
      return persistImpl ? persistImpl(p, keepalive) : Promise.resolve();
    },
    onStatus: (s) => statuses.push(s),
    mergeAfterFailure: (failed, newer) => ({
      ...newer,
      reconcileSceneSet: newer.reconcileSceneSet || failed.reconcileSceneSet,
    }),
    setTimer: (fn) => {
      const id = nextId++;
      timers.set(id, fn);
      return id;
    },
    clearTimer: (id) => timers.delete(id as number),
  });
  const fireTimers = async () => {
    const pending = [...timers.values()];
    timers.clear();
    pending.forEach((fn) => fn());
    await new Promise((r) => setImmediate(r));
  };
  return { queue, persisted, statuses, timers, fireTimers };
}

test('debounces edits into one save of the latest state', async () => {
  const { queue, persisted, fireTimers } = setup();
  queue.schedule({ label: 'edit-1' });
  queue.schedule({ label: 'edit-2' });
  await fireTimers();
  assert.deepEqual(persisted.map((p) => p.label), ['edit-2']);
});

test('BUG-1: a pending save is written before a server operation and never fires after the reload', async () => {
  const { queue, persisted, timers, fireTimers } = setup();
  queue.schedule({ label: 'pre-split scene list' });

  // handleSplitScene: flush, then the server split, then loadStoryData discards.
  assert.equal(await queue.flush(), true);
  assert.deepEqual(persisted.map((p) => p.label), ['pre-split scene list']);
  assert.equal(timers.size, 0, 'the debounce timer is cancelled by flush');
  queue.discard();

  await fireTimers();
  assert.equal(persisted.length, 1, 'no stale save lands after the split');
});

test('flush waits for a save already in flight, so saves stay in order', async () => {
  let releaseFirst!: () => void;
  const order: string[] = [];
  const { queue, fireTimers } = setup((p) => {
    order.push(`start:${p.label}`);
    if (p.label === 'first') {
      return new Promise<void>((resolve) => {
        releaseFirst = () => {
          order.push('end:first');
          resolve();
        };
      });
    }
    order.push(`end:${p.label}`);
    return Promise.resolve();
  });

  queue.schedule({ label: 'first' });
  await fireTimers(); // 'first' is now in flight
  assert.equal(queue.isBusy(), true);

  queue.schedule({ label: 'second' });
  const flushed = queue.flush();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(order, ['start:first'], 'second save waits for the first');

  releaseFirst();
  assert.equal(await flushed, true);
  assert.deepEqual(order, ['start:first', 'end:first', 'start:second', 'end:second']);
});

test('a failed save stays pending, flush reports false, and the undo flag survives a newer edit', async () => {
  let fail = true;
  const { queue, persisted, statuses } = setup(() =>
    fail ? Promise.reject(new Error('network down')) : Promise.resolve()
  );

  queue.schedule({ label: 'undo', reconcileSceneSet: true });
  assert.equal(await queue.flush(), false);
  assert.equal(statuses.at(-1), 'error');
  assert.equal(queue.peek()?.label, 'undo');

  queue.schedule({ label: 'later edit', reconcileSceneSet: queue.peek()?.reconcileSceneSet });
  fail = false;
  assert.equal(await queue.flush(), true);
  assert.deepEqual(persisted.at(-1), { label: 'later edit', keepalive: false, reconcile: true });
  assert.equal(statuses.at(-1), 'saved');
});

test('a save that fails while a newer edit is queued merges instead of losing the undo flag', async () => {
  let rejectFirst!: (err: Error) => void;
  const { queue, persisted, fireTimers } = setup((p) =>
    p.label === 'undo' ? new Promise((_, reject) => (rejectFirst = reject)) : Promise.resolve()
  );
  queue.schedule({ label: 'undo', reconcileSceneSet: true });
  await fireTimers();
  queue.schedule({ label: 'newer' });
  rejectFirst(new Error('500'));
  assert.equal(await queue.flush(), true);
  assert.deepEqual(persisted.at(-1), { label: 'newer', keepalive: false, reconcile: true });
});

test('BUG-5: leaving the editor sends the pending edit with keepalive', () => {
  const { queue, persisted, timers } = setup();
  assert.equal(queue.saveOnLeave(), false, 'nothing pending, nothing sent');
  queue.schedule({ label: 'last keystroke' });
  assert.equal(queue.saveOnLeave(), true);
  assert.deepEqual(persisted, [{ label: 'last keystroke', keepalive: true, reconcile: undefined }]);
  assert.equal(timers.size, 0);
  assert.equal(queue.peek(), null);
});

test('editor wires the queue into split, merge, regenerate, restore, undo and leaving the page', () => {
  const source = readFileSync(new URL('../src/pages/StoryDetailPage.tsx', import.meta.url), 'utf8');
  for (const action of ['split the scene', 'merge the scenes', 'regenerate the scene', 'restore this version', 'generate scenes']) {
    assert.ok(source.includes(`saveBeforeServerOperation('${action}')`), `${action} saves pending edits first`);
  }
  assert.ok(source.includes('await flushPendingSaveRef.current();'), 'loadStoryData saves pending edits before reloading');
  assert.ok(source.includes('autosaveQueueRef.current?.discard();'), 'loadStoryData drops edits made against the old state');
  assert.equal(source.match(/\{ reconcileSceneSet: true \}/g)?.length, 2, 'undo and redo persist the full scene set');
  assert.ok(source.includes("window.addEventListener('pagehide', saveOnLeave)"));
  assert.ok(!/\balert\(/.test(source), 'editor errors use the in-editor notice, not alert()');
});
