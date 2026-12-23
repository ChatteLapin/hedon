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

interface Win { moves: Array<{ id: string; toGroup: string | null; beforeId: string | null }>; clicks: number; redraw: 'now' | 'later' | 'never'; off(): void; ready?: boolean }
const BODY = `<style>body{margin:0;font:16px sans-serif} [data-item]{height:40px} .grip{width:40px;height:30px} #list{width:300px;height:400px;overflow:auto} [data-group]{padding-bottom:20px}</style><div id="list"></div><p id="out">outside</p>`;

async function open(options = '', before = ''): Promise<Page> {
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 400, height: 500 } });
  page.setDefaultTimeout(5000);
  await page.route('http://parts.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (!path.endsWith('.js')) {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="en"><meta charset="utf-8"><body>${BODY}<script type="module">
        window.__name = (f) => f; // the test runner's compiler wraps named functions in it
        const $ = (s) => document.querySelector(s);
        ${before};
        import { attachReorder, attachClickGuard } from '/reorder.js';
        let data = window.data ?? { a: ['1', '2', '3'], b: ['4'], c: [] };
        const list = $('#list');
        const draw = () => { list.replaceChildren(...Object.entries(data).map(([g, ids]) => {
          const box = document.createElement('section'); box.dataset.group = g;
          box.append(...ids.map((id) => { const row = document.createElement('div'); row.dataset.item = id; row.id = 'i' + id; row.tabIndex = 0;
            row.innerHTML = '<button class="grip">=</button> Item ' + id; return row; }));
          return box; })); };
        window.draw = draw; window.attachReorder = attachReorder;
        draw();
        window.moves = []; window.clicks = 0; window.redraw = 'now';
        list.addEventListener('click', () => window.clicks++);
        const text = (kind) => (p) => [kind, p.id, p.group, p.position + '/' + p.count].join(' ');
        window.off = attachReorder(list, {
          handle: '.grip', labels: { picked: text('picked'), moved: text('moved'), dropped: text('dropped'), cancelled: text('cancelled') },
          onMove: (m) => { window.moves.push(m);
            for (const g in data) data[g] = data[g].filter((i) => i !== m.id);
            const to = data[m.toGroup]; to.splice(m.beforeId === null ? to.length : to.indexOf(m.beforeId), 0, m.id);
            if (window.redraw === 'now') draw(); if (window.redraw === 'later') setTimeout(draw, 50); },
          ${options} });
        attachClickGuard($('#out')); $('#out').addEventListener('click', () => window.clicks += 100);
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

const moves = (page: Page) => page.evaluate(() => (window as never as Win).moves);
const order = (page: Page) => page.evaluate(() => [...document.querySelectorAll('[data-group]')].map((g) => [...g.querySelectorAll<HTMLElement>('[data-item]')].map((i) => i.dataset['item']).join('')).join('|'));
const drop = (page: Page) => page.evaluate(() => { const e = document.querySelector<HTMLElement>('[data-drop]'); return e && `${e.dataset['item'] ?? e.dataset['group']} ${e.dataset['drop']}`; });
const said = (page: Page) => page.textContent('[role=status]');
const mid = async (page: Page, sel: string) => { const b = (await page.locator(sel).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2, top: b.y, bottom: b.y + b.height }; };
const grip = (id: string) => `[data-item="${id}"] .grip`;
const wait = (page: Page, ms: number) => page.evaluate((t) => new Promise<void>((done) => setTimeout(done, t)), ms);

test('mouse: upper half is before, lower half after; the place is marked; no click follows', async () => {
  const page = await open();
  const from = await mid(page, grip('1'));
  const three = await mid(page, '#i3');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, three.top + 5, { steps: 3 });
  assert.equal(await drop(page), '3 before');
  assert.equal(await page.locator('[data-ghost]').count(), 1);
  await page.mouse.move(from.x, three.bottom - 5);
  assert.equal(await drop(page), '3 after');
  await page.mouse.move(from.x, three.top + 5);
  await page.mouse.up();
  assert.deepEqual(await moves(page), [{ id: '1', toGroup: 'a', beforeId: '3' }]);
  assert.equal(await order(page), '213|4|');
  assert.deepEqual([await page.locator('[data-ghost], [data-dragging], [data-drop]').count(), await page.evaluate(() => (window as never as Win).clicks)], [0, 0]);
  await wait(page, 80);
  await page.click('#i2');
  assert.equal(await page.evaluate(() => (window as never as Win).clicks), 1);
  await page.close();
});

