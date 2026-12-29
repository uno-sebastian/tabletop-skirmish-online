import { AlwaysStencilFunc, Group, Mesh, MeshBasicMaterial, NotEqualStencilFunc, ReplaceStencilOp, Vector2, type Color } from 'three';

/** Thickness, as a share of the picture's height. */
const WIDE = 0.0045;

/**
 * Lines around miniatures, visible through walls. Each miniature is stamped into the stencil, then drawn again in one
 * colour a little to every side. Only what falls outside the stamp shows. This needs no smooth models or extra passes.
 */
export class Outlines {
  private stamp = new MeshBasicMaterial({ colorWrite: false, depthTest: false, depthWrite: false, transparent: true, stencilWrite: true, stencilRef: 1, stencilFunc: AlwaysStencilFunc, stencilZPass: ReplaceStencilOp });
  private lines: MeshBasicMaterial[][];

  constructor(colors: Color[]) {
    this.lines = colors.map(color => Array.from({ length: 8 }, (_, i) => {
      const m = new MeshBasicMaterial({ color, depthTest: false, depthWrite: false, transparent: true, toneMapped: false, stencilWrite: true, stencilRef: 1, stencilFunc: NotEqualStencilFunc });
      const by = new Vector2(Math.cos((i / 8) * 2 * Math.PI), Math.sin((i / 8) * 2 * Math.PI)).multiplyScalar(WIDE * 2);
      m.onBeforeCompile = s => {
        s.uniforms.by = { value: by };
        // The projection knows the shape of the picture, so lines are equally thick both ways.
        s.vertexShader = `uniform vec2 by;\n${s.vertexShader}`.replace('#include <project_vertex>',
          '#include <project_vertex>\n gl_Position.xy += by * vec2(projectionMatrix[0][0] / projectionMatrix[1][1], 1.0) * gl_Position.w;');
      };
      return m;
    }));
  }

  /** Outlines a miniature in one of the colours, or not at all. */
  set(group: Group, color: number | null) {
    const old = group.userData.outline as Group | undefined;
    if ((old?.userData.color ?? null) === color) return;
    if (old) { group.remove(old); delete group.userData.outline; }
    if (color === null) return;
    const out = new Group(), parts = group.children.filter((c): c is Mesh => c instanceof Mesh && c.visible);
    for (const p of parts) [this.stamp, ...this.lines[color]].forEach((m, i) => {
      const c = new Mesh(p.geometry, m);
      c.position.copy(p.position); c.quaternion.copy(p.quaternion); c.scale.copy(p.scale);
      c.renderOrder = i ? 8 : 7;
      out.add(c);
    });
    out.userData.color = color;
    group.userData.outline = out;
    group.add(out);
  }

  dispose() { this.stamp.dispose(); this.lines.flat().forEach(m => m.dispose()); }
}
