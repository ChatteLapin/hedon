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

// A filter form that is a plain part of the page on a wide window, inside something that clips and transforms.
const BODY = `<style>body{margin:0;height:3000px} #clip{transform:translateX(5px);overflow:hidden;height:60px} .s{padding:10px;border:0;box-sizing:border-box;overflow:auto} .s .long{height:2000px}</style>
<header><button id="open">Filters</button></header>
<div id="clip"><form id="f" class="s" role="search" aria-label="Filters" style="margin-top: 3px;"><button id="apply" type="button">Apply</button><input id="word"><button id="menu" type="button">Menu</button><div id="items" hidden>items</div><div class="long" hidden></div></form><p id="beside">beside</p></div>
<main><button id="behind" style="position:absolute;left:100px;top:100px;width:200px;height:100px">Behind</button><p id="off" inert>off</p></main>
<section id="card" class="s" aria-label="Details" hidden><button id="ok">OK</button></section>`;

interface Win { opened(id: string, focus?: string): void; off(): void; older(): void; after?: () => void; log: string[]; pop(): void; ready?: boolean }

async function open(hasTouch = false): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 400, height: 600 }, hasTouch });
  page.setDefaultTimeout(5000);
  await page.route('http://parts.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="en"><meta charset="utf-8"><body>${BODY}<script type="module">
        import { attachSheet } from '/sheet.js';
        import { attachPopover } from '/popover.js';
        const $ = (id) => document.getElementById(id);
        window.__name = (f) => f; // the test runner's compiler wraps named functions in it
        window.log = [];
        window.opened = (id, focus) => { window.off = attachSheet($(id), { onClose: (r) => { window.log.push(id + ' ' + r); window.after?.(); }, focus: focus && $(focus) }); };
        window.pop = () => attachPopover($('menu'), $('items'), { onClose: (r) => window.log.push('items ' + r) });
        $('behind').addEventListener('click', () => window.log.push('behind'));
        window.ready = true;
      </script></body></html>` });
    }
    return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: readFileSync(join(DIST, path), 'utf8') });
  });
  await page.goto('http://parts.test/');
  await page.waitForFunction(() => (window as never as Win).ready);
  return page;
}
const show = (page: Page, id: string, focus?: string) => page.evaluate(([i, f]) => (window as never as Win).opened(i!, f), [id, focus]);
const log = (page: Page) => page.evaluate(() => (window as never as Win).log);
const box = (page: Page, id: string) => page.evaluate((i) => { const r = document.getElementById(i)!.getBoundingClientRect(); return { left: r.left, width: r.width, top: r.top, bottom: r.bottom }; }, id);
const focused = (page: Page) => page.evaluate(() => document.activeElement?.id ?? '');
const html = (page: Page) => page.evaluate(() => document.documentElement.getAttribute('style') + document.body.innerHTML);

test('at the bottom, a dialog while open only, and everything is given back', async () => {
  const page = await open();
  const was = await html(page);
  await page.focus('#open');
  await show(page, 'f');
  const at = await box(page, 'f');
  assert.deepEqual([at.left, at.width, at.bottom], [0, 400, 600]);
  assert.deepEqual(await page.evaluate(() => ['role', 'aria-modal', 'aria-label'].map((n) => document.getElementById('f')!.getAttribute(n))), ['dialog', 'true', 'Filters']);
  assert.equal(await focused(page), 'f'); // not a field: no on-screen keyboard
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY), 'hidden');
  assert.deepEqual(await page.evaluate(() => ['header', '#beside', 'main', '#clip', '#f'].map((s) => document.querySelector<HTMLElement>(s)!.inert)), [true, true, true, false, false]);
  await page.evaluate(() => (window as never as Win).off());
  assert.equal(await html(page), was); // also what was inert, hidden or styled before
  assert.equal(await focused(page), 'open');
  assert.deepEqual(await log(page), []); // closed by the page: not told
  await page.close();
});

test('a press beside it closes it and does not reach the page; one inside, or begun inside, does not close it', async () => {
  const page = await open();
  await show(page, 'card');
  await page.click('#ok');
  const at = await box(page, 'card');
  await page.mouse.move(50, at.top + 5); // selecting text, and letting go outside
  await page.mouse.down();
  await page.mouse.move(150, 150, { steps: 3 });
  await page.mouse.up();
  assert.deepEqual(await log(page), []);
  await page.mouse.click(150, 150);
  assert.deepEqual(await log(page), ['card outside']);
  assert.equal(await page.isHidden('#card'), true);
  await page.mouse.click(150, 150);
  assert.deepEqual(await log(page), ['card outside', 'behind']);
  await page.close();
});

test('a finger: a tap on the bare page closes it, also where no click follows; what is behind is not pressed', async () => {
  const page = await open(true);
  await show(page, 'card');
  await page.touchscreen.tap(20, 300); // nothing is there
  assert.deepEqual(await log(page), ['card outside']);
  await show(page, 'card');
  await page.touchscreen.tap(150, 150); // a button is behind
  assert.deepEqual(await log(page), ['card outside', 'card outside']);
  await page.touchscreen.tap(150, 150); // at once again: this one is meant for the button
  assert.deepEqual(await log(page), ['card outside', 'card outside', 'behind']);
  await page.close();
});

test('Escape closes one thing at a time: a menu in it, then the newest sheet', async () => {
  const page = await open();
  await page.focus('#open');
  await show(page, 'f', 'menu');
  assert.equal(await focused(page), 'menu');
  await page.evaluate(() => { (window as never as Win).pop(); });
  await page.keyboard.press('Escape');
  assert.deepEqual(await log(page), ['items escape']);
  await show(page, 'card');
  await page.keyboard.press('Escape');
  assert.deepEqual(await log(page), ['items escape', 'card escape']);
  assert.equal(await focused(page), 'menu');
  assert.equal(await page.evaluate(() => document.documentElement.style.overflow), 'hidden'); // the first one is still open
  assert.equal(await page.evaluate(() => document.querySelector<HTMLElement>('main')!.inert), true);
  await page.keyboard.press('Escape');
  assert.deepEqual(await log(page), ['items escape', 'card escape', 'f escape']);
  assert.equal(await focused(page), 'open');
  await page.close();
});

test('tall content leaves some of the page in sight, and the on-screen keyboard lifts it', async () => {
  const page = await open();
  await page.evaluate(() => { document.querySelector<HTMLElement>('.long')!.hidden = false; });
  await show(page, 'f');
  assert.deepEqual([(await box(page, 'f')).top, (await box(page, 'f')).bottom], [48, 600]);
  await page.evaluate(() => {
    const seen = window.visualViewport!;
    Object.defineProperty(seen, 'height', { value: 350, configurable: true });
    seen.dispatchEvent(new Event('resize'));
  });
  assert.deepEqual([(await box(page, 'f')).top, (await box(page, 'f')).bottom], [48, 350]);
  await page.close();
});

test('taken off the page, it lets the page go', async () => {
  const page = await open();
  await show(page, 'card');
  await page.evaluate(() => document.getElementById('card')!.remove());
  await page.waitForFunction(() => (window as never as Win).log.length);
  assert.deepEqual(await log(page), ['card removed']);
  assert.equal(await page.evaluate(() => document.querySelector<HTMLElement>('main')!.inert || document.documentElement.style.overflow), '');
  await page.close();
});

test('two sheets, the older one closed first: the page waits until the last has closed, and is then let go', async () => {
  const page = await open();
  const was = await html(page);
  await show(page, 'f');
  await page.evaluate(() => { (window as never as Win).older = (window as never as Win).off; });
  await show(page, 'card');
  const waits = () => page.evaluate(() => [document.documentElement.style.overflow, document.querySelector<HTMLElement>('main')!.inert, document.getElementById('card')!.closest('[inert]') === null]);
  await page.evaluate(() => (window as never as Win).older());
  assert.deepEqual(await waits(), ['hidden', true, true]);
  await page.evaluate(() => (window as never as Win).off());
  assert.equal(await html(page), was);
  await page.close();
});

test('Escape in a modal dialog opened over it closes the dialog, not the sheet', async () => {
  const page = await open();
  await show(page, 'card');
  await page.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<dialog id="sure"><button>Sure</button></dialog>'); document.querySelector<HTMLDialogElement>('#sure')!.showModal(); });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector<HTMLDialogElement>('#sure')!.open);
  assert.deepEqual(await log(page), []);
  await page.keyboard.press('Escape');
  assert.deepEqual(await log(page), ['card escape']);
  await page.close();
});

test('after a tap beside it, only the click of that tap is dropped: not one made by code or by a key', async () => {
  const page = await open(true);
  await page.evaluate(() => { const w = window as never as Win; w.after = () => document.getElementById('behind')!.click(); });
  await show(page, 'card');
  await page.touchscreen.tap(20, 300);
  await page.focus('#behind');
  await page.keyboard.press('Enter');
  assert.deepEqual(await log(page), ['card outside', 'behind', 'behind']);
  await page.close();
});
