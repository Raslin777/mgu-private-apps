"""Pack the path-traced light layers, engraved scales and SDF font for Crystal.

Input is the folder of scene-linear EXRs written by bake_scene.py. Output goes
to apps/cluster_3d. Every texture is registered 1:1 to the 1920x720 panel, so
the shader samples exactly one texel per pixel.

  crystal_base.wad    ETC2 RGBA  static light. RGB is chroma, alpha luminance.
  crystal_keys_a.wad  ETC2 RGBA  moving key lights 1 (alpha) and 2 (gray RGB)
  crystal_keys_b.wad  ETC2 RGBA  moving key lights 4 (alpha) and 3 (gray RGB)
  crystal_stones.wad  ETC2 RGBA  light from inside the stones: body (alpha), filament (gray RGB)
  crystal_art_*.wad   R8         dial engravings and icons for MPH or KM/H
  font_crystal.*      R8 SDF     Saira SemiCondensed SemiBold (OFL 1.1)

Alpha uses EAC, which has 8-bit base values and small steps. That is where the
dark gradients go, because ETC2 colour alone would band.

    python tools/crystal/make_assets.py --bake BAKE_DIR --fonts FONT_DIR

Needs a C compiler, numpy, opencv-python, OpenEXR and freetype-py.
"""
import argparse
import json
import math
from pathlib import Path

import ctypes
import subprocess
import tempfile
import zlib

import cv2
import freetype
import numpy as np
import OpenEXR

ROOT = Path(__file__).resolve().parents[2]
APP = ROOT / 'apps' / 'cluster_3d'
W, H = 1920, 720
# Full scale of each layer in scene-linear light. Mirrored in crystal_gl.js.
RANGE = {'base': 1.6, 'keys': 0.8, 'plate': 1.35, 'filament': 3.2}
CAMERA_Z, CAMERA_Y = 17.0, 0.9
DIAL_X, DIAL_Y = 3.86, -0.33


def load(folder, name):
    with OpenEXR.File(str(folder / (name + '.exr'))) as f:
        ch = f.channels()
        a = np.asarray(ch['RGB'].pixels, np.float32) if 'RGB' in ch else np.stack(
            [np.asarray(ch[c].pixels, np.float32) for c in 'RGB'], -1)
    # Average light, not display values, when scaling down to the panel.
    if a.shape[1] > W:
        a = cv2.resize(a, (W, H), interpolation=cv2.INTER_AREA)
    elif a.shape[1] < W:
        a = cv2.resize(a, (W, H), interpolation=cv2.INTER_CUBIC)
    return np.maximum(a, 0)


def vignette():
    y, x = np.mgrid[0:H, 0:W].astype(np.float32)
    d = np.hypot((x / W - .5) * 1.9, (y - H / 2) / 646 * 1.5)
    return (1 - .48 * np.clip(d - .55, 0, 1) ** 1.5)[..., None] ** 2.2


def codec():
    """Compile the encoder next to this script. It takes about a second."""
    so = Path(tempfile.mkdtemp()) / 'etc2.so'
    subprocess.run(['cc', '-O3', '-march=native', '-shared', '-fPIC', '-o', str(so), str(Path(__file__).with_name('etc2.c'))], check=True)
    return ctypes.CDLL(str(so))


def encode(rgb, alpha, name, weighted=False):
    rgba = np.zeros((H, W, 4), np.uint8)
    rgba[..., :3] = np.clip(rgb * 255 + .5, 0, 255)
    rgba[..., 3] = np.clip(alpha * 255 + .5, 0, 255)
    data, back = np.zeros(W * H, np.uint8), np.zeros_like(rgba)
    ptr = lambda a: a.ctypes.data_as(ctypes.c_void_p)
    encode.lib = getattr(encode, 'lib', None) or codec()
    encode.lib.etc2_encode(ptr(rgba), W, H, int(weighted), ptr(data))
    if encode.lib.etc2_decode(ptr(data), W, H, ptr(back)):
        raise SystemExit(name + ': the encoder wrote a mode the tester cannot read')
    err = back.astype(np.float32) - rgba
    psnr = lambda e: 10 * math.log10(255 ** 2 / max(1e-9, float((e ** 2).mean())))
    print('%-16s %8d bytes  colour %.1f dB  alpha %.1f dB, worst %d' % (name, data.size, psnr(err[..., :3]), psnr(err[..., 3]), np.abs(err[..., 3]).max()))
    (APP / (name + '.wad')).write_bytes(zlib.compress(data.tobytes(), 9))
    return back


