"""Generate font_bracket.wad and font_bracket.js, the lettering of Chicane Pro.

The wide figures and gear letters are drawn here as polygons. Lower-case and
small capitals are Barlow (OFL 1.1), the symbols Material Design Icons (Apache 2.0).

  npm pack @fontsource/barlow @mdi/svg   (unpack both)
  python tools/make_bracket_font.py --barlow <folder> --icons <folder>

Needs numpy, scipy, Pillow, shapely, fonttools and brotli.
"""
import argparse
import io
import json
import re
import zlib
from pathlib import Path

import numpy as np
from fontTools.misc.transform import Transform
from fontTools.pens.basePen import BasePen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt
from shapely.geometry import LineString, Polygon, box
from shapely.ops import unary_union

APP = Path(__file__).resolve().parents[1] / 'apps' / 'cluster_3d'
CELL_W, CELL_H, COLS = 104, 96, 16
BASE, CAP = 77, 57        # baseline and height of a figure, in atlas pixels
SPREAD, SS = 12, 8        # reach of the distance field, supersampling

# Wide figures: 70 x 57, upright strokes 17.5, level strokes 10.5.
W, H, V, L = 70.0, 57.0, 17.5, 10.5


def bowed(x0, y0, x1, y1, top=True, bottom=True, corners='abcd', r=6.5):
    """A box whose level sides swell by a pixel, with rounded corners (a b / d c)."""
    n = 24
    t = np.linspace(-1, 1, n)
    rise = 1.1 * (1 - t ** 2) - 1.1
    xs = x0 + (t + 1) / 2 * (x1 - x0)
    up = [(x, y0 - (v if top else 0)) for x, v in zip(xs, rise)]
    down = [(x, y1 + (v if bottom else 0)) for x, v in zip(xs[::-1], rise)]
    shape = Polygon(up + down).buffer(0)
    soft = shape.buffer(-r, join_style='mitre').buffer(r, quad_segs=16)
    keep = {'a': box(x0 - 2, y0 - 2, (x0 + x1) / 2, (y0 + y1) / 2), 'b': box((x0 + x1) / 2, y0 - 2, x1 + 2, (y0 + y1) / 2),
            'c': box((x0 + x1) / 2, (y0 + y1) / 2, x1 + 2, y1 + 2), 'd': box(x0 - 2, (y0 + y1) / 2, (x0 + x1) / 2, y1 + 2)}
    square = [shape.intersection(keep[c]) for c in 'abcd' if c not in corners]
    return unary_union([soft] + square)


def hole(x0, y0, x1, y1, r=1.6):
    return box(x0 + r, y0 + r, x1 - r, y1 - r).buffer(r, quad_segs=8)


def poly(*p):
    return Polygon(p)


def soften(shape, r=1.0):
    """Take the edge off every outer corner."""
    return shape.buffer(-r, join_style='mitre').buffer(r, quad_segs=8)


def figures():
    m0, m1 = 23.4, 33.4                   # the level stroke in the middle
    full = bowed(0, 0, W, H)
    out = {}
    out['0'] = full - hole(V, L, W - V, H - L)
    one = 43.0
    out['1'] = unary_union([poly((0, 1.2), (5, 0.4), (one, 0), (one, L), (0, L)), box(one - V - 0.5, 0, one, H)])
    # 2 and 5 are one shape and its mirror image, 6 and 9 the same shape turned.
    two = unary_union([
        bowed(0, 0, W, m1, corners='bc') - box(-3, L, W - V, m0) - box(-3, m0, V / 2, m1),
        bowed(0, m0, W, H, bottom=False, corners='a') - box(V, m1, W + 3, H - L),
    ])
    out['2'] = two
    five = unary_union([
        bowed(0, 0, W, m1, top=False, corners='') - box(V, L, W + 3, m0) - box(W - V, m0 - 0.1, W + 3, m1 + 3),
        bowed(0, m0, W, H, corners='bcd') - hole(-20, m1, W - V, H - L),
    ])
    out['5'] = five - box(-3, m1, 0.01, H - L)
    notch = lambda x, s: poly((x, m0 - 0.4), (x - 5.2 * s, (m0 + m1) / 2), (x, m1 + 0.4), (x + 3 * s, m1 + 0.4), (x + 3 * s, m0 - 0.4))
    eight = full - hole(V, L, W - V, m0) - hole(V, m1, W - V, H - L)
    out['8'] = eight - notch(W, 1) - notch(0, -1)
    three = full - box(-3, L, W - V, m0) - box(-3, m1, W - V, H - L) - box(-3, m0 - 0.1, V + 2, m1 + 0.1)
    out['3'] = three - notch(W, 1)
    x4 = 65.5
    four = poly((33, 0), (x4, 0), (x4, 34.5), (W + 5, 34.5), (W + 5, 45), (x4, 45), (x4, H), (x4 - V, H), (x4 - V, 45), (0, 45), (0, 28.5))
    out['4'] = four.buffer(-3, join_style='mitre').buffer(3, quad_segs=8).union(four.intersection(box(20, -1, 90, 60))) - poly((x4 - V, 10.2), (x4 - V, 34.5), (17.5, 34.5))
    six = full - hole(V, m1, W - V, H - L) - box(V, L, W + 3, m0)
    out['6'] = six - (box(W - V, L, W + 3, m0 + 6) - bowed(0, m0, W, H, corners='b'))
    nine = full - hole(V, L, W - V, m0) - box(-3, m1, W - V, H - L)
    out['9'] = nine - (box(-3, m0 - 6, V, H - L) - bowed(0, 0, W, m1, corners='d'))
    out['7'] = poly((0, 0), (W + 1, 0), (W + 1, 13.5), (34, H), (12.5, H), (49, L), (0, L))
    return {k: soften(v.buffer(0), 0.8) for k, v in out.items()}


