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

interface Win { p: { step(t: string): void; count(d: number, t: number): void; done(): void }; original: string; ready?: boolean }

async function open(mode: 'block' | 'inline', reducedMotion: 'reduce' | 'no-preference' = 'no-preference'): Promise<Page> {
  const page = await browser.newPage({ reducedMotion });
  await page.route('http://parts.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="en"><meta charset="utf-8"><body><style>#flex{display:flex}</style>
      <main id="host" style="width:200px"><div id="flex">A</div><input id="field" value="unsaved" style="display: block;"></main><script type="module">
        import { attachProgress } from '/progress.js';
        const host = document.querySelector('#host');
        window.original = host.outerHTML;
        document.querySelector('#field').focus();
        window.p = attachProgress(host, { mode: '${mode}', label: 'Loading orders' });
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
  const bar = document.querySelector<HTMLElement>('[role=progressbar]')!;
  const fill = bar.firstElementChild as HTMLElement;
  return {
    now: bar.getAttribute('aria-valuenow'), max: bar.getAttribute('aria-valuemax'), said: bar.getAttribute('aria-valuetext'),
    width: fill.style.width, moving: fill.getAnimations().length, count: document.querySelector('[data-count]')!.textContent,
  };
});
const shown = (page: Page, sel: string) => page.evaluate((s) => document.querySelector<HTMLElement>(s)!.offsetHeight > 0, sel);
const same = (page: Page) => page.evaluate(() => document.querySelector('#host')!.outerHTML === (window as never as Win).original);

test('block: takes the place of the content, adds steps, and gives the content back', async () => {
  const page = await open('block');
  assert.equal(await shown(page, '#flex'), false);
  assert.equal(await shown(page, '#field'), false);
  await page.evaluate(() => { const { p } = window as never as Win; p.step('Reading'); p.step('Reading'); p.step('Sorting'); });
  await page.waitForSelector('[role=log] li');
  const steps = await page.evaluate(() => {
    return [...document.querySelectorAll('[role=log] li')].map((li) => `${li.textContent} ${li.getAttribute('aria-current')}`);
  });
  assert.deepEqual(steps, ['Reading null', 'Sorting step']);
  await page.evaluate(() => (window as never as Win).p.done());
  assert.equal(await same(page), true);
  assert.equal(await page.evaluate(() => document.activeElement!.id), 'field'); // hiding it dropped the focus
  await page.close();
});

test('inline: the content, its focus and what was typed stay', async () => {
  const page = await open('inline');
  await page.evaluate(() => { const { p } = window as never as Win; p.step('Reading'); p.step('Sorting'); });
  await page.waitForFunction(() => document.querySelector('[role=status]')!.textContent);
  const r = await page.evaluate(() => {
    const text = document.querySelector('[role=status]')!.textContent;
    return { text, focus: document.activeElement!.id, above: document.querySelector('[role=progressbar]')!.getBoundingClientRect().bottom <= document.querySelector('#flex')!.getBoundingClientRect().top };
  });
  assert.deepEqual(r, { text: 'Sorting', focus: 'field', above: true });
  assert.equal(await shown(page, '#flex'), true);
  await page.evaluate(() => { const { p } = window as never as Win; p.done(); p.step('late'); p.count(1, 2); p.done(); });
  assert.equal(await same(page), true);
  await page.close();
});

test('a value only when there is a count; the bar is at least 4% and never past the end', async () => {
  const page = await open('inline');
  const count = (d: number, t: number) => page.evaluate(([a, b]) => (window as never as Win).p.count(a!, b!), [d, t]);
  const none = { now: null, max: null, said: null, width: '40%', moving: 1, count: '' };
  assert.deepEqual(await state(page), none);
  await count(0, 200);
  assert.deepEqual(await state(page), { now: '0', max: '200', said: '0 / 200', width: '4%', moving: 0, count: '0 / 200' });
  await count(50, 200);
  assert.equal((await state(page)).width, '25%');
  await count(300, 200);
  assert.deepEqual(await state(page), { now: '200', max: '200', said: '200 / 200', width: '100%', moving: 0, count: '200 / 200' });
  await count(0, 0);
  assert.deepEqual(await state(page), none);
  await count(1, 2);
  await page.evaluate(() => (window as never as Win).p.step('Next')); // the count was the step's
  assert.deepEqual(await state(page), none);
  await page.close();
});

test('the count is outside the live region', async () => {
  for (const mode of ['block', 'inline'] as const) {
    const page = await open(mode);
    assert.equal(await page.evaluate(() => document.querySelector('[data-count]')!.closest('[role=log],[role=status]')), null);
    await page.close();
  }
});

test('less motion asked for: the bar stands still, also when that changes on the way', async () => {
  const page = await open('inline', 'reduce');
  assert.equal((await state(page)).moving, 0);
  assert.equal((await state(page)).width, '100%');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForFunction(() => document.querySelector('[role=progressbar]')!.firstElementChild!.getAnimations().length === 1);
  await page.close();
});

test('the live region is empty at first, so that the first step is read out; none comes after done()', async () => {
  const page = await open('inline');
  const r = await page.evaluate(async () => {
    const { p } = window as never as Win;
    const region = document.querySelector('[role=status]')!;
    // a fresh one, to look at it in the same task
    p.done();
    const { attachProgress } = await import('/progress.js' as string) as { attachProgress(h: Element, o: object): Win['p'] };
    const host = document.querySelector('#host')!;
    const q = attachProgress(host, { mode: 'inline', label: 'x' });
    q.step('Reading');
    const fresh = host.querySelector('[role=status]')!;
    const first = fresh.textContent;
    await new Promise((done) => setTimeout(done, 200));
    const later = fresh.textContent;
    q.done();
    const s = attachProgress(host, { mode: 'inline', label: 'x' });
    const gone = host.querySelector('[role=status]')!;
    s.step('Reading'); s.done();
    await new Promise((done) => setTimeout(done, 200));
    return { old: region.textContent, first, later, gone: gone.textContent };
  });
  assert.deepEqual(r, { old: '', first: '', later: 'Reading', gone: '' });
  await page.close();
});

test('block: an element the app hid in the meantime stays hidden', async () => {
  const page = await open('block');
  await page.evaluate(() => { document.querySelector<HTMLElement>('#flex')!.style.display = 'none'; (window as never as Win).p.done(); });
  assert.equal(await shown(page, '#flex'), false);
  assert.equal(await shown(page, '#field'), true);
  await page.close();
});

test('the bar is drawn where forced colours take backgrounds away', async () => {
  const page = await open('inline');
  const drawn = await page.evaluate(() => {
    const s = getComputedStyle(document.querySelector('[role=progressbar]')!.firstElementChild!);
    return `${s.borderTopWidth} ${s.borderTopStyle}`;
  });
  assert.equal(drawn, '4px solid');
  await page.close();
});
