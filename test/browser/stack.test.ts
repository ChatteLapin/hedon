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

interface Win { s: { setDepth(n: number): void; setStacked(b: boolean): void; dispose(): void }; backs: number[]; refuse: boolean; original: string; ready?: boolean }
const BODY = `<style>body{margin:0} #host{width:300px;height:200px} #host>section{background:#fff}</style><div id="host"><section id="p0"><button id="open">open</button><div style="height:900px"></div></section><section id="p1"><button id="more">more</button></section><section id="p2">third</section></div>`;

async function open(options = '', before = ''): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 400, height: 500 } });
  page.setDefaultTimeout(5000);
  await page.route('http://parts.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (!path.endsWith('.js')) {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="en"><meta charset="utf-8"><body>${BODY}<script type="module">
        window.__name = (f) => f; // the test runner's compiler wraps named functions in it
        const $ = (s) => document.querySelector(s);
        ${before};
        import { attachStack } from '/stack.js';
        window.attachStack = attachStack; window.backs = []; window.refuse = false; window.original = $('#host').outerHTML;
        window.s = attachStack($('#host'), { depth: 0, stacked: true, onBack: (d) => { window.backs.push(d); return !window.refuse; }, ${options} });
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

const shown = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#host > section')].filter((p) => !p.inert && getComputedStyle(p).visibility === 'visible').map((p) => p.id).join());
const depth = (page: Page) => page.evaluate(() => (history.state as Record<string, number> | null)?.['hedon:stack']);
const set = (page: Page, n: number) => page.evaluate((d) => (window as never as Win).s.setDepth(d), n);
const backs = (page: Page) => page.evaluate(() => (window as never as Win).backs);
const moving = (page: Page) => page.evaluate(() => document.getAnimations().length);
const back = async (page: Page, to: number) => { await page.evaluate(() => history.back()); await page.waitForFunction((d) => (history.state as Record<string, number>)['hedon:stack'] === d, to); await frames(page); };

test('deeper adds an entry and slides; the browser\'s back returns without sliding', async () => {
  const page = await open();
  const n = await page.evaluate(() => history.length);
  await set(page, 1);
  assert.equal(await moving(page), 2);
  assert.deepEqual([await shown(page), await depth(page), await page.evaluate(() => history.length)], ['p1', 1, n + 1]);
  await page.waitForFunction(() => !document.getAnimations().length);
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#p0')!).visibility), 'hidden');
  await back(page, 0);
  assert.deepEqual([await shown(page), await backs(page), await moving(page)], ['p0', [0], 0]);
  await page.close();
});

test('the app goes back: the history follows, without onBack', async () => {
  const page = await open();
  await set(page, 1);
  await set(page, 2);
  await set(page, 0);
  await page.waitForFunction(() => (history.state as Record<string, number>)['hedon:stack'] === 0);
  assert.deepEqual([await shown(page), await backs(page)], ['p0', []]);
  await set(page, 1); // and quickly there and back
  await set(page, 0);
  await set(page, 2);
  await page.waitForFunction(() => (history.state as Record<string, number>)['hedon:stack'] === 2);
  await frames(page);
  assert.deepEqual([await shown(page), await backs(page)], ['p2', []]);
  await back(page, 1);
  assert.equal(await shown(page), 'p1');
  await page.close();
});

test('opened on a deep pane: back leads to the ones before it, also after a reload', async () => {
  const page = await open('depth: 2');
  assert.deepEqual([await shown(page), await depth(page)], ['p2', 2]);
  const n = await page.evaluate(() => history.length);
  await page.reload();
  await page.waitForFunction(() => (window as never as Win).ready);
  assert.equal(await page.evaluate(() => history.length), n);
  await back(page, 1);
  await back(page, 0);
  assert.deepEqual([await shown(page), await backs(page)], ['p0', [1, 0]]);
  await page.close();
});

test('refused: the pane and its entry come back, and the next back asks again', async () => {
  const page = await open('depth: 1');
  await page.evaluate(() => { (window as never as Win).refuse = true; });
  for (const asked of [1, 2]) {
    await page.evaluate(() => history.back());
    await page.waitForFunction((k) => (window as never as Win).backs.length === k, asked);
    assert.deepEqual([await shown(page), await depth(page)], ['p1', 1]);
  }
  await page.close();
});

test('forward to a pane the app has closed is undone', async () => {
  const page = await open('depth: 1');
  await back(page, 0);
  await page.evaluate(() => new Promise((done) => { addEventListener('popstate', () => setTimeout(done, 50), { once: true }); history.forward(); }));
  await page.waitForFunction(() => (history.state as Record<string, number>)['hedon:stack'] === 0);
  assert.deepEqual([await shown(page), await depth(page), await backs(page)], ['p0', 0, [0]]);
  await page.close();
});
const wait = (page: Page, ms: number) => page.evaluate((t) => new Promise<void>((done) => setTimeout(done, t)), ms);

test('what a router keeps in history.state stays', async () => {
  const page = await open('depth: 1', "history.replaceState({ route: 'x' }, '')");
  assert.deepEqual(await page.evaluate(() => history.state), { route: 'x', 'hedon:stack': 1, 'hedon:by': ['hedon:stack', 1] });
  await page.close();
});

test('popstate never comes: after a second the app\'s state counts', async () => {
  const page = await open('depth: 1', "history.go = () => {}");
  await set(page, 0);
  assert.equal(await depth(page), 1);
  await wait(page, 1100);
  assert.equal(await depth(page), 0);
  await back(page, 0);
  assert.deepEqual(await backs(page), []);
  await page.close();
});

test('the focus goes along, and comes back to where it was; panes keep their scroll position', async () => {
  const page = await open();
  await page.focus('#open');
  await frames(page); // WebKit scrolls to what got the focus a little later, and would undo the next line
  await page.evaluate(() => { document.querySelector('#p0')!.scrollTop = 70; });
  await set(page, 1);
  assert.equal(await page.evaluate(() => document.activeElement!.id), 'p1');
  await back(page, 0);
  assert.equal(await page.evaluate(() => document.activeElement!.id), 'open');
  assert.equal(await page.evaluate(() => document.querySelector('#p0')!.scrollTop), 70);
  await page.close();
});

test('side by side: nothing is hidden, set or added; stacking later adds the entries', async () => {
  const page = await open('depth: 1, stacked: false');
  assert.equal(...(await page.evaluate(() => [document.querySelector('#host')!.outerHTML, (window as never as Win).original] as [string, string])));
  assert.equal(await depth(page), undefined);
  await page.evaluate(() => (window as never as Win).s.setStacked(true));
  assert.deepEqual([await shown(page), await depth(page), await moving(page)], ['p1', 1, 0]);
  await page.evaluate(() => (window as never as Win).s.setStacked(false));
  assert.equal(...(await page.evaluate(() => [document.querySelector('#host')!.outerHTML, (window as never as Win).original] as [string, string])));
  await page.close();
});

test('less motion asked for: no slide; a pane added later is hidden until its turn', async () => {
  const page = await open();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await set(page, 1);
  assert.equal(await moving(page), 0);
  await page.evaluate(() => document.querySelector('#host')!.insertAdjacentHTML('beforeend', '<section id="p3">late</section>'));
  await frames(page);
  assert.equal(await shown(page), 'p1');
  await page.evaluate(() => (window as never as Win).s.dispose());
  assert.equal(await shown(page), 'p0,p1,p2,p3');
  await page.close();
});

test('two stacks: one going back does not close the other', async () => {
  const page = await open();
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<div id="other"><section>a</section><section>b</section></div>');
    const w = window as never as Win & { attachStack(h: Element, o: object): Win['s']; t: Win['s'] };
    w.t = w.attachStack(document.querySelector('#other')!, { name: 'other', depth: 0, stacked: true, onBack: (d: number) => { w.backs.push(10 + d); } });
    w.s.setDepth(1);
    w.t.setDepth(1);
    w.s.setDepth(0);
  });
  await page.waitForFunction(() => { const s = history.state as Record<string, number>; return s['hedon:stack'] === 0 && s['hedon:other'] === 1; });
  await frames(page);
  assert.deepEqual([await shown(page), await backs(page)], ['p0', []]);
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => (window as never as Win).backs.length);
  assert.deepEqual(await backs(page), [10]);
  await page.close();
});