test('dropped where it was, outside, or cancelled with Escape: nothing moves', async () => {
  const page = await open();
  const from = await mid(page, grip('2'));
  for (const y of [from.y - 15, from.y + 15, 480]) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x, y, { steps: 3 });
    assert.equal(await drop(page), null);
    await page.mouse.up();
  }
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y + 60, { steps: 3 });
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('[data-ghost]').count(), 0);
  await page.mouse.up();
  assert.deepEqual(await moves(page), []);
  await page.close();
});

test('the empty part of a group is its end, also when it has no items', async () => {
  const page = await open();
  const from = await mid(page, grip('1'));
  for (const g of ['b', 'c']) {
    const box = await mid(page, `[data-group=${g}]`);
    const start = await mid(page, '#i1 .grip');
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(from.x, box.bottom - 3, { steps: 3 });
    assert.equal(await drop(page), g === 'b' ? '4 after' : 'c into');
    await page.mouse.up();
  }
  assert.equal(await order(page), '23|4|1');
  await page.close();
});

test('keyboard: pick up, move across groups, drop; each step is said, and the focus stays on the item', async () => {
  const page = await open();
  await page.focus(grip('2'));
  await page.keyboard.press('Space');
  assert.equal(await said(page), 'picked 2 a 2/3');
  await page.keyboard.press('ArrowDown');
  assert.deepEqual([await said(page), await drop(page)], ['moved 2 a 3/3', '3 after']);
  await page.keyboard.press('ArrowDown');
  assert.deepEqual([await said(page), await drop(page)], ['moved 2 b 1/2', '4 before']);
  assert.deepEqual(await moves(page), []);
  await page.keyboard.press('Space');
  assert.equal(await said(page), 'dropped 2 b 1/2');
  assert.equal(await order(page), '13|24|');
  assert.equal(await page.evaluate(() => document.activeElement!.closest<HTMLElement>('[data-item]')?.dataset['item']), '2');
  await page.evaluate(() => { (window as never as Win).redraw = 'later'; });
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Space');
  await wait(page, 120);
  assert.equal(await order(page), '132|4|');
  assert.equal(await page.evaluate(() => document.activeElement!.closest<HTMLElement>('[data-item]')?.dataset['item']), '2');
  assert.equal(await page.evaluate(() => (window as never as Win).clicks), 0); // Space did not press the button
  await page.close();
});

test('keyboard: Escape, leaving, and dropping in place change nothing', async () => {
  const page = await open();
  await page.focus(grip('1'));
  for (const last of ['Escape', 'Tab']) {
    await page.focus(grip('1'));
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowUp'); // the first already
    assert.equal(await said(page), 'picked 1 a 1/3');
    await page.keyboard.press('ArrowDown');
    if (last === 'Tab') await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    else await page.keyboard.press(last);
    await wait(page, 30);
    assert.equal(await said(page), 'cancelled 1 a 1/3');
  }
  await page.focus(grip('1'));
  await page.keyboard.press('Space');
  await page.keyboard.press('Space');
  assert.deepEqual([await moves(page), await page.locator('[data-dragging], [data-drop]').count()], [[], 0]);
  await page.close();
});

const finger = (page: Page, type: string, sel: string, dy = 0) => page.evaluate(([t, s, d]) => {
  const el = document.querySelector(s as string)!;
  const r = el.getBoundingClientRect();
  el.dispatchEvent(new PointerEvent(t as string, { pointerType: 'touch', pointerId: 5, bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + r.height / 2 + (d as number) }));
}, [type, sel, dy]);

test('a finger without a handle: a rest picks up, a move before that is scrolling', async () => {
  const page = await open('handle: undefined');
  await finger(page, 'pointerdown', '#i1');
  await finger(page, 'pointermove', '#i1', 30);
  await wait(page, 450);
  assert.equal(await page.locator('[data-ghost]').count(), 0);
  await finger(page, 'pointerup', '#i1', 30);
  await finger(page, 'pointerdown', '#i1');
  await wait(page, 450);
  assert.equal(await page.locator('[data-ghost]').count(), 1);
  await finger(page, 'pointermove', '#i1', 70);
  await finger(page, 'pointerup', '#i1', 70);
  assert.deepEqual(await moves(page), [{ id: '1', toGroup: 'a', beforeId: '3' }]);
  await page.close();
});

