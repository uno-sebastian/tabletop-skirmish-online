import { keep, recall } from '../dom';
import { lessMotion } from '../prefs';

let answer: boolean | undefined, plain: boolean | undefined;

/** Has the player asked for simpler graphics? */
export const simple = (): boolean => (plain ??= recall('graphics') === 'simple');
export function setSimple(on: boolean) { plain = on; keep('graphics', on ? 'simple' : ''); }

/** True when there is no graphics card to draw with, so the processor does it, slowly, or when the player wants it simple. The card is asked about once. */
export function weak(): boolean {
  if (simple()) return true;
  if (answer !== undefined) return answer;
  const gl = document.createElement('canvas').getContext('webgl2'), info = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : '';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return (answer = /swiftshader|llvmpipe|softpipe|basic render/i.test(name));
}

/** Has the player asked for less motion, here or on their device? */
export const calm = () => lessMotion() || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Longest step an animation takes in one frame, in seconds. Slow devices skip ahead instead of playing in slow motion. */
export const STEP = 0.2;
