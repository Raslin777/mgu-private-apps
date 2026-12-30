'use strict';

// Extend the kit's settings sheet, including the value lists it opens.
// The renderer may coalesce a fast swipe into just DOWN and UP.
module.exports = function settingsNavigation(sheet, offsets, pill, top, bottom, height, gap) {
  const draw = sheet.draw, pitch = height + gap;
  let gesture = null, limit = 0, viewport = 0;

  function pan(offset) {
    const state = offsets[sheet.key()];
    const y = Math.max(0, Math.min(limit, offset));
    state.y = state.show = y;
    // Keep knob focus on a fully visible row after touch, without having
    // the kit scroll back to the old selection on its next paint.
    const first = Math.ceil(y / pitch);
    const last = Math.floor((y + viewport - height) / pitch);
    const key = sheet.open ? 'sub' : 'focus';
    sheet[key] = state.focus = Math.max(first, Math.min(last, sheet[key]));
    sheet.controller = false;
  }

  sheet.draw = function(r, theme) {
    const targets = draw.call(this, r, theme);
    viewport = bottom + (r.extra || 0) - top;
    limit = Math.max(0, this.rows().length * pitch - gap - viewport);
    if (!limit) return targets;
    const y = offsets[this.key()].show;
    const step = Math.floor(viewport / pitch) * pitch;
    function button(x, label, direction, enabled) {
      pill(r, theme, x, top - 66, 190, 46, label, false, {color:enabled ? theme.accent : theme.dim});
      if (enabled) targets.push({x, y:top - 72, w:190, h:58, page:direction,
        act:() => pan(y + direction * step)});
    }
    button(990, 'Previous', -1, y > 0);
    button(1200, 'Next', 1, y < limit);
    return targets;
  };

  sheet.listTouch = function(display, phase, x, y) {
    const rowAt = () => display.sheetTargets.find(q => q.i != null &&
      x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h);
    if (phase === 1) {
      gesture = null;
      if (y < top || y >= top + viewport || !offsets[this.key()]) return false;
      gesture = {x, y, key:this.key(), offset:offsets[this.key()].show, row:rowAt()};
      display.sheetHead = false;
      display.ownDown = display.downAt = null;
      display.dragging = false;
      return true;
    }
    const start = gesture;
    if (!start) return false;
    if (phase === 3) gesture = null;
    if (start.key !== this.key()) return true;
    const dy = start.y - y;
    if (Math.abs(dy) > 14) start.drag = true;
    if (Math.abs(start.x - x) > 20) start.cancelTap = true;
    if (start.drag) {
      pan(start.offset + dy);
      display._paintSheet();
    } else if (phase === 3 && !start.cancelTap && start.row) {
      const row = rowAt();
      if (row && row.i === start.row.i) display._sheetResult(row.act);
    }
    return true;
  };
  return sheet;
};
