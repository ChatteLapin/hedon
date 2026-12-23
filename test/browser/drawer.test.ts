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

interface Win { off(): void; off2(): void; seen: Array<{ width: number; side: string; zIndex: number }>; attach(o?: object): () => void; original: string; ready?: boolean }
const BODY = `<style>body{margin:0;padding-right:10px} #d{z-index:7;background:#eee} </style><main>page</main><aside id="d">drawer</aside><aside id="e" style="z-index: 9;">other</aside>`;

async function open(options = '', before = ''): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1200, height: 600 } });
  page.setDefaultTimeout(5000);
  await page.route('http://parts.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (!path.endsWith('.js')) {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="en"><meta charset="utf-8"><body>${BODY}<script type="module">
        window.__name = (f) => f; // the test runner's compiler wraps named functions in it
        const $ = (s) => document.querySelector(s);
        ${before};
        import { attachDrawer, watchDrawers } from '/drawer.js';
        window.seen = []; window.original = document.body.getAttribute('style') + $('#d').outerHTML;
        window.stop = watchDrawers((s) => window.seen.push(s));
        window.attach = (o) => attachDrawer($('#d'), { resizeLabel: 'Width', ...o });
        window.second = () => attachDrawer($('#e'), { resizeLabel: 'Width', side: 'left', defaultWidth: 320, pushContent: true });
        window.off = window.attach({ ${options} });
        window.ready = true;
      </script></body></html>` });
    }
    return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: readFileSync(join(DIST, path), 'utf8') });
  });
  await page.goto('http://parts.test/');
  await page.waitForFunction(() => (window as never as Win).ready);
  return page;
}
const frames = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done)))));

const width = (page: Page) => page.evaluate(() => document.querySelector<HTMLElement>('#d')!.offsetWidth);
const vars = (page: Page) => page.evaluate(() => ['--hedon-drawer-width', '--hedon-drawer-z', '--hedon-dialog-shift'].map((n) => document.documentElement.style.getPropertyValue(n)));
const EDGE = '[role=separator]';
async function drag(page: Page, by: number): Promise<void> {
  const b = (await page.locator(EDGE).boundingBox())!;
  await page.mouse.move(b.x + 4, 300);
  await page.mouse.down();
  await page.mouse.move(b.x + 4 + by, 300, { steps: 3 });
  await page.mouse.up();
}

test('drag, limits, double click back to the default, and what it tells', async () => {
  const page = await open();
  assert.equal(await width(page), 400);
  assert.deepEqual(await vars(page), ['400px', '7', '-200px']);
  await drag(page, -100);
  assert.equal(await width(page), 500);
  assert.deepEqual(await page.evaluate(() => (window as never as Win).seen.at(-1)), { width: 500, side: 'right', zIndex: 7 });
  assert.equal(await page.getAttribute(EDGE, 'aria-valuenow'), '500');
  await drag(page, 900);
  assert.equal(await width(page), 300);
  await drag(page, -2000);
  assert.equal(await width(page), 1120);
  assert.equal((await vars(page))[2], '0px'); // too little room beside it for a dialog
  await page.dblclick(EDGE);
  assert.equal(await width(page), 400);
  await page.close();
});

test('the edge moves with the keyboard', async () => {
  const page = await open("side: 'left'");
  await page.focus(EDGE);
  await page.keyboard.press('ArrowRight');
  assert.equal(await width(page), 416);
  await page.keyboard.press('Shift+ArrowLeft');
  assert.equal(await width(page), 336);
  await page.keyboard.press('Home');
  assert.equal(await width(page), 300);
  await page.keyboard.press('End');
  assert.equal(await width(page), 1120);
  await page.close();
});

test('remembered as a share of the window; wide windows get a wider default; narrow ones keep some page', async () => {
  const page = await open("key: 'notes'");
  await drag(page, -200);
  await page.setViewportSize({ width: 1000, height: 600 });
  await frames(page);
  assert.equal(await width(page), 500);
  await page.reload();
  await page.waitForFunction(() => (window as never as Win).ready);
  assert.equal(await width(page), 500);
  await page.dblclick(EDGE);
  await page.setViewportSize({ width: 2160, height: 600 });
  await frames(page);
  assert.equal(await width(page), 600);
  await page.setViewportSize({ width: 360, height: 600 });
  await frames(page);
  assert.equal(await width(page), 280);
  await page.close();
});

test('blocked storage: resizing still works', async () => {
  const page = await open("key: 'notes'", "Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } })");
  await drag(page, -100);
  assert.equal(await width(page), 500);
  await page.close();
});

test('reports the measured width when CSS limits it, without the transform of an animation', async () => {
  const page = await open('', "$('#d').style.maxWidth = '350px'; $('#d').style.transform = 'scale(0.5)'");
  assert.equal((await vars(page))[0], '350px');
  await page.focus(EDGE);
  await page.keyboard.press('ArrowRight'); // narrower at once, not from the 400 it had asked for
  assert.equal(await width(page), 334);
  await page.close();
});

test('padding someone else sets meanwhile stays theirs; drawers on both sides leave some page', async () => {
  const page = await open('pushContent: true');
  const right = () => page.evaluate(() => document.body.style.paddingRight);
  await page.evaluate(() => { document.body.style.paddingRight = '425px'; });
  await drag(page, -50);
  assert.equal(await right(), '425px');
  await page.evaluate(() => { document.body.style.paddingRight = '410px'; }); // put back
  await drag(page, -50);
  assert.equal(await right(), '510px');
  await page.setViewportSize({ width: 800, height: 600 });
  await frames(page);
  await page.evaluate(() => { const w = window as never as Win & { second(): () => void }; w.off2 = w.second(); });
  await page.focus('[data-drawer-edge=right]');
  await page.keyboard.press('End');
  assert.equal(await width(page), 400); // 800 - 320 - 80
  await page.close();
});

test('two drawers, the page moving over, and everything given back', async () => {
  const page = await open('pushContent: true');
  const pad = () => page.evaluate(() => { const s = getComputedStyle(document.body); return [s.paddingLeft, s.paddingRight]; });
  assert.deepEqual(await pad(), ['0px', '410px']);
  await page.evaluate(() => { const w = window as never as Win & { second(): () => void }; w.off2 = w.second(); });
  assert.deepEqual(await pad(), ['320px', '410px']);
  assert.deepEqual(await vars(page), ['320px', '9', '160px']);
  await page.evaluate(() => (window as never as Win).off2());
  assert.deepEqual(await vars(page), ['400px', '7', '-200px']);
  await page.evaluate(() => { const w = window as never as Win; w.off(); w.off(); });
  assert.deepEqual([await vars(page), await pad()], [['', '', ''], ['0px', '10px']]);
  assert.equal(await page.evaluate(() => document.body.getAttribute('style') + document.querySelector('#d')!.outerHTML === (window as never as Win).original), true);
  assert.equal(await page.locator(EDGE).count(), 0);
  assert.equal((await page.evaluate(() => (window as never as Win).seen.at(-1)))!.width, 0);
  await page.close();
});

test('a transition on the page does not add up', async () => {
  const page = await open('pushContent: true', "document.body.style.transition = 'padding 0.2s'");
  await drag(page, -50);
  await page.keyboard.press('ArrowLeft');
  assert.deepEqual(await page.evaluate(() => [document.body.style.paddingRight, document.body.style.transition.startsWith('padding 0.2s')]), ['476px', true]);
  await page.close();
});
