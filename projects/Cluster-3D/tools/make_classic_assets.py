"""Bake the Classic Black dial plates and font atlas for Cluster 3D.

The fascia, bezels and dial faces are path traced once in Blender's Cycles.
Two images per unit system keep them adjustable in the car: "day" holds the
room light on every surface, "lit" holds only the backlit print. The shader
adds the two, then draws the needles, shift lamps and screen on top.

  pip install bpy cairocffi fonttools brotli opencv-python-headless numpy OpenEXR texture2ddecoder
  python tools/make_classic_assets.py render --fonts DIR --icons DIR --work DIR
  python tools/make_classic_assets.py pack   --work DIR --etctool PATH
  python tools/make_classic_assets.py font   --fonts DIR --icons DIR

--fonts holds archivo-500.ttf, archivo-600.ttf (Fontsource, OFL 1.1).
--icons holds the SVG folder of @mdi/svg (Apache 2.0).
"""
import argparse
import json
import math
import re
import subprocess
import sys
import zlib
from pathlib import Path

import numpy as np

APP = Path(__file__).resolve().parents[1] / 'apps' / 'cluster_3d'
W, H = 1920, 720          # the whole panel. The car strip hides nothing we need.
TAU = 2 * math.pi
WHITE, RED = '#f4f3ee', '#ff2a17'
R = 2.62                  # dial radius, 1 unit = 100 panel pixels
SUB_Y, SUB_R = -1.42, .86
DIALS = [(-5.30, -.15), (5.30, -.15)]   # relative to panel x=960, y=323
CAMERA = 34.0
SCREEN = (0, -.72, 4.30, 4.34)          # centre x, centre y, width, height
UNITS = {
    'mph': dict(top=180, step=20, half=10, fine=2, size=.215, r=(1.80, 1.77), label='mph', oil=('120', '300', '°F')),
    'kmh': dict(top=280, step=20, half=10, fine=5, size=.158, r=(1.86, 1.83), label='km/h', oil=('50', '150', '°C')),
}


# ---------------------------------------------------------------- vector art
def rgba(c):
    if isinstance(c, str):
        h = c.lstrip('#')
        return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)) + (1,)
    return tuple(c) + (() if len(c) == 4 else (1,))


class Outline:
    """Font and icon outlines drawn as cairo paths, so no system fonts are used."""
    def __init__(self, fonts, icons):
        self.fonts, self.icons, self.cache = Path(fonts), Path(icons), {}

    def font(self, name):
        if name not in self.cache:
            from fontTools.ttLib import TTFont
            f = TTFont(self.fonts / (name + '.ttf'))
            self.cache[name] = (f.getGlyphSet(), f.getBestCmap(), f['hmtx'], f['OS/2'].sCapHeight)
        return self.cache[name]

    @staticmethod
    def pen(ctx, glyphs=None):
        from fontTools.pens.basePen import BasePen

        class Pen(BasePen):
            def _moveTo(s, p): ctx.move_to(*p)
            def _lineTo(s, p): ctx.line_to(*p)
            def _curveToOne(s, a, b, c): ctx.curve_to(*a, *b, *c)
            def _closePath(s): ctx.close_path()
        return Pen(glyphs)

    def width(self, s, name, size, track=0):
        g, cmap, hmtx, cap = self.font(name)
        return sum(hmtx[cmap[ord(c)]][0] * size / cap + track for c in s) - track

    def text(self, ctx, s, x, y, name, size, col, track=0):
        """Centred text. size is the cap height."""
        g, cmap, hmtx, cap = self.font(name)
        k = size / cap
        x -= self.width(s, name, size, track) / 2
        ctx.set_source_rgba(*rgba(col))
        for c in s:
            n = cmap[ord(c)]
            ctx.save(); ctx.translate(x, y - size / 2); ctx.scale(k, k); ctx.new_path()
            g[n].draw(self.pen(ctx, g)); ctx.restore(); ctx.fill()
            x += hmtx[n][0] * k + track

    def icon(self, ctx, name, x, y, size, col, flip=False):
        from fontTools.svgLib.path import parse_path
        d = re.search(r' d="([^"]+)"', (self.icons / (name + '.svg')).read_text()).group(1)
        k = size / 24
        ctx.save(); ctx.translate(x, y); ctx.scale(-k if flip else k, -k); ctx.translate(-12, -12)
        ctx.new_path(); parse_path(d, self.pen(ctx)); ctx.restore()
        ctx.set_source_rgba(*rgba(col)); ctx.fill()


