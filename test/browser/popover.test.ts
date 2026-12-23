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

const BODY = `<style>body{margin:0;height:3000px;font:16px sans-serif} .a{position:absolute;width:80px;height:30px} .p{width:120px;height:100px;box-sizing:border-box;border:1px solid;padding:4px;overflow:auto}</style>
<button class="a" id="mid" style="left:100px;top:200px">M</button>
<button class="a" id="low" style="left:100px;top:560px">L</button>
<button class="a" id="edge" style="left:310px;top:200px">E</button>
<input class="a" id="field" style="left:100px;top:300px">
<div id="clip" style="position:absolute;left:0;top:400px;width:90px;height:60px;overflow:auto;transform:translateX(5px)"><button id="in" style="width:80px;height:30px">I</button><div style="height:300px"></div>
<div class="p" id="clipped" hidden>Clipped</div></div>
<div id="pane" style="position:absolute;left:250px;top:400px;width:90px;height:60px;overflow:auto"><div style="height:300px"></div></div>
<div class="p" id="p" style="margin-top: 3px;" hidden><button id="first">one</button><input id="typed" style="width:50px"><div style="height:200px"></div></div>
<div class="p" id="q" hidden>child</div>
<dialog id="dlg"><button id="din">D</button><div class="p" id="dp" hidden>In dialog</div></dialog>
<p id="plain" style="position:absolute;left:10px;top:20px;margin:0">text</p>`;

interface Win { off: () => void; outer: () => void; reasons: string[]; place(a: string, p: string, o?: object): void; pop(a: string, p: string, o?: object): void; ready?: boolean }

