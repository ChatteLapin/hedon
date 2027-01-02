// Real browser. BROWSER=webkit runs the same tests on Safari's engine.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium, webkit, type Browser, type Page } from 'playwright';

const DIST = join(import.meta.dirname, '../../dist');
const SAFARI = process.env['BROWSER'] === 'webkit';
let browser: Browser;
const WEBKIT_PATH = SAFARI ? process.env['HEDON_WEBKIT'] : undefined;
before(async () => { browser = await (SAFARI ? webkit : chromium).launch(WEBKIT_PATH ? { executablePath: WEBKIT_PATH } : {}); });
after(() => browser?.close());

/** `press` is JavaScript for the button. What it returns is the answer. The address is https, which the clipboard needs. */
async function open(press: string, address = 'https://parts.test/'): Promise<{ page: Page; go: () => Promise<unknown>; errors: string[] }> {
  const context = await browser.newContext(SAFARI ? {} : { permissions: ['clipboard-read', 'clipboard-write'] }); // naming only one denies the other
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route(`${address}**`, (route) => new URL(route.request().url()).pathname === '/'
    ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="en"><meta charset="utf-8"><body><button>Give</button><script type="module">
        import * as give from '/give.js';
        window.give = give;
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const draw = async (ms = 0) => {
          const canvas = Object.assign(document.createElement('canvas'), { width: 3, height: 2 });
          canvas.getContext('2d').fillRect(0, 0, 3, 2);
          await sleep(ms);
          return new Promise((r) => canvas.toBlob(r, 'image/png'));
        };
        const ready = await draw();
        document.querySelector('button').onclick = async () => {
          try { window.answer = { result: await (async () => { ${press} })() }; } catch (error) { window.answer = { result: 'threw ' + error.message }; }
        };
        window.up = true;
      </script></body></html>` })
    : route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: readFileSync(join(DIST, new URL(route.request().url()).pathname), 'utf8') }));
  await page.goto(address);
  await page.waitForFunction(() => 'up' in window);
  const go = async () => {
    await page.evaluate(() => { delete (window as { answer?: unknown }).answer; });
    await page.click('button');
    await page.waitForFunction(() => 'answer' in window);
    return page.evaluate(() => (window as never as { answer: { result: unknown } }).answer.result);
  };
  return { page, go, errors };
}

const width = (page: Page) => page.evaluate(async () => {
  const [item] = await navigator.clipboard.read();
  return (await createImageBitmap(await item!.getType('image/png'))).width;
});

test('copies text', async () => {
  const { page, go } = await open(`return give.copyText('表\\n1');`);
  assert.equal(await go(), 'done');
  if (!SAFARI) assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '表\n1');
  await page.context().close();
});

test('copies an image that is ready, and one that is still being made', async () => {
  for (const image of ['ready', 'draw(1500)']) {
    const { page, go, errors } = await open(`return give.copyImage(${image});`);
    assert.equal(await go(), 'done', image);
    if (!SAFARI) assert.equal(await width(page), 3);
    assert.deepEqual(errors, []);
    await page.context().close();
  }
});

test('an image that cannot be made: its own error, and nothing unhandled', async () => {
  const { page, go, errors } = await open(`return give.copyImage(sleep(50).then(() => { throw new Error('no table'); }));`);
  assert.equal(await go(), 'threw no table');
  assert.deepEqual(errors, []);
  await page.context().close();
});

test('refused by the browser: it says so at once, also when the image fails later', async () => {
  const { page, go, errors } = await open(`
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async () => { throw new DOMException('', 'NotAllowedError'); }, writeText: async () => { throw new DOMException('', 'NotAllowedError'); } } });
    const late = sleep(100).then(() => { throw new Error('late'); });
    const answers = [await give.copyImage(late), await give.copyText('a'), await give.copyImage(new Promise(() => {}))]; // the last one is never made
    await sleep(200);
    return answers.join();`);
  assert.equal(await go(), 'denied,denied,denied');
  assert.deepEqual(errors, []);
  await page.context().close();
});

test('no clipboard here: an image that fails later is not reported as unhandled', async () => {
  const { page, go, errors } = await open(`
    const result = await give.copyImage(sleep(50).then(() => { throw new Error('late'); }));
    await sleep(200);
    return result;`, 'http://parts.test/');
  assert.equal(await go(), 'unavailable');
  assert.deepEqual(errors, []);
  await page.context().close();
});

test('outside https there is no clipboard: it can be asked beforehand', async () => {
  const { page, go } = await open(`return [give.canCopy('text'), give.canCopy('image'), await give.copyText('a'), await give.copyImage(ready)].join();`, 'http://parts.test/');
  assert.equal(await go(), 'false,false,unavailable,unavailable');
  await page.context().close();
  const safe = await open(`return [give.canCopy('text'), give.canCopy('image')].join();`);
  assert.equal(await safe.go(), 'true,true');
  await safe.page.context().close();
});

/** A share menu that ends as told. Headless browsers have none. */
const menu = (end: string, takesFiles = true) => `
  window.shared = [];
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d) => !d.files || ${takesFiles} });
  Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => { window.shared.push(d.files?.[0]?.name ?? d.text); ${end} } });`;

test('share menu: taken, closed, pressed twice, refused, broken', async () => {
  const error = (name: string) => `throw new DOMException('', '${name}');`;
  for (const [end, result] of [['', 'done'], [error('AbortError'), 'cancelled'], [error('InvalidStateError'), 'cancelled'], [error('NotAllowedError'), 'denied'], [error('DataError'), 'failed']] as const) {
    const { page, go } = await open(`${menu(end)} return (await give.share({ files: [new File([ready], 'table.png', { type: 'image/png' })] })) + ' ' + window.shared;`);
    assert.equal(await go(), `${result} table.png`);
    await page.context().close();
  }
});

test('share menu: can be asked for each kind beforehand', async () => {
  const ask = `[give.canShare('text'), give.canShare('image'), await give.share({ files: [new File([ready], 'a.png', { type: 'image/png' })] }), window.shared.length].join()`;
  const noFiles = await open(`${menu('', false)} return ${ask};`);
  assert.equal(await noFiles.go(), 'true,false,unavailable,0');
  await noFiles.page.context().close();
  // an older browser: share() for links, and no canShare()
  const old = await open(`${menu('')} Object.defineProperty(navigator, 'canShare', { configurable: true, value: undefined }); return ${ask};`);
  assert.equal(await old.go(), 'true,false,unavailable,0');
  await old.page.context().close();
  const none = await open(`window.shared = []; Object.defineProperty(navigator, 'share', { configurable: true, value: undefined }); return ${ask};`);
  assert.equal(await none.go(), 'false,false,unavailable,0');
  await none.page.context().close();
});

test('saves text and images under the name given, and the page stays', async () => {
  for (const [content, name, size] of [[`'a,b\\n1,2'`, '表.csv', 7], ['ready', 'table.png', 20]] as const) {
    const { page, go, errors } = await open(`give.save(${content}, '${name}'); return 'on';`);
    const [download] = await Promise.all([page.waitForEvent('download'), go()]);
    assert.equal(download.suggestedFilename(), name);
    const saved = await readFile(await download.path());
    assert.ok(saved.length >= size, String(saved.length));
    if (name.endsWith('.csv')) assert.equal(saved.toString(), 'a,b\n1,2');
    assert.equal(page.url(), 'https://parts.test/');
    assert.deepEqual(errors, []);
    await page.context().close();
  }
});
