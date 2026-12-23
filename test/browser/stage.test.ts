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

const SVG = (w: number, h: number) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%"/></svg>`)}`;
interface Win { s: { fit(): void; actualSize(): void; zoomBy(n: number): void; dispose(): void }; told: Array<{ scale: number; fitted: boolean }>; original: string; ready?: boolean }
const BODY = `<style>body{margin:0;height:3000px} #host{width:400px;height:300px} img{max-width:100%}</style><div id="host"><img alt="A plan" src="${SVG(1600, 600)}"><button id="b" style="position:absolute;right:0;top:0">+</button></div>`;

async function open(options = '', before = ''): Promise<Page> {
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 600, height: 500 } });
  page.setDefaultTimeout(5000);
  await page.route('http://parts.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (!path.endsWith('.js')) {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="en"><meta charset="utf-8"><body>${BODY}<script type="module">
        window.__name = (f) => f; // the test runner's compiler wraps named functions in it
        const $ = (s) => document.querySelector(s);
        ${before};
        import { attachImageStage } from '/stage.js';
        await $('img').decode();
        window.told = []; window.original = $('#host').outerHTML;
        window.s = attachImageStage($('#host'), { onChange: (s) => window.told.push(s), ${options} });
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

const at = (page: Page) => page.evaluate(() => { const r = document.querySelector('img')!.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((n) => Math.round(n * 10) / 10); });
const last = (page: Page) => page.evaluate(() => (window as never as Win).told.at(-1));
const call = (page: Page, name: 'fit' | 'actualSize' | 'zoomBy' | 'dispose', n = 0): Promise<void> => page.evaluate(([k, v]: [string, number]) => { (window as never as Win).s[k as 'zoomBy'](v); }, [name, n] as [string, number]);
const finger = (page: Page, type: string, id: number, x: number, y: number) => page.evaluate(([t, i, a, b]) => {
  document.querySelector('#host')!.dispatchEvent(new PointerEvent(t as string, { pointerType: 'touch', pointerId: i as number, clientX: a as number, clientY: b as number, bubbles: true, cancelable: true }));
}, [type, id, x, y]);
const FIT = [0, 75, 400, 150];

test('fitted at first and centred, never larger than actual size', async () => {
  const page = await open();
  assert.deepEqual(await at(page), FIT);
  assert.deepEqual(await last(page), { scale: 0.25, fitted: true });
  await page.evaluate((src) => { document.querySelector('img')!.src = src; }, SVG(100, 50));
  await page.waitForFunction(() => (window as never as Win).told.at(-1)!.scale === 1);
  assert.deepEqual(await at(page), [150, 125, 100, 50]);
  await page.close();
});

test('the wheel zooms around the pointer, up to 8 times, and does not scroll the page', async () => {
  const page = await open();
  await page.mouse.move(100, 150);
  const spot = async () => { const [x, , w] = await at(page); return (100 - x!) / w!; };
  const was = await spot();
  await page.mouse.wheel(0, -100);
  await page.waitForFunction(() => !(window as never as Win).told.at(-1)!.fitted);
  assert.ok(Math.abs((await spot()) - was) < 0.002);
  await call(page, 'zoomBy', 1000);
  assert.equal((await last(page))!.scale, 2);
  assert.equal(await page.evaluate(() => scrollY), 0);
  await call(page, 'zoomBy', 0.0001);
  assert.deepEqual(await at(page), FIT);
  assert.equal((await last(page))!.fitted, true);
  await page.close();
});

test('embedded: the plain wheel is the page\'s, Ctrl zooms', async () => {
  const page = await open('embedded: true');
  const wheel = (init: { ctrlKey?: boolean }): Promise<boolean> => page.evaluate((i: { ctrlKey?: boolean }) => !document.querySelector('#host')!.dispatchEvent(new WheelEvent('wheel', { deltaY: -20, clientX: 9, clientY: 9, cancelable: true, ...i })), init);
  assert.equal(await wheel({}), false);
  assert.equal((await last(page))!.fitted, true);
  assert.equal(await wheel({ ctrlKey: true }), true);
  assert.equal((await last(page))!.fitted, false);
  await page.close();
});

test('dragging moves it, up to the edges', async () => {
  const page = await open();
  await call(page, 'actualSize');
  assert.deepEqual(await at(page), [-600, -150, 1600, 600]);
  await page.mouse.move(200, 150);
  await page.mouse.down();
  await page.mouse.move(250, 170);
  assert.deepEqual((await at(page)).slice(0, 2), [-550, -130]);
  await page.mouse.move(2000, 2000);
  await page.mouse.up();
  assert.deepEqual((await at(page)).slice(0, 2), [0, 0]);
  await page.mouse.move(100, 100); // let go: nothing moves any more
  assert.deepEqual((await at(page)).slice(0, 2), [0, 0]);
  await page.close();
});

test('double click: in, and back to fitted; not on a button in the frame', async () => {
  const page = await open();
  await page.mouse.dblclick(100, 150);
  assert.deepEqual(await last(page), { scale: 1, fitted: false });
  await page.mouse.dblclick(100, 150);
  assert.deepEqual(await at(page), FIT);
  await page.dblclick('#b');
  assert.equal((await last(page))!.fitted, true);
  await page.close();
});

test('fingers: a pinch zooms between them, a double tap goes in', async () => {
  const page = await open();
  await finger(page, 'pointerdown', 1, 150, 150);
  await finger(page, 'pointerdown', 2, 250, 150);
  await finger(page, 'pointermove', 1, 100, 150);
  await finger(page, 'pointermove', 2, 300, 150);
  assert.deepEqual(await at(page), [-200, 0, 800, 300]);
  await finger(page, 'pointerup', 1, 100, 150);
  await finger(page, 'pointerup', 2, 300, 150);
  await call(page, 'fit');
  for (let i = 0; i < 2; i++) { await finger(page, 'pointerdown', 3, 200, 150); await finger(page, 'pointerup', 3, 200, 150); }
  assert.deepEqual(await last(page), { scale: 1, fitted: false });
  await page.close();
});

test('keys: plus, minus, 0 and arrows; while it fits, the arrows are the page\'s', async () => {
  const page = await open();
  await page.focus('#host');
  const press = (key: string): Promise<boolean> => page.evaluate((k: string) => !document.querySelector('#host')!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })), key);
  assert.equal(await press('ArrowDown'), false);
  assert.equal(await press('+'), true);
  assert.equal((await last(page))!.scale, 0.3125);
  await call(page, 'actualSize');
  assert.equal(await press('ArrowRight'), true);
  assert.equal((await at(page))[0], -650);
  await press('0');
  assert.deepEqual(await at(page), FIT);
  await page.close();
});