async function open(): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 400, height: 600 } });
  page.setDefaultTimeout(5000);
  await page.route('http://parts.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="en"><meta charset="utf-8"><body>${BODY}<script type="module">
        import { placeNear, attachPopover } from '/popover.js';
        const $ = (id) => document.getElementById(id);
        window.reasons = [];
        window.__name = (f) => f; // the test runner's compiler wraps named functions in it
        window.place = (a, p, o) => { window.off = placeNear($(a), $(p), o); };
        window.pop = (a, p, o) => { window.off = attachPopover($(a), $(p), { ...o, onClose: (r) => window.reasons.push(p + ' ' + r) }); };
        window.ready = true;
      </script></body></html>` });
    }
    return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: readFileSync(join(DIST, path), 'utf8') });
  });
  await page.goto('http://parts.test/');
  await page.waitForFunction(() => (window as never as Win).ready);
  return page;
}
const place = (page: Page, a: string, p: string, o: object = {}) => page.evaluate(([x, y, z]) => (window as never as Win).place(x as string, y as string, z as object), [a, p, o]);
const pop = (page: Page, a: string, p: string, o: object = {}) => page.evaluate(([x, y, z]) => (window as never as Win).pop(x as string, y as string, z as object), [a, p, o]);
const off = (page: Page) => page.evaluate(() => (window as never as Win).off());
const closed = (page: Page) => page.evaluate(() => (window as never as Win).reasons);
const focus = (page: Page) => page.evaluate(() => document.activeElement!.id);
const frames = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done)))));
const at = (page: Page, id: string) => page.evaluate((i) => {
  const el = document.getElementById(i)!;
  const r = el.getBoundingClientRect();
  return { side: el.dataset['side'], left: r.left, top: r.top, width: r.width, height: r.height };
}, id);
const P = { width: 120, height: 100 };

test('below, above where there is more room, and inside the window at the edge', async () => {
  const page = await open();
  await place(page, 'mid', 'p');
  assert.deepEqual(await at(page, 'p'), { side: 'below', left: 100, top: 234, ...P });
  await off(page);
  await place(page, 'low', 'p', { gap: 10 });
  assert.deepEqual(await at(page, 'p'), { side: 'above', left: 100, top: 450, ...P });
  await off(page);
  await place(page, 'edge', 'p');
  assert.deepEqual(await at(page, 'p'), { side: 'below', left: 272, top: 234, ...P });
  await page.close();
});

test('side: right, else left, else below', async () => {
  const page = await open();
  await place(page, 'mid', 'p', { placement: 'side' });
  assert.deepEqual(await at(page, 'p'), { side: 'right', left: 184, top: 200, ...P });
  await off(page);
  await place(page, 'edge', 'p', { placement: 'side' });
  assert.deepEqual(await at(page, 'p'), { side: 'left', left: 186, top: 200, ...P });
  await off(page);
  await page.evaluate(() => { document.getElementById('p')!.style.width = '300px'; });
  await place(page, 'edge', 'p', { placement: 'side' });
  assert.deepEqual(await at(page, 'p'), { side: 'below', left: 92, top: 234, width: 300, height: 100 });
  await page.close();
});

test('too tall or too wide: it shrinks to the room there is and does not cover the anchor', async () => {
  const page = await open();
  await page.evaluate(() => { const s = document.getElementById('p')!.style; s.height = '900px'; s.width = '900px'; });
  await place(page, 'mid', 'p');
  assert.deepEqual(await at(page, 'p'), { side: 'below', left: 8, top: 234, width: 384, height: 358 });
  await page.evaluate(() => { document.getElementById('p')!.style.boxSizing = 'content-box'; });
  await frames(page);
  assert.deepEqual(await at(page, 'p'), { side: 'below', left: 8, top: 234, width: 384, height: 358 });
  await page.close();
});

test('not clipped or moved by a parent with overflow and transform; follows the anchor when that scrolls', async () => {
  const page = await open();
  await place(page, 'in', 'clipped');
  const before = await at(page, 'clipped');
  assert.deepEqual([before.left, before.width, before.height], [8, 120, 100]);
  assert.equal(await page.evaluate(() => { const r = document.getElementById('clipped')!.getBoundingClientRect(); return document.elementFromPoint(r.right - 5, r.bottom - 5)!.id; }), 'clipped');
  await page.evaluate(() => { document.getElementById('clip')!.scrollTop = 20; });
  await frames(page);
  assert.equal((await at(page, 'clipped')).top, before.top - 20);
  await page.close();
});

test('placed again when the panel changes size, and its own scrolling is left alone', async () => {
  const page = await open();
  await place(page, 'low', 'p');
  await page.evaluate(() => { document.getElementById('p')!.style.height = '60px'; });
  await frames(page);
  const r = await at(page, 'p');
  assert.deepEqual([r.top, r.height], [496, 60]);
  await off(page);
  // limited by the room, so that measuring lets go of the limit for a moment
  await page.evaluate(() => { const s = document.getElementById('p')!; s.style.height = 'auto'; (s.lastElementChild as HTMLElement).style.height = '2000px'; });
  await place(page, 'mid', 'p');
  await page.evaluate(() => { document.getElementById('p')!.scrollTop = 50; window.scrollTo(0, 10); });
  await frames(page);
  assert.equal((await at(page, 'p')).top, 224);
  assert.equal(await page.evaluate(() => document.getElementById('p')!.scrollTop), 50);
  await page.close();
});

test('the panel is given back as it was', async () => {
  const page = await open();
  const html = () => page.evaluate(() => document.getElementById('p')!.outerHTML);
  const before = await html();
  await place(page, 'mid', 'p');
  await off(page);
  assert.equal(await html(), before);
  await pop(page, 'mid', 'p');
  await page.keyboard.press('Escape');
  assert.equal(await html(), before);
  await page.close();
});

test('Escape closes it and gives the focus back; composing text does not count', async () => {
  const page = await open();
  await pop(page, 'mid', 'p');
  await page.focus('#typed');
  await page.evaluate(() => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true })));
  assert.deepEqual(await closed(page), []);
  await page.keyboard.press('Escape');
  assert.deepEqual(await closed(page), ['p escape']);
  assert.equal(await focus(page), 'mid');
  await page.close();
});

test('a press outside closes it; one inside or on the anchor does not', async () => {
  const page = await open();
  await pop(page, 'mid', 'p');
  await page.click('#first');
  await page.click('#mid');
  assert.deepEqual(await closed(page), []);
  await page.focus('#first');
  await page.click('#plain');
  await frames(page);
  assert.deepEqual(await closed(page), ['p outside']);
  assert.equal(await focus(page), 'mid');
  await pop(page, 'mid', 'p');
  await page.focus('#first');
  await page.click('#field'); // the focus went there on purpose
  await frames(page);
  assert.equal(await focus(page), 'field');
  await page.close();
});

test('the press that opens it does not close it', async () => {
  const page = await open();
  await page.evaluate(() => {
    document.getElementById('plain')!.addEventListener('pointerdown', () => (window as never as Win).pop('mid', 'p'), { once: true });
  });
  await page.click('#plain');
  await frames(page);
  assert.deepEqual(await closed(page), []);
  await page.close();
});

test('scrolling: the page closes it, its own content and other panes do not', async () => {
  const page = await open();
  await pop(page, 'mid', 'p');
  // the anchor has moved in the meantime, but not by these
  await page.evaluate(() => { document.getElementById('mid')!.style.top = '210px'; document.getElementById('p')!.scrollTop = 30; document.getElementById('pane')!.scrollTop = 30; });
  await frames(page);
  assert.deepEqual(await closed(page), []);
  await page.evaluate(() => window.scrollTo(0, 40));
  await frames(page);
  assert.deepEqual(await closed(page), ['p scroll']);
  assert.equal(await page.evaluate(() => scrollY), 40);
  await page.close();
});

test('a window resize closes it, but not while someone types in it (the on-screen keyboard)', async () => {
  const page = await open();
  await pop(page, 'mid', 'p');
  await page.focus('#typed');
  await page.setViewportSize({ width: 400, height: 320 });
  await frames(page);
  await page.evaluate(() => window.scrollTo(0, 40));
  await frames(page);
  assert.deepEqual(await closed(page), []);
  assert.equal((await at(page, 'p')).top, 194);
  await page.focus('#first');
  await page.setViewportSize({ width: 400, height: 600 });
  await frames(page);
  assert.deepEqual(await closed(page), ['p resize']);
  await page.close();
});

test('one opened from inside another: Escape closes the newest, and the outer one takes the inner one along', async () => {
  const page = await open();
  await pop(page, 'mid', 'p');
  await page.evaluate(() => { const w = window as never as Win; w.outer = w.off; });
  await pop(page, 'first', 'q', { placement: 'side' });
  await page.click('#q');
  assert.deepEqual(await closed(page), []);
  await page.keyboard.press('Escape');
  assert.deepEqual(await closed(page), ['q escape']);
  await pop(page, 'first', 'q', { placement: 'side' });
  await page.evaluate(() => (window as never as Win).outer());
  assert.deepEqual(await closed(page), ['q escape', 'q parent']);
  await page.close();
});

test('closed by the app: no onClose, and a focus that moved on is left there', async () => {
  const page = await open();
  await pop(page, 'mid', 'p');
  await page.focus('#field');
  await off(page);
  await off(page);
  assert.equal(await focus(page), 'field');
  await page.keyboard.press('Escape');
  assert.deepEqual(await closed(page), []);
  await page.close();
});

test('in a modal dialog: over it, usable, and Escape closes only the panel', async () => {
  const page = await open();
  await page.evaluate(() => document.querySelector('dialog')!.showModal());
  await pop(page, 'din', 'dp');
  await page.click('#dp');
  await page.focus('#din');
  await page.keyboard.press('Escape');
  assert.deepEqual(await closed(page), ['dp escape']);
  assert.equal(await page.evaluate(() => document.querySelector('dialog')!.open), true);
  await page.close();
});

test('a panel that is a popover already is shown, and given back as one; its own limits hold', async () => {
  const page = await open();
  await page.evaluate(() => { const p = document.getElementById('p')!; p.hidden = false; p.setAttribute('popover', 'auto'); p.style.height = 'auto'; p.style.maxHeight = '70px'; });
  const before = await page.evaluate(() => document.getElementById('p')!.outerHTML);
  await place(page, 'mid', 'p');
  assert.deepEqual(await at(page, 'p'), { side: 'below', left: 100, top: 234, width: 120, height: 70 });
  await off(page);
  await page.evaluate(() => window.scrollTo(0, 10));
  await frames(page);
  assert.equal(await page.evaluate(() => document.getElementById('p')!.outerHTML), before); // and nothing places it any more
  await page.close();
});

test('right to left: it lines up with the right edge of the anchor', async () => {
  const page = await open();
  await page.evaluate(() => { document.getElementById('mid')!.style.direction = 'rtl'; });
  await place(page, 'mid', 'p');
  assert.equal((await at(page, 'p')).left, 60);
  await page.close();
});

const finger = (page: Page, types: string[], sel: string) => page.evaluate(([list, s]) => {
  for (const type of list as string[]) document.querySelector(s as string)!.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: 7, bubbles: true, composed: true }));
}, [types, sel]);

test('a finger: a tap outside closes it when it lifts, the start of a scroll does not', async () => {
  const page = await open();
  await pop(page, 'mid', 'p');
  await finger(page, ['pointerdown', 'pointercancel'], '#pane');
  await finger(page, ['pointerdown'], '#plain');
  assert.deepEqual(await closed(page), []);
  await page.focus('#first');
  await finger(page, ['pointerup'], '#plain');
  assert.deepEqual(await closed(page), ['p outside']);
  await frames(page);
  await page.evaluate(() => { (document.activeElement as HTMLElement).blur(); document.getElementById('plain')!.click(); }); // what the browser does next
  assert.equal(await focus(page), 'mid');
  await page.close();
});

test('closed by the app from a blur of the anchor: Tab still leaves', async () => {
  const page = await open();
  await page.focus('#field');
  await pop(page, 'field', 'p');
  await page.evaluate(() => document.getElementById('field')!.addEventListener('blur', () => (window as never as Win).off()));
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await frames(page);
  assert.equal(await focus(page), '');
  await page.close();
});

test('taken off the page: it closes, and does not eat the next Escape', async () => {
  const page = await open();
  await pop(page, 'mid', 'p');
  await page.evaluate(() => document.getElementById('p')!.remove());
  assert.deepEqual(await closed(page), ['p removed']);
  await pop(page, 'field', 'q');
  await page.evaluate(() => document.getElementById('field')!.remove());
  assert.deepEqual(await closed(page), ['p removed', 'q removed']);
  await page.close();
});

test('an Escape someone else has used is left alone; a checkbox is not typing', async () => {
  const page = await open();
  await pop(page, 'mid', 'p');
  await page.evaluate(() => {
    const box = document.getElementById('typed') as HTMLInputElement;
    box.addEventListener('keydown', (e) => e.preventDefault(), { once: true });
    box.type = 'checkbox';
  });
  await page.focus('#typed');
  await page.keyboard.press('Escape');
  assert.deepEqual(await closed(page), []);
  await page.evaluate(() => window.scrollTo(0, 40));
  await frames(page);
  assert.deepEqual(await closed(page), ['p scroll']);
  await page.close();
});

test('inside a shadow root: presses, focus and scrolling count the same', async () => {
  const page = await open();
  await page.evaluate(async () => {
    const host = document.createElement('div');
    host.id = 'host';
    host.style.cssText = 'position:absolute;left:0;top:100px';
    document.body.append(host);
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = '<div id="s" style="height:60px;overflow:auto"><button id="a">A</button><div style="height:300px"></div></div><div id="b" hidden><i-field></i-field></div>';
    const inner = root.querySelector('i-field')!.attachShadow({ mode: 'open' });
    inner.innerHTML = '<input id="deep">';
    const { attachPopover } = await import('/popover.js' as string) as { attachPopover(a: Element, p: Element, o: object): () => void };
    const w = window as never as Win;
    w.pop = () => { w.off = attachPopover(root.querySelector('#a')!, root.querySelector('#b')!, { onClose: (r: string) => w.reasons.push(r) }); };
    w.pop('', '');
  });
  // by position: Playwright's own check for what is on top does not see through two shadow roots in WebKit
  const spot = (await page.locator('#deep').boundingBox())!;
  await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height / 2);
  assert.equal(await page.evaluate(() => document.getElementById('host')!.shadowRoot!.querySelector('i-field')!.shadowRoot!.activeElement?.id), 'deep');
  await page.setViewportSize({ width: 400, height: 500 });
  await frames(page);
  assert.deepEqual(await closed(page), []); // pressed inside, and typing
  await page.keyboard.press('Escape');
  assert.deepEqual(await closed(page), ['escape']);
  assert.equal(await page.evaluate(() => document.getElementById('host')!.shadowRoot!.activeElement!.id), 'a');
  await page.evaluate(() => (window as never as Win).pop('', ''));
  await page.evaluate(() => { document.getElementById('host')!.shadowRoot!.getElementById('s')!.scrollTop = 15; });
  await frames(page);
  assert.deepEqual(await closed(page), ['escape', 'scroll']);
  await page.close();
});