def root(a, full):
    return np.sqrt(np.clip(a / full, 0, 1))


def lum(a):
    return a @ np.array([.2126, .7152, .0722], np.float32)


def layers(bake):
    v = vignette()
    base = load(bake, 'static') * v
    g = root(base, RANGE['base'])
    peak = g.max(2)
    chroma = g / np.maximum(peak, 1e-4)[..., None]
    # Chroma of a nearly black pixel is noise. Fade it to the local average.
    soft = cv2.GaussianBlur(g, (0, 0), 6)
    soft /= np.maximum(soft.max(2, keepdims=True), 1e-4)
    k = np.clip(peak * 18, 0, 1)[..., None]
    encode(chroma * k + soft * (1 - k), peak, 'crystal_base', True)
    key = [root(lum(load(bake, 'k%d' % i) * v), RANGE['keys']) for i in (1, 2, 3, 4)]
    gray = lambda a: np.repeat(a[..., None], 3, 2)
    encode(gray(key[1]), key[0], 'crystal_keys_a')
    encode(gray(key[2]), key[3], 'crystal_keys_b')
    # Lens bloom belongs to the light itself, so it dims and changes colour
    # with each stone. Quarter-size blurs are enough for wide halos.
    out = []
    for name in ('plate', 'filament'):
        a = lum(load(bake, name))
        q = cv2.resize(np.minimum(a, 3), (W // 4, H // 4), interpolation=cv2.INTER_AREA)
        halo = sum(cv2.GaussianBlur(q, (0, 0), s / 4) * w for s, w in ((3, .035), (9, .035), (26, .030)))
        a = a + cv2.resize(halo, (W, H), interpolation=cv2.INTER_CUBIC)
        out.append(root(np.maximum(a - .0006, 0), RANGE[name]))
    encode(gray(out[1]), out[0], 'crystal_stones')


# ---------------------------------------------------------------- engravings
S = 8  # supersampling of the engraved art


def project(x, y, z):
    k = CAMERA_Z / (CAMERA_Z - z)
    return 960 + 100 * x * k, 323 - 100 * ((y - CAMERA_Y) * k + CAMERA_Y)


class Face:
    def __init__(self, file):
        self.face = freetype.Face(str(file))

    def outline(self, ch, cap, cap_units=None):
        f = self.face
        f.set_char_size(64 * 1000)
        f.load_char(ch, freetype.FT_LOAD_NO_HINTING | freetype.FT_LOAD_NO_BITMAP)
        return f

    def mask(self, ch, px):
        """8-bit coverage of one glyph at `px` em size, with its bearing and advance."""
        f = self.face
        f.set_char_size(int(round(px * 64)))
        f.load_char(ch, freetype.FT_LOAD_RENDER | freetype.FT_LOAD_NO_HINTING)
        b = f.glyph.bitmap
        a = np.array(b.buffer, np.uint8).reshape(b.rows, b.pitch)[:, :b.width] if b.rows else np.zeros((0, 0), np.uint8)
        return a, f.glyph.bitmap_left, f.glyph.bitmap_top, f.glyph.linearHoriAdvance / 65536

    def cap(self, px):
        return self.mask('H', px)[0].shape[0]


def stamp(dst, a, x, y, gain=1.0):
    x, y = int(round(x)), int(round(y))
    h, w = a.shape
    if h:
        view = dst[y:y + h, x:x + w]
        np.maximum(view, a[:view.shape[0], :view.shape[1]] * gain, out=view)


def write(dst, face, text, cx, cy, cap, align=.5, gain=1.0, track=0.0):
    """Draw at supersampled scale. cap is the capital height in panel pixels."""
    em = cap * S / .70
    em *= cap * S / face.cap(em)
    run = [face.mask(c, em) for c in text]
    width = sum(r[3] for r in run) + track * cap * S * (len(run) - 1)
    pen = cx * S - width * align
    base = cy * S + cap * S / 2
    for a, left, top, adv in run:
        stamp(dst, a, pen + left, base - top, gain)
        pen += adv + track * cap * S


def bar(dst, c, angle, r0, r1, w, gain=1.0):
    a = math.radians(angle)
    d, n = np.array([math.cos(a), -math.sin(a)]), np.array([math.sin(a), math.cos(a)])
    p = [c + d * r0 - n * w / 2, c + d * r1 - n * w / 2, c + d * r1 + n * w / 2, c + d * r0 + n * w / 2]
    layer = np.zeros(dst.shape, np.uint8)
    cv2.fillConvexPoly(layer, np.round(np.array(p) * S * 16).astype(np.int32), 255, cv2.LINE_AA, 4)
    np.maximum(dst, layer * gain, out=dst)


FACE = 376     # square dial region
SIDE_W = 150   # icon and label column of one side panel
SIDE_Y, SIDE_H = 232, 320


def dial(face, side, top, step, sub, cap, scale=1):
    # Exact sub-pixel center inside the layer that crystal.js mounts.
    x, y = project(DIAL_X * side, DIAL_Y, -.30)
    c = np.array([x - (392 if side < 0 else 1151), y - 165])
    k = 100 * CAMERA_Z / (CAMERA_Z + .30)
    a = np.zeros((FACE * S, FACE * S), np.float32)
    n = top // step
    for i in range(n * sub + 1):
        major = i % sub == 0
        bar(a, c, 225 - 270 * i / (n * sub), (1.66 if major else 1.735) * k, 1.83 * k, (.042 if major else .017) * k, 1 if major else .52)
    for i in range(n + 1):
        # Set both end numerals a little inside, so a resting hand never
        # strikes through the zero.
        t = math.radians(225 - 270 * i / n - (6.6 if i == 0 else -4.5 if i == n else 0))
        write(a, face, str(i * step // scale), c[0] + 1.42 * k * math.cos(t), c[1] - 1.42 * k * math.sin(t), cap * k)
    return cv2.resize(a, (FACE, FACE), interpolation=cv2.INTER_AREA)


ICONS = dict(oil=0xf03c7, cool=0xf03c8, low=0xf0c4a, high=0xf0c4c, fuel=0xf0298, clock=0xf0150,
             road=0xf0462, turbo=0xf101a, engine=0xf01fb)


def icon(dst, mdi, name, cx, cy, size):
    em = size * S
    a, _, _, _ = mdi.mask(chr(ICONS[name]), em)
    stamp(dst, a, cx * S - a.shape[1] / 2, cy * S - a.shape[0] / 2)


def art(fonts):
    bold, mid, mdi = Face(fonts['bold']), Face(fonts['medium']), Face(fonts['icons'])
    k = CAMERA_Z / (CAMERA_Z + .364)
    left, right = (np.zeros((SIDE_H * S, SIDE_W * S), np.float32) for _ in range(2))
    for dst, sx, x0, rows in ((left, -9.12, 60, (('turbo', 'BOOST', .71), ('engine', 'TORQUE', -.52), ('clock', '', -1.72), ('road', '', -2.20))),
                              (right, 6.98, 1637, (('oil', 'OIL', .71), ('cool', 'COOLANT', -.52), ('fuel', '', -1.72)))):
        for name, label, y in rows:
            px, py = project(sx + .13, y, -.364)
            icon(dst, mdi, name, px - x0, py - SIDE_Y, (24 if name in ('clock', 'road') else 26) * k)
            if label:
                lx, ly = project(sx + .34, y, -.364)
                write(dst, mid, label, lx - x0, ly - SIDE_Y, 15.5 * k, 0, track=.05)
    shrink = lambda a: cv2.resize(a, (a.shape[1] // S, a.shape[0] // S), interpolation=cv2.INTER_AREA)
    lamps = []
    for name in ('low', 'high'):
        a = np.zeros((40 * S, 48 * S), np.float32)
        icon(a, mdi, name, 24, 20, 34)
        lamps.append(shrink(a))
    rpm = dial(bold, 1, 8000, 1000, 5, .205, 1000)
    for unit, speed in (('mph', dial(bold, -1, 160, 20, 4, .205)), ('kmh', dial(bold, -1, 260, 20, 2, .180))):
        sheet = np.zeros((FACE, 1056), np.float32)
        sheet[:, :FACE], sheet[:, FACE:2 * FACE] = speed, rpm
        sheet[:SIDE_H, 752:752 + SIDE_W] = shrink(left)
        sheet[:SIDE_H, 904:904 + SIDE_W] = shrink(right)
        sheet[328:368, 752:800], sheet[328:368, 808:856] = lamps
        data = np.clip(sheet + .5, 0, 255).astype(np.uint8)
        (APP / ('crystal_art_%s.wad' % unit)).write_bytes(zlib.compress(data.tobytes(), 9))
        print('crystal_art_' + unit, data.shape[1], data.shape[0], data.size)


def font(fonts):
    """Distance field with exact spacing. Larger cells than the other atlases keep corners square."""
    chars = json.loads((APP / 'font_sans.js').read_text(encoding='utf-8').split('module.exports = ')[1].rstrip().rstrip(';'))['chars']
    cw, ch, cols, spread, cap, base = 84, 88, 12, 8, 54, 66
    rows = -(-len(chars) // cols)
    f, up = Face(fonts['bold']), 8
    em = cap * up / .70
    em *= cap * up / f.cap(em)
    sheet = np.zeros((rows * ch, cols * cw), np.uint8)
    adv = []
    for i, c in enumerate(chars):
        a, left, top, advance = f.mask(c, em)
        big = np.zeros((ch * up, cw * up), np.uint8)
        if a.size:
            # Centre each glyph on its advance, as text.js lays it out.
            x = int(round(cw * up / 2 - advance / 2 + left))
            y = base * up - top
            x0, y0 = max(0, x), max(0, y)
            part = a[y0 - y:ch * up - y, x0 - x:cw * up - x]
            big[y0:y0 + part.shape[0], x0:x0 + part.shape[1]] = part
        inside = (big > 127).astype(np.uint8)
        d = cv2.distanceTransform(inside, cv2.DIST_L2, 5) - cv2.distanceTransform(1 - inside, cv2.DIST_L2, 5)
        d = cv2.resize(d, (cw, ch), interpolation=cv2.INTER_AREA) / up
        r, q = divmod(i, cols)
        sheet[r * ch:(r + 1) * ch, q * cw:(q + 1) * cw] = np.clip((d / (2 * spread) + .5) * 255 + .5, 0, 255)
        adv.append(round(advance / up / ch, 5))
    (APP / 'font_crystal.wad').write_bytes(zlib.compress(sheet.tobytes(), 9))
    meta = dict(family='crystal', chars=chars, cellW=cw, cellH=ch, cols=cols, rows=rows, spread=spread, cap=cap, baseline=base, adv=adv)
    (APP / 'font_crystal.js').write_text("'use strict';\n/* Generated by tools/crystal/make_assets.py from Saira SemiCondensed SemiBold (OFL 1.1). */\nmodule.exports = "
                                         + json.dumps(meta, ensure_ascii=False, separators=(',', ':')) + ';\n', encoding='utf-8')
    print('font_crystal', sheet.shape[1], sheet.shape[0], sheet.size)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--bake', type=Path)
    p.add_argument('--fonts', type=Path, required=True, help='folder holding the Saira TTFs and materialdesignicons-webfont.ttf')
    a = p.parse_args()
    find = lambda n: next(a.fonts.rglob(n))
    fonts = dict(bold=find('SairaSemiCondensed_600SemiBold.ttf'), medium=find('SairaSemiCondensed_500Medium.ttf'), icons=find('materialdesignicons-webfont.ttf'))
    if a.bake:
        layers(a.bake)
    art(fonts)
    font(fonts)


if __name__ == '__main__':
    main()
