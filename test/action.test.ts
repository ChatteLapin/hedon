import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAction } from '../src/action.js';

const labels = { idle: 'Make', running: 'Starting…', steps: { cut: 'Cutting…', build: 'Building…' }, done: 'Done' };
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'failed');
const tick = () => new Promise((r) => setTimeout(r, 0));

function deferred() {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}

test('goes through the steps, shows done, then comes back', async () => {
  const seen: string[] = [];
  const a = createAction({ labels, errorText, doneMs: 10, run: async ({ step }) => { step('cut'); await tick(); step('build'); } });
  a.subscribe(() => seen.push(a.getSnapshot().label));
  assert.equal(await a.start(), 'done');
  assert.equal(a.getSnapshot().pressable, false);
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(seen, ['Starting…', 'Cutting…', 'Building…', 'Done', 'Make']);
  assert.equal(a.getSnapshot().pressable, true);
});

test('does not run twice at once, but takes a new input while "done" is shown', async () => {
  const d = deferred();
  const inputs: number[] = [];
  const a = createAction({ labels, errorText, doneMs: 10_000, run: async (_c, n: number) => { inputs.push(n); if (n === 1) await d.promise; } });
  const first = a.start(1);
  assert.equal(await a.start(2), 'busy');
  d.resolve();
  assert.equal(await first, 'done');
  assert.equal(await a.start(3), 'done');
  assert.deepEqual(inputs, [1, 3]);
  a.dispose();
});

test('a failure gives the reason and can be pressed again', async () => {
  let fail = true;
  const a = createAction({ labels, errorText, doneMs: 0, run: async () => { if (fail) throw new Error('no background'); } });
  assert.equal(await a.start(), 'failed');
  assert.deepEqual({ ...a.getSnapshot() }, { phase: 'failed', label: 'Make', busy: false, pressable: true, canCancel: false, error: 'no background', notice: null });
  fail = false;
  assert.equal(await a.start(), 'done');
  assert.equal(a.getSnapshot().error, null);
});

test('a throw before the first await, and a broken errorText, still free the button', async () => {
  const a = createAction({ labels, errorText: () => { throw new Error('x'); }, run: () => { throw new Error('sync'); } });
  assert.equal(await a.start(), 'failed');
  assert.equal(a.getSnapshot().busy, false);
  assert.match(a.getSnapshot().error ?? '', /sync/);
});

test('stays busy after cancel until the work stops', async () => {
  const d = deferred();
  const a = createAction({ labels, errorText, cancellable: true, run: async ({ step }) => { await d.promise; step('build'); } });
  const result = a.start();
  a.cancel();
  assert.equal(a.getSnapshot().phase, 'cancelling');
  assert.equal(await a.start(), 'busy');
  d.resolve();
  assert.equal(await result, 'cancelled'); // step() stopped it: the work never looked at the signal
  assert.equal(a.getSnapshot().phase, 'idle');
});

test('cancelled too late: the work finished, so it says done', async () => {
  const d = deferred();
  const a = createAction({ labels, errorText, cancellable: true, doneMs: 0, run: () => d.promise });
  const result = a.start();
  a.cancel();
  d.resolve();
  assert.equal(await result, 'done');
});

test('lock() ends the time to cancel, and loses against an earlier cancel', async () => {
  const d = deferred();
  const a = createAction({ labels, errorText, cancellable: true, doneMs: 0, run: async ({ lock, signal }) => { lock(); await d.promise; assert.equal(signal.aborted, false); } });
  const result = a.start();
  assert.equal(a.getSnapshot().canCancel, false);
  a.cancel();
  assert.equal(a.getSnapshot().phase, 'running');
  d.resolve();
  assert.equal(await result, 'done');

  let saved = false;
  const e = deferred();
  const b = createAction({ labels, errorText, cancellable: true, run: async ({ lock }) => { await e.promise; lock(); saved = true; } });
  const r = b.start();
  b.cancel();
  e.resolve();
  assert.equal(await r, 'cancelled');
  assert.equal(saved, false);
});

test('not cancellable: cancel() does nothing', async () => {
  const d = deferred();
  const a = createAction({ labels, errorText, doneMs: 0, run: () => d.promise });
  const r = a.start();
  a.cancel();
  assert.equal(a.getSnapshot().phase, 'running');
  d.resolve();
  assert.equal(await r, 'done');
});

test('a late step() from finished work does not change the button', async () => {
  let late!: () => void;
  const a = createAction({ labels, errorText, doneMs: 10_000, run: async ({ step }) => { late = () => step('cut'); } });
  await a.start();
  late();
  assert.equal(a.getSnapshot().label, 'Done');
  a.dispose();
});

test('dispose aborts the work and tells nobody', async () => {
  let aborted = false;
  let told = 0;
  const a = createAction({ labels, errorText, run: ({ signal }) => new Promise((_r, no) => signal.addEventListener('abort', () => { aborted = true; no(signal.reason); })) });
  const r = a.start();
  a.subscribe(() => told++);
  a.dispose();
  assert.equal(await r, 'cancelled');
  assert.equal(aborted, true);
  assert.equal(told, 0);
});

