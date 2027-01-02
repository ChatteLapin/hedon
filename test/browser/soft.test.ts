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

type Soft = typeof import('../../src/soft.js');
interface Win { soft: Soft }

async function open(reducedMotion: 'reduce' | 'no-preference' = 'no-preference'): Promise<Page> {
  const page = await browser.newPage({ reducedMotion });
  await page.route('http://parts.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="en"><meta charset="utf-8"><body><script type="module">
        import * as soft from '/soft.js';
        window.soft = soft;
      </script></body></html>` });
    }
    return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: readFileSync(join(DIST, path), 'utf8') });
  });
  await page.goto('http://parts.test/');
  await page.waitForFunction(() => (window as never as Win).soft);
  return page;
}

test('follows the motion setting of the device unless told otherwise', async () => {
  const lowest = async (setting: 'reduce' | 'no-preference', calm?: boolean) => {
    const page = await open(setting);
    const low = await page.evaluate((asked) => {
      const dent = (window as never as Win).soft.createDent();
      const options = asked === null ? {} : { calm: asked };
      dent.press();
      for (let i = 0; i < 60; i++) dent.step(1 / 60, options);
      dent.release();
      let least = 0;
      for (let i = 0; i < 120; i++) { dent.step(1 / 60, options); least = Math.min(least, dent.k); }
      return least;
    }, calm ?? null);
    await page.close();
    return low;
  };
  assert.ok(await lowest('no-preference') < -0.2);
  assert.ok(await lowest('reduce') > -0.02);
  assert.ok(await lowest('reduce', false) < -0.2);
});

/**
 * Draws a flat sheet, seen from the front and pressed away from the viewer in the middle, and reads it back.
 * Red: the shaded colour. Green: how far it moved back. Blue: how far the normal leans to the right.
 */
async function draw(page: Page, version: 'webgl' | 'webgl2', depth: number | null): Promise<(x: number, y: number) => number[]> {
  const size = 64;
  const pixels = await page.evaluate(({ version, depth, size }) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const gl = canvas.getContext(version, { antialias: false, preserveDrawingBuffer: true }) as WebGLRenderingContext | null;
    if (!gl) throw new Error(`no ${version}`);
    const two = version === 'webgl2';
    const glsl = depth === null ? '' : (window as never as Win).soft.dentGLSL;
    const vertex = `${two ? '#version 300 es\n#define attribute in\n#define varying out\n' : ''}
      attribute vec2 a; varying float share; varying vec3 moved; varying vec3 leaning; uniform vec4 at; uniform vec4 by;
      ${glsl}
      void main() {
        vec3 p = vec3(a, 0.0), n = vec3(0.0, 0.0, 1.0);
        ${depth === null ? 'share = 0.0; moved = p; leaning = n;' : 'share = dentShare(p, at, by); moved = dentPosition(p, n, at, by); leaning = dentNormal(p, n, at, by);'}
        gl_Position = vec4(a, 0.0, 1.0);
      }`;
    const fragment = `${two ? '#version 300 es\n#define varying in\n' : ''}precision highp float;
      varying float share; varying vec3 moved; varying vec3 leaning; ${two ? 'out vec4 result;' : ''}
      ${glsl}
      void main() {
        vec3 color = ${depth === null ? 'vec3(0.8)' : 'dentShade(vec3(0.8), share)'};
        ${two ? 'result' : 'gl_FragColor'} = vec4(color.r, 0.5 - moved.z, 0.5 + leaning.x * 0.5, 1.0);
      }`;
    const program = gl.createProgram()!;
    for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'not compiled');
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'not linked');
    gl.useProgram(program);
    const points: number[] = [];
    const n = 32;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (const [i, j] of [[0, 0], [1, 0], [0, 1], [0, 1], [1, 0], [1, 1]] as const) points.push(((x + i) / n) * 2 - 1, ((y + j) / n) * 2 - 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
    const place = gl.getAttribLocation(program, 'a');
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, 2, gl.FLOAT, false, 0, 0);
    gl.uniform4f(gl.getUniformLocation(program, 'at'), 0, 0, 0, 0.3);
    gl.uniform4f(gl.getUniformLocation(program, 'by'), 0, 0, -1, depth ?? 0);
    gl.drawArrays(gl.TRIANGLES, 0, points.length / 2);
    const out = new Uint8Array(size * size * 4);
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return [...out];
  }, { version, depth, size });
  return (x, y) => pixels.slice((y * size + x) * 4, (y * size + x) * 4 + 3);
}

for (const version of ['webgl', 'webgl2'] as const) {
  test(`${version}: the pressed place sinks, leans and darkens; the rest and a depth of 0 stay as they were`, async () => {
    const page = await open();
    const [plain, flat, pressed] = [await draw(page, version, null), await draw(page, version, 0), await draw(page, version, 0.2)];
    for (let y = 0; y < 64; y += 3) for (let x = 0; x < 64; x += 3) assert.deepEqual(flat(x, y), plain(x, y), `depth 0 at ${x}, ${y}`);
    assert.deepEqual(pressed(1, 1), plain(1, 1), 'far away');
    const [red, green] = pressed(32, 32) as [number, number];
    assert.ok(red < plain(32, 32)[0]! - 30, `darker: ${red}`);
    assert.ok(green > plain(32, 32)[1]! + 40, `further back: ${green}`);
    assert.ok(pressed(24, 32)[2]! > plain(24, 32)[2]! + 10, 'the left side of the dent faces right');
    assert.ok(pressed(40, 32)[2]! < plain(40, 32)[2]! - 10, 'the right side faces left');
    await page.close();
  });
}
