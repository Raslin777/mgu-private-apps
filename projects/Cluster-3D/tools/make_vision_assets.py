"""Bake high-resolution studio GPU textures (.wad RGBA8) for BMW Vision Neue-M 3D.

Uses pure NumPy + OpenCV (zero Pillow dependency). Generates:
  1. apps/cluster_3d/vision_mat.wad    (512x512 RGBA8, 1.0 MiB):
       R = 2x2 twill forged/woven carbon-fiber sheen (Sport mode)
       G = anisotropic brushed satin platinum/aluminum grain (Comfort / Eco Pro)
       B = concentric watchmaker guilloche micro-grooves (recessed dial dish)
       A = brushed metallic micro-roughness / shimmer
  2. apps/cluster_3d/vision_emblem.wad (512x256 RGBA8, 512 KiB):
       Left  256x256 (u=0.0..0.5): Sculpted 3D glass-domed BMW Roundel (Eco / Comfort)
       Right 256x256 (u=0.5..1.0): Sculpted 3D beveled brushed-chrome BMW ///M badge (Sport)
"""
from pathlib import Path
import math
import zlib
import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
APP_DIR = ROOT / 'apps' / 'cluster_3d'
PREV_DIR = ROOT / 'previews'
PREV_DIR.mkdir(exist_ok=True)