test('the frame changes size: fitted stays fitted, zoomed keeps its scale and leaves no gap', async () => {
  const page = await open();
  const size = async (w: number, h: number) => { await page.evaluate(([a, b]) => { const s = document.querySelector<HTMLElement>('#host')!.style; s.width = `${a}px`; s.height = `${b}px`; }, [w, h]); await frames(page); };
  await size(200, 300);
  assert.deepEqual(await at(page), [0, 112.5, 200, 75]);
  await call(page, 'actualSize');
  await page.focus('#host');
  for (let i = 0; i < 60; i++) await page.keyboard.press('ArrowRight');
  assert.equal((await at(page))[0], -1400);
  await size(400, 300);
  assert.deepEqual([(await at(page))[0], (await last(page))!.scale], [-1200, 1]);
  await page.close();
});

test('dispose gives the markup back', async () => {
  const page = await open();
  await call(page, 'actualSize');
  await call(page, 'dispose');
  assert.equal(...(await page.evaluate(() => [document.querySelector('#host')!.outerHTML, (window as never as Win).original] as [string, string])));
  await page.close();
});

test('a pin on the image gets its click; let go in a context menu ends the drag', async () => {
  const page = await open('', "$('#host').insertAdjacentHTML('beforeend', '<div id=\"pin\" style=\"position:absolute;left:50px;top:50px;width:20px;height:20px\"></div>'); $('#pin').onclick = () => { window.pinned = true; }");
  await call(page, 'actualSize');
  await page.click('#pin');
  assert.equal(await page.evaluate(() => (window as never as { pinned?: boolean }).pinned), true);
  const was = await at(page);
  await page.evaluate(() => {
    const send = (type: string, x: number, buttons: number) => document.querySelector('#host')!.dispatchEvent(new PointerEvent(type, { pointerType: 'mouse', pointerId: 1, buttons, clientX: x, clientY: 99, bubbles: true }));
    send('pointerdown', 100, 1);
    send('pointermove', 105, 0);
    send('pointermove', 108, 1);
  });
  assert.deepEqual(await at(page), was);
  await page.close();
});

test('changed to an image that cannot be shown: nothing stays behind', async () => {
  const page = await open();
  await call(page, 'actualSize');
  await page.evaluate(() => new Promise((done) => { const i = document.querySelector('img')!; i.addEventListener('error', () => setTimeout(done), { once: true }); i.src = 'data:image/png,no'; }));
  assert.deepEqual(await page.evaluate(() => { const h = document.querySelector('#host')!; return [h.getAttribute('style'), h.hasAttribute('data-zoomed')]; }), [null, false]);
  await page.close();
});

test('embedded, a real finger: it scrolls the page while the image fits, and moves the image once zoomed', { skip: process.env['BROWSER'] === 'webkit' && 'needs Chromium' }, async () => {
  const page = await open('embedded: true');
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: string, y?: number) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: y === undefined ? [] : [{ x: 100, y }] });
  const swipe = async () => {
    await touch('touchStart', 250);
    for (let y = 230; y >= 110; y -= 20) {
      await touch('touchMove', y);
      await frames(page);
    }
    await touch('touchEnd');
  };
  await call(page, 'actualSize');
  await swipe();
  assert.equal(await page.evaluate(() => scrollY), 0);
  assert.ok((await at(page))[1]! < -200);
  await call(page, 'fit');
  await swipe();
  await page.waitForFunction(() => scrollY > 50);
  await page.close();
});
