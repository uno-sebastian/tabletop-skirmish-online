let answer: boolean | undefined;

/** True when there is no graphics card to draw with, so the processor does it, slowly. Asked once. */
export function weak(): boolean {
  if (answer !== undefined) return answer;
  const gl = document.createElement('canvas').getContext('webgl2'), info = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : '';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return (answer = /swiftshader|llvmpipe|softpipe|basic render/i.test(name));
}

/** Has the player asked their device for less motion? */
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Longest step an animation takes in one frame, in seconds. Slow devices skip ahead instead of playing in slow motion. */
export const STEP = 0.2;
