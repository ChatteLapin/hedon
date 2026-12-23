// Real browser. Parts used together, or attached twice, and what a full review found. BROWSER=webkit runs the same tests on Safari's engine.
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

/** Runs `script` as a module in a page with `body`, then `use`. An error on the page fails the test. */
async function withPage(body: string, script: string, use: (page: Page) => Promise<void>, html = '<html lang="en">'): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('http://parts.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html>${html}<meta charset="utf-8"><body>${body}<script type="module">window.__name = (f) => f; const $ = (id) => document.getElementById(id); ${script}; window.ready = true;</script></body></html>` });
    return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: readFileSync(join(DIST, path), 'utf8') });
  });
  await page.goto('http://parts.test/');
  await page.waitForFunction('window.ready');
  await use(page);
  assert.deepEqual(errors, []);
  await page.close();
}
const frames = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

test('stack: what reorder puts beside a list that is a pane does not count as a pane', async () => {
  await withPage('<div id="host" style="height:300px"><ul id="list"><li data-item="a">A</li></ul><div id="detail">Detail</div></div>', `
    import { attachStack } from '/stack.js'; import { attachReorder } from '/reorder.js';
    attachReorder($('list'), { onMove() {}, labels: {} });
    window.stack = attachStack($('host'), { depth: 0, stacked: true, onBack() {} });
    window.stack.setDepth(1)`, async (page) => {
    await page.waitForFunction(() => getComputedStyle(document.getElementById('list')!).visibility === 'hidden');
    assert.ok(await page.locator('#detail').isVisible());
    assert.equal(await page.evaluate(() => document.getElementById('detail')!.inert), false);
  });
});

test('reorder: detaching one of two leaves the other working; dragging keeps the choice of radio buttons', async () => {
  await withPage('<ul id="list" style="margin:0;padding:0;width:200px"><li data-item="a" style="height:40px">A <input type="radio" name="r" checked></li><li data-item="b" style="height:40px">B <input type="radio" name="r"></li></ul>', `
    import { attachReorder } from '/reorder.js';
    window.moves = [];
    const off = attachReorder($('list'), { onMove() {}, labels: {} });
    attachReorder($('list'), { onMove: (m) => { window.moves.push(m); }, labels: {} });
    off(); off();`, async (page) => {
    await page.mouse.move(100, 20);
    await page.mouse.down();
    await page.mouse.move(100, 50, { steps: 4 });
    await page.mouse.move(100, 75, { steps: 4 });
    await frames(page);
    assert.equal(await page.locator('[data-ghost]').count(), 1);
    await page.mouse.up();
    assert.equal(await page.evaluate(() => (window as never as { moves: unknown[] }).moves.length), 1);
    assert.equal(await page.locator('[data-item=a] input').isChecked(), true);
  });
});

test('tooltips: inside a modal dialog the tip is not inert, and Escape closes only the tip', async () => {
  await withPage('<dialog id="d"><button>first</button><button id="b" data-tip="Saves it">Save</button></dialog>', `
    import { attachTooltips } from '/tooltips.js';
    attachTooltips(); $('d').showModal(); $('d').querySelector('button').focus()`, async (page) => {
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => document.querySelector('[role=tooltip]:not([hidden])'));
    assert.equal(await page.evaluate(() => document.querySelector('[role=tooltip]')!.closest('dialog')?.id), 'd');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('[role=tooltip][hidden]'));
    assert.equal(await page.evaluate(() => (document.getElementById('d') as HTMLDialogElement).open), true);
    assert.equal(await page.evaluate(() => document.querySelector('[role=tooltip]')!.parentElement === document.body), true);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !(document.getElementById('d') as HTMLDialogElement).open);
  });
});