test('the snapshot object changes only when the state does (for useSyncExternalStore)', () => {
  const a = createAction({ labels, errorText, run: async () => {} });
  assert.equal(a.getSnapshot(), a.getSnapshot());
  assert.deepEqual(a.labels, ['Make', 'Starting…', 'Cutting…', 'Building…', 'Done']);
});

test("afterCancel 'release': free at once, and the old run never shows up in the new one", async () => {
  const gates = [deferred(), deferred()];
  const saved: number[] = [];
  const a = createAction({ labels, errorText, cancellable: true, afterCancel: 'release', doneMs: 10_000,
    run: async ({ step, lock, note }, n: number) => { await gates[n]!.promise; note(`note ${n}`); step('build'); lock(); saved.push(n); } });
  const old = a.start(0);
  a.cancel();
  assert.equal(a.getSnapshot().phase, 'idle');
  const fresh = a.start(1);
  gates[0]!.resolve();
  assert.equal(await old, 'cancelled');
  assert.equal(a.getSnapshot().label, 'Starting…');
  assert.equal(a.getSnapshot().phase, 'running');
  gates[1]!.resolve();
  assert.equal(await fresh, 'done');
  assert.deepEqual(saved, [1]);
  assert.equal(a.getSnapshot().notice, 'note 1');
  a.dispose();
});

test("afterCancel 'release': a run that fails or finishes after the cancel changes nothing", async () => {
  for (const end of ['resolve', 'reject'] as const) {
    const d = deferred();
    const a = createAction({ labels, errorText, cancellable: true, afterCancel: 'release', run: () => d.promise });
    const r = a.start();
    a.cancel();
    d[end](new Error('late') as never);
    assert.equal(await r, 'cancelled');
    assert.deepEqual([a.getSnapshot().phase, a.getSnapshot().error], ['idle', null]);
  }
});

test('a notice is shown with done, outlives it, and goes away at the next start', async () => {
  let say = true;
  const a = createAction({ labels, errorText, doneMs: 5, run: async ({ note }) => { if (say) note('The side photo was not used'); } });
  await a.start();
  assert.deepEqual([a.getSnapshot().phase, a.getSnapshot().notice], ['done', 'The side photo was not used']);
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual([a.getSnapshot().phase, a.getSnapshot().notice], ['idle', 'The side photo was not used']);
  say = false;
  const r = a.start();
  assert.equal(a.getSnapshot().notice, null);
  await r;
  assert.equal(a.getSnapshot().notice, null);
  a.dispose();
});

test('a listener that throws does not leave the button busy', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  const a = createAction({ labels, errorText, doneMs: 0, run: async () => {} });
  a.subscribe(() => { throw new Error('listener'); });
  assert.equal(await a.start(), 'done');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(a.getSnapshot().phase, 'idle');
  assert.equal(logged.mock.callCount(), 3);
});

test('dispose leaves the snapshot idle, and does not abort a save past lock()', async () => {
  const d = deferred();
  let aborted: boolean | null = null;
  const a = createAction({ labels, errorText, run: async ({ lock, signal }) => { lock(); await d.promise; aborted = signal.aborted; } });
  const r = a.start();
  a.dispose();
  assert.equal(a.getSnapshot().busy, false);
  d.resolve();
  assert.equal(await r, 'done');
  assert.equal(aborted, false);
  assert.equal(a.getSnapshot().phase, 'idle');
});

test('idle(text) changes the resting text only when the run succeeds', async () => {
  let end: 'ok' | 'fail' = 'fail';
  const a = createAction({ labels: { ...labels, idleOthers: ['Choose another'] }, errorText, doneMs: 0,
    run: async ({ idle }) => { idle('Choose another'); if (end === 'fail') throw new Error('x'); } });
  assert.equal(a.labels.includes('Choose another'), true);
  await a.start();
  assert.equal(a.getSnapshot().label, 'Make');
  end = 'ok';
  await a.start();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(a.getSnapshot().label, 'Choose another');
  end = 'fail';
  await a.start();
  assert.equal(a.getSnapshot().label, 'Choose another');
});

test('labels.cancelled is told after a cancel, and goes away at the next start', async () => {
  for (const afterCancel of ['wait', 'release'] as const) {
    const a = createAction({ labels: { ...labels, cancelled: 'Stopped' }, errorText, cancellable: true, afterCancel,
      run: ({ signal }) => new Promise((_r, no) => signal.addEventListener('abort', () => no(signal.reason))) });
    const r = a.start();
    a.cancel();
    assert.equal(await r, 'cancelled');
    assert.deepEqual([a.getSnapshot().phase, a.getSnapshot().notice], ['idle', 'Stopped']);
    void a.start();
    assert.equal(a.getSnapshot().notice, null);
    a.dispose();
  }
});