def letters():
    m0, m1 = 27.4, 37.9
    out = {}
    bowl = bowed(0, 0, W, m1, corners='bc')
    p = unary_union([bowl - hole(V, L, W - V, m0), box(0, 0, V, H)])
    out['P'] = p
    out['R'] = unary_union([p, poly((30, m1 - 1), (51, m1 - 1), (W + 2, H), (49.5, H))])
    out['D'] = bowed(0, 0, W, H, corners='bc', r=11) - hole(V, L, W - V, H - L, 4)
    wide = 73.0
    out['N'] = unary_union([box(0, 0, V, H), box(wide - V, 0, wide, H), poly((0, 0), (21, 0), (wide, H), (wide - 21, H))])
    mm = 84.0
    out['M'] = unary_union([box(0, 0, V, H), box(mm - V, 0, mm, H),
                            poly((0, 0), (20, 0), (mm / 2, 33), (mm - 20, 0), (mm, 0), (mm / 2 + 8, 49), (mm / 2 - 8, 49))])
    # Round where the 5 is square, so that S5 does not read as 55.
    out['S'] = unary_union([
        bowed(0, 0, W, 33.9, corners='abd', r=15) - hole(V, L, W + 20, 23.4, 5) - box(W - 9, 10.5, W + 3, 40),
        bowed(0, 23.1, W, H, corners='bcd', r=15) - hole(-20, 33.6, W - V, H - L, 5) - box(-3, 15, 9, H - 10.5),
    ])
    return {k: soften(v.buffer(0), 0.8) for k, v in out.items()}


def marks():
    mid = H / 2
    return {
        '-': box(0, mid - 5, 30, mid + 5),
        '+': unary_union([box(0, mid - 4.6, 36, mid + 4.6), box(13.2, mid - 18, 22.8, mid + 18)]),
        '.': box(0, H - 11, 13, H),
        ':': unary_union([box(0, 13, 13, 24), box(0, H - 17, 13, H - 6)]),
        ',': poly((0, H - 11), (13, H - 11), (13, H), (6, H + 9), (0, H + 9), (4, H)),
        '/': poly((22, 0), (34, 0), (12, H), (0, H)),
    }


class Outline(BasePen):
    """Flattens curves into closed rings."""

    def __init__(self):
        super().__init__(None)
        self.rings = []

    def _moveTo(self, p):
        self.rings.append([p])

    def _lineTo(self, p):
        self.rings[-1].append(p)

    def _curveToOne(self, a, b, c):
        s = self.rings[-1][-1]
        for t in np.linspace(0, 1, 17)[1:]:
            u = 1 - t
            self.rings[-1].append(tuple(u ** 3 * s[i] + 3 * u * u * t * a[i] + 3 * u * t * t * b[i] + t ** 3 * c[i] for i in (0, 1)))


def ink(rings):
    """Coverage of one cell, from rings in atlas pixels. Overlaps cancel out, as holes need."""
    out = np.zeros((CELL_H * SS, CELL_W * SS), bool)
    for ring in rings:
        im = Image.new('1', (CELL_W * SS, CELL_H * SS))
        ImageDraw.Draw(im).polygon([(x * SS, y * SS) for x, y in ring], fill=1)
        out ^= np.asarray(im)
    return out


def shape_rings(shape, width):
    left, top = CELL_W / 2 - width / 2, BASE - CAP
    parts = shape.geoms if hasattr(shape, 'geoms') else [shape]
    rings = []
    for g in parts:
        for ring in [g.exterior] + list(g.interiors):
            rings.append([(x + left, y + top) for x, y in ring.coords])
    return rings


