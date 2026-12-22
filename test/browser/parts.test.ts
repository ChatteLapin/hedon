// Real browser. BROWSER=webkit runs the same tests on Safari's engine.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium, webkit, type Browser, type Page } from 'playwright';

const DIST = join(import.meta.dirname, '../../dist');
let browser: Browser;
// A WebKit that needs a wrapper to start (system libraries missing, say): HEDON_WEBKIT=/path/to/it
const WEBKIT_PATH = process.env['BROWSER'] === 'webkit' ? process.env['HEDON_WEBKIT'] : undefined;
before(async () => { browser = await (process.env['BROWSER'] === 'webkit' ? webkit : chromium).launch(WEBKIT_PATH ? { executablePath: WEBKIT_PATH } : {}); });
after(() => browser?.close());

async function open(body: string, width = 375): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 600 } });
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('http://parts.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="en"><meta charset="utf-8"><body>${body}</body></html>` });
    return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: readFileSync(join(DIST, path), 'utf8') });
  });
  await page.goto('http://parts.test/');
  return { page, errors };
}

const ACTION = `<div id="host"></div><button id="other">other</button><script type="module">
  import { createAction, attachAction } from '/action.js';
  window.runs = 0;
  const gate = () => new Promise((r) => { window.next = r; });
  window.action = createAction({
    labels: { idle: 'Make', running: 'Start…', steps: { cut: 'Removing the background…', build: 'Building…' }, done: 'Done' },
    cancellable: true, doneMs: 300,
    errorText: (e) => e.message,
    run: async ({ step }) => { window.runs++; step('cut'); await gate(); step('build'); const bad = await gate(); if (bad) throw new Error(bad); },
  });
  window.off = attachAction(document.querySelector('#host'), window.action, { cancelLabel: 'Cancel' });
</script>`;
const next = (page: Page, value = '') => page.evaluate((v) => (window as never as { next(v: string): void }).next(v), value);
const phase = (page: Page, name: string) => page.waitForSelector(`#host[data-phase="${name}"]`);

test('the test page itself keeps non-ASCII text', async () => {
  const { page } = await open('<p>… ✓</p>');
  assert.equal(await page.locator('p').textContent(), '… ✓');
  await page.close();
});

test('button: the size stays, the name follows, a double press runs once, focus is kept', async () => {
  const { page, errors } = await open(ACTION);
  const button = page.locator('#host button').first();
  const size = JSON.stringify(await button.boundingBox());
  const same = async () => assert.equal(JSON.stringify(await button.boundingBox()), size);
  assert.equal(await page.getByRole('button', { name: 'Cancel' }).count(), 0);
  await button.focus();
  await button.dblclick();
  await phase(page, 'running');
  await page.getByRole('button', { name: 'Removing the background…', exact: true }).waitFor();
  assert.equal(await button.getAttribute('aria-busy'), 'true');
  assert.equal(await page.getByRole('status').textContent(), 'Removing the background…');
  await same();
  await next(page);
  await page.getByRole('button', { name: 'Building…', exact: true }).waitFor();
  await same();
  await next(page);
  await phase(page, 'done');
  await same();
  await button.click({ force: true });
  await phase(page, 'idle');
  assert.equal(await page.evaluate(() => (window as never as { runs: number }).runs), 1);
  assert.equal(await button.evaluate((b) => b === document.activeElement), true);
  await same();
  assert.deepEqual(errors, []);
  await page.close();
});

test('button: the reason for a failure is tied to the button', async () => {
  const { page } = await open(ACTION);
  const button = page.locator('#host button').first();
  await button.click();
  await next(page);
  await page.getByRole('button', { name: 'Building…', exact: true }).waitFor();
  await next(page, 'Could not read the photo');
  await phase(page, 'failed');
  const id = await button.getAttribute('aria-describedby');
  assert.equal(await page.locator(`#${id}`).textContent(), 'Could not read the photo');
  assert.equal(await page.getByRole('status').textContent(), 'Could not read the photo');
  await button.click();
  assert.equal(await page.locator(`#${id}`).isVisible(), false);
  await page.close();
});

test('button: cancel is a separate button and gives the focus back', async () => {
  const { page } = await open(ACTION);
  const button = page.locator('#host button').first();
  await button.click();
  const cancel = page.getByRole('button', { name: 'Cancel' });
  await cancel.focus();
  await cancel.click();
  await phase(page, 'cancelling');
  assert.equal(await button.evaluate((b) => b === document.activeElement), true);
  await next(page);
  await phase(page, 'idle');
  await page.evaluate(() => (window as never as { off(): void }).off());
  assert.equal(await page.locator('#host').innerHTML(), '');
  await page.close();
});