test('textarea: refits when shown again at the same width; a held-down key submits once', async () => {
  await withPage('<div id="box"><textarea id="t" style="width:200px"></textarea></div>', `
    import { attachTextarea } from '/textarea.js';
    window.sent = 0;
    window.t = attachTextarea($('t'), { onSubmit: () => { window.sent++; } })`, async (page) => {
    const height = () => page.evaluate(() => document.getElementById('t')!.getBoundingClientRect().height);
    const low = await height();
    await page.locator('#t').fill('a\n'.repeat(10));
    await page.waitForFunction((h) => document.getElementById('t')!.getBoundingClientRect().height > h + 20, low);
    await page.evaluate(() => { document.getElementById('box')!.style.display = 'none'; });
    await frames(page);
    await page.evaluate(() => {
      (document.getElementById('t') as HTMLTextAreaElement).value = '';
      (window as never as { t: { refresh(): void } }).t.refresh();
      document.getElementById('box')!.style.display = '';
    });
    await page.waitForFunction((h) => document.getElementById('t')!.getBoundingClientRect().height === h, low);
    await page.evaluate(() => {
      for (const repeat of [false, true, true]) document.getElementById('t')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, repeat, bubbles: true, cancelable: true }));
    });
    assert.equal(await page.evaluate('window.sent'), 1);
  });
});

test('files: a paste does not go to a zone that is inert, hidden or behind a modal dialog', async () => {
  await withPage('<div id="around"><div id="zone">drop here</div></div><dialog id="d"><button id="in">in</button><div id="zone2">or here</div></dialog>', `
    import { attachFiles } from '/files.js';
    window.got = [];
    for (const id of ['zone', 'zone2']) attachFiles($(id), { paste: true, onFiles: () => window.got.push(id) });
    window.paste = (el) => {
      window.got = [];
      const data = new DataTransfer(); data.items.add(new File(['x'], 'a.png', { type: 'image/png' }));
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      return window.got;
    }`, async (page) => {
    const paste = (id: string) => page.evaluate((i) => (window as never as { paste(el: Element): string[] }).paste(i ? document.getElementById(i)! : document.body), id);
    assert.deepEqual(await paste(''), ['zone']);
    await page.evaluate(() => { document.getElementById('around')!.inert = true; });
    assert.deepEqual(await paste(''), []);
    await page.evaluate(() => { document.getElementById('around')!.inert = false; document.getElementById('around')!.style.visibility = 'hidden'; });
    assert.deepEqual(await paste(''), []);
    await page.evaluate(() => { document.getElementById('around')!.style.visibility = ''; (document.getElementById('d') as HTMLDialogElement).showModal(); });
    assert.deepEqual(await paste('in'), ['zone2']);
    assert.deepEqual(await paste(''), ['zone2']);
  });
});

test('popover: closes when what is around it is put away, or when it is moved; not when only the anchor hides', async () => {
  await withPage('<div id="pane"><button id="a">A</button><div id="p" hidden>panel</div></div><dialog id="d"><button id="da">D</button><div id="dp" hidden><input></div></dialog><div id="else"></div>', `
    import { attachPopover } from '/popover.js';
    window.reasons = [];
    window.pop = (a, p) => { attachPopover($(a), $(p), { onClose: (r) => window.reasons.push(r) }); }`, async (page) => {
    const pop = (a: string, p: string) => page.evaluate(([x, y]) => (window as never as { pop(a: string, p: string): void }).pop(x!, y!), [a, p]);
    const reasons = () => page.evaluate(() => { const w = window as never as { reasons: string[] }; const r = w.reasons; w.reasons = []; return r; });
    await pop('a', 'p');
    await page.evaluate(() => { document.getElementById('a')!.style.visibility = 'hidden'; });
    await frames(page);
    assert.deepEqual(await reasons(), []);
    await page.evaluate(() => { document.getElementById('pane')!.inert = true; });
    await frames(page);
    assert.deepEqual(await reasons(), ['removed']);
    await page.evaluate(() => { document.getElementById('pane')!.inert = false; document.getElementById('a')!.style.visibility = ''; });
    await pop('a', 'p');
    await page.evaluate(() => document.getElementById('else')!.append(document.getElementById('p')!));
    await frames(page);
    assert.deepEqual(await reasons(), ['removed']);
    await page.evaluate(() => (document.getElementById('d') as HTMLDialogElement).showModal());
    await pop('da', 'dp');
    await page.evaluate(() => (document.getElementById('d') as HTMLDialogElement).close());
    await frames(page);
    assert.deepEqual(await reasons(), ['removed']);
  });
});

