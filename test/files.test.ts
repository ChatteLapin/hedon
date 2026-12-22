import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkFiles } from '../src/files.js';

const file = (name: string, type = '', size = 1) => new File([new Uint8Array(size)], name, { type });
const reasons = (files: File[], rules: Parameters<typeof checkFiles>[1]) => checkFiles(files, rules).rejected.map((r) => r.reason);

test('type: by MIME type, by any image, or by extension when the browser gives no type', () => {
  const rules = { accept: ['image/*', '.VRM'], maxFiles: 9 };
  assert.deepEqual(reasons([file('a.png', 'image/png'), file('b.vrm'), file('c.JPG', 'IMAGE/JPEG')], rules), []);
  assert.deepEqual(reasons([file('a.pdf', 'application/pdf'), file('vrm'), file('image.png.exe')], rules), ['type', 'type', 'type']);
  assert.deepEqual(reasons([file('a.png', 'image/png')], { accept: ['image/jpeg'] }), ['type']);
  assert.deepEqual(reasons([file('anything')], {}), []);
});

test('size: the limit itself is fine, an empty file is not', () => {
  assert.deepEqual(reasons([file('a', '', 10), file('b', '', 11), file('c', '', 0)], { maxBytes: 10, maxFiles: 9 }), ['size', 'empty']);
});

test('count: takes the first ones; rejected files do not use up a place', () => {
  const r = checkFiles([file('big', '', 5), file('a'), file('b')], { maxBytes: 2 });
  assert.deepEqual(r.accepted.map((f) => f.name), ['a']);
  assert.deepEqual(r.rejected, [{ name: 'big', reason: 'size' }, { name: 'b', reason: 'count' }]);
});