def field(cover):
    d = distance_transform_edt(cover) - distance_transform_edt(~cover)
    d = d.reshape(CELL_H, SS, CELL_W, SS).mean(axis=(1, 3)) / SS
    return np.clip(np.round((0.5 + d / (2 * SPREAD)) * 255), 0, 255).astype(np.uint8)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--barlow', type=Path, required=True)
    ap.add_argument('--icons', type=Path, required=True)
    ap.add_argument('--sheet', type=Path, help='also write the atlas as a picture')
    a = ap.parse_args()

    names, rings, adv = [], [], []

    def add(name, r, advance):
        names.append(name)
        rings.append(r)
        adv.append(round(advance / CELL_H, 5))

    def add_shape(name, shape, side=4.6):
        x0, _, x1, _ = shape.bounds
        add(name, shape_rings(shape, x1 + x0), (x1 - x0) + 2 * side)

    f = figures()
    for d in '0123456789':
        add_shape(d, f[d])
    for k, s in marks().items():
        add_shape(k, s, 4.2)

    # Gear letters have places of their own, so words keep Barlow's narrow capitals.
    wide = letters()
    for i, ch in enumerate('PRNDSM'):
        add_shape(chr(0xe010 + i), wide[ch])

    font = TTFont(io.BytesIO((a.barlow / 'files' / 'barlow-latin-500-normal.woff2').read_bytes()))
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
    scale = CAP / font['OS/2'].sCapHeight
    # The narrow figures of the signs and of "1/min x 1000" follow at e020.
    plain = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz\u00b0%&()\'!?>'
    for name, ch in [(c, c) for c in plain] + [(chr(0xe020 + i), c) for i, c in enumerate('0123456789/')]:
        g = glyphs[cmap[ord(ch)]]
        pen = Outline()
        left = CELL_W / 2 - g.width * scale / 2
        g.draw(TransformPen(pen, Transform(scale, 0, 0, -scale, left, BASE)))
        # Contours of one letter may overlap. Join them before the holes are cut.
        solid = unary_union([Polygon(r).buffer(0) for r in pen.rings if signed(r) > 0])
        holes = [Polygon(r).buffer(0) for r in pen.rings if signed(r) < 0]
        shape = solid - unary_union(holes) if holes else solid
        parts = shape.geoms if hasattr(shape, 'geoms') else [shape]
        add(name, [list(x.coords) for p in parts for x in [p.exterior] + list(p.interiors)], g.width * scale)

    icons = ['arrow-left-bold', 'arrow-right-bold', 'car-light-dimmed', 'car-light-high', 'gas-station', 'oil-temperature',
             'arrow-left-top-bold', 'arrow-right-top-bold', 'arrow-up-bold', 'car-cruise-control']
    for i, name in enumerate(icons):
        path = re.search(r' d="([^"]+)"', (a.icons / 'svg' / (name + '.svg')).read_text()).group(1)
        pen, s = Outline(), 3.1
        parse_path(path, TransformPen(pen, Transform(s, 0, 0, s, CELL_W / 2 - 12 * s, BASE - CAP / 2 - 12 * s)))
        add(chr(0xe001 + i), pen.rings, 24 * s)

    add('\u2009', [], 0.17 * CELL_H)

    rows = -(-len(names) // COLS)
    atlas = np.zeros((rows * CELL_H, COLS * CELL_W), np.uint8)
    for i, r in enumerate(rings):
        y, x = i // COLS * CELL_H, i % COLS * CELL_W
        atlas[y:y + CELL_H, x:x + CELL_W] = field(ink(r))
    raw = atlas.tobytes()
    (APP / 'font_bracket.wad').write_bytes(zlib.compress(raw, 9))
    meta = {'family': 'bracket', 'chars': ''.join(names), 'cellW': CELL_W, 'cellH': CELL_H, 'cols': COLS, 'rows': rows,
            'spread': SPREAD, 'base': BASE, 'cap': CAP, 'adv': adv}
    text = ("'use strict';\n/* Generated by tools/make_bracket_font.py: metrics of the Chicane Pro SDF atlas (font_bracket.wad). */\n"
            'const metrics = ' + json.dumps(meta) + ';\nif (typeof module !== \'undefined\') module.exports = metrics;\n')
    (APP / 'font_bracket.js').write_bytes(text.encode('ascii'))
    if a.sheet:
        Image.fromarray(np.clip((atlas.astype(float) / 255 - .5) * 2 * SPREAD + .5, 0, 1).__mul__(255).astype(np.uint8)).save(a.sheet)
    print(len(names), 'glyphs', atlas.shape, len(raw), '->', (APP / 'font_bracket.wad').stat().st_size)


def signed(ring):
    """Positive for an outer contour of a TrueType letter, drawn upside down here."""
    p = np.array(ring)
    q = np.roll(p, -1, axis=0)
    return float(np.sum(p[:, 0] * q[:, 1] - q[:, 0] * p[:, 1])) / 2


if __name__ == '__main__':
    main()