test('near the edge the list scrolls', async () => {
  const page = await open('', 'window.data = { a: Array.from({ length: 40 }, (_, i) => String(i)) }');
  const from = await mid(page, grip('1'));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, 390, { steps: 3 });
  await page.waitForFunction(() => document.querySelector('#list')!.scrollTop > 100);
  await page.mouse.up();
  assert.equal((await moves(page)).length, 1);
  await page.close();
});

test('the click guard drops the click after a drag, and only that one', async () => {
  const page = await open();
  const p = await mid(page, '#out');
  const clicks = () => page.evaluate(() => (window as never as Win).clicks);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + 40, p.y, { steps: 3 });
  await page.mouse.up();
  assert.equal(await clicks(), 0);
  await page.mouse.click(p.x, p.y);
  assert.equal(await clicks(), 100);
  await page.close();
});

test('taken off: no drag, no keys, nothing left', async () => {
  const page = await open();
  await page.evaluate(() => (window as never as Win).off());
  await page.focus(grip('1'));
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown');
  const from = await mid(page, grip('1'));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y + 60, { steps: 3 });
  assert.equal(await page.locator('[data-ghost], [data-dragging], [role=status]').count(), 0);
  await page.mouse.up();
  assert.deepEqual(await moves(page), []);
  await page.close();
});

const redraw = (page: Page) => page.evaluate(() => (window as never as { draw(): void }).draw());

test('drawn again in the middle of a drag: it goes on, and the drop counts', async () => {
  const page = await open();
  const from = await mid(page, grip('1'));
  const three = await mid(page, '#i3');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, three.top + 5, { steps: 3 });
  await redraw(page);
  await frames(page);
  assert.deepEqual([await drop(page), await page.locator('[data-ghost]').count(), await page.locator('#i1[data-dragging]').count()], ['3 before', 1, 1]);
  await page.mouse.up();
  assert.deepEqual(await moves(page), [{ id: '1', toGroup: 'a', beforeId: '3' }]);
  assert.equal(await page.locator('[data-ghost], [data-dragging], [data-drop]').count(), 0);
  await page.close();
});

test('drawn again while held with the keyboard: focus, place and mark stay; gone means cancelled', async () => {
  const page = await open();
  await page.focus(grip('1'));
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown');
  await redraw(page);
  await wait(page, 30);
  assert.equal(await drop(page), '3 before');
  await page.keyboard.press('ArrowDown');
  assert.equal(await said(page), 'moved 1 a 3/3');
  await page.evaluate(() => document.querySelector('#i1')!.remove());
  await wait(page, 30);
  assert.deepEqual([await said(page), await moves(page)], ['cancelled 1 a 1/3', []]);
  await page.close();
});

test('the place it was held at has gone: no move before an item that is not there', async () => {
  const page = await open();
  await page.focus(grip('1'));
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown');
  await page.evaluate(() => document.querySelector('#i3')!.remove());
  await wait(page, 30);
  await page.keyboard.press('Space');
  assert.deepEqual(await moves(page), []);
  await page.close();
});

test('a press by a screen reader (a click without a key) picks up and drops', async () => {
  const page = await open();
  const press = () => page.evaluate(() => document.querySelector<HTMLElement>('#i1 .grip')!.click());
  await press();
  assert.equal(await said(page), 'picked 1 a 1/3');
  await page.focus(grip('1'));
  await page.keyboard.press('ArrowDown');
  await press();
  assert.deepEqual(await moves(page), [{ id: '1', toGroup: 'a', beforeId: '3' }]);
  await page.close();
});

test('let go in a context menu: the next move of the mouse does not drag', async () => {
  const page = await open();
  await page.evaluate(() => {
    const at = document.querySelector('#i1 .grip')!;
    const send = (type: string, y: number, buttons: number) => at.dispatchEvent(new PointerEvent(type, { pointerType: 'mouse', pointerId: 1, button: 0, buttons, clientX: 9, clientY: y, bubbles: true }));
    send('pointerdown', 9, 1);
    send('pointermove', 70, 0);
    send('pointermove', 90, 1);
  });
  assert.equal(await page.locator('[data-ghost]').count(), 0);
  await page.close();
});