class Face:
    """Square dial face, y up, covering [-r, r]."""
    def __init__(self, r, ppu, bg):
        import cairocffi as cairo
        n = round(2 * r * ppu)
        self.s = cairo.ImageSurface(cairo.FORMAT_ARGB32, n, n)
        c = self.c = cairo.Context(self.s)
        c.set_antialias(cairo.ANTIALIAS_BEST)
        c.translate(n / 2, n / 2); c.scale(ppu, -ppu); c.set_source_rgba(*rgba(bg)); c.paint()

    def tick(self, a, r0, r1, w, col):
        c = self.c
        c.save(); c.rotate(math.radians(a)); c.rectangle(r0, -w / 2, r1 - r0, w); c.restore()
        c.set_source_rgba(*rgba(col)); c.fill()

    def ring(self, r, w, col, a0=0, a1=360):
        c = self.c
        c.new_path(); c.set_line_width(w); c.set_source_rgba(*rgba(col))
        c.arc(0, 0, r, math.radians(min(a0, a1)), math.radians(max(a0, a1))); c.stroke()

    def save(self, p):
        self.s.write_to_png(str(p)); return str(p)


def scale(lo, hi, a0=214, sweep=248):
    return lambda v: a0 - (v - lo) / (hi - lo) * sweep


def draw_faces(out, work, unit):
    """Albedo and emission maps for both dials and both small gauges."""
    u, files = UNITS[unit], {}
    grey = '#c9cac8'
    for layer, bg in (('alb', '#131315'), ('emi', '#000000')):
        f = Face(R, 460, bg)
        if layer == 'alb':
            for i in range(26): f.ring(1.30 + i * .012, .005, (.055, .055, .06) if i % 2 else (.02, .02, .022))
        sc = scale(0, u['top'])
        for v in range(0, u['top'] + 1, u['fine']):
            a = sc(v)
            if v % u['step'] == 0: f.tick(a, 2.13, 2.47, .046, WHITE)
            elif v % u['half'] == 0: f.tick(a, 2.24, 2.47, .034, WHITE)
            else: f.tick(a, 2.36, 2.47, .016, grey)
        for v in range(0, u['top'] + 1, u['step']):
            a = math.radians(sc(v)); r = u['r'][v >= 100]
            out.text(f.c, str(v), r * math.cos(a), r * math.sin(a), 'archivo-500', u['size'], WHITE, -.004)
        out.text(f.c, u['label'], .90, -.02, 'archivo-500', .105, '#c4c6c8', .01)
        f.ring(2.515, .012, '#6d7074', sc(0), sc(u['top']))
        files['speed', layer] = f.save(work / f'{unit}_speed_{layer}.png')

        f = Face(R, 460, bg)
        if layer == 'alb':
            for i in range(26): f.ring(1.30 + i * .012, .005, (.055, .055, .06) if i % 2 else (.02, .02, .022))
        sc = scale(0, 8)
        for i in range(81):
            a, col = sc(i / 10), RED if i >= 60 else WHITE
            if i % 10 == 0: f.tick(a, 2.13, 2.47, .05, col)
            elif i % 5 == 0: f.tick(a, 2.24, 2.47, .034, col)
            else: f.tick(a, 2.36, 2.47, .016, RED if i >= 60 else grey)
        f.ring(2.515, .045, RED, sc(6) + .55, sc(8) - .6)
        f.ring(2.515, .012, '#6d7074', sc(0), sc(6))
        for v in range(9):
            a = math.radians(sc(v))
            out.text(f.c, str(v), 1.79 * math.cos(a), 1.79 * math.sin(a), 'archivo-500', .25, WHITE)
        out.text(f.c, 'rpm', .92, .075, 'archivo-500', .105, '#c4c6c8', .01)
        out.text(f.c, 'x 1000', .92, -.115, 'archivo-500', .085, '#c4c6c8', .01)
        files['tach', layer] = f.save(work / f'{unit}_tach_{layer}.png')

        for kind in ('fuel', 'oil'):
            f = Face(SUB_R, 700, '#060607' if layer == 'alb' else bg)
            sc = scale(0, 1, 205, 230)
            for i in range(9):
                red = i == (0 if kind == 'fuel' else 8)
                f.tick(sc(i / 8), .60 if i % 4 == 0 else .655, .76, .032 if i % 4 == 0 else .018, RED if red else WHITE)
            f.ring(.785, .016, RED, *((sc(0), sc(.125)) if kind == 'fuel' else (sc(.875), sc(1))))
            for t, v in ((('E', 0), ('F', 1)) if kind == 'fuel' else ((u['oil'][0], 0), (u['oil'][1], 1))):
                a = math.radians(sc(v)); r = .44 if kind == 'fuel' else .43
                out.text(f.c, t, r * math.cos(a), r * math.sin(a) + .02, 'archivo-500', .10 if kind == 'fuel' else .085, WHITE)
            out.icon(f.c, 'gas-station' if kind == 'fuel' else 'oil-temperature', 0, -.44, .27, '#c9cbcd')
            if kind == 'oil': out.text(f.c, u['oil'][2], 0, -.66, 'archivo-500', .065, '#a8abae')
            files[kind, layer] = f.save(work / f'{unit}_{kind}_{layer}.png')
    return files


