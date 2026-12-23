"""Generate authentic BMW F90 M5 Eurostile Bold Extended SDF font atlas (font_m5.wad + font_m5.js).

Patches digits 0-9 and gear letters P, R, N, D, S, M into the 32x3 (56x64 cell, 1792x192, spread=8)
r8 SDF atlas format using exact F90 M5 vector squircle geometry + OpenCV Euclidean distance transform.
"""
from pathlib import Path
import json
import subprocess
import tempfile
import zlib
import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
APP_DIR = ROOT / 'apps' / 'cluster_3d'
CHROME = Path(r'C:\Program Files\Google\Chrome\Application\chrome.exe')

GLYPHS_TO_PATCH = ['0','1','2','3','4','5','6','7','8','9','P','R','N','D','S','M']
SS = 4
CW, CH = 56, 64
SCW, SCH = CW * SS, CH * SS
SPREAD = 8.0

HTML_RENDER = r"""<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;padding:0;background:#000;overflow:hidden;}
canvas{display:block;}
</style></head><body><canvas id="c" width="__W__" height="__H__"></canvas><script>
const GLYPHS = __GLYPHS__;
const CW = __SCW__, CH = __SCH__;
const ctx = document.getElementById('c').getContext('2d');
ctx.fillStyle = '#000';
ctx.fillRect(0, 0, CW * GLYPHS.length, CH);
ctx.fillStyle = '#fff';

function drawSquircleRing(ctx, x, y, w, h, tX, tY, rOut, rIn) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, rOut);
  ctx.roundRect(x + tX, y + tY, w - 2 * tX, h - 2 * tY, rIn);
  ctx.fill('evenodd');
}

function drawBMWChar(ctx, ch, x, y, w, h) {
  const tY = h * 0.21;
  const tX = w * 0.22;
  const rO = Math.min(w, h) * 0.20;
  const rI = Math.min(w, h) * 0.05;
  switch (ch) {
    case '0': drawSquircleRing(ctx, x, y, w, h, tX, tY, rO, rI); break;
    case '1': {
      const sw = w * 0.44, sx = x + w - sw, r1 = Math.min(w, h) * 0.06;
      ctx.beginPath();
      ctx.moveTo(x + r1, y); ctx.lineTo(x + w - r1, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r1);
      ctx.lineTo(x + w, y + h); ctx.lineTo(sx, y + h);
      ctx.lineTo(sx, y + tY * 1.06); ctx.lineTo(x + r1, y + tY * 1.06);
      ctx.quadraticCurveTo(x, y + tY * 1.06, x, y + tY * 1.06 - r1);
      ctx.lineTo(x, y + r1); ctx.quadraticCurveTo(x, y, x + r1, y);
      ctx.closePath(); ctx.fill(); break;
    }
    case '2': {
      const my = y + h * 0.44;
      ctx.beginPath();
      ctx.moveTo(x + rO * 0.7, y); ctx.lineTo(x + w - rO, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + rO);
      ctx.lineTo(x + w, my + tY * 0.5 - rO * 0.65);
      ctx.quadraticCurveTo(x + w, my + tY * 0.85, x + w - rO * 0.9, my + tY * 0.85);
      ctx.lineTo(x + tX + rI, my + tY * 0.85);
      ctx.quadraticCurveTo(x + tX, my + tY * 0.85, x + tX, my + tY * 0.85 + rI);
      ctx.lineTo(x + tX, y + h - tY); ctx.lineTo(x + w, y + h - tY);
      ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, my + rO * 0.7);
      ctx.quadraticCurveTo(x, my - tY * 0.1, x + rO * 0.85, my - tY * 0.1);
      ctx.lineTo(x + w - tX - rI, my - tY * 0.1);
      ctx.quadraticCurveTo(x + w - tX, my - tY * 0.1, x + w - tX, my - tY * 0.1 - rI);
      ctx.lineTo(x + w - tX, y + tY + rI);
      ctx.quadraticCurveTo(x + w - tX, y + tY, x + w - tX - rI, y + tY);
      ctx.lineTo(x + rO * 0.35, y + tY); ctx.lineTo(x + rO * 0.35, y + tY * 1.15);
      ctx.lineTo(x, y + tY * 1.15); ctx.lineTo(x, y + rO * 0.7);
      ctx.quadraticCurveTo(x, y, x + rO * 0.7, y);
      ctx.closePath(); ctx.fill(); break;
    }
    case '3': {
      const my = y + h * 0.5, notchX = x + w - tX * 0.42;
      ctx.beginPath();
      ctx.moveTo(x + w * 0.04, y); ctx.lineTo(x + w - rO, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + rO);
      ctx.lineTo(x + w, my - tY * 0.55);
      ctx.quadraticCurveTo(x + w, my - tY * 0.12, notchX, my);
      ctx.quadraticCurveTo(x + w, my + tY * 0.12, x + w, my + tY * 0.55);
      ctx.lineTo(x + w, y + h - rO); ctx.quadraticCurveTo(x + w, y + h, x + w - rO, y + h);
      ctx.lineTo(x + w * 0.04, y + h); ctx.lineTo(x + w * 0.04, y + h - tY);
      ctx.lineTo(x + w - tX - rI, y + h - tY);
      ctx.quadraticCurveTo(x + w - tX, y + h - tY, x + w - tX, y + h - tY - rI);
      ctx.lineTo(x + w - tX, my + tY * 0.46 + rI);
      ctx.quadraticCurveTo(x + w - tX, my + tY * 0.46, x + w - tX - rI, my + tY * 0.46);
      ctx.lineTo(x + w * 0.28, my + tY * 0.46); ctx.lineTo(x + w * 0.28, my - tY * 0.46);
      ctx.lineTo(x + w - tX - rI, my - tY * 0.46);
      ctx.quadraticCurveTo(x + w - tX, my - tY * 0.46, x + w - tX, my - tY * 0.46 - rI);
      ctx.lineTo(x + w - tX, y + tY + rI);
      ctx.quadraticCurveTo(x + w - tX, y + tY, x + w - tX - rI, y + tY);
      ctx.lineTo(x + w * 0.04, y + tY); ctx.closePath(); ctx.fill(); break;
    }
    case '4': {
      const stemX = x + w * 0.62, barY = y + h * 0.62;
      ctx.beginPath();
      ctx.moveTo(x + w * 0.46, y); ctx.lineTo(stemX + tX, y);
      ctx.lineTo(stemX + tX, barY); ctx.lineTo(x + w, barY);
      ctx.lineTo(x + w, barY + tY); ctx.lineTo(stemX + tX, barY + tY);
      ctx.lineTo(stemX + tX, y + h); ctx.lineTo(stemX, y + h);
      ctx.lineTo(stemX, barY + tY); ctx.lineTo(x, barY + tY);
      ctx.lineTo(x, barY - tY * 0.15); ctx.closePath();
      ctx.moveTo(stemX, y + tY * 0.95); ctx.lineTo(x + tX * 1.15, barY); ctx.lineTo(stemX, barY);
      ctx.closePath(); ctx.fill('evenodd'); break;
    }
    case '5': {
      const my = y + h * 0.39;
      ctx.beginPath();
      ctx.moveTo(x + w * 0.04, y); ctx.lineTo(x + w * 0.96, y);
      ctx.lineTo(x + w * 0.96, y + tY); ctx.lineTo(x + w * 0.04 + tX, y + tY);
      ctx.lineTo(x + w * 0.04 + tX, my); ctx.lineTo(x + w - rO, my);
      ctx.quadraticCurveTo(x + w, my, x + w, my + rO);
      ctx.lineTo(x + w, y + h - rO); ctx.quadraticCurveTo(x + w, y + h, x + w - rO, y + h);
      ctx.lineTo(x + w * 0.04, y + h); ctx.lineTo(x + w * 0.04, y + h - tY);
      ctx.lineTo(x + w - tX - rI, y + h - tY);
      ctx.quadraticCurveTo(x + w - tX, y + h - tY, x + w - tX, y + h - tY - rI);
      ctx.lineTo(x + w - tX, my + tY + rI);
      ctx.quadraticCurveTo(x + w - tX, my + tY, x + w - tX - rI, my + tY);
      ctx.lineTo(x + w * 0.04, my + tY); ctx.closePath(); ctx.fill(); break;
    }
    case '6': {
      const my = y + h * 0.43;
      ctx.beginPath();
      ctx.moveTo(x + rO, y); ctx.lineTo(x + w * 0.94, y);
      ctx.lineTo(x + w * 0.94, y + tY); ctx.lineTo(x + tX + rI, y + tY);
      ctx.quadraticCurveTo(x + tX, y + tY, x + tX, y + tY + rI);
      ctx.lineTo(x + tX, my); ctx.lineTo(x + w - rO, my);
      ctx.quadraticCurveTo(x + w, my, x + w, my + rO);
      ctx.lineTo(x + w, y + h - rO); ctx.quadraticCurveTo(x + w, y + h, x + w - rO, y + h);
      ctx.lineTo(x + rO, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - rO);
      ctx.lineTo(x, y + rO); ctx.quadraticCurveTo(x, y, x + rO, y);
      ctx.closePath();
      ctx.roundRect(x + tX, my + tY, w - 2 * tX, y + h - tY - (my + tY), rI);
      ctx.fill('evenodd'); break;
    }
    case '7': {
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + tY * 0.95);
      ctx.lineTo(x + w * 0.48, y + h); ctx.lineTo(x + w * 0.22, y + h);
      ctx.lineTo(x + w * 0.74, y + tY); ctx.lineTo(x, y + tY);
      ctx.closePath(); ctx.fill(); break;
    }
    case '8': {
      const my = y + h * 0.48, topInset = w * 0.03, notch = tX * 0.35;
      ctx.beginPath();
      ctx.moveTo(x + topInset + rO, y); ctx.lineTo(x + w - topInset - rO, y);
      ctx.quadraticCurveTo(x + w - topInset, y, x + w - topInset, y + rO);
      ctx.lineTo(x + w - topInset, my - tY * 0.45);
      ctx.quadraticCurveTo(x + w - topInset, my, x + w - notch, my + tY * 0.06);
      ctx.quadraticCurveTo(x + w, my + tY * 0.14, x + w, my + tY * 0.55);
      ctx.lineTo(x + w, y + h - rO); ctx.quadraticCurveTo(x + w, y + h, x + w - rO, y + h);
      ctx.lineTo(x + rO, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - rO);
      ctx.lineTo(x, my + tY * 0.55);
      ctx.quadraticCurveTo(x, my + tY * 0.14, x + notch, my + tY * 0.06);
      ctx.quadraticCurveTo(x + topInset, my, x + topInset, my - tY * 0.45);
      ctx.lineTo(x + topInset, y + rO); ctx.quadraticCurveTo(x + topInset, y, x + topInset + rO, y);
      ctx.closePath();
      ctx.roundRect(x + topInset + tX * 0.96, y + tY, w - 2 * topInset - 1.92 * tX, my - tY * 0.45 - (y + tY), rI);
      ctx.roundRect(x + tX, my + tY * 0.52, w - 2 * tX, y + h - tY - (my + tY * 0.52), rI);
      ctx.fill('evenodd'); break;
    }
    case '9': {
      ctx.save(); ctx.translate(x + w / 2, y + h / 2); ctx.rotate(Math.PI);
      drawBMWChar(ctx, '6', -w / 2, -h / 2, w, h); ctx.restore(); break;
    }
    case 'P': {
      const bowlH = h * 0.63, tP = w * 0.235;
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.lineTo(x + w - rO, y); ctx.quadraticCurveTo(x + w, y, x + w, y + rO);
      ctx.lineTo(x + w, y + bowlH - rO); ctx.quadraticCurveTo(x + w, y + bowlH, x + w - rO, y + bowlH);
      ctx.lineTo(x + tP, y + bowlH); ctx.lineTo(x + tP, y + h); ctx.lineTo(x, y + h); ctx.closePath();
      ctx.roundRect(x + tP, y + tY, w - 2 * tP, bowlH - 2 * tY, rI); ctx.fill('evenodd'); break;
    }
    case 'R': {
      const bowlH = h * 0.60, tR = w * 0.235;
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.lineTo(x + w - rO, y); ctx.quadraticCurveTo(x + w, y, x + w, y + rO);
      ctx.lineTo(x + w, y + bowlH - rO); ctx.quadraticCurveTo(x + w, y + bowlH, x + w - rO * 0.75, y + bowlH);
      ctx.lineTo(x + w, y + h); ctx.lineTo(x + w - tR * 1.05, y + h); ctx.lineTo(x + w - tR * 1.38, y + bowlH);
      ctx.lineTo(x + tR, y + bowlH); ctx.lineTo(x + tR, y + h); ctx.lineTo(x, y + h); ctx.closePath();
      ctx.roundRect(x + tR, y + tY, w - 2 * tR, bowlH - 2 * tY, rI); ctx.fill('evenodd'); break;
    }
    case 'N': {
      const tN = w * 0.22;
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.lineTo(x + tN * 1.15, y); ctx.lineTo(x + w - tN, y + h - tY * 1.25);
      ctx.lineTo(x + w - tN, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h);
      ctx.lineTo(x + w - tN * 1.15, y + h); ctx.lineTo(x + tN, y + tY * 1.25);
      ctx.lineTo(x + tN, y + h); ctx.lineTo(x, y + h); ctx.closePath(); ctx.fill(); break;
    }
    case 'D': {
      const tD = w * 0.23, rD = Math.min(w, h) * 0.26;
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.lineTo(x + w - rD, y); ctx.quadraticCurveTo(x + w, y, x + w, y + rD);
      ctx.lineTo(x + w, y + h - rD); ctx.quadraticCurveTo(x + w, y + h, x + w - rD, y + h);
      ctx.lineTo(x, y + h); ctx.closePath();
      ctx.roundRect(x + tD, y + tY, w - 2 * tD, h - 2 * tY, rD * 0.42); ctx.fill('evenodd'); break;
    }
    case 'S': {
      // Wide Eurostile 'S' (squircle top + flat waist + squircle bottom)
      const my = y + h * 0.42;
      ctx.beginPath();
      ctx.moveTo(x + rO, y); ctx.lineTo(x + w - rO * 0.4, y);
      ctx.lineTo(x + w - rO * 0.4, y + tY); ctx.lineTo(x + tX + rI, y + tY);
      ctx.quadraticCurveTo(x + tX, y + tY, x + tX, y + tY + rI);
      ctx.lineTo(x + tX, my - rI); ctx.quadraticCurveTo(x + tX, my, x + tX + rI, my);
      ctx.lineTo(x + w - rO, my); ctx.quadraticCurveTo(x + w, my, x + w, my + rO);
      ctx.lineTo(x + w, y + h - rO); ctx.quadraticCurveTo(x + w, y + h, x + w - rO, y + h);
      ctx.lineTo(x + rO * 0.4, y + h); ctx.lineTo(x + rO * 0.4, y + h - tY);
      ctx.lineTo(x + w - tX - rI, y + h - tY);
      ctx.quadraticCurveTo(x + w - tX, y + h - tY, x + w - tX, y + h - tY - rI);
      ctx.lineTo(x + w - tX, my + tY + rI);
      ctx.quadraticCurveTo(x + w - tX, my + tY, x + w - tX - rI, my + tY);
      ctx.lineTo(x + rO, my + tY); ctx.quadraticCurveTo(x, my + tY, x, my + tY - rO);
      ctx.lineTo(x, y + rO); ctx.quadraticCurveTo(x, y, x + rO, y);
      ctx.closePath(); ctx.fill(); break;
    }
    case 'M': {
      // Wide Eurostile 'M'
      const tM = w * 0.20;
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.lineTo(x + tM * 1.25, y); ctx.lineTo(x + w * 0.5, y + h * 0.56);
      ctx.lineTo(x + w - tM * 1.25, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h);
      ctx.lineTo(x + w - tM, y + h); ctx.lineTo(x + w - tM, y + h * 0.34);
      ctx.lineTo(x + w * 0.5 + tM * 0.35, y + h * 0.80); ctx.lineTo(x + w * 0.5 - tM * 0.35, y + h * 0.80);
      ctx.lineTo(x + tM, y + h * 0.34); ctx.lineTo(x + tM, y + h); ctx.lineTo(x, y + h);
      ctx.closePath(); ctx.fill(); break;
    }
  }
}

GLYPHS.forEach((ch, idx) => {
  // Fit wide Eurostile nicely inside 56x64 cell with safe 8px SDF margin on all 4 sides
  const gh = CH * 0.60;
  const gw = ch === '1' ? CW * 0.44 : CW * 0.66;
  const gx = idx * CW + (CW - gw) * 0.5;
  const gy = (CH - gh) * 0.52;
  drawBMWChar(ctx, ch, gx, gy, gw, gh);
});
</script></body></html>"""


