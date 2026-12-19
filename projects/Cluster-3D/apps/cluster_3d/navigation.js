'use strict';

// The kit sends controller turns in 70 px increments. A finger drag,
// however, sends many movement events and should turn just one page.
function navigation(ctx, action, move) {
  let hits = [], down = null, paging = false;
  const at = (x, y) => hits.find(h => x >= h.x && x < h.x+h.w && y >= h.y && y < h.y+h.h);
  const same = (a, b) => a === b || (a && b && a.id && a.id === b.id && a.repo === b.repo && a.sha256 === b.sha256);
  const press = hit => { if (hit && hits.includes(hit)) action(hit.action, hit.payload); };
  if (ctx.onTab) ctx.onTab(i => action('tab', i));
  if (ctx.onScroll) ctx.onScroll(dy => paging && !!dy && move(Math.sign(dy)));
  if (ctx.onTap) ctx.onTap((x, y) => press(at(x, y)));
  else if (ctx.ui.onTouch) ctx.ui.onTouch('MAIN_GFX', ev => {
    if (ev && (!ev.phase || ev.phase === 'up' || ev.phase === 3)) press(at(ev.x, ev.y));
  });
  if (ctx.display) ctx.display.onPageTouch = (phase, x, y) => {
    if (phase === 1) {
      down = null;
      if (!paging || y < 74 || y > 510) return false;
      down = {x, y, hit: at(x, y), distance: 0};
      return true;
    }
    if (!down) return false;
    const dx = down.x-x, dy = down.y-y;
    down.distance = Math.max(down.distance, Math.abs(dx), Math.abs(dy));
    if (phase === 3) {
      const start = down;
      down = null;
      const delta = Math.abs(dx) > Math.abs(dy) ? dx : dy;
      const hit = at(x, y);
      if (Math.abs(delta) >= 48) move(Math.sign(delta));
      else if (start.distance < 20 && hit && start.hit && hit.action === start.hit.action &&
        same(hit.payload, start.hit.payload)) press(hit);
    }
    return true;
  };
  return function bind(cv, next, canPage) {
    hits = next;
    paging = canPage;
    if (!paging) down = null;
    if (!cv.chrome) cv.tabRects = hits.filter(h => h.action === 'tab').map(h => Object.assign({i:h.payload}, h));
    if (paging) cv.scroll = {y:450, bar:{x:36,y:447,w:1528,h:3}};
    if (!cv.target) return;
    hits.forEach(h => {
      if (h.action === 'tab' || (h.action === 'previewTheme' && h.w === 456)) return;
      cv.target(h.x,h.y,h.w,h.h,() => press(h),h.action + ':' + h.x + ':' + h.y,10);
    });
  };
}
module.exports = navigation;