# ---------------------------------------------------------------- 3D scene
class Scene:
    def __init__(self):
        import bpy, bmesh
        self.bpy, self.bmesh = bpy, bmesh
        bpy.ops.wm.read_factory_settings(use_empty=True)

    @staticmethod
    def linear(h):
        return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in rgba(h)[:3]) + (1,)

    def nodes(self, name):
        m = self.bpy.data.materials.new(name); m.use_nodes = True
        t = m.node_tree; t.nodes.clear()
        b = t.nodes.new('ShaderNodeBsdfPrincipled'); o = t.nodes.new('ShaderNodeOutputMaterial')
        t.links.new(b.outputs[0], o.inputs[0]); return m, t, b

    def metal(self, name, col, metal=0, rough=.5, coat=0, aniso=0, spec=.5):
        m, t, b = self.nodes(name)
        for k, v in (('Base Color', self.linear(col)), ('Metallic', metal), ('Roughness', rough),
                     ('Coat Weight', coat), ('Coat Roughness', .05), ('Specular IOR Level', spec)):
            b.inputs[k].default_value = v
        if aniso:
            b.inputs['Anisotropic'].default_value = aniso
            n = t.nodes.new('ShaderNodeTangent'); n.direction_type = 'RADIAL'; n.axis = 'Z'
            t.links.new(n.outputs[0], b.inputs['Tangent'])
        return m

    def printed(self, name, albedo, emission, strength, rough, spec):
        m, t, b = self.nodes(name)
        for f, k in ((albedo, 'Base Color'), (emission, 'Emission Color')):
            n = t.nodes.new('ShaderNodeTexImage'); n.image = self.bpy.data.images.load(f)
            n.interpolation = 'Cubic'; n.extension = 'EXTEND'; t.links.new(n.outputs[0], b.inputs[k])
        b.inputs['Emission Strength'].default_value = strength
        b.inputs['Roughness'].default_value = rough; b.inputs['Specular IOR Level'].default_value = spec
        return m

    def leather(self):
        m, t, b = self.nodes('fascia')
        N, L = t.nodes, t.links
        b.inputs['Base Color'].default_value = self.linear('#121213')
        b.inputs['Roughness'].default_value = .55; b.inputs['Specular IOR Level'].default_value = .45
        pos = N.new('ShaderNodeTexCoord').outputs['Object']
        warp = N.new('ShaderNodeTexNoise'); warp.noise_dimensions = '2D'; warp.inputs['Scale'].default_value = 5; warp.inputs['Detail'].default_value = 1
        mix = N.new('ShaderNodeVectorMath'); mix.operation = 'MULTIPLY_ADD'; mix.inputs[1].default_value = (.1, .1, 0)
        L.new(pos, warp.inputs['Vector']); L.new(warp.outputs[1], mix.inputs[0]); L.new(pos, mix.inputs[2])
        cell = N.new('ShaderNodeTexVoronoi'); cell.voronoi_dimensions = '2D'; cell.feature = 'SMOOTH_F1'
        cell.inputs['Scale'].default_value = 30; cell.inputs['Smoothness'].default_value = .35
        L.new(mix.outputs[0], cell.inputs['Vector'])
        fine = N.new('ShaderNodeTexNoise'); fine.noise_dimensions = '2D'; fine.inputs['Scale'].default_value = 210; fine.inputs['Detail'].default_value = 1
        L.new(pos, fine.inputs['Vector'])
        a = N.new('ShaderNodeBump'); a.invert = True; a.inputs['Strength'].default_value = .22; a.inputs['Distance'].default_value = .03
        c = N.new('ShaderNodeBump'); c.inputs['Strength'].default_value = .18; c.inputs['Distance'].default_value = .006
        L.new(cell.outputs['Distance'], a.inputs['Height']); L.new(fine.outputs[0], c.inputs['Height'])
        L.new(a.outputs[0], c.inputs['Normal']); L.new(c.outputs[0], b.inputs['Normal']); return m

    def mesh(self, name, verts, faces, mat, loc, uv=None, smooth=28, weld=False):
        me = self.bpy.data.meshes.new(name)
        me.from_pydata([tuple(map(float, v)) for v in verts], [], [tuple(map(int, f)) for f in faces]); me.update()
        if uv is not None:
            layer = me.uv_layers.new(name='uv'); idx = np.empty(len(me.loops), np.int32)
            me.loops.foreach_get('vertex_index', idx)
            layer.data.foreach_set('uv', np.asarray(uv, np.float32)[idx].ravel())
        if weld:
            bm = self.bmesh.new(); bm.from_mesh(me)
            self.bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
            self.bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
        if smooth is not None:
            me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); me.set_sharp_from_angle(angle=math.radians(smooth))
        o = self.bpy.data.objects.new(name, me); self.bpy.context.scene.collection.objects.link(o)
        o.location = loc; me.materials.append(mat); return o

    def lathe(self, name, prof, mat, loc, seg=360, smooth=28):
        k = len(prof)
        V = [(r * math.cos(a), r * math.sin(a), z) for a in np.linspace(0, TAU, seg, endpoint=False) for r, z in prof]
        F = [(i * k + q, (i + 1) % seg * k + q, (i + 1) % seg * k + q + 1, i * k + q + 1) for i in range(seg) for q in range(k - 1)]
        return self.mesh(name, V, F, mat, loc, None, smooth, True)

    def disc(self, name, rings, mat, loc, rmax, seg=256, smooth=12):
        """Dial face from (radius, height) rings with a flat, centred UV map."""
        V, uv, F = [], [], []
        for r, z in rings:
            for a in np.linspace(0, TAU, seg, endpoint=False):
                V.append((r * math.cos(a), r * math.sin(a), z))
                uv.append((.5 + r / rmax * math.cos(a) / 2, .5 + r / rmax * math.sin(a) / 2))
        for q in range(len(rings) - 1):
            for i in range(seg):
                j = (i + 1) % seg
                F.append((q * seg + i, (q + 1) * seg + i, (q + 1) * seg + j) if rings[q][0] == 0
                         else (q * seg + i, (q + 1) * seg + i, (q + 1) * seg + j, q * seg + j))
        return self.mesh(name, V, F, mat, loc, uv, smooth)

    def frame(self, name, w, h, r, prof, mat, loc):
        """Sweep a profile of (offset, height) around a rounded rectangle."""
        rings = [[(x, y, z) for x, y in rounded(w + 2 * o, h + 2 * o, max(r + o, .001), 14)] for o, z in prof]
        m = len(rings[0])
        F = [(q * m + i, q * m + (i + 1) % m, (q + 1) * m + (i + 1) % m, (q + 1) * m + i) for q in range(len(prof) - 1) for i in range(m)]
        return self.mesh(name, sum(rings, []), F, mat, loc, None, 28, True)

    def card(self, name, loc, size, color, power, soft):
        """Softbox with feathered edges, aimed at the panel. Never seen directly."""
        from mathutils import Vector
        m = self.bpy.data.materials.new(name); m.use_nodes = True
        N, L = m.node_tree.nodes, m.node_tree.links; N.clear()
        out = N.new('ShaderNodeOutputMaterial'); e = N.new('ShaderNodeEmission'); e.inputs[0].default_value = self.linear(color)
        uv = N.new('ShaderNodeSeparateXYZ'); L.new(N.new('ShaderNodeTexCoord').outputs['UV'], uv.inputs[0])
        edges = []
        for i in (0, 1):
            a = N.new('ShaderNodeMath'); a.operation = 'PINGPONG'; a.inputs[1].default_value = .5; L.new(uv.outputs[i], a.inputs[0])
            r = N.new('ShaderNodeMapRange'); r.interpolation_type = 'SMOOTHSTEP'; r.inputs[2].default_value = soft / 2
            L.new(a.outputs[0], r.inputs[0]); edges.append(r.outputs[0])
        mul = N.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; L.new(edges[0], mul.inputs[0]); L.new(edges[1], mul.inputs[1])
        gain = N.new('ShaderNodeMath'); gain.operation = 'MULTIPLY'; gain.inputs[1].default_value = power
        L.new(mul.outputs[0], gain.inputs[0]); L.new(gain.outputs[0], e.inputs[1]); L.new(e.outputs[0], out.inputs[0])
        w, h = size
        o = self.mesh(name, [(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)], [(0, 1, 2, 3)],
                      m, loc, [(0, 0), (1, 0), (1, 1), (0, 1)], None)
        o.rotation_euler = (-Vector(loc)).to_track_quat('Z', 'Y').to_euler(); o.visible_camera = False
        return o


