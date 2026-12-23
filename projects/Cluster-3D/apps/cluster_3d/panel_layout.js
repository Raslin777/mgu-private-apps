'use strict';

// One panel coordinate system for the engine and the WebGL simulator.
// The clearance is estimated from the G12 driver's sightline. Theme JSON
// cannot override it. BMW's warning cutout and footer stay in panel pixels.
function panelLayout(profile, height, features) {
  const top = profile === 'original' ? 0 : profile === 'extra' ? 192 : 164;
  // Keep the full 1920-pixel optical axis. Only the center column needs
  // the full accessory clearance. The dials can use the space beside it.
  const viewH = top ? 646 : height;
  const viewY = (height - viewH) / 2;
  const extra = top === 192;
  const style = (features || {}).style;
  const hyper = style === 'bmw-hyperion';
  const vision = style === 'bmw-vision';
  const horse = style === 'm5-horseshoe';
  const hub = horse && features.needleStyle === 'm5-hub';
  const drop = extra ? 28 : 0;
  const dialDrop = (extra ? 84 : 66) + (vision || horse ? 9 : 0);
  const podX = !top && (vision || horse) ? 1.56 : 1.62;
  // Keep the projected horizon fixed as presets change pitch or FOV.
  // A free vertical shift can put the ribbon behind the center accessory.
  function camera(cam) {
    if (!top || style === 'alpine-gt' || style === 'pacific-gt') return cam;
    const cy = cam.cz * Math.tan(-cam.crx * Math.PI / 180) - (hyper ? 0.102 : 0.116);
    return Object.assign({}, cam, {cy});
  }
  const motion = top ? 0.45 : 1;
  // The road fades to black before crossing either the gear or BC text.
  const roadWindow = !top ? [-100, 900] : hyper ? [434 + drop / 2, 600]
    : [(vision ? 370 : horse ? 352 : 329) + drop / 2, 471 + drop / 4];
  const openRoad = [roadWindow[0], 577];
  function roadFor(page, mode) {
    return top && page === 0 && (horse || (vision && mode !== 0)) ? openRoad : roadWindow;
  }

  function place(box) {
    return top ? Object.assign({}, box, { y: viewY, h: viewH }) : box;
  }

  // Perspective meshes use world units. Apply a common pose to every
  // surface of an instrument, including the animated pass and its labels.
  function pose(group, xf) {
    if (!top) return xf;
    const out = Object.assign({}, xf);
    function scale(x, y, z) {
      out.sx = (xf.sx == null ? 1 : xf.sx) * x;
      out.sy = (xf.sy == null ? 1 : xf.sy) * (y == null ? x : y);
      out.sz = (xf.sz == null ? 1 : xf.sz) * (z == null ? x : z);
    }
    switch (group) {
      case 'dial':
        out.ty -= dialDrop / 250;
        scale(extra ? 0.92 : 0.96);
        break;
      case 'mini':
        out.ty -= extra ? 0.13 : 0.09;
        scale(0.96);
        break;
      case 'shift':
        out.ty = -((vision ? 123 : 136) + drop) / 250;
        break;
      case 'badge':
        if (hyper) out.tx = -0.405;
        out.ty = hyper ? 0.020 - drop / 300 : vision ? 0.205 - drop / 260 : 0.37 - drop / 260;
        scale(hyper ? 0.72 : vision ? 0.61 : 0.96);
        break;
      case 'logic':
        out.ty = (vision ? -0.24 : -0.16) - drop / 480;
        break;
      case 'road':
        out.ty = (vision ? -0.81 : horse ? -0.75 : -0.62) - drop / 620;
        scale(0.91, 0.53, 0.86);
        break;
      case 'console':
        out.ty -= hyper ? 0.25 : 0.26;
        break;
      case 'target':
        if (hyper) {
          out.ty = -0.29 - drop / 420;
          out.tx = 2.25;
          scale(1.1);
        } else {
          out.ty = -0.49 - drop / 580;
          scale(0.90, 0.49, 0.86);
        }
        break;
      case 'canopy':
        out.ty -= (146 + drop) / 250;
        scale(1.1, 1, 1);
        break;
      case 'wing':
        out.ty -= (67 + drop / 2) / 250;
        scale(1.09, 1.08, 1);
        break;
      case 'brackets':
        out.ty -= (65 + drop / 2) / 250;
        scale(1.17, 0.82, 1);
        break;
      case 'car':
        // Bound pitch and roll so acceleration cannot hide the RPM line.
        out.ty = -0.81 + (xf.ty + 0.58) * 0.45 - drop / 950;
        out.rx = 12 + (xf.rx - 12) * 0.55;
        out.rz *= 0.55;
        scale(extra ? 0.69 : 0.74);
        break;
      case 'floor':
        out.ty -= 0.54 + drop / 550;
        break;
    }
    return out;
  }

  // Text stays at native resolution. Preserve live horizontal offsets for
  // the speed, RPM and gear, including the hub-needle variant of the M5.
  function text(key, box) {
    if (!top) return box;
    const out = Object.assign({}, box);
    const position = (y, h, w) => {
      out.y = y;
      if (h) out.h = h;
      if (w) {
        out.x += (out.w - w) / 2;
        out.w = w;
      }
    };
    if (key === 'bottomBar') position(594, 32);
    else if (hyper) {
      const side = Math.round(drop / 2);
      switch (key) {
        case 'modeHdr': position(275 + drop, 26); out.x = 875; out.w = 244; break;
        case 'speedVal': position(316 + side, 84); break;
        case 'speedUnit': position(403 + side, 28); break;
        case 'lHdr': case 'rHdr': position(304 + side, 26); break;
        case 'lLine1': position(355 + side, 29); break;
        case 'lLine2': position(443 + side, 28); break;
        case 'lLine3': position(481 + side, 28); break;
        case 'rLine1': position(430 + side, 28); break;
        case 'rLine2': position(507 + side, 28); break;
      }
    } else {
      switch (key) {
        case 'speedVal': case 'rpmVal': case 'speedUnit': case 'rpmUnit':
          out.y += dialDrop - (hub && key.endsWith('Val') ? 7 : 0);
          break;
        case 'modeHdr': position((vision ? 278 : horse ? 232 : 219) + drop, 26); break;
        case 'gear':
          if (vision) position(extra ? 334 : 307, extra ? 66 : 76);
          else if (horse) position(284 + drop / 2, 76);
          else position(extra ? 278 : 252, extra ? 80 : 91);
          break;
        case 'bcLine1': position(474 + drop / 4, 32, 490); break;
        case 'bcLine2': position(514 + drop / 4, 29, 490); break;
        case 'fuelRange': case 'oilTempVal': position(vision ? 580 : 526, 27); break;
      }
    }
    if (out.y != null) out.y += viewY;
    return out;
  }

  // Alpine's scenery can fill the panel. Move only the instruments that
  // cross the curved corners or the center accessory. Its camera projects
  // 256 design pixels per world unit. Keep the dial above the footer.
  const inset = (height - 646) / 2;
  // Crystal Deck is modelled around the accessory: the bridge and its badge
  // sit below 164 pixels. Extra clearance lowers and slightly flattens the
  // whole scene, so glass, light and figures stay registered.
  function deckFit() {
    const scale = extra ? 0.953 : 1, y = inset + (extra ? 30 : 0);
    return { y, scale, box: b => ({ x: b.x, y: Math.round(y + b.y * scale), w: b.w, h: Math.round(b.h * scale) }) };
  }
  const dialTop = Math.max(76, top - inset);
  const dialBottom = top ? 624 : 570;
  const dialY = (dialTop + dialBottom) / 2;
  const dialScale = Math.min(1, (dialBottom - dialTop) / 494);
  const modeX = !top ? 0 : top === 192 ? 154 : 116;
  const modeY = !top ? 0 : top === 192 ? 64 : 48;
  const pageX = !top ? 0 : top === 192 ? -138 : -106;
  const pageY = !top ? 0 : 30;
  function alpineBox(key, box) {
    const out = box.slice();
    if (key === 'mode') {
      out[0] += modeX;
      out[1] += modeY;
    } else if (key === 'page') {
      out[1] += pageY;
      out[2] += pageX;
    } else if (['speed', 'unit', 'gear', 'rpm'].indexOf(key) !== -1) {
      out[0] = Math.round(960 + (box[0] - 960) * dialScale);
      out[1] = Math.round(dialY + (box[1] - 323) * dialScale);
      out[2] = Math.round(box[2] * dialScale);
      out[3] = Math.round(box[3] * dialScale);
    }
    return out;
  }
  return {
    top, left: 0, width: 1920, height: viewH, viewY, place, pose, text, motion, roadWindow, roadFor, podX, camera,
    background: [0, 0],
    deck: deckFit(),
    alpine: { box: alpineBox, scale: dialScale, dy: dialY - 323,
      headers: [modeX, modeY, pageX, pageY] },
  };
}
if (typeof module !== 'undefined') module.exports = panelLayout;