const FILES = `<div id="zone" style="height:100px"><button id="pick">pick</button><span id="inner">x</span></div><input id="text"><div id="beside" style="height:100px"></div><script type="module">
  import { attachFiles } from '/files.js';
  window.got = []; window.no = []; window.refuse = false;
  const zone = document.querySelector('#zone');
  window.files = attachFiles(zone, { accept: ['image/*', '.vrm'], maxFiles: 2, paste: true, disabled: () => window.refuse,
    onFiles: (f) => window.got.push(f.map((x) => x.name)), onReject: (r) => window.no.push(...r) });
  zone.addEventListener('click', () => window.files.open());
</script>`;
type W = { got: string[][]; no: { name: string; reason: string }[]; refuse: boolean; files: { dispose(): void } };
const state = (page: Page) => page.evaluate(() => { const w = window as never as W; return { got: w.got, no: w.no }; });

/** Fires a drag, drop or paste event with files in it. Returns whether the page stopped the browser's own handling. */
const fire = (page: Page, selector: string, type: string, names: string[], text = false) => page.evaluate(([s, t, n, x]) => {
  const data = new DataTransfer();
  for (const name of n) data.items.add(new File(['x'], name, { type: name.endsWith('.png') ? 'image/png' : '' }));
  if (x) data.setData('text/plain', 'x');
  const init = { bubbles: true, cancelable: true, composed: true };
  const event = t === 'paste' ? new ClipboardEvent(t, { ...init, clipboardData: data }) : new DragEvent(t, { ...init, dataTransfer: data });
  return !document.querySelector(s)!.dispatchEvent(event);
}, [selector, type, names, text] as const);

test("button: size 'container' fits a narrow place, and a notice is tied to the button", async () => {
  const { page } = await open(`<div id="host" style="width:110px"></div><script type="module">
    import { createAction, attachAction } from '/action.js';
    const a = createAction({ labels: { idle: 'Back', running: 'Removing the background of the photo', done: 'Done' }, cancellable: true, doneMs: 1e6, errorText: String,
      run: async ({ note }) => { await new Promise((r) => { window.next = r; }); note('Not used'); } });
    attachAction(document.querySelector('#host'), a, { cancelLabel: 'Cancel', size: 'container' });
  </script>`);
  const button = page.locator('#host button').first();
  assert.equal((await button.boundingBox())?.width, 110);
  await button.click();
  await phase(page, 'running');
  await page.evaluate(() => { document.querySelector<HTMLElement>('#host')!.style.width = '340px'; });
  const [b, c] = [await button.boundingBox(), await page.getByRole('button', { name: 'Cancel' }).boundingBox()];
  assert.equal(b!.y < c!.y + c!.height && c!.y < b!.y + b!.height, true); // side by side
  assert.equal(Math.round(c!.x + c!.width - b!.x), 340);
  await next(page);
  await phase(page, 'done');
  assert.equal(await page.locator(`#${await button.getAttribute('aria-describedby')}[data-kind="notice"]`).textContent(), 'Not used');
  assert.equal(await page.getByRole('status').textContent(), 'Done Not used');
  await page.close();
});

test("button: in a narrow place a double press does not hit what took the other button's place", async () => {
  const { page } = await open(`<div id="host" style="width:300px"></div><script type="module">
    import { createAction, attachAction } from '/action.js';
    window.runs = 0;
    const a = createAction({ labels: { idle: 'Make', running: 'Working', done: 'Done', cancelled: 'Stopped. Nothing changed.' }, cancellable: true, afterCancel: 'release', errorText: String,
      run: () => { window.runs++; return new Promise(() => {}); } });
    attachAction(document.querySelector('#host'), a, { cancelLabel: 'Cancel', size: 'container' });
  </script>`);
  const runs = () => page.evaluate(() => (window as never as { runs: number }).runs);
  const right = { x: 290, y: 12 };
  await page.locator('#host').dblclick({ position: right }); // starts; the second press lands on "Cancel"
  await phase(page, 'running');
  await page.waitForTimeout(600);
  assert.equal(await page.locator('#host').getAttribute('data-phase'), 'running');
  await page.locator('#host').dblclick({ position: right }); // cancels; the second press lands on the button
  await phase(page, 'idle');
  assert.equal(await runs(), 1);
  assert.equal(await page.getByRole('status').textContent(), 'Stopped. Nothing changed.');
  await page.waitForTimeout(600);
  await page.locator('#host button').first().click();
  assert.equal(await runs(), 2);
  await page.close();
});

