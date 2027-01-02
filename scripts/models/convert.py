"""Turns downloaded STL files into the small OBJ files the game loads. Settings: src/models/sources.json.

    python scripts/models/convert.py <folder with the STLs> [key ...] [--out folder]

Writes millimetres, Y up, front +Z, lowest point at y = 0. Minis get their origin between the feet, terrain in the middle of
its outline. Needs: numpy scipy pymeshlab fast-simplification
"""
import argparse, json
from pathlib import Path
import numpy as np
from scipy.spatial import cKDTree

ROOT = Path(__file__).resolve().parents[2]


def read_stl(p):
    n = int(np.fromfile(p, '<u4', 1, offset=80)[0])
    if p.stat().st_size == 84 + 50 * n:
        raw = np.fromfile(p, np.dtype([('n', '<f4', 3), ('v', '<f4', (3, 3)), ('a', '<u2')]), n, offset=84)['v'].reshape(-1, 3) + np.float32(0)
    else:
        # Most of dutchmogul's files are the text kind.
        rows = [l.split()[1:4] for l in p.read_bytes().splitlines() if l.lstrip().startswith(b'vertex')]
        if not rows or len(rows) % 3:
            raise SystemExit(f'{p.name}: not a complete STL')
        raw = np.array(rows).astype('f4') + np.float32(0)
    if not np.isfinite(raw).all():
        raise SystemExit(f'{p.name}: broken coordinates')
    # Corners shared by several triangles become one point, or nothing can be simplified.
    _, first, inv = np.unique(np.ascontiguousarray(raw).view('V12').ravel(), return_index=True, return_inverse=True)
    return raw[first].astype('f8'), tidy(inv.reshape(-1, 3))


def tidy(f):
    return f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]


def upright(v, up, turn):
    v = {'z': lambda: np.c_[v[:, 0], v[:, 2], -v[:, 1]], 'y': lambda: v.copy(), 'x': lambda: np.c_[-v[:, 1], v[:, 0], v[:, 2]]}[up]()
    a = np.radians(turn)
    return np.c_[v[:, 0] * np.cos(a) + v[:, 2] * np.sin(a), v[:, 1] - v[:, 1].min(), v[:, 2] * np.cos(a) - v[:, 0] * np.sin(a)]


def slice_base(v, f, cut):
    """Drops everything below `cut`. The hole this leaves is under the feet, on the game's own base."""
    if cut <= 0:
        return v, f
    f = f[(v[f][:, :, 1] > cut).any(1)]
    v = np.c_[v[:, 0], np.maximum(v[:, 1], cut) - cut, v[:, 2]]
    return used(v, f)


def used(v, f):
    u, inv = np.unique(f, return_inverse=True)
    return v[u], inv.reshape(-1, 3)


def slabs(v, f, ranges):
    """Cuts one model into several, each with its range on the x axis."""
    x = v[f][:, :, 0].mean(1)
    return [(name, *used(v, f[(x > lo) & (x < hi)])) for name, (lo, hi) in ranges.items()]


def pile(parts, top):
    """Puts parts on top of each other as one model, and presses whatever sticks out above `top` flat."""
    vs, fs, n = [], [], 0
    for v, f, y in parts:
        vs.append(v + [0, y, 0])
        fs.append(f + n)
        n += len(v)
    v = np.vstack(vs)
    return np.c_[v[:, 0], np.minimum(v[:, 1], top), v[:, 2]], np.vstack(fs)


def assemble(parts):
    """Puts a kit together: turns each part around its `pivot` and moves that point to `at`. Angles in degrees, pitch first."""
    vs, fs, n = [], [], 0
    for v, f, how in parts:
        p, y = np.radians(how.get('pitch', 0)), np.radians(how.get('yaw', 0))
        q = v - how['pivot']
        q = np.c_[q[:, 0], q[:, 1] * np.cos(p) + q[:, 2] * np.sin(p), q[:, 2] * np.cos(p) - q[:, 1] * np.sin(p)]
        vs.append(np.c_[q[:, 0] * np.cos(y) + q[:, 2] * np.sin(y), q[:, 1], q[:, 2] * np.cos(y) - q[:, 0] * np.sin(y)] + how['at'])
        fs.append(f + n)
        n += len(v)
    return np.vstack(vs), np.vstack(fs)


