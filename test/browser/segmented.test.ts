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

const BODY = `<form id="form"><div id="g" aria-label="Range">
<button data-value="day">Day</button><button data-value="week"><b id="deep">Week</b></button>
<button data-value="month" disabled>Month</button><button data-value="year" aria-disabled="true">Year</button>
<button id="other" type="button">Help</button></div></form>`;

interface Win { handle: { value: string | null; set(v: string | null): void; dispose(): void }; changes: string[]; submits: number; ready?: boolean; original: string }

async function open(value: string | null = 'day'): Promise<Page> {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.route('http://parts.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="en"><meta charset="utf-8"><body>${BODY}<script type="module">
        import { attachSegmented } from '/segmented.js';
        window.changes = []; window.submits = 0;
        document.querySelector('#form').addEventListener('submit', (e) => { e.preventDefault(); window.submits++; });
        const g = document.querySelector('#g');
        window.original = g.outerHTML;
        window.handle = attachSegmented(g, { value: ${JSON.stringify(value)}, onChange: (v) => window.changes.push(v) });
        window.ready = true;
      </script></body></html>` });
    }
    return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: readFileSync(join(DIST, path), 'utf8') });
  });
  await page.goto('http://parts.test/');
  await page.waitForFunction(() => (window as never as Win).ready);
  return page;
}
const state = (page: Page) => page.evaluate(() => {
  const w = window as never as Win;
  const all = [...document.querySelectorAll<HTMLElement>('#g [data-value]')];
  return {
    value: w.handle.value, changes: w.changes, submits: w.submits,
    pressed: all.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset['value']),
    chosen: all.filter((b) => b.hasAttribute('data-chosen')).map((b) => b.dataset['value']),
    told: all.every((b) => b.hasAttribute('aria-pressed')),
  };
});

test('a press chooses one; pressing it again does nothing; the form is not submitted', async () => {
  const page = await open();
  assert.deepEqual(await state(page), { value: 'day', changes: [], submits: 0, pressed: ['day'], chosen: ['day'], told: true });
  await page.click('#deep');
  await page.click('#deep');
  await page.click('#other');
  assert.deepEqual(await state(page), { value: 'week', changes: ['week'], submits: 0, pressed: ['week'], chosen: ['week'], told: true });
  assert.equal(await page.getAttribute('#g', 'role'), 'group');
  await page.close();
});

test('disabled options cannot be chosen, by attribute or by aria-disabled', async () => {
  const page = await open(null);
  await page.evaluate(() => document.querySelectorAll<HTMLElement>('[data-value=month],[data-value=year]').forEach((b) => b.dispatchEvent(new MouseEvent('click', { bubbles: true })))); // click() sends nothing to a disabled button
  assert.deepEqual(await state(page), { value: null, changes: [], submits: 0, pressed: [], chosen: [], told: true });
  await page.close();
});

test('keyboard: each button is a Tab stop, and Space chooses', async () => {
  const page = await open();
  await page.focus('[data-value=day]');
  await page.keyboard.press(process.env['BROWSER'] === 'webkit' ? 'Alt+Tab' : 'Tab'); // Safari's Tab skips buttons by default
  assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement).dataset['value']), 'week');
  await page.keyboard.press('Space');
  assert.deepEqual((await state(page)).changes, ['week']);
  await page.close();
});

test('set() chooses without onChange, and takes in buttons added later', async () => {
  const page = await open();
  await page.evaluate(() => {
    document.querySelector('#g')!.insertAdjacentHTML('beforeend', '<button data-value="all">All</button>');
    (window as never as Win).handle.set('all');
  });
  assert.deepEqual(await state(page), { value: 'all', changes: [], submits: 0, pressed: ['all'], chosen: ['all'], told: true });
  await page.click('[data-value=day]');
  await page.click('[data-value=all]');
  assert.deepEqual(await state(page), { value: 'all', changes: ['day', 'all'], submits: 0, pressed: ['all'], chosen: ['all'], told: true });
  await page.close();
});

test('dispose gives the markup back, stops listening, and ignores a late set()', async () => {
  const page = await open();
  const same = await page.evaluate(() => {
    const w = window as never as Win;
    w.handle.set('week');
    w.handle.dispose();
    return document.querySelector('#g')!.outerHTML === w.original;
  });
  assert.equal(same, true);
  const after = await page.evaluate(() => {
    const w = window as never as Win;
    document.querySelector<HTMLElement>('[data-value=day]')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    w.handle.set('day');
    const same = document.querySelector('#g')!.outerHTML === w.original; // before the second dispose, which could tidy up
    w.handle.dispose();
    return { same, changes: w.changes };
  });
  assert.deepEqual(after, { same: true, changes: [] });
  await page.close();
});
