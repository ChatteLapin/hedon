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
export declare function createDent(options?: DentOptions): Dent;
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
export declare const dentGLSL = "\n#ifndef DENT_BULGE\n#define DENT_BULGE 0.9\n#endif\n#ifndef DENT_TILT\n#define DENT_TILT 3.4\n#endif\n#ifndef DENT_DARK\n#define DENT_DARK vec3(0.5, 0.6, 0.63)\n#endif\nvec3 dentAway(vec3 p, vec4 at, vec4 by) {\n  vec3 q = (p - at.xyz) / max(at.w, 1e-5);\n  return q - by.xyz * dot(q, by.xyz) * 0.5;\n}\nfloat dentShare(vec3 p, vec4 at, vec4 by) {\n  if (by.w == 0.0) return 0.0;\n  vec3 q = dentAway(p, at, by);\n  return by.w / max(at.w, 1e-5) * exp(-dot(q, q));\n}\nvec3 dentPosition(vec3 p, vec3 n, vec4 at, vec4 by) {\n  if (by.w == 0.0) return p;\n  vec3 q = dentAway(p, at, by);\n  float g = by.w * exp(-dot(q, q));\n  return p + by.xyz * g + n * g * dot(q, q) * DENT_BULGE;\n}\nvec3 dentNormal(vec3 p, vec3 n, vec4 at, vec4 by) {\n  if (by.w == 0.0) return n;\n  return normalize(n + dentAway(p, at, by) * DENT_TILT * dentShare(p, at, by) * dot(by.xyz, n));\n}\nvec3 dentShade(vec3 color, float share) {\n  return color * (1.0 - clamp(share, -0.1, 1.0) * DENT_DARK);\n}\n";