def shrink(v, f, want, careful, flat):
    if len(f) <= want:
        return v, f
    if careful:
        # The other tool stalls on some minis and on brickwork, and eats thin parts.
        import pymeshlab
        ms = pymeshlab.MeshSet()
        ms.add_mesh(pymeshlab.Mesh(v, f))
        ms.meshing_decimation_quadric_edge_collapse(targetfacenum=want, preservenormal=True, qualitythr=.3, optimalplacement=True, planarquadric=flat)
        return ms.current_mesh().vertex_matrix(), ms.current_mesh().face_matrix()
    import fast_simplification as fs
    w, g = v.astype('f4'), f.astype('i4')
    for agg in (5, 6, 7, 7, 8, 8, 9):
        if len(g) > want * 1.03:
            w, g = fs.simplify(w, g, target_count=want, agg=agg)
    # It gets stuck on pieces made of very many small parts, such as the needles of a tree.
    return shrink(w.astype('f8'), tidy(g), want, True, flat) if len(g) > want * 1.1 else (w.astype('f8'), g)


def sample(v, f, n):
    t, g = v[f], np.random.default_rng(0)
    a = np.linalg.norm(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]), axis=1)
    i, r, s = g.choice(len(f), n, p=a / a.sum()), np.sqrt(g.random((n, 1))), g.random((n, 1))
    return t[i, 0] * (1 - r) + t[i, 1] * r * (1 - s) + t[i, 2] * r * s


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('folder', type=Path)
    ap.add_argument('keys', nargs='*')
    ap.add_argument('--out', type=Path, default=ROOT / 'src/models')
    o = ap.parse_args()
    for m in json.loads((ROOT / 'src/models/sources.json').read_text('utf8'))['models']:
        if 'files' not in m or (o.keys and m['key'] not in o.keys):
            continue
        mini, ready = 'unit' in m, []
        for stl, name in m['files'].items():
            hits = [p for p in o.folder.rglob('*') if p.name.lower() == stl.lower()]
            if len(hits) != 1:
                print(f"{m['key']}: {stl} {'is missing' if not hits else 'is there more than once'}, skipped")
                continue
            v, f = read_stl(hits[0])
            ready.append((name, *slice_base(upright(v, m['up'], m['turn']), f, m.get('cuts', {}).get(name, m['cut']))))
        if 'stack' in m and len(ready) == len(m['files']):
            part = {name: (v, f) for name, v, f in ready}
            ready = [(m['stack']['name'], *pile([(*part[n], y) for n, y in m['stack']['parts']], m['stack']['top']))]
        if 'join' in m:
            if len(ready) < len(m['files']):
                continue
            cut = m.get('pieces', {})
            ready = [p for name, v, f in ready for p in (slabs(v, f, cut[name]) if name in cut else [(name, v, f)])]
            ready = [(m['join']['name'], *assemble([(v, f, m['join']['parts'][name]) for name, v, f in ready]))]
        if 'split' in m and ready:
            ready = slabs(*ready[0][1:], m['split'])
        if not ready:
            continue
        k = m['height'] / max(np.ptp(v[:, 1]) for _, v, _ in ready) if 'height' in m else m['scale']
        for name, v, f in ready:
            v = v * k
            low = v if not mini else v[v[:, 1] > v[:, 1].max() * .6] if m.get('hovers') else v[v[:, 1] < v[:, 1].min() + 1.5]
            mid = (low.min(0) + low.max(0)) / 2
            v = v - [mid[0], v[:, 1].min(), mid[2]]
            w, g = shrink(v, f, m['tris'], mini or m['kind'] in ('ruin', 'tower', 'mines', 'block', 'high'), not mini)
            w[:, 1] -= w[:, 1].min()
            u, inv = np.unique(tidy(g), return_inverse=True)
            w, g = w[u].round(3), inv.reshape(-1, 3)
            off = cKDTree(sample(w, g, 400000)).query(sample(v, f, 80000))[0]
            p = o.out / f'{name}.obj'
            p.parent.mkdir(parents=True, exist_ok=True)
            with open(p, 'w', newline='\n') as h:
                h.write(f"# {m['title'].encode('ascii', 'ignore').decode()} by {m.get('maker', 'dutchmogul')}, https://www.thingiverse.com/thing:{m['thing']}, CC {m['license']} 4.0.\n")
                h.write(f'# Changed: turned, scaled by {k:.3f}, simplified from {len(f)} triangles. Millimetres, Y up, front +Z.\n')
                h.write(''.join('v %.3f %.3f %.3f\n' % tuple(r) for r in w) + ''.join('f %d %d %d\n' % tuple(r) for r in g + 1))
            size = np.ptp(w, 0)
            print(f"{name}: {len(f)} -> {len(g)} triangles, {p.stat().st_size // 1024} KB, scale {k:.3f}, W x H x D {size.round(1)} mm = {(size / 25.4).round(2)} in, "
                  f'half outline {(size[[0, 2]] / 50.8).round(2)} in, error p99 {np.percentile(off, 99):.2f} max {off.max():.2f} mm', flush=True)


if __name__ == '__main__':
    main()
