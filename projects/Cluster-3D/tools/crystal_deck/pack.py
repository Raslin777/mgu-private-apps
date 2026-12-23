"""Pack the traced plates into the textures the app loads.

  crystal_deck_plate.wad   the scene with every gauge dark, ETC2 RGBA: brightness
                           in alpha, colour difference in red and green
  crystal_deck_lights.wad  where each gauge's light lands, RGBA
  crystal_deck_tiles.wad   marks that never change shape, RGBA with alpha
"""
import ctypes, math, os, subprocess, sys, tempfile, zlib
import cv2
import numpy as np
from exr import load
from grade_terrain import enc

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.join(HERE, '..', '..', 'apps', 'cluster_3d')
D = sys.argv[1]
ART = sys.argv[2] if len(sys.argv) > 2 else 'work/art.png'
W, H, PH = 1920, 646, 648          # ETC2 needs a height in fours


def L(n):
    c = load(f'{D}/{n}.exr')
    return np.stack([c[[k for k in c if k.endswith(x)][0]].squeeze() for x in 'RGB'], -1)


def fit(a, w, h):
    return a if a.shape[:2] == (h, w) else cv2.resize(a.astype(np.float32), (w, h), interpolation=cv2.INTER_AREA)


def save(name, data):
    with open(os.path.join(APP, name), 'wb') as f:
        f.write(zlib.compress(data.tobytes(), 9))
    print('%-26s %8d bytes' % (name, data.size))


rng = np.random.default_rng(3)
q = lambda a: np.clip(a * 255 + rng.uniform(0, 1, a.shape), 0, 255).astype(np.uint8)
step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
mix = lambda a, b, t: a + (b - a) * t
panel = lambda l: np.clip(l, 0, 1) ** (1 / 2.2)      # the shaders' display curve
cover = lambda d: np.clip(0.5 - d, 0, 1)
rgb = lambda *v: np.array(v, np.float64)


def grid(x, y, w, h):
    return np.meshgrid(np.arange(w) + x + 0.5, np.arange(h) + y + 0.5)


def box(px, py, bx, by, r):
    qx, qy = np.abs(px) - bx + r, np.abs(py) - by + r
    return np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r


# ---- the scene, with the parts of the route that do not move --------------
# crystal_deck_gl.js adds the moving dashes and flow to exactly these values.
def road_x(z):
    a, b = np.clip((z - 8) / 14, 0, 1), np.clip((z - 26) / 60, 0, 1)
    return -0.98 * a * a * (3 - 2 * a) + 5.2 * b * b * (3 - 2 * b)


def route(lin):
    y0, y1 = 309, 592
    px, py = grid(0, y0, W, y1 - y0)
    z = 777.0 / (py - 300)
    dx = np.abs((px - 960) * z / 1400 - road_x(z))
    texel, on = z / 1400, dx <= 0.2
    low, far = 1 - step(542, 588, py), 1 - step(34, 80, z)
    out = lin[y0:y1].astype(np.float64)
    lane = np.minimum(np.abs(dx - 0.061), np.abs(dx - 0.121))
    out += rgb(0.17, 0.23, 0.28) * (0.42 * step(5.5, 9, z) * np.clip(0.75 - (lane - 0.0013) / texel, 0, 1) * low * far)[..., None]
    w = 0.025
    ribbon = np.clip((w - dx) / texel + 0.5, 0, 1)
    core, sheen = 1 - step(0.35, 1.0, dx / w), 0.68 + 0.32 * (1 - step(3.2, 7.0, z))
    blue = mix(rgb(0.035, 0.170, 0.390), rgb(0.150, 0.470, 0.800), (core * 0.62 + 0.32 * 0.42)[..., None]) * sheen[..., None]
    blue += rgb(0.10, 0.26, 0.40) * (step(0.62, 0.95, dx / w) * ribbon)[..., None]
    out = mix(out, blue, (ribbon * low * (0.35 + 0.65 * far) * 0.94)[..., None])
    out += rgb(0.020, 0.075, 0.150) * (np.exp(-np.maximum(dx - w, 0) * 46) * (1 - ribbon) * low * far)[..., None]
    ax, ay = px - 960, py - 463
    s = np.abs(ax)
    d = np.maximum(s * 0.8 - (ay + 20) * 0.6, -0.39 * s + (ay - 7) * 0.921)
    face = np.where((ax < 0)[..., None], rgb(0.36, 0.72, 0.98), rgb(0.13, 0.43, 0.78))
    face = face + rgb(0.40, 0.36, 0.28) * np.exp(-s * 0.55)[..., None] + rgb(0.30, 0.34, 0.32) * np.exp(-np.abs(d + 1.6) * 0.9)[..., None]
    arrow = cover(d)
    out *= (1 - np.exp(-np.maximum(d - 1, 0) * 0.16) * 0.55 * (1 - arrow) * 0.75)[..., None]
    out = mix(out, face, arrow[..., None])
    res = lin.astype(np.float64).copy()
    res[y0:y1] = np.where(on[..., None], out, res[y0:y1])
    return res


