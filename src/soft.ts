/** Makes a surface feel soft: it sinks where it is pressed and swings back when let go. The movement is a number, the drawing is GLSL. */

export interface DentOptions {
  /** How fast it sinks. Default 20; higher is firmer. */
  sink?: number;
  /** How fast it comes back. Default 27. */
  recover?: number;
  /** How much it swings when let go: 0 not at all, 1 the most. Default 0.8. */
  wobble?: number;
}

export interface DentStep {
  /** Without swinging. Left out, it follows the setting of the device (`prefers-reduced-motion`). */
  calm?: boolean;
}

export interface Dent {
  /** How deep it is now. 0 at rest, towards 1 while pressed, below 0 while it swings out after being let go. */
  readonly k: number;
  /** Being pressed. */
  readonly down: boolean;
  /** Pressed. While it is still coming back, it sinks from where it is, without a jump. */
  press(): void;
  /** Let go. After a very quick tap it still sinks for a moment first. */
  release(): void;
  /** Moves on by `dt` seconds. False once nothing moves any more: stop drawing until the next press or release. */
  step(dt: number, options?: DentStep): boolean;
}

/** It gives way at once to this depth, then slowly to 1 while held, as a filled thing does. */
const FIRST = 0.72;
const SETTLE_S = 0.9;
/** A page that was away comes back with one long step. More than this is not made up for. */
const LONGEST_S = 0.1;
/** The spring is worked out at least this often, so it feels the same on a slow and a fast screen. */
const RATE = 240;
/** Above this the spring would overshoot from one step to the next at that rate, and soon fly apart. */
const FASTEST = 120;
/** A quick tap can end before the first frame. It still sinks for this long, so that it shows. */
const TAP_S = 0.08;

export function createDent(options: DentOptions = {}): Dent {
  const sink = speed(options.sink, 20);
  const recover = speed(options.recover, 27);
  const wobble = Math.min(0.95, Math.max(0, options.wobble ?? 0.8)); // at 1 it would never stop
  let still: MediaQueryList | null = null;
  let k = 0;
  let v = 0;
  let down = false;
  let held = Infinity; // since the press; nothing has been pressed yet

  return {
    get k() { return k; },
    get down() { return down; },
    press() {
      if (down) return;
      down = true;
      held = 0;
    },
    release() { down = false; },
    step(dt, { calm = reduced() } = {}) {
      const left = Math.min(LONGEST_S, Math.max(0, dt || 0));
      const n = Math.ceil(left * RATE);
      const h = n ? left / n : 0;
      for (let i = 0; i < n; i++) {
        const sinking = down || held < TAP_S;
        const w = sinking ? sink : recover;
        const damping = calm ? 1 : sinking ? 0.85 : 1 - wobble;
        held += h;
        const goal = sinking ? FIRST + (1 - FIRST) * (1 - Math.exp(-held / SETTLE_S)) : 0;
        v += (w * w * (goal - k) - 2 * damping * w * v) * h;
        k += v * h;
      }
      if (!down && held < TAP_S) return true;
      const end = down ? 1 : 0;
      const near = down ? 0.002 : 0.004; // of the depth: below what can be seen
      if (Math.abs(k - end) < near && Math.abs(v) < 0.12) {
        k = end;
        v = 0;
        if (down) held = Infinity;
        return false;
      }
      return true;
    },
  };

  function reduced(): boolean {
    still ??= globalThis.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;
    return still?.matches ?? false;
  }
}

function speed(value: number | undefined, fallback: number): number {
  return Math.min(FASTEST, Math.max(1, value ?? fallback));
}

/**
 * GLSL functions that draw a dent, for WebGL 1 and 2. Put the text in a shader before `main`; they take everything as arguments and declare nothing else.
 *
 * - `at`: the pressed point (xyz) and how wide the dent is (w), in the space of the vertices
 * - `by`: the direction of the press, of length 1 (xyz), and how deep it goes (w): the depth you chose times `k`
 *
 * Vertex shader: `dentPosition(p, n, at, by)`, `dentNormal(p, n, at, by)` and `dentShare(p, at, by)`, the last to hand on in a varying.
 * Fragment shader: `dentShade(color, share)`.
 *
 * A depth of 0 changes nothing. `DENT_BULGE`, `DENT_TILT` and `DENT_DARK` can be defined before the text.
 */
export const dentGLSL = /* glsl */ `
#ifndef DENT_BULGE
#define DENT_BULGE 0.9
#endif
#ifndef DENT_TILT
#define DENT_TILT 3.4
#endif
#ifndef DENT_DARK
#define DENT_DARK vec3(0.5, 0.6, 0.63)
#endif
vec3 dentAway(vec3 p, vec4 at, vec4 by) {
  vec3 q = (p - at.xyz) / max(at.w, 1e-5);
  return q - by.xyz * dot(q, by.xyz) * 0.5;
}
float dentShare(vec3 p, vec4 at, vec4 by) {
  if (by.w == 0.0) return 0.0;
  vec3 q = dentAway(p, at, by);
  return by.w / max(at.w, 1e-5) * exp(-dot(q, q));
}
vec3 dentPosition(vec3 p, vec3 n, vec4 at, vec4 by) {
  if (by.w == 0.0) return p;
  vec3 q = dentAway(p, at, by);
  float g = by.w * exp(-dot(q, q));
  return p + by.xyz * g + n * g * dot(q, q) * DENT_BULGE;
}
vec3 dentNormal(vec3 p, vec3 n, vec4 at, vec4 by) {
  if (by.w == 0.0) return n;
  return normalize(n + dentAway(p, at, by) * DENT_TILT * dentShare(p, at, by) * dot(by.xyz, n));
}
vec3 dentShade(vec3 color, float share) {
  return color * (1.0 - clamp(share, -0.1, 1.0) * DENT_DARK);
}
`;