test('columns of cards: each kind moves among its own', async () => {
  const page = await open();
  await page.evaluate(() => {
    const w = window as never as Win & { attachReorder(h: Element, o: object): void };
    w.off();
    const col = (n: string) => `<div class="col" data-item="${n}" style="height:120px"><button class="grip">=</button><div class="cards" data-group="${n}" style="height:80px"><div class="card" data-item="${n}1"><button class="grip">=</button></div></div></div>`;
    document.querySelector('#list')!.innerHTML = `<div class="cols" data-group="cols">${col('x')}${col('y')}</div>`;
    const labels = Object.fromEntries(['picked', 'moved', 'dropped', 'cancelled'].map((k) => [k, () => k]));
    for (const [items, groups] of [['.col', '.cols'], ['.card', '.cards']]) w.attachReorder(document.querySelector('#list')!, { items, groups, handle: '.grip', labels, onMove: (m: never) => w.moves.push(m) });
  });
  const go = async (sel: string, to: number) => {
    const a = await mid(page, sel);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(a.x, to, { steps: 3 });
    assert.equal(await page.locator('[data-ghost]').count(), 1);
    await page.mouse.up();
    await wait(page, 60);
  };
  await go('[data-item=x] > .grip', (await mid(page, '[data-item=y]')).bottom - 8);
  await go('[data-item=x1] .grip', (await mid(page, '[data-item=y1]')).top + 3);
  await go('[data-item=x] > .grip', (await mid(page, '[data-item=x]')).bottom - 20); // onto its own cards
  assert.deepEqual(await moves(page), [{ id: 'x', toGroup: 'cols', beforeId: null }, { id: 'x1', toGroup: 'y', beforeId: 'y1' }]);
  await page.close();
});

test('near the side, columns next to each other scroll', async () => {
  const page = await open();
  await page.evaluate(() => { const l = document.querySelector<HTMLElement>('#list')!; l.style.cssText = 'display:flex;width:300px'; for (const g of l.children) (g as HTMLElement).style.flex = '0 0 250px'; });
  const from = await mid(page, grip('1'));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(290, from.y, { steps: 3 });
  await page.waitForFunction(() => document.querySelector('#list')!.scrollLeft > 100);
  await page.mouse.up();
  await page.close();
});

test('a real touch: the rest picks up, the drag goes on after a redraw, and the list does not scroll', { skip: process.env['BROWSER'] === 'webkit' && 'needs Chromium' }, async () => {
  const page = await open('handle: undefined', 'window.data = { a: Array.from({ length: 40 }, (_, i) => String(i)) }');
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: string, y?: number) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: y === undefined ? [] : [{ x: 100, y }] });
  await touch('touchStart', 60);
  await wait(page, 500);
  for (let y = 70; y <= 150; y += 10) {
    await touch('touchMove', y);
    if (y === 100) await redraw(page);
  }
  await frames(page);
  assert.equal(await page.evaluate(() => document.querySelector('#list')!.scrollTop), 0);
  await touch('touchEnd');
  assert.deepEqual(await moves(page), [{ id: '1', toGroup: 'a', beforeId: '4' }]);
  await page.close();
});

test('in a shadow root: held through a redraw, and the focus stays after the drop', async () => {
  const page = await open();
  await page.evaluate(() => {
    const w = window as never as Win & { attachReorder(h: Element, o: object): void };
    const shadow = document.querySelector('#out')!.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<div id="s"></div>';
    const box = shadow.querySelector('#s')!;
    let ids = ['1', '2', '3'];
    const draw = () => { box.innerHTML = ids.map((i) => `<div data-item="${i}"><button class="grip">=</button></div>`).join(''); };
    draw();
    const labels = Object.fromEntries(['picked', 'moved', 'dropped', 'cancelled'].map((k) => [k, () => k]));
    w.attachReorder(box, { handle: '.grip', labels, onMove: (m: { id: string; beforeId: string }) => { w.moves.push(m as never); ids = ['2', '1', '3']; draw(); } });
    (w as never as { draw: unknown }).draw = draw;
    shadow.querySelector<HTMLElement>('.grip')!.focus();
  });
  await page.keyboard.press('Space');
  await redraw(page);
  await wait(page, 30);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await wait(page, 30);
  assert.deepEqual(await moves(page), [{ id: '1', toGroup: null, beforeId: '3' }]);
  assert.equal(await page.evaluate(() => document.querySelector('#out')!.shadowRoot!.activeElement?.parentElement?.dataset['item']), '1');
  await page.close();
});