def codec():
    so = os.path.join(tempfile.mkdtemp(), 'etc2.so')
    subprocess.run(['cc', '-O3', '-march=native', '-shared', '-fPIC', '-o', so, os.path.join(HERE, '..', 'crystal', 'etc2.c')], check=True)
    return ctypes.CDLL(so)


scene = np.clip(route(enc(np.clip(fit(L('base'), W, H), 0, 1)) ** 2.2), 0, 1)
g = panel(scene)
g = np.concatenate([g, g[-1:], g[-1:]])
R = 0.6
Y = (g[..., 0] + 2 * g[..., 1] + g[..., 2]) / 4
Co, Cg = (g[..., 0] - g[..., 2]) / 2, (2 * g[..., 1] - g[..., 0] - g[..., 2]) / 4
print('chroma peak', np.abs(Co).max(), np.abs(Cg).max())
rgba = np.zeros((PH, W, 4), np.uint8)
c8 = lambda c: np.clip(c / R * 255 + 128, 0, 255).round().astype(np.uint8)
rgba[..., 0], rgba[..., 1], rgba[..., 3] = c8(Co), c8(Cg), np.clip(Y * 255 + 0.5, 0, 255)
rgba[..., 2] = (rgba[..., 0].astype(int) + rgba[..., 1]) // 2
lib, data, back = codec(), np.zeros(W * PH, np.uint8), np.zeros_like(rgba)
ptr = lambda a: a.ctypes.data_as(ctypes.c_void_p)
lib.etc2_encode(ptr(rgba), W, PH, 0, ptr(data))
if lib.etc2_decode(ptr(data), W, PH, ptr(back)):
    raise SystemExit('the encoder wrote a mode the tester cannot read')


def show(c):
    y, co, cg = c[..., 3] / 255, (c[..., 0] / 255 - 0.50196) * R, (c[..., 1] / 255 - 0.50196) * R
    return np.clip(np.stack([y - cg + co, y + cg, y - cg - co], -1), 0, 1)


err = (show(back.astype(np.float64)) - np.clip(g, 0, 1)) * 255
print('plate %.1f dB, worst %.0f, 99.9%% within %.1f levels' % (10 * math.log10(255 ** 2 / (err ** 2).mean()), np.abs(err).max(), np.percentile(np.abs(err), 99.9)))
save('crystal_deck_plate.wad', data)
cv2.imwrite('work/plate.png', (show(back.astype(np.float64)) * 255 + 0.5).astype(np.uint8)[..., ::-1])

# ---- light atlas -----------------------------------------------------------
A = np.zeros((494, 768, 4), np.uint8)
A[..., 3] = 255
r = [fit(L(f'red{k}'), 760, 276) for k in (0, 1)]
E = [np.maximum(x[..., 1], 0) for x in r]
G = lambda a: cv2.GaussianBlur(a.astype(np.float32), (0, 0), .8)
col = np.arange(760) + 1150.5
ahead = sum((col >= x).astype(int) for x in (1256, 1323, 1392, 1463, 1536, 1609, 1687))
w = np.repeat((ahead % 2)[None], 276, 0).astype(np.float32)


def where(c):      # ratio of the measurement passes, from the slab in front at each column
    a = [np.clip(G(x[..., c]) / np.maximum(G(x[..., 1]), 2e-3), 0, 1) for x in r]
    return cv2.medianBlur((a[0] * (1 - w) + a[1] * w).astype(np.float32), 3)


u, v = where(0), where(2)
s = lambda a, k: q(np.sqrt(np.clip(a / k, 0, 1)))
A[:276, :760, 0] = s(E[0], 1.6); A[:276, :760, 1] = s(E[1], 1.6); A[:276, :760, 2] = q(u); A[:276, :760, 3] = q(v)
# speed states: luma only, the colour is applied live
for i in range(4):
    lum = fit(L(f'sp{i + 1}'), 392, 216) @ np.array([.2126, .7152, .0722])
    A[277:493, :320, i] = q(np.clip(lum[:, 28:348] / 1.30, 0, 1) ** (1 / 2.2))
# thermal bars
for i in range(2):
    x = fit(L(f'temp{i}'), 320, 240)
    e = np.maximum(x[..., 1], 0)
    uu = np.where(e > 4e-3, np.clip(x[..., 0] / np.maximum(e, 1e-3), 0, 1), 0)
    uu = cv2.bilateralFilter(uu.astype(np.float32), 5, .12, 2)
    A[277:492, 322:582, i * 2] = s(e[25:240, 50:310], .8); A[277:492, 322:582, i * 2 + 1] = q(uu[25:240, 50:310])