test('button: pressing Enter twice on cancel does not start again', async () => {
  const { page } = await open(ACTION.replace('cancellable: true,', "cancellable: true, afterCancel: 'release',"));
  await page.locator('#host button').first().click();
  await page.getByRole('button', { name: 'Cancel' }).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await phase(page, 'idle');
  assert.equal(await page.evaluate(() => (window as never as { runs: number }).runs), 1);
  await page.close();
});

test('button: a new idle text that was not listed is still shown', async () => {
  const { page } = await open(`<div id="host"></div><script type="module">
    import { createAction, attachAction } from '/action.js';
    const a = createAction({ labels: { idle: 'Back', running: 'Working', done: 'Done' }, doneMs: 0, errorText: String, run: async ({ idle }) => idle('Back ✓') });
    attachAction(document.querySelector('#host'), a);
  </script>`);
  await page.locator('#host button').click();
  await page.getByRole('button', { name: 'Back ✓', exact: true }).waitFor();
  assert.equal(await page.getByRole('status').textContent(), '');
  await page.close();
});

test('files: pick, and pick the same file again; a click on the zone does not loop', async () => {
  const { page, errors } = await open(FILES);
  for (let i = 0; i < 2; i++) {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#pick')]);
    assert.equal(chooser.isMultiple(), true);
    await chooser.setFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('x') });
  }
  assert.deepEqual((await state(page)).got, [['a.png'], ['a.png']]);
  assert.deepEqual(errors, []);
  await page.close();
});

test('files: drop on the zone, with a mark while held over it', async () => {
  const { page } = await open(FILES);
  assert.equal(await fire(page, '#inner', 'dragover', ['a.png']), true);
  assert.equal(await page.locator('#zone[data-files-over]').count(), 1);
  assert.equal(await fire(page, '#inner', 'drop', ['a.png', 'b.txt', 'c.vrm', 'd.png']), true);
  assert.equal(await page.locator('#zone[data-files-over]').count(), 0);
  assert.deepEqual(await state(page), { got: [['a.png', 'c.vrm']], no: [{ name: 'b.txt', reason: 'type' }, { name: 'd.png', reason: 'count' }] });
  await page.close();
});

test('files: beside the zone nothing opens, dragged text is left alone, and dispose puts all back', async () => {
  const { page } = await open(FILES);
  assert.equal(await fire(page, '#beside', 'dragover', ['a.png']), true);
  assert.equal(await fire(page, '#beside', 'drop', ['a.png']), true);
  assert.equal(await fire(page, '#beside', 'drop', [], true), false);
  assert.equal(await fire(page, '#zone', 'drop', [], true), false);
  assert.deepEqual(await state(page), { got: [], no: [] });
  await page.evaluate(() => { const w = window as never as W; w.files.dispose(); w.files.dispose(); });
  assert.equal(await fire(page, '#beside', 'drop', ['a.png']), false);
  assert.equal(await fire(page, '#zone', 'drop', ['a.png']), false);
  await page.close();
});

test('files: the mark survives a Safari-like leave to a child, and goes away on a real one', async () => {
  const { page } = await open(FILES);
  const zone = page.locator('#zone[data-files-over]');
  await fire(page, '#zone', 'dragover', ['a.png']);
  await fire(page, '#zone', 'dragleave', ['a.png']); // relatedTarget is null
  assert.equal(await zone.count(), 1);
  await fire(page, '#inner', 'dragover', ['a.png']);
  await page.waitForTimeout(250);
  assert.equal(await zone.count(), 1);
  await fire(page, '#zone', 'dragleave', ['a.png']);
  await page.waitForTimeout(250);
  assert.equal(await zone.count(), 0);
  await page.close();
});

test('files: leaves an ordinary file input alone, and a picker still open at dispose calls nobody', async () => {
  const { page } = await open(`${FILES}<input id="own" type="file">`);
  assert.equal(await fire(page, '#own', 'drop', ['a.png']), false);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#pick')]);
  await page.evaluate(() => { const w = window as never as W; w.files.dispose(); });
  await chooser.setFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('x') }).catch(() => {});
  assert.deepEqual((await state(page)).got, []);
  await page.close();
});

test('files: paste, but not while typing; refused while disabled, still without opening the file', async () => {
  const { page } = await open(FILES);
  await fire(page, 'body', 'paste', ['a.png']);
  await fire(page, '#text', 'paste', ['b.png']);
  await page.evaluate(() => { (window as never as W).refuse = true; });
  await fire(page, 'body', 'paste', ['c.png']);
  assert.equal(await fire(page, '#zone', 'drop', ['d.png']), true);
  assert.deepEqual(await state(page), { got: [['a.png']], no: [] });
  await page.close();
});