test('drawer: closed while the padding is held by someone else, its room goes when they give it back', async () => {
  await withPage('<aside id="panel">notes</aside>', `
    import { attachDrawer } from '/drawer.js';
    window.off = attachDrawer($('panel'), { resizeLabel: 'Width', pushContent: true })`, async (page) => {
    const pad = () => page.evaluate(() => document.body.style.paddingRight);
    const was = await pad();
    assert.equal(was, '400px');
    await page.evaluate(() => { document.body.style.paddingRight = '415px'; (window as never as { off(): void }).off(); });
    await frames(page);
    assert.equal(await pad(), '415px');
    await page.evaluate((p) => { document.body.style.paddingRight = p; }, was);
    await page.waitForFunction(() => document.body.style.paddingRight === '');
  });
});

test('stage: the wheel scrolls the page while there is no image', async () => {
  await withPage('<div id="host" style="width:200px;height:200px"><img alt=""></div>', `
    import { attachImageStage } from '/stage.js';
    attachImageStage($('host'))`, async (page) => {
    const stopped = await page.evaluate(() => {
      const e = new WheelEvent('wheel', { deltaY: 50, bubbles: true, cancelable: true });
      document.getElementById('host')!.dispatchEvent(e);
      return e.defaultPrevented;
    });
    assert.equal(stopped, false);
  });
});

test('action: in a shadow root the focus goes back to the button after a cancel', async () => {
  await withPage('<div id="outer"></div>', `
    import { createAction, attachAction } from '/action.js';
    const root = $('outer').attachShadow({ mode: 'open' }); const host = document.createElement('div'); root.append(host);
    const action = createAction({ labels: { idle: 'Go', running: 'Going', done: 'Done' }, cancellable: true, run: ({ signal }) => new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason))) });
    attachAction(host, action, { cancelLabel: 'Stop' });
    window.name_ = () => root.activeElement?.textContent.trim()`, async (page) => {
    await page.locator('#outer button').first().focus();
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Stop' }).focus();
    await page.waitForTimeout(550);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => (document.getElementById('outer')!.shadowRoot!.activeElement as HTMLElement | null)?.tagName === 'BUTTON');
    assert.match(String(await page.evaluate('window.name_()')), /Go/);
  });
});

test('progress: right to left, the bar without a value crosses the whole track', async () => {
  await withPage('<div id="host" style="width:400px"></div>', `
    import { attachProgress } from '/progress.js';
    window.p = attachProgress($('host'), { label: 'Work' })`, async (page) => {
    const [start, end] = await page.evaluate(() => {
      const bar = document.querySelector('[role=progressbar]')!;
      const move = document.getAnimations()[0]!;
      const fill = (move.effect as KeyframeEffect).target!;
      const at = (t: number) => { move.currentTime = t; return fill.getBoundingClientRect(); };
      move.pause();
      const b = bar.getBoundingClientRect();
      return [at(0).left - b.right, at(1399.9).right - b.left];
    });
    assert.ok(Math.abs(start!) < 2 && Math.abs(end!) < 2, `${start} ${end}`);
  }, '<html lang="ar" dir="rtl">');
});

test('popover and tooltip: beside their element also with zoom in CSS', async () => {
  await withPage('<button id="b" data-tip="Tip" style="position:absolute;left:200px;top:100px;width:80px;height:20px">B</button><div id="p" hidden style="width:50px">panel</div>', `
    import { attachPopover } from '/popover.js'; import { attachTooltips } from '/tooltips.js';
    attachTooltips(); window.pop = () => attachPopover($('b'), $('p'), { onClose() {} })`, async (page) => {
    if (!(await page.evaluate(() => 'currentCSSZoom' in Element.prototype))) return;
    await page.evaluate(() => (window as never as { pop(): void }).pop());
    const box = (s: string) => page.evaluate((q) => document.querySelector(q)!.getBoundingClientRect().toJSON() as DOMRect, s);
    const b = await box('#b');
    const p = await box('#p');
    assert.ok(Math.abs(p.left - b.left) < 2 && Math.abs(p.top - b.bottom - 6) < 2, JSON.stringify({ b, p }));
    await page.mouse.move(b.left + 5, b.top + 5);
    await page.waitForFunction(() => document.querySelector('[role=tooltip]:not([hidden])'));
    const t = await box('[role=tooltip]');
    await page.evaluate(() => { const e = document.getElementById('b')!; e.style.left = 'auto'; e.style.right = '0'; e.dataset['tip'] = 'A rather long explanation near the edge'; });
    await page.mouse.move(5, 400);
    await page.mouse.move((await box('#b')).left + 5, b.top + 5);
    await page.waitForFunction(() => document.querySelector('[role=tooltip]:not([hidden])')?.textContent?.startsWith('A rather'));
    assert.ok((await box('[role=tooltip]')).right <= 800);
    assert.ok(t.bottom <= b.top + 1 && Math.abs((t.left + t.right) / 2 - (b.left + b.right) / 2) < 3, JSON.stringify({ b, t }));
  }, '<html lang="en" style="zoom:1.5">');
});