f = fit(L('fuel'), 400, 260)[60:260, 80:370, 1]
A[277:377, 584:729, 0] = s(cv2.resize(f.astype(np.float32), (145, 100), interpolation=cv2.INTER_AREA), .8)
save('crystal_deck_lights.wad', A)

# ---- tiles -----------------------------------------------------------------
# Places in the atlas and on the scene are CrystalDeck.tiles in crystal_deck.js.
# The panel blends in display values. Solving for alpha and colour over the
# scene behind a tile gives the same result as mixing the light itself.
T = np.zeros((210, 256, 4), np.uint8)


def tile(at, back_lin, keep, add):
    """The scene behind is scaled by keep, then add is put on top (light)."""
    k = np.clip(keep, 0, 1) ** (1 / 2.2)
    want = panel(np.clip(back_lin * np.clip(keep, 0, 1)[..., None] + add, 0, 1))
    a = np.clip(1 - k, 0, 1)
    c = np.where(a[..., None] > 1e-3, (want - panel(back_lin) * (1 - a)[..., None]) / np.maximum(a, 1e-3)[..., None], 0)
    # A bright edge can need more cover than the light behind it loses.
    grow = np.maximum(c.max(-1), 1)
    a2 = np.clip(a * grow, 0, 1)
    c = np.where(a2[..., None] > 1e-3, (want - panel(back_lin) * (1 - a2)[..., None]) / np.maximum(a2, 1e-3)[..., None], 0)
    x, y = at
    h, w_ = keep.shape
    T[y:y + h, x:x + w_, :3] = np.clip(c * 255 + 0.5, 0, 255)
    T[y:y + h, x:x + w_, 3] = np.clip(a2 * 255 + 0.5, 0, 255)


def pane(at, rect, centre, half, r_, border):
    x, y, w_, h = rect
    px, py = grid(x, y, w_, h)
    dx, dy = px - centre[0], py - centre[1]
    d = box(dx, dy, half[0], half[1], r_)
    p = mix(rgb(0.052, 0.130, 0.245), rgb(0.030, 0.078, 0.150), step(-half[1], half[1], dy)[..., None])
    band = np.abs(np.mod((dx + dy) / (half[0] * 2.4) + 0.72, 1) - 0.5)
    p = p + rgb(0.030, 0.046, 0.060) * (1 - step(0, 0.25, band))[..., None]
    c = cover(d) * 0.94
    tile(at, scene[y:y + h, x:x + w_], 1 - 0.78 * c, p * c[..., None] + rgb(0.20, 0.36, 0.52) * (cover(np.abs(d + 1.2) - 0.7) * border)[..., None])


pane((187, 0), (759, 309, 66, 42), (792, 330), (31, 18.5), 3, 0.55)
pane((0, 100), (1013, 341, 142, 70), (1084, 376), (69, 33), 5, 0.85)
# speed limit plate, over the dark wing
px, py = grid(-50, -54.5, 100, 109)
d = box(px, py, 28, 33, 6)
paint = mix(rgb(0.80, 0.83, 0.86), rgb(0.56, 0.60, 0.65), step(-34, 34, py)[..., None])
paint = mix(paint, rgb(0.060, 0.070, 0.085), (cover(np.abs(d + 3.2) - 0.75) * 0.55)[..., None])
c = cover(d)
tile((144, 100), np.full(paint.shape, 0.006), (1 - 0.55 * np.exp(-np.maximum(d, 0) * 0.22) * (1 - c)) * (1 - c), paint * c[..., None])
# mode mark: two slanted chips
px, py = grid(821, 184, 30, 18)
cx, cy = px - 836 + (py - 193) * 0.42, py - 193
a, b = cover(box(cx + 5.5, cy, 4.2, 6.6, 0.6)), cover(box(cx - 5.5, cy, 4.2, 6.6, 0.6))
tile((187, 44), scene[184:202, 821:851], (1 - a) * (1 - b), rgb(0.045, 0.340, 0.720) * a[..., None] + rgb(0.700, 0.040, 0.050) * b[..., None])
# cover art of the media card
px, py = grid(1208, 472, 85, 86)
d = box(px - 1250.5, py - 515, 40, 41, 1.5)
art = cv2.cvtColor(cv2.imread(ART), cv2.COLOR_BGR2RGB)
art = cv2.resize(art, (80, 82), interpolation=cv2.INTER_AREA).astype(np.float64) / 255
full = np.pad(art, ((2, 2), (3, 2), (0, 0)), mode='edge') ** 2.2
c = cover(d)
tile((100, 0), scene[472:558, 1208:1293], 1 - c, full * c[..., None] + rgb(0.16, 0.19, 0.22) * cover(np.abs(d + 0.6) - 0.5)[..., None])
save('crystal_deck_tiles.wad', T)
cv2.imwrite('work/tiles.png', T[..., [2, 1, 0, 3]])
