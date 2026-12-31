import { InstancedMesh, Mesh, Vector3, type Object3D } from 'three';

/**
 * How high a model reaches at each point of a grid, or 0 where there is nothing. The first point is at `x`, `z` in the world, and there
 * are `nx` by `nz` of them, `step` apart. It goes through the triangles once, which is far quicker than a ray for every point.
 */
export function tops(model: Object3D, x: number, z: number, nx: number, nz: number, step: number): Float32Array {
  const out = new Float32Array(nx * nz), v = new Vector3();
  model.updateWorldMatrix(true, true);
  model.traverse(o => {
    if (!(o instanceof Mesh) || o instanceof InstancedMesh) return;
    const at = o.geometry.getAttribute('position'), index = o.geometry.index, n = index ? index.count : at.count, p = new Float32Array(at.count * 3);
    for (let i = 0; i < at.count; i++) v.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld).toArray(p, i * 3);
    // Only faces that point up count. In a mirrored model their corners go around the other way.
    const way = o.matrixWorld.determinant() < 0 ? -1 : 1;
    for (let i = 0; i < n; i += 3) {
      const [a, b, c] = [i, i + 1, i + 2].map(k => (index ? index.getX(k) : k) * 3);
      const ax = p[a], az = p[a + 2], bx = p[b], bz = p[b + 2], cx = p[c], cz = p[c + 2];
      const area = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      if (area * way < 1e-9) continue;
      const c0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - x) / step)), c1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, cx) - x) / step));
      const r0 = Math.max(0, Math.ceil((Math.min(az, bz, cz) - z) / step)), r1 = Math.min(nz - 1, Math.floor((Math.max(az, bz, cz) - z) / step));
      for (let r = r0; r <= r1; r++) for (let k = c0; k <= c1; k++) {
        const px = x + k * step, pz = z + r * step;
        const u = ((bz - pz) * (cx - px) - (bx - px) * (cz - pz)) / area, w = ((cz - pz) * (ax - px) - (cx - px) * (az - pz)) / area, t = 1 - u - w;
        if (u < -1e-6 || w < -1e-6 || t < -1e-6) continue;
        out[r * nx + k] = Math.max(out[r * nx + k], u * p[a + 1] + w * p[b + 1] + t * p[c + 1]);
      }
    }
  });
  return out;
}