test('two stacks: the one below closes first, and the history comes to rest', async () => {
  const page = await open();
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<div id="other"><section>a</section><section>b</section></div>');
    const w = window as never as Win & { attachStack(h: Element, o: object): Win['s']; pops: number };
    w.pops = 0;
    addEventListener('popstate', () => { w.pops++; });
    const other = w.attachStack(document.querySelector('#other')!, { name: 'other', depth: 0, stacked: true, onBack: (d: number) => { w.backs.push(10 + d); } });
    other.setDepth(1);
    w.s.setDepth(1);
    other.setDepth(0);
  });
  await wait(page, 200);
  assert.equal(await page.evaluate(() => (window as never as { pops: number }).pops), 0);
  await page.evaluate(() => history.back());
  await wait(page, 200);
  assert.deepEqual([await shown(page), await backs(page), await depth(page), await page.evaluate(() => (history.state as Record<string, number>)['hedon:other'])], ['p0', [0], 0, 0]);
  await page.close();
});

test('switched or made anew while a step back is on its way: one step, not two', async () => {
  const page = await open('depth: 2');
  await page.evaluate(() => {
    const w = window as never as Win & { attachStack(h: Element, o: object): Win['s'] };
    w.s.setDepth(1);
    w.s.setStacked(false);
    w.s.setStacked(true);
    w.s.dispose();
    w.s = w.attachStack(document.querySelector('#host')!, { depth: 1, stacked: true, onBack: (d: number) => { w.backs.push(d); } });
  });
  await wait(page, 300);
  assert.deepEqual([await shown(page), await depth(page), await backs(page)], ['p1', 1, []]);
  await back(page, 0);
  assert.deepEqual(await backs(page), [0]);
  await page.close();
});

test('styles the app has set meanwhile stay, and its own overflow comes back', async () => {
  const page = await open('', "$('#p0').style.overflowY = 'scroll'");
  const styles = await page.evaluate(() => {
    const host = document.querySelector<HTMLElement>('#host')!;
    host.style.height = '123px';
    (window as never as Win).s.dispose();
    return [host.getAttribute('style'), document.querySelector('#p0')!.getAttribute('style')];
  });
  assert.deepEqual(styles, ['height: 123px;', 'overflow-y: scroll;']);
  await page.close();
});
