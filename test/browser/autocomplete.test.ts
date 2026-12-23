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

const BODY = `<style>body{margin:0;font:16px sans-serif;height:2000px} [role=option]{height:30px} [data-heading]{height:20px}</style>
<form id="form"><label id="label">Name <input id="field" role="searchbox" style="width:200px"></label><input id="next"><button>Send</button></form><p id="plain">text</p>`;

interface Item { id: number; name: string; group?: string }
interface Ask { query: string; signal: AbortSignal; resolve(items: Item[]): void; reject(error: unknown): void }
interface Win { asks: Ask[]; chosen: Item[]; submits: number; pinned: number; off(): void; original: string; sync: Item[] | null; ready?: boolean }

async function open(options = '', fill = 'field.value = item.name'): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 400, height: 600 } });
  page.setDefaultTimeout(5000);
  await page.route('http://parts.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="en"><meta charset="utf-8"><body>${BODY}<script type="module">
        import { attachAutocomplete } from '/autocomplete.js';
        window.asks = []; window.chosen = []; window.submits = 0; window.pinned = 0; window.sync = null;
        const field = document.querySelector('#field'), form = document.querySelector('#form');
        form.addEventListener('submit', (e) => { e.preventDefault(); window.submits++; });
        window.original = form.outerHTML;
        window.off = attachAutocomplete(field, {
          source: (query, signal) => {
            if (window.sync) { window.asks.push({ query, signal }); return window.sync; }
            return new Promise((resolve, reject) => window.asks.push({ query, signal, resolve, reject }));
          },
          renderItem: (item) => {
            const f = document.createDocumentFragment();
            const pin = document.createElement('button');
            pin.type = 'button'; pin.className = 'pin'; pin.textContent = 'pin';
            pin.addEventListener('click', () => window.pinned++);
            const name = document.createElement('span'); name.textContent = item.name;
            f.append(name, pin);
            return f;
          },
          groupOf: (item) => item.group ?? null, keyOf: (item) => item.id,
          onSelect: (item) => { window.chosen.push(item); ${fill}; },
          delay: 20, labels: { list: 'Suggestions', loading: 'Loading', empty: 'Nothing found', failed: 'Could not search' }, ${options}
        });
        window.ready = true;
      </script></body></html>` });
    }
    return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: readFileSync(join(DIST, path), 'utf8') });
  });
  await page.goto('http://parts.test/');
  await page.waitForFunction(() => (window as never as Win).ready);
  await page.focus('#field');
  return page;
}
const A: Item = { id: 1, name: 'Anna' };
const B: Item = { id: 2, name: 'Annika' };
const C: Item = { id: 3, name: 'Hannah' };
const asked = async (page: Page, n: number) => { await page.waitForFunction((k) => (window as never as Win).asks.length === k, n); };
const answer = (page: Page, i: number, items: Item[]) => page.evaluate(([k, list]) => (window as never as Win).asks[k as number]!.resolve(list as Item[]), [i, items]);
const queries = (page: Page) => page.evaluate(() => (window as never as Win).asks.map((a) => a.query));
const chosen = (page: Page) => page.evaluate(() => (window as never as Win).chosen.map((c) => c.name));
const submits = (page: Page) => page.evaluate(() => (window as never as Win).submits);
const wait = (page: Page, ms: number) => page.evaluate((t) => new Promise<void>((done) => setTimeout(done, t)), ms);
/** What is on screen: the message, or the names with * for the highlighted one. */
const seen = (page: Page) => page.evaluate(() => {
  const panel = document.querySelector<HTMLElement>('[data-autocomplete]')!;
  if (!panel.offsetHeight) return 'closed';
  const message = panel.querySelector<HTMLElement>('[data-message]')!;
  if (message.offsetHeight) return message.textContent;
  const at = document.querySelector('#field')!.getAttribute('aria-activedescendant');
  return [...panel.querySelectorAll('[role=option]')].map((o) => (o.id === at && o.getAttribute('aria-selected') === 'true' ? '*' : '') + o.firstElementChild!.textContent).join(' ');
});
async function listed(page: Page, items = [A, B, C]): Promise<void> {
  await page.keyboard.type('ann');
  await asked(page, 1);
  await answer(page, 0, items);
}

test('asks once typing pauses, from two characters on, and says it is loading', async () => {
  const page = await open('delay: 150');
  await page.keyboard.type('a');
  await wait(page, 250);
  assert.deepEqual(await queries(page), []);
  await page.keyboard.type('nn');
  await asked(page, 1);
  assert.deepEqual(await queries(page), ['ann']);
  assert.equal(await seen(page), 'Loading');
  assert.equal(await page.getAttribute('#field', 'aria-expanded'), 'false');
  await answer(page, 0, [A, B]);
  assert.equal(await seen(page), 'Anna Annika');
  assert.equal(await page.getAttribute('#field', 'aria-expanded'), 'true');
  await page.keyboard.type(' '); // the same text
  await wait(page, 250);
  assert.equal((await queries(page)).length, 1);
  await page.close();
});

test('arrows move and go round, Enter chooses and does not send the form', async () => {
  const page = await open();
  await listed(page);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  assert.equal(await seen(page), 'Anna *Annika Hannah');
  for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowDown');
  assert.equal(await seen(page), '*Anna Annika Hannah');
  await page.keyboard.press('ArrowUp');
  assert.equal(await seen(page), 'Anna Annika *Hannah');
  await page.keyboard.press('Enter');
  assert.deepEqual(await chosen(page), ['Hannah']);
  assert.equal(await submits(page), 0);
  assert.equal(await seen(page), 'closed');
  assert.equal(await page.inputValue('#field'), 'Hannah');
  await wait(page, 60);
  assert.equal((await queries(page)).length, 1);
  await page.close();
});

test('nothing highlighted: Enter sends the form, and no list appears after it', async () => {
  const page = await open();
  await page.keyboard.type('ann');
  await asked(page, 1);
  await page.keyboard.press('Enter');
  assert.equal(await submits(page), 1);
  await answer(page, 0, [A]);
  assert.equal(await seen(page), 'closed');
  assert.equal(await page.evaluate(() => (window as never as Win).asks[0]!.signal.aborted), true);
  await page.close();
});

test('Enter while composing, or while the next items are on their way, chooses nothing', async () => {
  const page = await open();
  await listed(page);
  await page.keyboard.press('ArrowDown');
  await page.evaluate(() => {
    const field = document.querySelector('#field')!;
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true } as KeyboardEventInit));
  });
  await page.keyboard.type('i');
  await page.keyboard.press('Enter');
  await asked(page, 2);
  assert.equal(await page.getAttribute('[role=listbox]', 'aria-busy'), 'true');
  await page.keyboard.press('Enter');
  assert.equal(await seen(page), '*Anna Annika Hannah'); // still there, so nothing flickers
  assert.deepEqual([await chosen(page), await submits(page)], [[], 0]);
  await page.close();
});

test('the highlight stays while the items are the same, and goes when they change', async () => {
  const page = await open();
  await listed(page);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.type('a');
  await asked(page, 2);
  await answer(page, 1, [{ ...A }, { ...B }, { ...C }]);
  assert.equal(await seen(page), 'Anna Annika *Hannah');
  await page.keyboard.type('h');
  await asked(page, 3);
  await answer(page, 2, [C]);
  assert.equal(await seen(page), 'Hannah');
  await page.close();
});

test('answers out of order: only the one for the current text counts', async () => {
  const page = await open();
  await page.keyboard.type('an');
  await asked(page, 1);
  await page.keyboard.type('n');
  await asked(page, 2);
  assert.equal(await page.evaluate(() => (window as never as Win).asks[0]!.signal.aborted), true);
  await answer(page, 1, [B]);
  await answer(page, 0, [A]);
  assert.equal(await seen(page), 'Annika');
  await page.evaluate(() => { (document.querySelector('#field') as HTMLInputElement).value = ''; }); // the app empties it
  await page.keyboard.type('ha');
  await asked(page, 3);
  await page.evaluate(() => { (document.querySelector('#field') as HTMLInputElement).value = ''; });
  await answer(page, 2, [C]);
  assert.equal(await seen(page), 'closed');
  await page.close();
});

test('"nothing found" is only about the current text; a failure is a failure, and Down tries again', async () => {
  const page = await open();
  await listed(page, []);
  assert.equal(await seen(page), 'Nothing found');
  assert.equal(await page.textContent('[role=status]'), 'Nothing found');
  await page.keyboard.type('x');
  assert.equal(await seen(page), 'Loading');
  await asked(page, 2);
  await page.evaluate(() => (window as never as Win).asks[1]!.reject(new Error('down')));
  assert.equal(await seen(page), 'Could not search');
  await page.keyboard.press('ArrowDown');
  await asked(page, 3);
  assert.equal(await seen(page), 'Loading');
  await answer(page, 2, [A]);
  assert.equal(await seen(page), 'Anna');
  await page.close();
});

test('a press on a row chooses it and the field keeps the focus; a button inside the row is its own', async () => {
  const page = await open();
  await listed(page);
  await page.click('[role=option]:nth-child(2) .pin');
  assert.deepEqual([await chosen(page), await page.evaluate(() => (window as never as Win).pinned)], [[], 1]);
  assert.equal(await page.evaluate(() => document.activeElement!.id), 'field');
  assert.equal(await seen(page), 'Anna Annika Hannah');
  await page.click('[role=option]:nth-child(2) span');
  assert.deepEqual(await chosen(page), ['Annika']);
  assert.equal(await page.evaluate(() => document.activeElement!.id), 'field');
  await page.close();
});

test('Escape, leaving the field and a press outside close it; Down opens it again', async () => {
  const page = await open();
  await listed(page);
  await page.keyboard.press('Escape');
  assert.equal(await seen(page), 'closed');
  assert.equal(await page.inputValue('#field'), 'ann');
  await page.keyboard.press('ArrowDown');
  await asked(page, 2);
  await answer(page, 1, [A]);
  assert.equal(await seen(page), 'Anna');
  await page.click('#plain');
  assert.equal(await seen(page), 'closed');
  await page.focus('#field');
  await page.keyboard.press('ArrowDown');
  await asked(page, 3);
  await page.focus('#next');
  await answer(page, 2, [A]);
  assert.equal(await seen(page), 'closed');
  await page.close();
});

test('groups: neighbours share a heading, and the roles say so', async () => {
  const page = await open();
  await listed(page, [{ ...A, group: 'Friends' }, { ...B, group: 'Friends' }, C, { id: 4, name: 'Joanna', group: 'Friends' }]);
  const r = await page.evaluate(() => {
    const field = document.querySelector('#field')!;
    const list = document.getElementById(field.getAttribute('aria-controls')!)!;
    return {
      roles: [field.getAttribute('role'), list.getAttribute('role'), list.getAttribute('aria-label')],
      parts: [...list.children].map((c) => (c.getAttribute('role') === 'group' ? `${document.getElementById(c.getAttribute('aria-labelledby')!)!.textContent}:${c.querySelectorAll('[role=option]').length}` : c.getAttribute('role'))),
      labelled: document.querySelector('#label')!.contains(list),
    };
  });
  assert.deepEqual(r, { roles: ['combobox', 'listbox', 'Suggestions'], parts: ['Friends:2', 'option', 'Friends:1'], labelled: false });
  await page.close();
});

test('autoSelectFirst, limit, and a source that answers at once', async () => {
  const page = await open('autoSelectFirst: true, limit: 2, delay: 400');
  await page.evaluate((list) => { (window as never as Win).sync = list; }, [A, B, C]);
  await page.keyboard.type('ann');
  await asked(page, 1);
  assert.equal(await seen(page), '*Anna Annika');
  await page.keyboard.type('i');
  await page.keyboard.press('Enter'); // before the pause is over: not the old first one, and not the form
  assert.deepEqual([await chosen(page), await submits(page)], [[], 0]);
  await asked(page, 2);
  await page.keyboard.press('Enter');
  assert.deepEqual(await chosen(page), ['Anna']);
  await page.close();
});

test('an app that fires input while filling in the field does not open the list again', async () => {
  const page = await open('', "field.value = item.name; field.dispatchEvent(new Event('input', { bubbles: true }))");
  await listed(page);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await wait(page, 60);
  assert.equal((await queries(page)).length, 1);
  await page.close();
});

test('a long list scrolls to the highlighted row, and the page stays', async () => {
  const page = await open('limit: 50');
  await listed(page, Array.from({ length: 40 }, (_, i) => ({ id: i, name: `Name ${i}` })));
  await page.keyboard.press('ArrowUp');
  const r = await page.evaluate(() => {
    const p = document.querySelector('[data-autocomplete]')!.getBoundingClientRect();
    const o = document.querySelector('[aria-selected=true]')!.getBoundingClientRect();
    return { inside: o.bottom <= p.bottom && o.top >= p.top, wide: p.width >= 200, page: scrollY };
  });
  assert.deepEqual(r, { inside: true, wide: true, page: 0 });
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.querySelector('[data-autocomplete]')!.scrollTop), 0);
  await page.close();
});

test('taken off: the markup is as it was, and nothing answers any more', async () => {
  const page = await open();
  await listed(page);
  await page.evaluate(() => (window as never as Win).off());
  assert.equal(await page.evaluate(() => document.querySelector('#form')!.outerHTML === (window as never as Win).original), true);
  await page.keyboard.type('i');
  await wait(page, 60);
  assert.equal((await queries(page)).length, 1);
  await page.close();
});

test('Tab goes to the next field, past the list and the buttons in its rows, and closes it', async () => {
  // without a control in it, a list that scrolls would be a Tab stop itself in some browsers
  for (const rows of ['', ', renderItem: (item) => item.name']) {
    const page = await open(`limit: 50${rows}`);
    await listed(page, Array.from({ length: 40 }, (_, i) => ({ id: i, name: `Name ${i}` })));
    await page.keyboard.press(process.env['BROWSER'] === 'webkit' ? 'Alt+Tab' : 'Tab'); // Safari's Tab skips buttons by default
    assert.equal(await page.evaluate(() => document.activeElement!.id), 'next');
    assert.equal(await seen(page), 'closed');
    await page.close();
  }
});

test('a field inside a row may have the focus; leaving it closes the list', async () => {
  const page = await open("renderItem: (item) => { const f = document.createElement('input'); f.className = 'inner'; return f; }");
  await listed(page, [A]);
  await page.click('.inner');
  assert.equal(await page.evaluate(() => document.activeElement!.className), 'inner');
  assert.equal(await page.getAttribute('#field', 'aria-expanded'), 'true');
  await page.focus('#next');
  assert.equal(await page.getAttribute('#field', 'aria-expanded'), 'false');
  assert.equal(await page.evaluate(() => document.activeElement!.id), 'next');
  await page.close();
});

test('Shift+Enter and Escape give up what is on its way', async () => {
  const page = await open();
  for (const [i, key] of (['Shift+Enter', 'Escape'] as const).entries()) {
    await page.keyboard.type('ann');
    if (key === 'Escape') { // still pausing
      await page.keyboard.press(key);
      await wait(page, 60);
      assert.equal((await queries(page)).length, 1);
    } else {
      await asked(page, i + 1);
      await page.keyboard.press(key);
      await answer(page, i, [A]);
    }
    assert.equal(await seen(page), 'closed');
  }
  await page.close();
});

test('typed on and back again: the answer that is here still holds', async () => {
  const page = await open('delay: 300');
  await listed(page);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.type('i');
  await page.keyboard.press('Backspace');
  assert.equal(await page.getAttribute('[role=listbox]', 'aria-busy'), null);
  await page.keyboard.press('Enter');
  assert.deepEqual(await chosen(page), ['Anna']);
  assert.equal((await queries(page)).length, 1);
  await page.close();
});

test('an answer that is no list, or a row that cannot be drawn, is a failure and not an endless wait', async () => {
  const page = await open("renderItem: (item) => { if (item.name === 'Annika') throw new Error('no'); return item.name; }");
  await page.keyboard.type('ann');
  const answers = [{ items: [] }, null, undefined, [A, B]];
  for (const [i, a] of answers.entries()) {
    await asked(page, i + 1);
    await answer(page, i, a as never);
    assert.equal(await seen(page), 'Could not search');
    await page.keyboard.press('ArrowDown');
  }
  await asked(page, 5);
  await answer(page, 4, [A]);
  assert.equal(await page.textContent('[role=option]'), 'Anna');
  await page.close();
  const at = await open('source: () => { window.asks.push({}); }'); // gives nothing at all
  await at.keyboard.type('ann');
  await asked(at, 1);
  assert.equal(await seen(at), 'Could not search');
  await at.close();
});

test('an arrow key right after the answer, before the next frame, still scrolls to the row', async () => {
  const page = await open('limit: 50');
  await page.keyboard.type('ann');
  await asked(page, 1);
  const inside = await page.evaluate(async () => {
    (window as never as Win).asks[0]!.resolve(Array.from({ length: 40 }, (_, i) => ({ id: i, name: `Name ${i}` })));
    for (let i = 0; i < 5; i++) await Promise.resolve(); // no frame in between
    document.querySelector('#field')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    const p = document.querySelector('[data-autocomplete]')!.getBoundingClientRect();
    const o = document.querySelector('[aria-selected=true]')!.getBoundingClientRect();
    return p.bottom <= innerHeight && o.bottom <= p.bottom && o.top >= p.top;
  });
  assert.equal(inside, true);
  await page.close();
});
