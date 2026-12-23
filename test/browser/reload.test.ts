// Real browser. BROWSER=webkit runs the same tests on Safari's engine.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium, webkit, type Browser, type Page } from 'playwright';

const DIST = join(import.meta.dirname, '../../dist');
let browser: Browser;
const WEBKIT_PATH = process.env['BROWSER'] === 'webkit' ? process.env['HEDON_WEBKIT'] : undefined;
before(async () => { browser = await (process.env['BROWSER'] === 'webkit' ? webkit : chromium).launch(WEBKIT_PATH ? { executablePath: WEBKIT_PATH } : {}); });
after(() => browser?.close());

interface Win { r: { reportFailure(): void; reportMissingPart(): void; dispose(): void }; latest: () => Promise<string | null>; asked: number; reloads: number; ready?: boolean }

async function open(): Promise<Page> {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.clock.install({ time: new Date('2030-01-01T00:00:00Z') });
  await page.route('http://parts.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="en"><meta charset="utf-8"><body><input id="field"><div id="host"></div><script type="module">
        import { attachReloadPrompt } from '/reload.js';
        window.asked = 0; window.reloads = 0; window.latest = async () => 'v1';
        window.r = attachReloadPrompt(document.querySelector('#host'), {
          currentVersion: 'v1', latestVersion: () => { window.asked++; return window.latest(); },
          labels: { connection: 'C', missing: 'M', version: 'V', reload: 'Reload', close: 'Close' }, onReload: () => window.reloads++,
        });
        window.ready = true;
      </script></body></html>` });
    }
    return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: readFileSync(join(DIST, path), 'utf8') });
  });
  await page.goto('http://parts.test/');
  await page.waitForFunction(() => (window as never as Win).ready);
  return page;
}
const reason = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-reload]')].map((e) => `${e.parentElement!.getAttribute('role')} ${e.dataset['reload']}`).join());
const fail = (page: Page) => page.evaluate(() => (window as never as Win).r.reportFailure());
const missing = (page: Page) => page.evaluate(() => (window as never as Win).r.reportMissingPart());
const latest = (page: Page, v: string | null | 'throws') => page.evaluate((x) => { (window as never as Win).latest = async () => { if (x === 'throws') throw new Error('no'); return x; }; }, v);
const setVisible = (page: Page, on: boolean) => page.evaluate((v) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: v ? 'visible' : 'hidden' });
  document.dispatchEvent(new Event('visibilitychange'));
}, on);
const setOnline = (page: Page, on: boolean) => page.evaluate((v) => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: v });
  window.dispatchEvent(new Event(v ? 'online' : 'offline'));
}, on);
const asked = (page: Page) => page.evaluate(() => (window as never as Win).asked);
const press = (page: Page, name: string) => page.getByRole('button', { name }).click();
const MIN = 60_000;

test('connection: two failures within 10 seconds, not two far apart', async () => {
  const page = await open();
  await fail(page);
  await page.clock.runFor(11_000);
  await fail(page);
  assert.equal(await reason(page), '');
  await page.clock.runFor(9_000);
  await fail(page);
  assert.equal(await reason(page), 'alert connection');
  await press(page, 'Reload');
  assert.equal(await page.evaluate(() => (window as never as Win).reloads), 1);
  await page.close();
});

test('offline: waits for the connection, since a reload would lose the page', async () => {
  const page = await open();
  await setOnline(page, false);
  await fail(page);
  await fail(page);
  assert.equal(await reason(page), '');
  await setOnline(page, true);
  assert.equal(await reason(page), 'alert connection');
  await setOnline(page, false);
  assert.equal(await reason(page), '');
  await missing(page);
  await fail(page); await fail(page);
  assert.equal(await reason(page), '');
  await setOnline(page, true);
  assert.equal(await reason(page), 'alert missing');
  await page.close();
});

test('closing a failure keeps everything away for 60 seconds', async () => {
  const page = await open();
  await missing(page);
  await press(page, 'Close');
  await latest(page, 'v2');
  await page.clock.runFor(30_000);
  await setVisible(page, true);
  assert.equal(await asked(page), 1);
  assert.equal(await reason(page), '');
  await page.clock.runFor(28_000);
  await missing(page); await fail(page); await fail(page);
  assert.equal(await reason(page), '');
  await page.clock.runFor(2_000);
  await missing(page);
  assert.equal(await reason(page), 'alert missing');
  await page.close();
});

test('new version: every 15 minutes, calm, and away for an hour once closed, though a failure still shows', async () => {
  const page = await open();
  await latest(page, 'v2');
  await page.clock.runFor(14 * MIN);
  assert.equal(await asked(page), 0);
  await page.clock.runFor(MIN);
  assert.equal(await reason(page), 'status version');
  await press(page, 'Close');
  await page.clock.runFor(45 * MIN);
  assert.equal(await reason(page), '');
  await missing(page);
  assert.equal(await reason(page), 'alert missing');
  await press(page, 'Close');
  await page.close();
});

test('checks when the tab is visible again, never while hidden, at most once a minute', async () => {
  const page = await open();
  await setVisible(page, false);
  await page.clock.runFor(31 * MIN);
  assert.equal(await asked(page), 0);
  await setVisible(page, true);
  assert.equal(await asked(page), 1);
  await setVisible(page, false);
  await setVisible(page, true);
  assert.equal(await asked(page), 1);
  await page.clock.runFor(MIN);
  await setVisible(page, true);
  assert.equal(await asked(page), 2);
  await page.close();
});

test('an unknown version is not a new one, and one that was taken back goes away', async () => {
  const page = await open();
  for (const v of [null, 'throws', ''] as const) {
    await latest(page, v);
    await page.clock.runFor(15 * MIN);
    assert.equal(await reason(page), '');
  }
  await latest(page, 'v2');
  await page.clock.runFor(15 * MIN);
  assert.equal(await reason(page), 'status version');
  await latest(page, 'v1');
  await page.clock.runFor(15 * MIN);
  assert.equal(await reason(page), '');
  await page.close();
});

test('the more pressing reason wins, one at a time', async () => {
  const page = await open();
  await latest(page, 'v2');
  await page.clock.runFor(15 * MIN);
  await missing(page);
  assert.equal(await reason(page), 'alert missing');
  await fail(page); await fail(page);
  await page.clock.runFor(15 * MIN);
  assert.equal(await reason(page), 'alert missing');
  await page.close();
});

test('it does not take the focus, and gives it back when closed', async () => {
  const page = await open();
  await page.focus('#field');
  await missing(page);
  const at = () => page.evaluate(() => document.activeElement!.id || document.activeElement!.textContent);
  assert.equal(await at(), 'field');
  await page.getByRole('button', { name: 'Close' }).focus();
  await page.keyboard.press('Enter');
  assert.equal(await at(), 'field');
  await page.close();
});

test('dispose: nothing left, nothing more happens', async () => {
  const page = await open();
  await latest(page, 'v2');
  await missing(page);
  await page.evaluate(() => (window as never as Win).r.dispose());
  await missing(page); await fail(page); await fail(page);
  await page.clock.runFor(16 * MIN);
  await setVisible(page, true);
  assert.equal(await page.evaluate(() => document.querySelector('#host')!.innerHTML), '');
  assert.equal(await asked(page), 0);
  await page.close();
});

test('a closed new version is away for 60 minutes, not less and not more', async () => {
  const page = await open();
  await latest(page, 'v2');
  await setVisible(page, true);
  assert.equal(await reason(page), 'status version');
  await press(page, 'Close');
  await setVisible(page, false); // only the checks made here
  await page.clock.runFor(58.5 * MIN);
  await setVisible(page, true);
  assert.equal(await asked(page), 2);
  assert.equal(await reason(page), '');
  await setVisible(page, false);
  await page.clock.runFor(1.6 * MIN);
  await setVisible(page, true);
  assert.equal(await reason(page), 'status version');
  await page.close();
});

test('one notice taking the place of another keeps the focus on the same button, and closing still gives it back', async () => {
  const page = await open();
  await latest(page, 'v2');
  await setVisible(page, true);
  await page.focus('#field');
  await page.getByRole('button', { name: 'Close' }).focus();
  await missing(page);
  assert.equal(await reason(page), 'alert missing');
  assert.equal(await page.evaluate(() => document.activeElement!.textContent), 'Close');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement!.id), 'field');
  await page.close();
});

test('an answer about the version that comes late does not undo a newer one', async () => {
  const page = await open();
  await page.evaluate(() => { (window as never as Win).latest = () => new Promise((done) => { (window as never as { late(v: string): void }).late = done; }); });
  await setVisible(page, true);
  await page.clock.runFor(MIN);
  await latest(page, 'v2');
  await setVisible(page, true);
  assert.equal(await reason(page), 'status version');
  await page.evaluate(() => (window as never as { late(v: string): void }).late('v1'));
  assert.equal(await reason(page), 'status version');
  await page.close();
});
