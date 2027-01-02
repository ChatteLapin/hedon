import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDent, type Dent, type DentStep } from '../src/soft.js';

/** Runs for `secs` at `fps` and returns every depth on the way. */
function run(dent: Dent, secs: number, fps = 60, options: DentStep = { calm: false }): number[] {
  const all: number[] = [];
  for (let i = 0; i < Math.round(secs * fps); i++) {
    dent.step(1 / fps, options);
    all.push(dent.k);
  }
  return all;
}

test('sinks at once, a little more while held, and swings back to exactly 0', () => {
  const dent = createDent();
  dent.press();
  const early = run(dent, 0.25).at(-1)!;
  const late = run(dent, 2).at(-1)!;
  assert.ok(early > 0.6 && early < 0.95, `early ${early}`);
  assert.ok(late > early && late <= 1.01, `late ${late}`);
  dent.release();
  const back = run(dent, 3);
  assert.ok(Math.min(...back) < -0.2, 'swings out');
  assert.ok(Math.min(...back) > -0.8, 'but not wildly');
  assert.equal(dent.k, 0);
});

test('feels the same on a slow and a fast screen', () => {
  const at = (fps: number) => {
    const dent = createDent();
    dent.press();
    const pressed = run(dent, 0.5, fps).at(-1)!;
    dent.release();
    return [pressed, run(dent, 0.2, fps).at(-1)!] as const;
  };
  const [pressed, released] = at(240);
  for (const fps of [20, 30, 60, 120]) {
    const other = at(fps);
    assert.ok(Math.abs(other[0] - pressed) < 0.005, `${fps} fps, pressed: ${other[0]} and ${pressed}`);
    assert.ok(Math.abs(other[1] - released) < 0.01, `${fps} fps, released: ${other[1]} and ${released}`);
  }
});

test('pressed again on the way back: goes on from where it is', () => {
  const dent = createDent();
  dent.press();
  run(dent, 1);
  dent.release();
  run(dent, 0.05);
  const before = dent.k;
  dent.press();
  assert.equal(dent.k, before);
  dent.step(1 / 240, { calm: false });
  assert.ok(Math.abs(dent.k - before) < 0.1, `${before} to ${dent.k}`);
});

test('a second press while held does not make it shallower', () => {
  const dent = createDent();
  dent.press();
  const held = run(dent, 2).at(-1)!;
  dent.press();
  assert.ok(Math.min(...run(dent, 0.5)) >= held - 0.001);
});

test('a tap that ends before the first frame still shows, then comes to rest', () => {
  for (const fps of [30, 60, 120]) {
    const dent = createDent();
    dent.press();
    dent.release();
    assert.equal(dent.down, false);
    assert.equal(dent.step(0, { calm: false }), true, 'the first frame may bring no time at all');
    assert.ok(Math.max(...run(dent, 0.3, fps)) > 0.2, `${fps} fps`);
    run(dent, 2, fps);
    assert.equal(dent.k, 0);
    assert.equal(dent.step(1 / fps, { calm: false }), false);
  }
});

test('calm: no swing, neither in nor out', () => {
  const dent = createDent();
  dent.press();
  const sinking = run(dent, 2, 60, { calm: true });
  sinking.reduce((a, b) => (assert.ok(b >= a - 1e-9), b));
  dent.release();
  assert.ok(Math.min(...run(dent, 2, 60, { calm: true })) >= -0.02);
  assert.equal(dent.k, 0);
});

test('says when nothing moves any more, pressed or not, so that drawing can stop', () => {
  const dent = createDent();
  assert.equal(dent.step(1 / 60, { calm: false }), false);
  const frames = () => {
    for (let i = 1; i <= 1200; i++) if (!dent.step(1 / 60, { calm: false })) return i;
    return Infinity;
  };
  dent.press();
  assert.ok(frames() < 600);
  assert.equal(dent.k, 1);
  assert.equal(dent.step(1 / 60, { calm: false }), false);
  dent.release();
  assert.ok(frames() < 120);
  assert.equal(dent.k, 0);
});

test('long, negative and missing steps, and extreme options, stay within bounds', () => {
  const extremes = [{}, { sink: 1e9, recover: 1e9, wobble: 9 }, { sink: 1e9, recover: 1e9, wobble: 0 }, { sink: 0, recover: -1, wobble: -1 }];
  for (const options of extremes) for (const calm of [false, true]) for (const dt of [0.1, 1 / 60, 1 / 120, 1 / 240]) {
    const dent = createDent(options);
    dent.press();
    for (const odd of [5, -1, NaN, Infinity, 0.1, 0]) dent.step(odd, { calm });
    for (let i = 0; i < 2000; i++) {
      if (i === 1000) dent.release();
      dent.step(dt, { calm });
      assert.ok(Math.abs(dent.k) < 2, `${JSON.stringify(options)}, calm ${calm}, ${dt}: ${dent.k}`);
    }
  }
});

test('runs without a browser, where there is no motion setting to follow', () => {
  const dent = createDent();
  dent.press();
  for (let i = 0; i < 60; i++) dent.step(1 / 60);
  assert.ok(dent.k > 0.7);
});
