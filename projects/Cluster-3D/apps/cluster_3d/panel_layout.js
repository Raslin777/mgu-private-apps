'use strict';

// One panel coordinate system for the engine and the WebGL simulator.
// The clearance is estimated from the G12 driver's sightline. Theme JSON
// cannot override it. BMW's warning cutout and footer stay in panel pixels.
function panelLayout(profile, height) {
  const top = profile === 'original' ? 0 : profile === 'extra' ? 192 : 164;
  const scale = (height - top) / height;
  const left = Math.round(960 * (1 - scale));
  const width = 1920 - 2 * left;
  const x = value => left + Math.round(value * width / 1920);
  const y = value => top + Math.round(value * scale);
  function place(box) {
    if (!top) return box;
    const out = Object.assign({}, box);
    if (box.x != null) out.x = x(box.x);
    if (box.y != null) out.y = y(box.y);
    if (box.w != null) out.w = x(box.x + box.w) - out.x;
    if (box.h != null) out.h = y(box.y + box.h) - out.y;
    return out;
  }

  // Alpine's scenery can fill the panel. Move only the instruments that
  // cross the curved corners or the center accessory. Its camera projects
  // 256 design pixels per world unit. Keep the dial above the footer.
  const inset = (height - 646) / 2;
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
    top, left, width, height: height - top, place,
    // Inverse UV transform for full-bleed lighting. Zero is identity.
    background: [1920 / width - 1, 1 / scale - 1],
    alpine: { box: alpineBox, scale: dialScale, dy: dialY - 323,
      headers: [modeX, modeY, pageX, pageY] },
  };
}
if (typeof module !== 'undefined') module.exports = panelLayout;
