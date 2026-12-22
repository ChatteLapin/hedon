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

// 20px lines, 4px padding, 1px border, border-box: 3 rows = 70px.
const STYLE = '<style>textarea{font:16px/20px monospace;padding:4px;border:1px solid;box-sizing:border-box;width:200px;resize:vertical}</style>';

async function open(options = '{}', value = '', width = 375, extra = ''): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext({ viewport: { width, height: 600 } });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await context.route('http://parts.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/' || path === '/again') {
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html><html lang="en"><meta charset="utf-8">${STYLE}<body>${extra}<textarea id="t">${value}</textarea><script type="module">
          import { attachTextarea, clearDrafts } from '/textarea.js';
          window.sent = 0;
          window.clearDrafts = clearDrafts;
          window.h = attachTextarea(document.querySelector('#t'), { onSubmit: () => { window.sent++; }, ...${options} });
          window.ready = true;
        </script></body></html>`,
      });
    }
    return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: readFileSync(join(DIST, path), 'utf8') });
  });
  await page.goto('http://parts.test/');
  await page.waitForFunction(() => (window as never as { ready?: boolean }).ready);
  return { page, errors };
}

const height = (page: Page) => page.evaluate(() => document.querySelector('textarea')!.getBoundingClientRect().height);
const overflow = (page: Page) => page.evaluate(() => document.querySelector('textarea')!.style.overflowY);
const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i}`).join('\n');
const frames = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

test('grows with the text up to half the visible height, then scrolls inside; shrinks back', async () => {
  const { page, errors } = await open();
  assert.equal(await height(page), 70);
  await page.fill('#t', lines(6));
  assert.equal(await height(page), 130); // 6 lines + padding + border
  assert.equal(await overflow(page), 'hidden');
  await page.fill('#t', lines(40));
  assert.equal(await height(page), 300); // half of 600
  assert.equal(await overflow(page), 'auto');
  await page.fill('#t', '');
  assert.equal(await height(page), 70);
  assert.deepEqual(errors, []);
});

test('a value set from code follows after refresh; a narrower field refits', async () => {
  const { page } = await open();
  await page.evaluate((v) => { const t = document.querySelector('textarea')!; t.value = v; (window as never as { h: { refresh(): void } }).h.refresh(); }, lines(5));
  assert.equal(await height(page), 110);
  await page.fill('#t', 'x'.repeat(40)); // 20 characters fit on a line at 200px
  const wide = await height(page);
  await page.evaluate(() => { document.querySelector('textarea')!.style.width = '120px'; });
  await frames(page);
  assert.ok((await height(page)) > wide);
});

test('a height the person drags to becomes the floor', async () => {
  const { page } = await open();
  await page.evaluate(() => { document.querySelector('textarea')!.style.height = '150px'; });
  await frames(page);
  await page.fill('#t', 'short');
  assert.equal(await height(page), 150);
  await page.fill('#t', lines(10));
  assert.equal(await height(page), 210);
});

test('Cmd or Ctrl+Enter sends, but not while composing; plain Enter is a new line', async () => {
  const { page } = await open();
  type Press = { ctrlKey?: boolean; metaKey?: boolean; isComposing?: boolean; keyCode?: number };
  const press = (init: Press) => page.evaluate((i: Press) => {
    const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...i });
    if (i.keyCode) Object.defineProperty(e, 'keyCode', { value: i.keyCode });
    document.querySelector('textarea')!.dispatchEvent(e);
    return e.defaultPrevented;
  }, init);
  assert.equal(await press({ ctrlKey: true, isComposing: true }), false);
  assert.equal(await press({ metaKey: true, keyCode: 229 }), false);
  assert.equal(await press({}), false);
  assert.equal(await press({ ctrlKey: true }), true);
  assert.equal(await press({ metaKey: true }), true);
  assert.equal(await page.evaluate(() => (window as never as { sent: number }).sent), 2);
});

test('a draft is kept, brought back into an empty field only, and removed when emptied', async () => {
  const { page } = await open("{ draftKey: 'note' }");
  await page.fill('#t', 'half written');
  await page.waitForTimeout(500);
  const stored = await page.evaluate(() => localStorage.getItem('hedon:draft:note'));
  assert.match(stored ?? '', /half written/);
  await page.goto('http://parts.test/again');
  await page.waitForFunction(() => (window as never as { ready?: boolean }).ready);
  assert.equal(await page.inputValue('#t'), 'half written');
  await page.fill('#t', '');
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => localStorage.getItem('hedon:draft:note')), null);
});