def arc(cx, cz, r, a0, a1, n):
    return [(cx + r * math.cos(math.radians(a)), cz + r * math.sin(math.radians(a))) for a in np.linspace(a0, a1, n)]


def rounded(w, h, r, n):
    return [(x + r * math.cos(math.radians(t)), y + r * math.sin(math.radians(t)))
            for x, y, a in ((w / 2 - r, -h / 2 + r, -90), (w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180))
            for t in np.linspace(a, a + 90, n)]


def lamp_positions():
    return [(1.27 * math.cos(math.radians(121.5 - i * 9)), 1.27 * math.sin(math.radians(121.5 - i * 9))) for i in range(8)]


def build(files, lit):
    """lit renders the backlit print alone. Otherwise only room light."""
    s = Scene(); bpy = s.bpy
    glow = 1 if lit else 0
    satin = s.metal('satin', '#c9ccd0', 1, .24, aniso=.6); chrome = s.metal('chrome', '#dfe2e6', 1, .09)
    piano = s.metal('piano', '#040405', 0, .12, .6); tube = s.metal('tube', '#0a0a0b', 0, .48)
    hub = s.metal('hub', '#0c0c0d', 0, .36); glass = s.metal('screen', '#0b0b0c', 0, .22, spec=.4)
    b = next(n for n in glass.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); b.inputs['Base Color'].default_value = (.004, .004, .005, 1)

    cu = bpy.data.curves.new('fascia', 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'
    sx, sy, sw, sh = SCREEN
    loops = [[(-14, -8), (14, -8), (14, 8), (-14, 8)], [(sx + x, sy + y) for x, y in rounded(sw + .1, sh + .1, .20, 12)]]
    loops += [[(x + (R + .06) * math.cos(a), y + (R + .06) * math.sin(a)) for a in np.linspace(0, TAU, 220, endpoint=False)] for x, y in DIALS]
    for p in loops:
        sp = cu.splines.new('POLY'); sp.points.add(len(p) - 1); sp.use_cyclic_u = True
        for q, (x, y) in zip(sp.points, p): q.co = (x, y, 0, 1)
    o = bpy.data.objects.new('fascia', cu); o.location = (0, 0, .34); cu.materials.append(s.leather()); bpy.context.scene.collection.objects.link(o)

    z = .34
    for (x, y), name, small in zip(DIALS, ('speed', 'tach'), ('fuel', 'oil')):
        at = (x, y, 0)
        s.disc(name, [(0, 0), (1.025, 0), (2.05, 0), (2.07, .02), (R, .10)],
               s.printed(name, files[name, 'alb'], files[name, 'emi'], glow, .5, .5), at, R)
        s.lathe('bezel', [(R + .31, z - .02), (R + .31, z + .10)] + arc(R + .25, z + .10, .06, 0, 80, 6) + [(R + .15, z + .215)]
                + arc(R + .14, z + .17, .045, 80, 180, 6) + [(R + .095, z + .06)], satin, at)
        s.lathe('lip', [(R + .085, z + .06)] + arc(R + .055, z + .06, .03, 0, 180, 8) + [(R + .025, z - .05)], chrome, at)
        s.lathe('tube', [(R + .03, z + .05), (R - .02, .12), (R - .05, .06)], tube, at)
        low = (x, y + SUB_Y, 0)
        s.disc(small, [(0, 0), (SUB_R, 0)], s.printed(small, files[small, 'alb'], files[small, 'emi'], glow * .95, .6, .35), (x, y + SUB_Y, .045), SUB_R)
        s.lathe('ring', [(SUB_R + .085, 0), (SUB_R + .085, .10)] + arc(SUB_R + .05, .10, .035, 0, 180, 8) + [(SUB_R - .005, .04)], satin, low)
        s.lathe('hub', [(.40, .10), (.40, .30)] + arc(.36, .30, .04, 0, 90, 5) + [(.30, .345), (.28, .33), (0, .335)], hub, at)
        s.lathe('hubring', [(.425, .10), (.425, .27)] + arc(.412, .27, .013, 0, 180, 5) + [(.40, .2)], chrome, at)
        s.lathe('hubdot', [(.10, .33)] + arc(.075, .33, .025, 0, 90, 5) + [(0, .352)], satin, at)
        s.lathe('smallhub', [(.13, .05), (.13, .19)] + arc(.105, .19, .025, 0, 90, 5) + [(0, .213)], hub, low)
    x, y = DIALS[1]
    for i, (dx, dy) in enumerate(lamp_positions()):
        at = (x + dx, y + dy, 0)
        s.lathe('socket', [(.066, 0), (.066, .035)] + arc(.052, .035, .014, 0, 90, 4) + [(.046, .04)], satin, at, 56)
        s.lathe('lens', [(.046, .035), (.037, .058), (.02, .070), (0, .074)],
                s.metal('lens%d' % i, '#0f3d16' if i < 3 else '#6a4204' if i < 6 else '#6a0a06', 0, .1, 1), at, 56, 60)

    s.mesh('screen', [(px, py, 0) for px, py in rounded(sw - .10, sh - .10, .14, 14)], [tuple(range(56))], glass, (sx, sy, .20), None, None)
    s.frame('trim', sw, sh, .20, [(.16, .32), (.16, .40), (.14, .425), (.06, .43), (.035, .415), (-.005, .36), (-.05, .19)], piano, (sx, sy, 0))
    s.frame('edge', sw, sh, .20, [(.185, .32), (.185, .405), (.172, .418), (.158, .41)], satin, (sx, sy, 0))
    if not lit:
        s.card('key', (-7, 12, 22), (22, 9), '#fff6ea', 8, 1.0); s.card('top', (0, 17, 13), (46, 16), '#e4ecff', 13, .7)
        s.card('left', (-26, 5, 13), (8, 14), '#cfe0ff', 9, .8); s.card('right', (27, 6, 12), (8, 14), '#ffe2c0', 8, .8)
        s.card('low', (0, -16, 12), (40, 6), '#ffd9b8', 2.4, .9)

    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; c = sc.cycles; c.device = 'CPU'
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; t = w.node_tree; t.nodes.clear()
    bg = t.nodes.new('ShaderNodeBackground'); t.links.new(bg.outputs[0], t.nodes.new('ShaderNodeOutputWorld').inputs[0])
    bg.inputs[0].default_value = (.018, .020, .024, 1); bg.inputs[1].default_value = 0 if lit else 1
    cam = bpy.data.cameras.new('camera'); co = bpy.data.objects.new('camera', cam); sc.collection.objects.link(co)
    # The plate is 720 high. Its middle row is the 323 px centre of the 646 px design.
    co.location = (0, 0, CAMERA); sc.camera = co
    cam.sensor_fit = 'HORIZONTAL'; cam.sensor_width = 36; cam.lens = 36 * CAMERA / 19.2; cam.clip_end = 500
    c.max_bounces = 5; c.diffuse_bounces = 2; c.glossy_bounces = 4; c.caustics_reflective = c.caustics_refractive = False
    c.sample_clamp_indirect = 6; c.blur_glossy = .3
    return s


def shoot(s, path, samples, border=None):
    sc = s.bpy.context.scene; r = sc.render; c = sc.cycles
    r.resolution_x, r.resolution_y, r.resolution_percentage = W, H, 200
    c.samples = samples; c.use_adaptive_sampling = True; c.adaptive_threshold = .012
    c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'; c.denoising_input_passes = 'RGB_ALBEDO_NORMAL'; c.denoising_prefilter = 'ACCURATE'
    c.pixel_filter_type = 'BLACKMAN_HARRIS'; c.filter_width = 1.3
    if border:
        r.use_border = r.use_crop_to_border = True
        r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = border[0] / W, border[2] / W, 1 - border[3] / H, 1 - border[1] / H
    r.image_settings.file_format = 'OPEN_EXR'; r.image_settings.color_depth = '16'; r.filepath = str(path)
    s.bpy.ops.render.render(write_still=True)


# Only these areas differ between the unit systems.
PATCHES = {'speed': (150, 90, 712, 652), 'oil': (1390, 430, 1590, 620)}


def cmd_render(a):
    work = Path(a.work); work.mkdir(parents=True, exist_ok=True)
    out = Outline(a.fonts, a.icons)
    for lit in (False, True):
        kind = 'lit' if lit else 'day'
        if not (work / f'mph_{kind}.exr').exists():
            shoot(build(draw_faces(out, work, 'mph'), lit), work / f'mph_{kind}.exr', a.samples)
        for name, box in PATCHES.items():
            if not (work / f'kmh_{kind}_{name}.exr').exists():
                shoot(build(draw_faces(out, work, 'kmh'), lit), work / f'kmh_{kind}_{name}.exr', a.samples, box)


def tone(x):
    """Khronos PBR Neutral, the view the concept was graded in, then sRGB."""
    x = np.maximum(x, 0); m = x.min(-1, keepdims=True)
    x = x - np.where(m < .08, m - 6.25 * m * m, .04)
    peak = x.max(-1, keepdims=True); start = .76; d = 1 - start
    new = 1 - d * d / (peak + d - start); y = x * new / np.maximum(peak, 1e-6)
    g = 1 - 1 / (.15 * (peak - new) + 1); y = y * (1 - g) + new * g
    x = np.where(peak < start, x, y)
    return np.where(x <= .0031308, x * 12.92, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - .055)


def cmd_pack(a):
    import cv2, OpenEXR
    work = Path(a.work)
    def exr(p):
        px = next(iter(OpenEXR.File(str(p)).channels().values())).pixels
        return px[..., :3].astype(np.float32)
    for kind in ('day', 'lit'):
        base = tone(exr(work / f'mph_{kind}.exr')).astype(np.float32)
        for unit in ('mph', 'kmh'):
            im = base.copy()
            if unit == 'kmh':
                for name, (x0, y0, x1, y1) in PATCHES.items():
                    p = tone(exr(work / f'kmh_{kind}_{name}.exr')).astype(np.float32); h, w = p.shape[:2]
                    m = np.zeros((h, w), np.float32); m[16:-16, 16:-16] = 1; m = cv2.GaussianBlur(m, (0, 0), 6)[..., None]
                    v = im[2 * y0:2 * y0 + h, 2 * x0:2 * x0 + w]; v[:] = v * (1 - m) + p * m
            im = cv2.resize(im, (W, H), interpolation=cv2.INTER_AREA)
            if kind == 'lit':   # light spilling from the print
                g = cv2.GaussianBlur(np.clip(im - .5, 0, 1), (0, 0), 5) * .16
                im = im + g * (1 - im)
            im = np.clip(im + .42 * (im - cv2.GaussianBlur(im, (0, 0), .9)), 0, 1)
            png = work / f'{unit}_{kind}.png'
            cv2.imwrite(str(png), np.round(im[..., ::-1] * 255).astype(np.uint8))
            ktx = work / f'{unit}_{kind}.ktx'
            subprocess.run([a.etctool, str(png), '-format', 'RGB8', '-effort', '80', '-errormetric', 'rgbx', '-jobs', '2', '-output', str(ktx)],
                           check=True, stdout=subprocess.DEVNULL)
            raw = ktx.read_bytes(); skip = 64 + int.from_bytes(raw[60:64], 'little') + 4
            data = raw[skip:]
            if len(data) != W * H // 2: raise SystemExit('Unexpected ETC2 size %d' % len(data))
            (APP / f'classic_{unit}_{kind}.wad').write_bytes(zlib.compress(data, 9))
            import texture2ddecoder
            back = np.frombuffer(texture2ddecoder.decode_etc2(data, W, H), np.uint8).reshape(H, W, 4)[..., :3]
            err = np.sqrt(np.mean((back.astype(float) - im[..., ::-1] * 255) ** 2))
            cv2.imwrite(str(work / f'{unit}_{kind}_etc2.png'), back)
            print(f'{unit} {kind}: {len(data)} bytes, {(APP / f"classic_{unit}_{kind}.wad").stat().st_size} packed, RMS error {err:.2f}/255')


# ---------------------------------------------------------------- font atlas
CHARS = '0123456789-°PRNDSMOILCATEHKXFUGBVYWQJZ/ .:%+,\'!|()abcdefghijklmnopqrstuvwxyz&'
ICONS = ['car-light-dimmed', 'car-light-high', 'arrow-left-bold', 'arrow-right-bold', 'car-turbocharger', 'engine',
         'oil-temperature', 'coolant-temperature', 'speedometer', 'car-esp', 'map-marker-distance', 'gauge', 'gas-station', 'road-variant']
CELL, CELL_H, COLS, SS = 84, 96, 24, 6


def cmd_font(a):
    import cairocffi as cairo, cv2
    out = Outline(a.fonts, a.icons); name = 'archivo-600'
    g, cmap, hmtx, cap = out.font(name)
    count = len(CHARS) + len(ICONS); rows = math.ceil(count / COLS)
    atlas = np.zeros((rows * CELL_H, COLS * CELL), np.uint8); adv = []
    spread = CELL_H / 8
    for i in range(count):
        s = cairo.ImageSurface(cairo.FORMAT_A8, CELL * SS, CELL_H * SS); c = cairo.Context(s)
        c.scale(SS, SS); c.translate(CELL / 2, 0)
        c.scale(1, -1)
        if i < len(CHARS):
            # Same vertical metrics as font_sans: cap height 0.6 of the cell, baseline at 0.8.
            k = CELL_H * .60 / cap; width = hmtx[cmap[ord(CHARS[i])]][0] * k
            c.translate(-width / 2, -CELL_H * .80); c.scale(k, k); c.new_path()
            g[cmap[ord(CHARS[i])]].draw(out.pen(c, g)); c.set_source_rgba(1, 1, 1, 1); c.fill()
            adv.append(round(width / CELL_H, 5))
        else:
            out.icon(c, ICONS[i - len(CHARS)], 0, -CELL_H / 2, 74, '#ffffff'); adv.append(CELL / CELL_H)
        s.flush()
        m = np.frombuffer(s.get_data(), np.uint8).reshape(CELL_H * SS, s.get_stride())[:, :CELL * SS] >= 128
        d = cv2.distanceTransform(m.astype(np.uint8), cv2.DIST_L2, 5) - cv2.distanceTransform((~m).astype(np.uint8), cv2.DIST_L2, 5)
        cell = cv2.resize(np.clip(.5 + .5 * d / (spread * SS), 0, 1).astype(np.float32), (CELL, CELL_H), interpolation=cv2.INTER_AREA)
        y, x = divmod(i, COLS); atlas[y * CELL_H:(y + 1) * CELL_H, x * CELL:(x + 1) * CELL] = np.round(cell * 255)
    (APP / 'font_classic.wad').write_bytes(zlib.compress(atlas.tobytes(), 9))
    metrics = dict(family='classic', chars=CHARS, adv=adv[:len(CHARS)], cellW=CELL, cellH=CELL_H, cols=COLS, rows=rows, spread=spread,
                   icons={n: len(CHARS) + i for i, n in enumerate(ICONS)})
    (APP / 'font_classic.js').write_text("'use strict';\n/* Generated by tools/make_classic_assets.py: Archivo SemiBold and Material Design Icons (font_classic.wad). */\n"
                                         'module.exports = ' + json.dumps(metrics, ensure_ascii=False) + ';\n', encoding='utf-8')
    print('font atlas', atlas.shape, (APP / 'font_classic.wad').stat().st_size, 'bytes packed')


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('step', choices=['render', 'pack', 'font'])
    p.add_argument('--fonts'); p.add_argument('--icons'); p.add_argument('--work'); p.add_argument('--etctool')
    p.add_argument('--samples', type=int, default=36)
    args = p.parse_args()
    {'render': cmd_render, 'pack': cmd_pack, 'font': cmd_font}[args.step](args)