def main():
    base_metrics = json.loads(
        subprocess.check_output(['node', '-e', 'console.log(JSON.stringify(require(process.argv[1])))', str(APP_DIR / 'font_sans.js')], text=True)
    )
    base_wad = bytearray(zlib.decompress((APP_DIR / 'font_sans.wad').read_bytes()))
    cols, rows = base_metrics['cols'], base_metrics['rows']
    atlas_w, atlas_h = cols * CW, rows * CH
    atlas = np.frombuffer(base_wad, dtype=np.uint8).reshape((atlas_h, atlas_w)).copy()

    strip_w = SCW * len(GLYPHS_TO_PATCH)
    strip_h = SCH
    html = (HTML_RENDER
            .replace('__W__', str(strip_w))
            .replace('__H__', str(strip_h))
            .replace('__SCW__', str(SCW))
            .replace('__SCH__', str(SCH))
            .replace('__GLYPHS__', json.dumps(GLYPHS_TO_PATCH)))

    with tempfile.TemporaryDirectory() as tmp:
        hf = Path(tmp) / 'm5_glyphs.html'
        png = Path(tmp) / 'm5_glyphs.png'
        hf.write_text(html, encoding='utf-8')
        subprocess.run([
            str(CHROME), '--headless=new', '--disable-gpu', '--hide-scrollbars',
            f'--window-size={strip_w},{strip_h}', '--screenshot=' + str(png), hf.as_uri()
        ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        strip = cv2.imread(str(png), cv2.IMREAD_GRAYSCALE)
        assert strip is not None and strip.shape == (strip_h, strip_w), f'Unexpected strip shape: {strip.shape}'

    chars = base_metrics['chars']
    adv = list(base_metrics['adv'])

    for idx, ch in enumerate(GLYPHS_TO_PATCH):
        code = chars.index(ch)
        row = code // cols
        col = code % cols
        cell_hi = strip[:, idx * SCW:(idx + 1) * SCW]
        # Compute exact Euclidean signed distance field at 4x supersampling
        fg = (cell_hi >= 128).astype(np.uint8)
        bg = (cell_hi < 128).astype(np.uint8)
        dist_in = cv2.distanceTransform(fg, cv2.DIST_L2, 5)
        dist_out = cv2.distanceTransform(bg, cv2.DIST_L2, 5)
        sdf_hi = (dist_in - dist_out) / (SPREAD * SS)
        sdf_norm = np.clip(0.5 + 0.5 * sdf_hi, 0.0, 1.0)
        sdf_u8 = (cv2.resize(sdf_norm, (CW, CH), interpolation=cv2.INTER_AREA) * 255.0).round().astype(np.uint8)
        atlas[row * CH:(row + 1) * CH, col * CW:(col + 1) * CW] = sdf_u8
        # Update proportional advance for wide Eurostile digits/gears
        adv[code] = 0.44 if ch == '1' else 0.66 if ch in '023456789' else 0.68

    out_wad = APP_DIR / 'font_m5.wad'
    out_js = APP_DIR / 'font_m5.js'
    out_wad.write_bytes(zlib.compress(atlas.tobytes(), 9))
    m5_metrics = dict(base_metrics, family='m5_eurostile', adv=adv)
    out_js.write_text("'use strict';\n/* Generated: BMW F90 M5 Eurostile Bold Extended SDF atlas (font_m5.wad). */\nmodule.exports = " + json.dumps(m5_metrics) + ";\n", encoding='utf-8')
    print(f'Generated {out_wad} ({out_wad.stat().st_size} bytes) + {out_js}')


if __name__ == '__main__':
    main()