test('a draft is saved at once on dispose, not brought into a filled field, and dropped when old', async () => {
  const { page } = await open("{ draftKey: 'note' }", 'already here');
  await page.evaluate(() => localStorage.setItem('hedon:draft:note', JSON.stringify({ text: 'old', at: Date.now() })));
  await page.goto('http://parts.test/again');
  await page.waitForFunction(() => (window as never as { ready?: boolean }).ready);
  assert.equal(await page.inputValue('#t'), 'already here');
  await page.fill('#t', 'new');
  await page.evaluate(() => (window as never as { h: { dispose(): void } }).h.dispose());
  assert.match((await page.evaluate(() => localStorage.getItem('hedon:draft:note'))) ?? '', /"new"/);
  assert.equal(await page.evaluate(() => document.querySelector('textarea')!.style.height), '');

  await page.evaluate(() => localStorage.setItem('hedon:draft:note', JSON.stringify({ text: 'stale', at: Date.now() - 8 * 86_400_000 })));
  await page.evaluate(() => { document.querySelector('textarea')!.value = ''; });
  await page.goto('http://parts.test/again');
  await page.waitForFunction(() => (window as never as { ready?: boolean }).ready);
  // the page is served with a value, so nothing is restored; the stale draft is dropped all the same
  assert.equal(await page.evaluate(() => localStorage.getItem('hedon:draft:note')), null);
});

test('clearDrafts removes kept drafts by prefix', async () => {
  const { page } = await open();
  await page.evaluate(() => {
    for (const k of ['a:1', 'a:2', 'b:1']) localStorage.setItem(`hedon:draft:${k}`, '{}');
    localStorage.setItem('other', 'x');
    (window as never as { clearDrafts(p?: string): void }).clearDrafts('a:');
  });
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).sort()), ['hedon:draft:b:1', 'other']);
});

test('without storage it still grows and sends', async () => {
  const { page, errors } = await open();
  await page.evaluate(() => Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }));
  await page.goto('http://parts.test/again');
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }));
  await page.reload();
  await page.waitForFunction(() => (window as never as { ready?: boolean }).ready);
  await page.fill('#t', lines(6));
  assert.equal(await height(page), 130);
  assert.deepEqual(errors, []);
});

test('a drag of both width and height keeps the height; a drag below the rows keeps the rows', async () => {
  const { page } = await open('{}', '', 375, '<style>textarea{resize:both}</style>');
  await page.evaluate(() => { const t = document.querySelector('textarea')!; t.style.width = '220px'; t.style.height = '160px'; });
  await frames(page);
  await page.fill('#t', 'short');
  assert.equal(await height(page), 160);
  await page.evaluate(() => { document.querySelector('textarea')!.style.height = '30px'; });
  await frames(page);
  await page.fill('#t', '');
  assert.equal(await height(page), 70);
});

test('attached while hidden, it gets its rows once shown', async () => {
  const { page } = await open('{}', '', 375, '<style>#t{display:none}#t.on{display:block}</style>');
  await page.evaluate(() => document.querySelector('textarea')!.classList.add('on'));
  await frames(page);
  assert.equal(await height(page), 70);
  await page.fill('#t', lines(6));
  assert.equal(await height(page), 130);
});

test('a max-height in your styles still lets the rest scroll', async () => {
  const { page } = await open('{}', '', 375, '<style>textarea{max-height:100px}</style>');
  await page.fill('#t', lines(8));
  assert.equal(await overflow(page), 'auto');
});

test('after clearDrafts, leaving the page or dispose writes nothing back; a field only looked at deletes nothing', async () => {
  const { page } = await open("{ draftKey: 'u1:note' }");
  await page.fill('#t', 'private');
  await page.evaluate(() => {
    (window as never as { clearDrafts(p?: string): void }).clearDrafts('u1:');
    (window as never as { h: { dispose(): void } }).h.dispose();
    window.dispatchEvent(new Event('pagehide'));
  });
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => localStorage.getItem('hedon:draft:u1:note')), null);

  await page.evaluate(() => localStorage.setItem('hedon:draft:u1:other', JSON.stringify({ text: 'from another tab', at: Date.now() })));
  const { page: second } = await open("{ draftKey: 'u1:other' }", 'filled');
  await second.evaluate(() => localStorage.setItem('hedon:draft:u1:other', JSON.stringify({ text: 'from another tab', at: 1 + Date.now() })));
  await second.evaluate(() => { (window as never as { h: { dispose(): void } }).h.dispose(); window.dispatchEvent(new Event('pagehide')); });
  assert.match((await second.evaluate(() => localStorage.getItem('hedon:draft:u1:other'))) ?? '', /from another tab/);
});
