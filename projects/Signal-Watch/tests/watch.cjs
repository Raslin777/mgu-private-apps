'use strict';
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const js = path.resolve(process.argv[2] || path.join(__dirname, '../apps/signal_watch'));
require('./scans.cjs').test(js);
const { Watch, parseStatus } = require(path.join(js, 'watch'));
const { draw } = require(path.join(js, 'view'));
const cfg = { interval: 5, mask: false, threshold: -65 };
const status = (networks, extra) => parseStatus({wifi: Object.assign({enabled: true, link: 'idle', networks}, extra)});
const net = (ssid, signal) => ({ssid, signal});
const w = new Watch();
const feed = status([net('Garden', -80), net('Studio', -55), net('Garden', -62), net('bad', 0), null]);
assert.equal(feed.rows.length, 2);
assert.equal(feed.rows[0].name, 'Studio');
assert.equal(parseStatus({}).issue, 'unsupported');
assert.equal(status([], {enabled: false}).issue, 'off');
assert.equal(status([], {link: 'unavailable'}).issue, 'unavailable');
assert.equal(status([], {link: 'failed'}).issue, 'failed');
assert.equal(status([], {link: 'connected', ssid: 'Phone', signal: -40}).rows[0].current, true);
for (const link of ['idle','scanning','online','connected']) assert.equal(status([],{link}).refreshable,true);
for (const link of ['off','unavailable','failed','connecting','unknown',undefined]) assert(!status([],{link}).refreshable);
w.update(feed, 1000);
w.move(-1);
w.toggle();
assert.equal(w.watched, 'Garden');
w.update(feed, 2000);
assert.equal(w.model(3000,cfg).age, null);
assert.equal(w.model(3000,cfg).alert, true);
assert.equal(w.model(3000,{...cfg, threshold: null}).alert, false);
assert(!JSON.stringify(w.model(3000,{...cfg,mask:true})).includes('Garden'));
w.update(status([net('Garden',-70), net('Studio',-80)]),4000);
assert.equal(w.model(6000,cfg).age, 2);
assert.equal(w.model(6000,cfg).alert, false);
assert.equal(w.model(6000,cfg).rows[0].selected, true);
w.paused = true;
w.update(feed,5000);
assert.equal(w.rows[0].db,-70);
w.paused = false;
w.update(status([]),6000);
assert.equal(w.model(6000,cfg).target, undefined);
w.update({issue:'missing'},7000);
assert.equal(w.model(7000,cfg).alert,false);
w.update(feed,8000);
assert.equal(w.model(8000,cfg).target.samples.length,1);
w.toggle();
assert.equal(w.watched,null);
for (let i=0;i<60;i++) w.update(status([net('X\nY',-60),net('item'+i,-90)]),9000+i*1000);
assert.equal(w.history.size,2);
assert.equal(w.model(70000,cfg).rows[0].label,'X?Y');
assert.equal(w.model(70000,cfg).rows[0].samples.length,32);
const many = Array.from({length: 25}, (_,i) => net('Network ' + i, -50-i));
const weak = new Watch();
weak.update(status(many.concat([net('Distant',-123),net('bad','-121'),net('invalid',-1.2)])),0);
assert.equal(weak.rows.length,26);
weak.move(-1);
weak.toggle();
assert.equal(weak.selection().db,-123);
assert.equal(weak.model(0,cfg).alert,false);
assert.equal(weak.model(0,{...cfg,threshold:-110}).alert,true);
assert.equal(weak.model(0,{...cfg,threshold:null}).rows.length,26);
console.log('Wi-Fi parsing, change detection, masking, selection, watch, dropout and history passed.');

if (process.argv[2]) {
    const { Canvas } = require(path.join(js,'kit/canvas'));
    const { Recorder, play } = require(path.join(js,'kit/record'));
    const preview = path.join(__dirname,'../preview');
    fs.mkdirSync(preview,{recursive:true});
    const render = (name, model) => {
        const rec = new Recorder(1600,520);
        draw(rec,model);
        const cv = new Canvas(1600,520);
        play(rec.u.subarray(0,rec.n),cv);
        fs.writeFileSync(path.join(preview,name+'.png'),cv.png());
    };
    const session = new Watch();
    for (let i=0;i<32;i++) {
        const value = -65 + Math.round(7*Math.sin(i*0.7) + 3*Math.cos(i*2) + i*0.5);
        session.update(status([net('Studio WiFi',value),net('Home Office',-58),net('Guest',-69),
            net('Courtyard',-74),net('Garage',-80),net('Lobby',-87)],
            {link:'online',ssid:'Home Office',signal:-58}),i*5000);
    }
    for (let i = 0; i < session.rows.length && session.selection().name !== 'Studio WiFi'; i++) session.move(1);
    assert.equal(session.selection().name, 'Studio WiFi');
    session.toggle();
    render('dashboard',session.model(158000,cfg));
    session.move(-1);
    render('masked',session.model(158000,{...cfg,mask:true}));
    for (const issue of ['missing','unreadable','off','unavailable','failed','unsupported']) {
        session.update({issue},159000);
        render(issue,session.model(159000,cfg));
    }
    session.update(status([]),160000);
    for (const scanState of ['requested','missing','denied','unavailable','waiting','idle']) {
        render('empty-'+scanState, {...session.model(160000,cfg),scanState});
    }
    console.log('Rendered dashboard, masked page and uplink states with the kit renderer.');
    require('./oui.cjs')(js, Recorder, render, preview)
        .then(() => require('./controller.cjs')(js, Recorder))
        .catch(err => { console.error(err); process.exitCode = 1; });
}