test('drawer: with one still open on the other side, giving back the padding does not go round for ever', async () => {
  await withPage('<aside id="l">l</aside><aside id="r">r</aside>', `
    import { attachDrawer } from '/drawer.js';
    attachDrawer($('l'), { side: 'left', resizeLabel: 'Width', pushContent: true, defaultWidth: 300 });
    window.off = attachDrawer($('r'), { resizeLabel: 'Width', pushContent: true, defaultWidth: 300 })`, async (page) => {
    const was = await page.evaluate(() => document.body.style.paddingRight);
    await page.evaluate(() => { document.body.style.paddingRight = '315px'; (window as never as { off(): void }).off(); });
    await page.evaluate(() => { document.body.style.overflow = 'hidden'; });
    await frames(page);
    await page.evaluate((p) => { document.body.style.paddingRight = p; }, was);
    await page.waitForFunction(() => document.body.style.paddingRight === '');
    assert.equal(await page.evaluate(() => document.body.style.paddingLeft), '300px');
  });
});

test('tooltips: in a dialog that is a stack, and outside it afterwards', async () => {
  await withPage('<dialog id="d" style="height:200px"><div><button id="in" data-tip="Inside">in</button></div><div>detail</div></dialog><button id="out" data-tip="Outside" style="margin:100px">out</button>', `
    import { attachStack } from '/stack.js'; import { attachTooltips } from '/tooltips.js';
    attachTooltips(); $('d').showModal(); attachStack($('d'), { depth: 0, stacked: true, onBack() {} })`, async (page) => {
    const seen = (text: string) => page.waitForFunction((t) => {
      const tip = document.querySelector('[role=tooltip]:not([hidden])') as HTMLElement | null;
      return tip?.textContent === t && getComputedStyle(tip).visibility === 'visible' && !tip.inert;
    }, text);
    await page.hover('#in');
    await seen('Inside');
    await page.evaluate(() => (document.getElementById('d') as HTMLDialogElement).close());
    await page.hover('#out');
    await seen('Outside');
  });
});

test('popover: a dialog as the panel stays open; an anchor put away with its part closes it', async () => {
  await withPage('<div id="part"><button id="a">A</button></div><dialog id="p">panel</dialog><i id="other"></i>', `
    import { attachPopover } from '/popover.js';
    window.reasons = []; attachPopover($('a'), $('p'), { onClose: (r) => window.reasons.push(r) })`, async (page) => {
    await page.evaluate(() => document.getElementById('other')!.append('x'));
    await frames(page);
    assert.deepEqual(await page.evaluate('window.reasons'), []);
    await page.evaluate(() => { document.getElementById('part')!.hidden = true; });
    await frames(page);
    assert.deepEqual(await page.evaluate('window.reasons'), ['removed']);
  });
});

test('drawer: opened again while the padding is held by someone else, nothing is left or added up', async () => {
  await withPage('<aside id="r">r</aside>', `
    import { attachDrawer } from '/drawer.js';
    window.open1 = () => attachDrawer($('r'), { resizeLabel: 'Width', pushContent: true, defaultWidth: 400 })`, async (page) => {
    const seen = await page.evaluate(async () => {
      const open = (window as never as { open1(): () => void }).open1;
      const pad = () => document.body.style.paddingRight;
      const turn = () => new Promise((done) => setTimeout(done, 50));
      const out: string[] = [];
      let close = open();
      const was = pad();
      document.body.style.paddingRight = `${parseFloat(was) + 15}px`;
      close();
      close = open();
      out.push(pad());
      document.body.style.paddingRight = was;
      await turn();
      out.push(pad());
      close();
      await turn();
      out.push(pad());
      close = open();
      out.push(pad());
      document.body.style.paddingRight = '20px'; // the page's own, for good
      close();
      close = open();
      out.push(pad());
      close();
      out.push(pad());
      return out;
    });
    assert.deepEqual(seen, ['415px', '400px', '', '400px', '420px', '20px']);
  });
});
