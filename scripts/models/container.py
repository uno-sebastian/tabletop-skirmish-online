"""Builds the closed shipping containers, one OBJ for each size the game places.

    python scripts/models/container.py [--out folder]

Follows the measurements and construction of phrxmd's OpenSCAD script (CC BY-SA 4.0, https://github.com/phrxmd/container),
itself based on gundyboyz's (CC BY 3.0, https://www.thingiverse.com/thing:1392128). Changed: rewritten in Python, only the
closed box, ribs of a constant width and twice as deep, taller than a real one. Needs: numpy
"""
import argparse
from pathlib import Path
import numpy as np

IN = 25.4
# Inches. The same sizes as `makeTerrain` in src/engine/terrain.ts, and `CARGO` in src/ui/table/terrain.ts.
SIZES = [(4, 1.5), (5, 1.5), (6, 1.5), (7, 1.5), (3, 3)]
HIGH = 2
# Millimetres for each metre of a real container, which is 2.44 m wide.
M = 1.5 * IN / 2.44
FRAME, INSET, WALL, RIB, PITCH = .10 * M, .03 * M, .06 * M, .05 * M, .26 * M
CORNER = np.array([.18, .12, .16]) * M
HOLE = .028 * M

# Shades: the game multiplies the walls by the colour of the container.
STEEL, GROOVE, PAINT, BARE = .7, .5, 1, 1.6
FACES = np.array([[0, 2, 1], [1, 2, 3], [4, 5, 6], [5, 7, 6], [0, 1, 4], [1, 5, 4], [2, 6, 3], [3, 6, 7], [0, 4, 2], [2, 4, 6], [1, 3, 5], [3, 7, 5]])


class Boxes:
    def __init__(self):
        self.v, self.f, self.c, self.shade = [], [], [], STEEL

    def add(self, lo, hi):
        lo, hi = np.minimum(lo, hi), np.maximum(lo, hi)
        self.f.append(FACES + 8 * len(self.v))
        self.c += [self.shade] * 8
        self.v.append(np.array([[(lo, hi)[i >> k & 1][k] for k in range(3)] for i in range(8)]))


def corner(b, at, way):
    """A corner casting with a hole in each of its three outer faces. `way` points into the container."""
    b.add(at + way * HOLE, at + way * CORNER)
    for k in range(3):
        i, j = [a for a in range(3) if a != k]
        lo, hi = np.array([.28, .28]) * CORNER[[i, j]], np.array([.72, .72]) * CORNER[[i, j]]
        for (a0, a1), (b0, b1) in (((0, lo[0]), (0, CORNER[j])), ((hi[0], CORNER[i]), (0, CORNER[j])), ((lo[0], hi[0]), (0, lo[1])), ((lo[0], hi[0]), (hi[1], CORNER[j]))):
            p, q = np.zeros(3), np.zeros(3)
            p[[i, j, k]], q[[i, j, k]] = (a0, b0, 0), (a1, b1, HOLE)
            b.add(at + way * p, at + way * q)


def ribs(length):
    n = max(3, round((length - 2 * FRAME) / PITCH))
    step = (length - 2 * FRAME) / n
    return [(-length / 2 + FRAME + (i + .25) * step, -length / 2 + FRAME + (i + .75) * step) for i in range(n)]


def container(l, w, h):
    b, x, z = Boxes(), l / 2, w / 2
    t, deep = FRAME, INSET + RIB
    for sx in (-1, 1):
        for sz in (-1, 1):
            for y, up in ((0, 1), (h, -1)):
                corner(b, np.array([sx * x, y, sz * z]), np.array([-sx, up, -sz]))
            b.add([sx * (x - .02 * M), CORNER[1], sz * (z - .02 * M)], [sx * (x - t), h - CORNER[1], sz * (z - t)])
        for y in (0, h - t):
            b.add([sx * x, y, -z + CORNER[2]], [sx * (x - t), y + t, z - CORNER[2]])
    for sz in (-1, 1):
        for y in (0, h - t):
            b.add([-x + CORNER[0], y, sz * z], [x - CORNER[0], y + t, sz * (z - t)])
    # Everything inside the frame, then the ribs on the sides, the roof and the back.
    door = x - .10 * M
    b.shade = GROOVE
    b.add([-x + deep, .03 * M, -z + deep], [door, h - .02 * M - RIB, z - deep])
    b.shade = PAINT
    for lo, hi in ribs(l):
        for sz in (-1, 1):
            b.add([lo, t, sz * (z - INSET)], [hi, h - t, sz * (z - deep - .1)])
        b.add([lo, h - .02 * M, -z + t], [hi, h - .02 * M - RIB - .1, z - t])
    for lo, hi in ribs(w):
        b.add([-x + INSET, t, lo], [-x + deep + .1, h - t, hi])
    # Two doors with a bar between them, panels, four hinges and a latch.
    out = x - .02 * M
    b.shade = STEEL
    b.add([door - .1, t, -.05 * M], [out, h - t, .05 * M])
    for sz in (-1, 1):
        b.shade = PAINT
        for i in range(4):
            y0, y1 = t + (h - 2 * t) * (i + .12) / 4, t + (h - 2 * t) * (i + .88) / 4
            b.add([door - .1, y0, sz * .12 * M], [door + .035 * M, y1, sz * (z - t - .16 * M)])
        b.shade = STEEL
        for y in (.2, .68):
            b.add([door - .1, h * y, sz * (z - t)], [out, h * y + .3 * M, sz * (z - t - .1 * M)])
        b.shade = BARE
        # Locking rods, which the real ones have and which read well from a distance.
        b.add([door, t, sz * (.05 + .16) * M], [out - .01 * M, h - t, sz * (.05 + .11) * M])
    b.add([door, h * .45, -.25 * M], [x - .005 * M, h * .45 + .1 * M, .25 * M])
    return np.vstack(b.v), np.vstack(b.f), np.array(b.c)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', type=Path, default=Path(__file__).resolve().parents[2] / 'src/models')
    o = ap.parse_args()
    for l, w in SIZES:
        v, f, c = container(l * IN, w * IN, HIGH * IN)
        # The rules use exactly this size.
        assert np.allclose(np.ptp(v, 0), np.array([l, HIGH, w]) * IN)
        p = o.out / f'terrain/container-{l:g}x{w:g}.obj'
        p.parent.mkdir(parents=True, exist_ok=True)
        with open(p, 'w', newline='\n') as h:
            h.write('# Shipping container after phrxmd, https://www.thingiverse.com/thing:3917567, CC BY-SA 4.0, based on gundyboyz, https://www.thingiverse.com/thing:1392128, CC BY 3.0.\n')
            h.write('# Changed: see scripts/models/container.py, which made this file. Millimetres, Y up, doors +X. The fourth number is the shade.\n')
            h.write(''.join('v %.2f %.2f %.2f %g\n' % (*r, s) for r, s in zip(v, c)) + ''.join('f %d %d %d\n' % tuple(r) for r in f + 1))
        print(f'{p.name}: {len(f)} triangles, {p.stat().st_size // 1024} KB, {(np.ptp(v, 0) / IN).round(3)} in')


if __name__ == '__main__':
    main()
