'use strict';
// Launch the packaged UI with the kit's real controller, touch and focus routing.
const assert = require('assert');
const path = require('path');
const base = process.argv[2];
const load = name => require(path.join(base, name));
const {Display} = load('kit/display');
const spec = load('kit/app-spec.json');
// Enter display settings through the packaged controller and reload the saved file.
const {Settings} = load('kit/mgu');
const settings = new Settings(spec.settings);
const sheet = load('kit/sheet').listSheet(settings);
function choose(label, choice) {
  const index = sheet.rows().findIndex(row => row.label === label);
  assert(index >= 0);
  sheet.move(index - sheet.focus);
  sheet.press();
  const sub = sheet.rows().findIndex(row => row.label === choice);
  assert(sub >= 0);
  sheet.move(sub - sheet.sub);
  sheet.press();
}
assert.strictEqual(settings.get('showInModes'), 'all');
assert.strictEqual(settings.get('alpineSensitivity'), '100');
choose('Show in drive modes', 'Comfort + Eco Pro + Adaptive');
choose('Alpine GT steering sensitivity', '80%');
assert.strictEqual(settings.get('panelContend'), 'on');
assert.strictEqual(settings.get('panelDiagnostics'), 'off');
assert.strictEqual(settings.get('panelTakeOverStock'), 'off');
choose('Panel takeover test', 'On once (Park, 30 seconds)');
assert.strictEqual(settings.get('panelTakeOverStock'), 'on');
choose('Panel takeover test', 'Off (default)');
choose('Panel Contend', 'Off (yield to BMW)');
choose('M-Track diagnostics', 'On (Cockpit tab)');
const saved = new Settings(spec.settings);
assert.strictEqual(saved.get('panelContend'), 'off');
assert.strictEqual(saved.get('panelDiagnostics'), 'on');
assert.strictEqual(saved.get('showInModes'), 'comfort+eco+adaptive');
assert.strictEqual(saved.get('alpineSensitivity'), '80');
assert.strictEqual(saved.get('show'), 'off');
assert.strictEqual(saved.get('onlineRepos'), 'off');
const themes = load('themes').BUNDLED_THEMES.map(t => Object.assign({_bundled:true},t));
const ui = {onClick(){}, onVisible(){}, isVisible:k=>k==='MAIN', image(name,cv) {
  return display.present(name,cv,()=>Promise.resolve());
}};
const display = new Display(ui,console,spec,{get:()=> 'software',onChange(){}},()=>load('kit/themes').theme());
display.gpu={ready:true,native:true,touch:true,screen:{w:1920,h:720},frame(){},claim(){},place(){},grab(){}};
display.place={full:true,scale:1,ox:128,oy:50,x:0,y:0,w:1920,h:720};
display.ownable=()=>true;
const selected=[];
let draw, app, changes;
const ctx={
  display, ui, onScroll:fn=>{display.onScroll=fn;}, onTab:fn=>{display.onTab=fn;},
  onTap:fn=>{display.onTap=fn;}, canvas:(w,h)=>display.canvas(w,h),loop:(s,f,fn)=>{draw=fn;},
  background:{
    onChange:fn=>{changes=fn;}, showing:()=>false, displaySettings:()=>({allowed:true}), activeTheme:()=>themes[1], selectTheme:id=>selected.push(id),
    engine:{status:()=>({})},vehicle:{status:()=>({})},themeStore:{list:()=>themes},
    repos:{remoteThemes:()=>[],listRepos:()=>Array.from({length:9},(_,i)=>({repo:'test/repo'+i}))},
  },
};
const kit=path.join(base,'kit/mgu.js');
require.cache[kit]={id:kit,filename:kit,loaded:true,exports:{run:impl=>{app=impl;}}};
load('app');
const touch=(phase,x,y)=>display._touch(phase,x,y);
function swipe(x,y,x2,y2) {
  touch(1,x,y);
  touch(2,(x+x2)/2,(y+y2)/2);
  touch(2,x2,y2);
  touch(3,x2,y2);
  draw();
}
function turn(k,pb) {
  display._ccu({frontRotaryEncoderOperation:k,frontRotaryEncoderPushButton:pb||0,frontRotaryEncoderDeflection:0});
  draw();
}
const find=action=>display.pageTargets.find(q=>q.key.startsWith(action+':'));
(async()=>{
  await app.start(ctx);
  display.onTab(1);
  draw();
  assert(display.pageScroll && find('themePageNext') && !find('themePagePrev'));
  assert(display._tabList().tabs.includes('Themes'));
  // Begin over Apply. Neither dragging nor reversing direction should activate it.
  swipe(420,399,120,399);
  assert(find('themePagePrev'));
  swipe(420,399,420,110);
  swipe(420,399,120,399);
  swipe(420,399,120,399);
  assert(find('themePageNext'));
  swipe(420,399,120,399);
  assert(!find('themePageNext'));
  swipe(420,399,120,399);
  swipe(120,175,120,390);
  assert(find('themePageNext'));
  assert.strictEqual(selected.length,0);
  display._focus(display._ring().find(p=>p.scroll));
  turn(101); turn(100); turn(99); turn(98); turn(97);
  assert(!find('themePagePrev'));
  turn(98);
  assert(find('themePagePrev'));
  display._focus(display._ring().find(p=>p.tgt && p.tgt.key.startsWith('applyTheme:')));
  turn(98,1);
  assert.deepStrictEqual(selected,[themes[3].id]);
  touch(1,120,175); changes('repos'); draw(); touch(3,120,175); draw();
  assert(!display.pageScroll && find('previewTheme'));
  display.onTab(2); draw();
  swipe(400,380,400,90);
  assert.strictEqual(display.pageTargets.filter(q=>q.key.startsWith('removeRepo:')).length,4);
  // Settings uses the kit's own sheet over the gallery. Exercise real input
  // positions, including a swipe with no intermediate motion packets.
  const menu = load('kit/sheet').listSheet(settings, null, {version:spec.version});
  menu.settings = true;
  const visible = () => display.sheetTargets.filter(t=>t.i != null && t.h >= 50);
  const flick = (from,to) => { touch(1,600,from); touch(3,600,to); };
  const tap = async target => {
    assert(target, 'Expected a visible touch target');
    const x = target.x + target.w/2, y = target.y + target.h/2;
    touch(1,x,y); touch(3,x,y);
    await Promise.resolve();
  };
  const page = direction => display.sheetTargets.find(t=>t.page === direction);
  async function traverse(direction) {
    const seen = new Set();
    for (let n=0; n<10; n++) {
      visible().forEach(t=>seen.add(t.i));
      if (!page(direction)) return seen;
      await tap(page(direction));
    }
    assert.fail('Settings paging did not stop');
  }
  assert(display.openSheet(menu));
  try {
    assert.strictEqual(visible()[0].i,0);
    flick(440,160);
    assert(visible()[0].i >= 3, 'Settings must scroll on a down/up swipe');
    assert(!menu.open);
    flick(160,440);
    assert.strictEqual(visible()[0].i,0);
    assert.strictEqual((await traverse(1)).size,menu.rows().length);
    assert.strictEqual((await traverse(-1)).size,menu.rows().length);
    // Common drag packets must not double-count travel or tap a row.
    swipe(600,440,600,144);
    assert.strictEqual(visible()[0].i,4);
    assert(!menu.open);
    turn(99);
    assert(visible().some(t=>t.i === menu.focus));
    for (const key of ['alpineVehicle','alpinePaint','pacificVehicle','pacificPaint']) {
      const label = spec.settings.find(s=>s.key === key).label;
      await tap(visible().find(t=>menu.rows()[t.i].label === label));
      assert.strictEqual(menu.open.key,key);
      const count = menu.rows().length;
      assert.strictEqual((await traverse(1)).size,count);
      assert.strictEqual((await traverse(-1)).size,count);
      flick(450,150);
      assert(menu.open && visible()[0].i > 0);
      flick(450,150);
      await tap(visible().find(t=>t.i === count-1));
      assert.strictEqual(menu.open,null);
      assert.strictEqual(settings.get(key),spec.settings.find(s=>s.key === key).options[count-1][0]);
    }
    assert.strictEqual(selected.length,1,'Settings gestures leaked to gallery');
  } finally { display.closeSheet(); }
  console.log('Gallery navigation passed');
})().catch(e=>{console.error(e.stack); process.exitCode=1;});
