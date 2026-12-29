"""Draws OBJ or STL files to a PNG, one per row: front, right side, top, and from above at an angle.

    python scripts/models/render.py out.png file [file ...] [--up z]

`--up z` is for STLs that haven't been converted. Needs: numpy
"""
import argparse, struct, zlib
from pathlib import Path
import numpy as np
from convert import read_stl, upright

N = 420


def load(p, up):
    if p.suffix.lower() == '.stl':
        v, f = read_stl(p)
        return upright(v, up, 0), f
    rows = [l.split() for l in p.read_text().splitlines()]
    return np.array([r[1:4] for r in rows if r and r[0] == 'v'], 'f8'), np.array([[c.split('/')[0] for c in r[1:4]] for r in rows if r and r[0] == 'f'], 'i8') - 1


def view(p, n, right, up, ppm, mid):
    r, u = np.array(right, 'f8'), np.array(up, 'f8')
    r /= np.linalg.norm(r)
    u -= r * (u @ r)
    u /= np.linalg.norm(u)
    to = np.cross(r, u)
    q = p - mid
    x, y, z = (q @ r * ppm + N / 2).astype(int), (N / 2 - q @ u * ppm).astype(int), q @ to
    light = r * .4 + u * .5 + to * .75
    s = np.clip(n @ (light / np.linalg.norm(light)), 0, 1) * 190 + 55
    ok = (x >= 0) & (x < N) & (y >= 0) & (y < N) & (n @ to > 0)
    x, y, z, s = x[ok], y[ok], z[ok], s[ok]
    o, im = np.argsort(z, kind='stable'), np.full((N, N), 20, np.uint8)
    im[y[o], x[o]] = s[o]
    im[:, -1] = 255
    return im


def row(p, up):
    v, f = load(p, up)
    t = v[f]
    c = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    a = np.linalg.norm(c, axis=1) / 2
    n, lo, hi, g = c / np.maximum(2 * a[:, None], 1e-20), v.min(0), v.max(0), np.random.default_rng(0)
    ppm = (N - 20) / np.linalg.norm(hi - lo)
    i = np.repeat(np.arange(len(f)), np.maximum(1, np.ceil(a * ppm * ppm * 3).astype(int)))
    r, s = np.sqrt(g.random((len(i), 1))), g.random((len(i), 1))
    pts = t[i, 0] * (1 - r) + t[i, 1] * r * (1 - s) + t[i, 2] * r * s
    print(f'{p.name}: {len(f)} triangles, W x H x D {(hi - lo).round(1)}')
    return np.hstack([view(pts, n[i], a, b, ppm, (lo + hi) / 2) for a, b in (((1, 0, 0), (0, 1, 0)), ((0, 0, -1), (0, 1, 0)), ((1, 0, 0), (0, 0, -1)), ((1, 0, -1), (-.5, 1, -.5)))])


ap = argparse.ArgumentParser()
ap.add_argument('out', type=Path)
ap.add_argument('files', type=Path, nargs='+')
ap.add_argument('--up', default='z', choices='xyz')
o = ap.parse_args()
im = np.vstack([row(p, o.up) for p in o.files])
part = lambda k, d: struct.pack('>I', len(d)) + k + d + struct.pack('>I', zlib.crc32(k + d))
o.out.write_bytes(b'\x89PNG\r\n\x1a\n' + part(b'IHDR', struct.pack('>IIBBBBB', im.shape[1], im.shape[0], 8, 0, 0, 0, 0))
                  + part(b'IDAT', zlib.compress(b''.join(b'\0' + r.tobytes() for r in im))) + part(b'IEND', b''))