def bake_material_atlas():
    size = 512
    y, x = np.mgrid[0:size, 0:size].astype(np.float32)

    # R: Crisp 2x2 twill carbon fiber weave (seamless tileable!)
    period = 16.0
    tx = (x / period) * 2.0 * np.pi
    ty = (y / period) * 2.0 * np.pi
    cell_x = (x // 4).astype(np.int32)
    cell_y = (y // 4).astype(np.int32)
    twill = ((cell_x + cell_y) % 4 < 2).astype(np.float32)
    sub_x = (x % 4) / 4.0
    sub_y = (y % 4) / 4.0
    fiber_h = np.sin(sub_x * np.pi) * (0.72 + 0.28 * np.cos(ty * 2.0))
    fiber_v = np.sin(sub_y * np.pi) * (0.72 + 0.28 * np.cos(tx * 2.0))
    carbon = np.where(twill > 0.5, 0.34 + 0.66 * fiber_h, 0.14 + 0.54 * fiber_v)
    carbon = np.clip(carbon, 0.0, 1.0)

    # G: Ultra-fine anisotropic brushed satin platinum / aluminum streaks (seamless tileable)
    rng = np.random.default_rng(2026)
    row_noise = rng.normal(0.0, 0.14, (size, 1)).astype(np.float32)
    fine_noise = rng.normal(0.0, 0.08, (size, size)).astype(np.float32)
    brushed = np.zeros((size, size), dtype=np.float32)
    for shift in range(-6, 7):
        brushed += np.roll(fine_noise, shift, axis=1)
    brushed = 0.56 + row_noise + brushed / 13.0 + 0.08 * np.sin(y * (2.0 * np.pi / 32.0))
    brushed = np.clip(brushed, 0.0, 1.0)

    # B: Watchmaker concentric precision guilloche grooves
    cx = (x - size * 0.5) / (size * 0.5)
    cy = (y - size * 0.5) / (size * 0.5)
    rad = np.sqrt(cx * cx + cy * cy)
    ang = np.arctan2(cy, cx)
    grooves = 0.5 + 0.38 * np.sin(rad * 170.0) + 0.12 * np.cos(ang * 36.0 + rad * 28.0)
    grooves = np.clip(grooves, 0.0, 1.0)

    # A: Fine micro-metallic specular roughness
    rough = 0.5 + 0.25 * np.sin((x + y) * 0.35) * np.cos((x - y) * 0.22) + rng.normal(0.0, 0.06, (size, size))
    rough = np.clip(rough, 0.0, 1.0)

    rgba = np.stack([
        (carbon * 255).astype(np.uint8),
        (brushed * 255).astype(np.uint8),
        (grooves * 255).astype(np.uint8),
        (rough * 255).astype(np.uint8),
    ], axis=-1)

    out_wad = APP_DIR / 'vision_mat.wad'
    out_wad.write_bytes(rgba.tobytes())
    print(f'Baked {out_wad} ({out_wad.stat().st_size} bytes, 512x512 RGBA8)')


def alpha_over(dst_rgba, src_rgba):
    sa = src_rgba[..., 3:4]
    da = dst_rgba[..., 3:4]
    oa = sa + da * (1.0 - sa)
    out_rgb = (src_rgba[..., :3] * sa + dst_rgba[..., :3] * da * (1.0 - sa)) / np.maximum(oa, 1e-5)
    return np.concatenate([out_rgb, oa], axis=-1)


def draw_bmw_roundel(size=1024):
    """Render photorealistic studio-lit 3D BMW Roundel at 4x supersampling (returns 256x256 RGBA8)."""
    y, x = np.mgrid[0:size, 0:size].astype(np.float32)
    cx = (x - size * 0.5) / (size * 0.45)
    cy = (y - size * 0.5) / (size * 0.45)
    r = np.sqrt(cx * cx + cy * cy)
    ang = np.arctan2(cy, cx)

    dome_z = np.sqrt(np.clip(1.0 - r * r * 0.72, 0.05, 1.0))
    nx = cx * 0.78
    ny = cy * 0.78
    nz = dome_z
    nlen = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    nx /= nlen; ny /= nlen; nz /= nlen

    key = np.clip(nx * (-0.32) + ny * (-0.68) + nz * 0.66, 0.0, 1.0)
    spec = np.power(np.clip(nx * (-0.20) + ny * (-0.52) + nz * 0.83, 0.0, 1.0), 24.0)
    glint = np.exp(-np.power((cy + 0.42 + cx * 0.25) * 4.5, 2.0)) * np.clip(1.0 - r, 0.0, 1.0)

    outer_mask = np.clip((1.00 - r) * 65.0, 0.0, 1.0)
    bezel_ring = (r >= 0.895) & (r <= 1.00)
    black_ring = (r >= 0.595) & (r < 0.895)
    inner_ring = (r >= 0.560) & (r < 0.605)

    chrome_val = np.clip(0.32 + 0.56 * key + 0.55 * spec + 0.14 * np.cos(ang * 2.0 + 0.6), 0.0, 1.0)
    chrome_rgb = np.stack([chrome_val * 0.95, chrome_val * 0.97, chrome_val * 1.02], axis=-1)

    black_val = np.clip(0.025 + 0.05 * key + 0.22 * spec + 0.14 * glint, 0.0, 1.0)
    black_rgb = np.stack([black_val * 0.95, black_val * 0.98, black_val * 1.06], axis=-1)

    # Bavarian propeller quadrants: Top-Left & Bottom-Right = BMW Sky Blue
    is_blue = ((cx < 0) & (cy < 0)) | ((cx >= 0) & (cy >= 0))
    blue_base = np.array([0.04, 0.48, 0.95], dtype=np.float32)
    white_base = np.array([0.92, 0.94, 0.97], dtype=np.float32)
    quad_col = np.where(is_blue[..., None], blue_base, white_base)
    quad_lit = quad_col * (0.60 + 0.46 * key)[..., None] + np.array([0.96, 0.98, 1.0], dtype=np.float32) * (spec * 0.55 + glint * 0.30)[..., None]

    cross = (r < 0.565) & ((np.abs(cx) < 0.018) | (np.abs(cy) < 0.018))

    rgb = np.zeros((size, size, 3), dtype=np.float32)
    rgb = np.where((r < 0.565)[..., None], quad_lit, rgb)
    rgb = np.where(cross[..., None], chrome_rgb * 0.92, rgb)
    rgb = np.where(inner_ring[..., None], chrome_rgb, rgb)
    rgb = np.where(black_ring[..., None], black_rgb, rgb)
    rgb = np.where(bezel_ring[..., None], chrome_rgb, rgb)

    out = np.concatenate([np.clip(rgb, 0.0, 1.0), outer_mask[..., None]], axis=-1)

    # Crisp rotated metallic 'B', 'M', 'W' letters centered on upper piano-black ring
    ring_r = size * 0.45 * 0.745
    c0 = size * 0.5
    for ch, deg in [('B', -46.0), ('M', 0.0), ('W', 46.0)]:
        patch = np.zeros((220, 220), dtype=np.uint8)
        font = cv2.FONT_HERSHEY_DUPLEX
        scale = 3.1
        thick = 11
        (tw, th), _ = cv2.getTextSize(ch, font, scale, thick)
        org = (int(110 - tw * 0.5), int(110 + th * 0.5))
        cv2.putText(patch, ch, org, font, scale, 255, thick, cv2.LINE_AA)
        M = cv2.getRotationMatrix2D((110, 110), -deg, 1.0)
        rot = cv2.warpAffine(patch, M, (220, 220), flags=cv2.INTER_CUBIC)
        rad_a = math.radians(deg - 90.0)
        lx = int(c0 + math.cos(rad_a) * ring_r)
        ly = int(c0 + math.sin(rad_a) * ring_r)
        x0, y0 = lx - 110, ly - 110
        a_l = (rot.astype(np.float32) / 255.0)[..., None]
        letter_rgb = np.array([0.94, 0.96, 1.0], dtype=np.float32)
        roi = out[y0:y0 + 220, x0:x0 + 220, :3]
        out[y0:y0 + 220, x0:x0 + 220, :3] = roi * (1.0 - a_l) + letter_rgb * a_l

    u8 = (np.clip(out, 0.0, 1.0) * 255).astype(np.uint8)
    return cv2.resize(u8, (256, 256), interpolation=cv2.INTER_AREA)


def draw_m_badge(size=1024):
    """Render studio-lit sculpted 3D BMW ///M Motorsport emblem at 4x supersampling (returns 256x256 RGBA8)."""
    out = np.zeros((size, size, 4), dtype=np.float32)

    cy = size * 0.50
    h = size * 0.28
    y0 = cy - h * 0.5
    y1 = cy + h * 0.5
    skew = h * 0.44
    sw = size * 0.092
    gap = size * 0.008
    x0 = size * 0.080

    # Soft crimson/blue ambient halo behind badge
    glow = np.zeros((size, size, 4), dtype=np.float32)
    cv2.ellipse(glow, (int(size * 0.5), int(cy)), (int(size * 0.42), int(h * 0.72)), 0, 0, 360, (0.95, 0.12, 0.16, 0.26), -1)
    glow = cv2.GaussianBlur(glow, (0, 0), 42)
    out = alpha_over(out, glow)

    stripes = [
        (0.18, 0.64, 0.99),   # BMW M Light Sky Blue
        (0.08, 0.22, 0.72),   # BMW M Deep Royal Navy
        (0.95, 0.09, 0.13),   # BMW M Motorsport Crimson
    ]

    yy = np.linspace(0.0, 1.0, size, dtype=np.float32)[:, None]
    y_rel = np.clip((yy - y0 / size) / (h / size), 0.0, 1.0)

    for i, col in enumerate(stripes):
        bx = x0 + i * (sw + gap)
        pts = np.array([
            [bx + skew, y0],
            [bx + sw + skew, y0],
            [bx + sw, y1],
            [bx, y1],
        ], dtype=np.int32)
        mask = np.zeros((size, size), dtype=np.uint8)
        cv2.fillPoly(mask, [pts], 255, lineType=cv2.LINE_AA)
        m = mask.astype(np.float32) / 255.0
        # Studio metallic specular sheen along top 45%
        sheen = 0.85 + 0.35 * np.exp(-np.power((y_rel - 0.24) * 5.0, 2.0)) - 0.18 * y_rel
        src = np.zeros((size, size, 4), dtype=np.float32)
        for ci in range(3):
            src[..., ci] = np.clip(col[ci] * sheen, 0.0, 1.0)
        src[..., 3] = m
        out = alpha_over(out, src)

    # Sculpted brushed liquid-chrome iconic BMW 'M' next to stripes
    mx = x0 + 3 * (sw + gap) + size * 0.012
    leg = size * 0.106
    m_pts = np.array([
        [mx + skew, y0],
        [mx + leg + skew, y0],
        [mx + leg * 1.72, y1 - h * 0.24],
        [mx + leg * 2.55 + skew, y0],
        [mx + leg * 3.55 + skew, y0],
        [mx + leg * 3.55, y1],
        [mx + leg * 2.58, y1],
        [mx + leg * 2.58 + skew * 0.55, y0 + h * 0.44],
        [mx + leg * 1.85, y1],
        [mx + leg * 1.18, y1],
        [mx + leg * 0.92 + skew * 0.55, y0 + h * 0.44],
        [mx + leg * 0.95, y1],
        [mx, y1],
    ], dtype=np.int32)
    mask_m = np.zeros((size, size), dtype=np.uint8)
    cv2.fillPoly(mask_m, [m_pts], 255, lineType=cv2.LINE_AA)
    m = mask_m.astype(np.float32) / 255.0

    # Liquid-chrome studio reflection band across 'M'
    chrome_grad = 0.64 + 0.34 * np.cos((y_rel - 0.18) * np.pi * 2.2) + 0.28 * np.exp(-np.power((y_rel - 0.22) * 8.0, 2.0))
    chrome_grad = np.clip(chrome_grad, 0.36, 1.0)
    src_m = np.zeros((size, size, 4), dtype=np.float32)
    src_m[..., 0] = np.clip(chrome_grad * 0.94, 0.0, 1.0)
    src_m[..., 1] = np.clip(chrome_grad * 0.97, 0.0, 1.0)
    src_m[..., 2] = np.clip(chrome_grad * 1.02, 0.0, 1.0)
    src_m[..., 3] = m
    out = alpha_over(out, src_m)

    u8 = (np.clip(out, 0.0, 1.0) * 255).astype(np.uint8)
    return cv2.resize(u8, (256, 256), interpolation=cv2.INTER_AREA)


def bake_emblem_atlas():
    roundel = draw_bmw_roundel(1024)
    mbadge = draw_m_badge(1024)
    atlas = np.concatenate([roundel, mbadge], axis=1)  # (256, 512, 4) RGBA8

    out_wad = APP_DIR / 'vision_emblem.wad'
    out_wad.write_bytes(zlib.compress(atlas.tobytes(), 9))
    # OpenCV imwrite expects BGRA
    cv2.imwrite(str(PREV_DIR / 'vision_emblem_check.png'), cv2.cvtColor(atlas, cv2.COLOR_RGBA2BGRA))
    print(f'Baked {out_wad} ({out_wad.stat().st_size} bytes, 512x256 RGBA8)')


if __name__ == '__main__':
    bake_material_atlas()
    bake_emblem_atlas()
