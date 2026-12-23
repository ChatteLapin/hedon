import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitCount } from '../src/fit.js';

// Items of 32 that cover each other by 8: 32, 56, 80, 104, 128 …
const row = { size: 32, overlap: 8, moreWidth: 30 };

test('everything fits: all of them and no "+N", even when "+N" would not have fitted', () => {
  assert.deepEqual(fitCount({ ...row, width: 128, count: 5 }), { shown: 5, more: 0 });
});

test('one pixel short: room for "+N" comes first', () => {
  assert.deepEqual(fitCount({ ...row, width: 127, count: 5 }), { shown: 3, more: 2 }); // 80 + 30
  assert.deepEqual(fitCount({ ...row, width: 109, count: 5 }), { shown: 2, more: 3 });
});

test('only "+N", then nothing', () => {
  assert.deepEqual(fitCount({ ...row, width: 61, count: 5 }), { shown: 0, more: 5 });
  assert.deepEqual(fitCount({ ...row, width: 30, count: 5 }), { shown: 0, more: 5 });
  assert.deepEqual(fitCount({ ...row, width: 29, count: 5 }), { shown: 0, more: 0 });
});

test('"+N" covers the last item, or keeps a gap to it, but alone it takes its own width', () => {
  const over = { ...row, moreWidth: 32, moreOverlap: 8 };
  assert.deepEqual(fitCount({ ...over, width: 56, count: 5 }), { shown: 1, more: 4 }); // 32 + 24
  assert.deepEqual(fitCount({ ...over, width: 32, count: 5 }), { shown: 0, more: 5 });
  assert.deepEqual(fitCount({ ...over, width: 28, count: 5 }), { shown: 0, more: 0 });
  const gap = { ...row, moreWidth: 32, moreOverlap: -4 };
  assert.deepEqual(fitCount({ ...gap, width: 67, count: 5 }), { shown: 0, more: 5 });
  assert.deepEqual(fitCount({ ...gap, width: 68, count: 5 }), { shown: 1, more: 4 });
});

test('the width of "+N" follows its digits', () => {
  const moreWidth = (n: number) => (n > 9 ? 40 : 30);
  // 3 shown leaves +9 (80 + 30); with one more item it is +10 and needs 40
  assert.deepEqual(fitCount({ ...row, moreWidth, width: 110, count: 12 }), { shown: 3, more: 9 });
  assert.deepEqual(fitCount({ ...row, moreWidth, width: 110, count: 13 }), { shown: 2, more: 11 });
});

test('a gap instead of an overlap, and fractions that add up exactly', () => {
  assert.deepEqual(fitCount({ width: 104, count: 3, size: 32, overlap: -4, moreWidth: 30 }), { shown: 3, more: 0 });
  assert.deepEqual(fitCount({ width: 0.3, count: 3, size: 0.1, moreWidth: 1 }), { shown: 3, more: 0 });
});

test('nothing to show, not measured yet, or items right on top of each other', () => {
  assert.deepEqual(fitCount({ ...row, width: 100, count: 0 }), { shown: 0, more: 0 });
  assert.deepEqual(fitCount({ ...row, width: 0, count: 5 }), { shown: 0, more: 0 });
  assert.deepEqual(fitCount({ ...row, width: NaN, count: 5 }), { shown: 0, more: 0 });
  assert.deepEqual(fitCount({ ...row, overlap: 40, width: 32, count: 5 }), { shown: 5, more: 0 });
});

test('the answer always fits, and one more item never would', () => {
  const moreWidth = (n: number) => 14 + 8 * String(n).length;
  const used = (shown: number, more: number) => (shown ? 32 + (shown - 1) * 24 : 0) + (more ? moreWidth(more) : 0);
  for (let count = 1; count <= 120; count += 7) {
    for (let width = 1; width <= 700; width += 3) {
      const { shown, more } = fitCount({ width, count, size: 32, overlap: 8, moreWidth });
      const what = `width ${width}, count ${count}: ${shown} +${more}`;
      assert.ok(used(shown, more) <= width + 0.01, what);
      if (more) assert.equal(shown + more, count, what);
      if (shown < count) assert.ok(used(shown + 1, count - shown - 1) > width, what);
    }
  }
});
