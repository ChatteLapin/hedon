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

const BODY = `<style>body{margin:0;font:16px sans-serif} button{position:absolute;width:80px;height:30px} [role=tooltip]{font:14px/20px sans-serif;padding:4px 8px;white-space:nowrap}</style>
<button id="a" data-tip="Save the draft" style="left:100px;top:200px">A</button>
<button id="b" data-tip="Send it" style="left:190px;top:200px" aria-describedby="help">B</button>
<button id="top" data-tip="Near the top" style="left:100px;top:0">T</button>
<button id="edge" data-tip="A rather long explanation near the edge" style="right:0;top:300px">E</button>
<button id="rich" data-tip="plain" style="left:100px;top:400px">R</button>
<button id="none" style="left:300px;top:400px">no tip</button>
<input id="field" data-tip="Type here" style="position:absolute;left:100px;top:500px">
<p id="help">help</p>
<button id="empty" data-tip="" style="left:300px;top:450px">empty</button>
<button id="far" data-tip="Far below" style="left:100px;top:1500px">F</button>
<dialog id="dlg"><button id="inner" data-tip="Inside the dialog" style="position:static">I</button></dialog>`;

async function open(): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 400, height: 600 } });
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('http://parts.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="en"><meta charset="utf-8"><body>${BODY}<script type="module">
        import { attachTooltips } from '/tooltips.js';
        window.built = 0; window.clicks = 0;
        document.addEventListener('click', () => { window.clicks++; });
        window.off = attachTooltips(document, { render: (el) => { if (el.id !== 'rich') return null; window.built++; const b = document.createElement('b'); b.textContent = 'Rich'; return b; } });
        window.ready = true;
      </script></body></html>` });
    }
    return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: readFileSync(join(DIST, path), 'utf8') });
  });
  await page.goto('http://parts.test/');
  await page.waitForFunction(() => (window as never as { ready?: boolean }).ready);
  return { page, errors };
}

const tip = (page: Page) => page.evaluate(() => {
  const t = document.querySelector('[role=tooltip]') as HTMLElement | null;
  if (!t || t.hidden) return null;
  const r = t.getBoundingClientRect();
  return { text: t.textContent, side: t.dataset['side'], left: r.left, right: r.right, top: r.top, bottom: r.bottom, id: t.id };
});
const box = (page: Page, sel: string) => page.evaluate((s) => document.querySelector(s)!.getBoundingClientRect().toJSON() as DOMRect, sel);
const touch = (page: Page, type: string, sel: string, dx = 0) => page.evaluate(([t, s, d]) => {
  const r = document.querySelector(s as string)!.getBoundingClientRect();
  document.querySelector(s as string)!.dispatchEvent(new PointerEvent(t as string, { pointerType: 'touch', bubbles: true, composed: true, clientX: r.left + 10 + (d as number), clientY: r.top + 10 }));
}, [type, sel, dx]);

test('mouse: shows after a moment, above the element, described by it; leaving hides it and restores', async () => {
  const { page, errors } = await open();
  await page.hover('#b');
  assert.equal(await tip(page), null);
  await page.waitForTimeout(200);
  const t = (await tip(page))!;
  assert.equal(t.text, 'Send it');
  assert.equal(t.side, 'top');
  assert.ok(t.bottom <= (await box(page, '#b')).top);
  assert.equal(await page.getAttribute('#b', 'aria-describedby'), `help ${t.id}`);
  await page.mouse.move(5, 590);
  assert.equal(await tip(page), null);
  assert.equal(await page.getAttribute('#b', 'aria-describedby'), 'help');
  assert.deepEqual(errors, []);
});

test('mouse: to a neighbour at once; rich content is built only when shown', async () => {
  const { page } = await open();
  await page.hover('#a');
  await page.waitForTimeout(200);
  await page.hover('#b');
  assert.equal((await tip(page))?.text, 'Send it');
  assert.equal(await page.evaluate(() => (window as never as { built: number }).built), 0);
  await page.mouse.move(5, 590);
  await page.waitForTimeout(400);
  await page.hover('#rich');
  await page.waitForTimeout(250);
  assert.equal((await tip(page))?.text, 'Rich');
  assert.equal(await page.evaluate(() => (window as never as { built: number }).built), 1);
});

test('flips when it does not fit, and stays inside the viewport', async () => {
  const { page } = await open();
  await page.hover('#top');
  await page.waitForTimeout(200);
  assert.equal((await tip(page))?.side, 'bottom');
  await page.hover('#edge');
  await page.waitForTimeout(200);
  const t = (await tip(page))!;
  assert.ok(t.right <= 400 && t.left >= 0, JSON.stringify(t));
});

test('keyboard: Tab shows it, Escape closes it; a click on it does not', async () => {
  const { page } = await open();
  await page.click('#a');
  await page.waitForTimeout(150);
  await page.mouse.move(5, 590);
  assert.equal(await tip(page), null);
  await page.keyboard.press('Tab');
  assert.equal((await tip(page))?.text, 'Send it');
  await page.keyboard.press('Escape');
  assert.equal(await tip(page), null);
});

test('touch: a long press shows it, swallows the one click after, and stays until the next touch', async () => {
  const { page } = await open();
  await touch(page, 'pointerdown', '#a');
  await page.waitForTimeout(550);
  assert.equal((await tip(page))?.text, 'Save the draft');
  assert.equal(await page.evaluate(() => (document.querySelector('#a') as HTMLElement).style.getPropertyValue('-webkit-user-select') || (document.querySelector('#a') as HTMLElement).style.getPropertyValue('user-select')), 'none');
  await touch(page, 'pointerup', '#a');
  assert.equal(await page.evaluate(() => (document.querySelector('#a') as HTMLElement).style.cssText), 'left: 100px; top: 200px;');
  await page.evaluate(() => (document.querySelector('#a') as HTMLElement).click());
  await page.evaluate(() => (document.querySelector('#a') as HTMLElement).click());
  assert.equal(await page.evaluate(() => (window as never as { clicks: number }).clicks), 1);
  assert.equal((await tip(page))?.text, 'Save the draft');
  await touch(page, 'pointerdown', '#none');
  assert.equal(await tip(page), null);
});

test('touch: moving cancels; a text field keeps its own long press', async () => {
  const { page } = await open();
  await touch(page, 'pointerdown', '#a');
  await touch(page, 'pointermove', '#a', 20);
  await page.waitForTimeout(550);
  assert.equal(await tip(page), null);
  await touch(page, 'pointerdown', '#field');
  await page.waitForTimeout(550);
  assert.equal(await tip(page), null);
});

test('dispose removes the layer and stops listening', async () => {
  const { page } = await open();
  await page.evaluate(() => (window as never as { off(): void }).off());
  await page.hover('#a');
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => document.querySelectorAll('[role=tooltip]').length), 0);
});

test('a click into a text field does not show it; Tab to a far element keeps it while the page scrolls', async () => {
  const { page } = await open();
  await page.click('#field');
  await page.waitForTimeout(200);
  await page.mouse.move(5, 590);
  assert.equal(await tip(page), null);
  await page.focus('#none');
  await page.keyboard.press('Tab'); // #field
  await page.keyboard.press('Tab'); // #empty: nothing to show
  await page.keyboard.press('Tab'); // #far, scrolled into view
  await page.waitForTimeout(200);
  const t = (await tip(page))!;
  assert.equal(t.text, 'Far below');
  const far = await box(page, '#far');
  assert.ok(t.bottom <= far.top + 1 && t.top >= 0, JSON.stringify({ t, far }));
});

test('in a modal dialog the tip is above it; a removed element takes its tip away', async () => {
  const { page } = await open();
  await page.evaluate(() => (document.querySelector('#dlg') as HTMLDialogElement).showModal());
  await page.hover('#inner');
  await page.waitForTimeout(200);
  assert.equal((await tip(page))?.text, 'Inside the dialog');
  assert.equal(await page.evaluate(() => {
    const t = document.querySelector('[role=tooltip]')!;
    return !t.hasAttribute('popover') || t.matches(':popover-open');
  }), true);
  await page.evaluate(() => document.querySelector('#inner')!.remove());
  await page.waitForTimeout(50);
  assert.equal(await tip(page), null);
});

test('an empty tip swallows no click; the aria-describedby of the app is kept', async () => {
  const { page } = await open();
  await touch(page, 'pointerdown', '#empty');
  await page.waitForTimeout(550);
  await touch(page, 'pointerup', '#empty');
  await page.evaluate(() => (document.querySelector('#empty') as HTMLElement).click());
  assert.equal(await page.evaluate(() => (window as never as { clicks: number }).clicks), 1);
  await page.hover('#b');
  await page.waitForTimeout(200);
  await page.evaluate(() => { const b = document.querySelector('#b')!; b.setAttribute('aria-describedby', `${b.getAttribute('aria-describedby')} extra`); });
  await page.mouse.move(5, 590);
  assert.equal(await page.getAttribute('#b', 'aria-describedby'), 'help extra');
});
