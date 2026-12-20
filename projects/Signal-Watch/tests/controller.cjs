'use strict';

const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

module.exports = async function test(js, Recorder) {
    const api = require(path.join(js, 'watch'));
    const scans = require('./scans.cjs').fixture(js);
    const controls = {}, labels = {}, config = {refresh: '3', threshold: '-65', privacy: 'show'};
    let app, tick, change, frame, status, time = 100000, reads = 0, visible = true, onVisible;
    let result = api.parseStatus({wifi: {enabled:true, link:'idle', networks:[
        {ssid:'Strong',signal:-41}, {ssid:'Other',signal:-62}
    ]}});
    const modules = {
        './kit/mgu': {run: obj => { app = obj; }},
        './scan': scans.api,
        './oui': require(path.join(js,'oui')),
        './filters': require(path.join(js,'filters')),
        './watch': {...api, readStatus: async () => { reads++; return result; }},
        './view': {drawFilters: require(path.join(js,'view')).drawFilters,drawRules: require(path.join(js,'view')).drawRules,draw(cv, model, select) {
            status = model;
            require(path.join(js,'view')).draw(cv,model,select);
        }}
    };
    vm.runInNewContext(fs.readFileSync(path.join(js,'app.js'),'utf8'),{
        require: name => modules[name], Date: {now: () => time}
    });
    const reports=[];
    await app.start({
        log:{info:msg=>reports.push(msg)},
        loop: (id, fps, cb) => { tick = cb; return {kick() {}}; },
        canvas: (w,h) => new Recorder(w,h),
        settings: {get: k => config[k], onChange: cb => { change = cb; }},
        ui: {
            text: (id,label) => { labels[id]=label; },
            onClick: (id,cb) => { controls[id] = cb; },
            onVisible: cb => { onVisible = cb; },
            isVisible: id => id === 'MAIN' && visible,
            image: (name,cv) => { assert.equal(name,'MAIN_GFX'); frame = cv; }
        }
    });
    await tick();
    assert.equal(frame.targets.length,2);
    assert.equal(scans.clients.length,1,'dashboard must refresh unjoined Wi-Fi without the Store UI');
    frame.targets[1].run();
    controls.WATCH();
    await tick();
    assert.equal(status.target.label,'Other');
    assert.equal(status.alert,true);
    controls.NEXT();
    await tick();
    assert.equal(status.rows[0].selected,true);
    controls.PREV();
    await tick();
    assert.equal(status.rows[1].selected,true);
    time += 2999;
    await tick();
    assert.equal(reads,1);
    time++;
    await tick();
    assert.equal(reads,2);
    controls.PAUSE();
    time += 4000;
    await tick();
    assert.equal(reads,2);
    assert.equal(status.alert,false);
    config.privacy = 'hide';
    change();
    await tick();
    assert.equal(status.watch,'Network 2');
    controls.PAUSE();
    await tick();
    assert.equal(reads,3);
    visible = false;
    onVisible('MAIN',false);
    visible = true;
    onVisible('MAIN',true);
    await tick();
    assert.equal(reads,3);
    assert.equal(status.rows.length,2);
    await tick();
    assert.equal(reads,4);
    controls.OUIS();
    await tick();
    assert.equal(frame.targets.length,1);
    controls.WATCH();
    await tick();
    assert.equal(frame.targets.length,6);
    controls.PAUSE();
    controls.WATCH();
    await tick();
    assert.equal(frame.targets.length,2);
    controls.OUIS();
    await tick();
    assert.equal(status.rules,1);
    controls.WATCH();
    assert.equal(labels.WATCH,'Watch name');
    const hidden = ssid => modules['./oui'].enrich(
        api.parseStatus({wifi:{enabled:true,link:'idle',networks:ssid ? [{ssid,signal:-47}] : []}}),
        {schema:1,available:true,points:[{ssid,bssid:'00:11:22:AA:BB:01',signal:-47}]});
    config.privacy='show';
    result=hidden('');
    change();
    await tick();
    time+=3000;
    await tick();
    frame.targets[0].run();
    await tick();
    assert.equal(status.rules,1);
    assert.equal(labels.WATCH,'Watch OUI');
    controls.WATCH();
    await tick();
    assert.equal(status.rules,2);
    assert.equal(status.hits[0].prefix,'00:11:22');
    assert.equal(status.watch,null);
    assert.equal(labels.WATCH,'Remove OUI');
    controls.WATCH();
    assert.equal(labels.WATCH,'Remove');
    controls.OUIS();
    controls.OUIS();
    result=hidden('Named');
    time+=3000;
    await tick();
    assert.equal(labels.WATCH,'Remove OUI');
    config.watchBy='name';
    change();
    await tick();
    assert.equal(labels.WATCH,'Watch name');
    result=hidden('');
    time+=3000;
    await tick();
    assert.equal(labels.WATCH,'Remove OUI');
    result=hidden('');
    result.rows[0].db=-127;
    config.threshold='-65';
    time+=3000;
    await tick();
    assert.equal(status.rows[0].db,-127);
    assert.equal(status.hits.length,0);
    config.threshold='-110';
    change();
    await tick();
    assert.equal(status.hits[0].db,-127);
    config.threshold='off';
    change();
    await tick();
    assert.equal(status.rows[0].db,-127);
    assert.equal(status.hits.length,0);
    const full=modules['./oui'].enrich(api.parseStatus({wifi:{enabled:true,link:'online',ssid:'Home',signal:-49}}),
        {schema:1,available:true,points:Array.from({length:8},(_,i)=>({
            bssid:'02:11:22:33:44:0'+i,ssid:i?'':'Home',signal:-49-i
        }))});
    result=full;
    time+=3000;
    await tick();
    const before=scans.clients.length;
    assert.equal(scans.timers.size,1);
    scans.clients[before-1].emit('data',Buffer.from('requested\n'));
    scans.tick();
    assert.equal(scans.clients.length,before+1);
    controls.PREV();
    await tick();
    const selected=status.rows.find(r=>r.selected).id;
    const priorReads=reads;
    for(const [key,value] of Object.entries({threshold:'-65',refresh:'5',watchBy:'oui',privacy:'hide'})){
        config[key]=value;
        change(key);
        await tick();
        assert.equal(reads,priorReads);
        assert.equal(status.rows.length,8);
        assert.equal(frame.targets.length,5);
        assert.equal(status.rows.find(r=>r.selected).id,selected);
    }
    visible=false;onVisible('MAIN',false);
    assert.equal(scans.timers.size,0);
    assert(scans.clients[before].destroyed);
    result={...full,rows:full.rows.slice(0,1)};
    visible=true;onVisible('MAIN',true);
    await tick();
    assert.equal(status.rows.length,8);
    await tick();
    assert.equal(status.recent,7);
    assert.equal(scans.timers.size,1,'keep scanning with only the connected hotspot');
    assert.equal(status.rows.length,8);
    assert.equal(status.rows.find(r=>r.selected).id,selected);
    result=full;
    time+=5000;
    await tick();
    assert.equal(status.recent,0);
    assert.equal(status.hidden,7);
    assert.equal(status.rows.find(r=>r.selected).id,selected);
    assert(reports.some(line=>line.includes('rows=8 hidden=7')));
    assert(reports.some(line=>line.includes('One result')));
    assert(!reports.some(line=>/Strong|Home|Named|00:11|02:11/.test(line)));
    controls.FILTERS();
    assert.equal(scans.timers.size,0);
    await tick();
    assert.equal(frame.targets.length,1);
    assert.equal(labels.WATCH,'Hide');
    frame.targets[0].run();
    await tick();
    assert.equal(status.rows.length,7);
    assert.equal(status.excluded,1);
    assert.equal(labels.FILTERS,'Hide / show (1)');
    controls.FILTERS();
    await tick();
    assert.equal(frame.targets.length,3);
    controls.PREV();
    await tick();
    assert.equal(labels.WATCH,'Restore');
    controls.WATCH();
    await tick();
    assert.equal(status.rows.length,8);
    controls.FILTERS();
    controls.NEXT();
    controls.WATCH();
    await tick();
    assert.equal(status.rows.length,7);
    assert.equal(status.hidden,7);
    assert.equal(status.excluded,1);
    controls.FILTERS();
    controls.FILTERS();
    await tick();
    assert.equal(status.rows.length,7);
    assert.equal(scans.timers.size,1);
    controls.PAUSE();
    assert.equal(scans.timers.size,0);
    controls.PAUSE();
    await tick();
    assert.equal(scans.timers.size,1);
    config.hotspotScan='off'; change('hotspotScan');
    assert.equal(scans.timers.size,0);
    config.hotspotScan='on'; change('hotspotScan');
    assert.equal(scans.timers.size,1);
    controls.OUIS();
    assert.equal(scans.timers.size,0);
    controls.OUIS();
    time+=5000;
    await tick(); await tick();
    assert.equal(scans.timers.size,1);
    result={...full,suspended:true};
    time+=5000;
    await tick();
    assert.equal(scans.timers.size,0);
    result={...full,scanning:true};
    time+=5000;
    await tick();
    assert.equal(scans.timers.size,1);
    // A closed Store and an empty cache must not strand the dashboard.
    function radio(link, extra) {
        return api.parseStatus({wifi:{enabled:true, link, networks:[], ...extra}});
    }
    for(const link of ['connecting','idle','scanning','idle']) {
        result=radio(link);
        time+=5000;
        await tick();
        assert.equal(scans.timers.size,link==='connecting'?0:1);
    }
    assert.equal(status.rows.length,0);
    const emptyRequests=scans.clients.length;
    scans.clients[emptyRequests-1].emit('data',Buffer.from('requested\n'));
    scans.tick();
    assert.equal(scans.clients.length,emptyRequests+1);
    result=modules['./oui'].enrich(radio('idle'),{schema:1,available:true,
        points:[{ssid:'Test hotspot',bssid:'02:11:22:33:44:AB',signal:-45}]});
    time+=5000;
    await tick();
    assert.equal(status.rows.length,1);
    assert.equal(status.rows[0].address,'BSSID masked');
    config.privacy='show'; change('privacy');
    await tick();
    assert.equal(status.rows[0].address,'02:11:22:33:44:AB');
    for(const unavailable of [radio('idle',{paused:'carplay'}),radio('off'),{issue:'missing'},radio('unknown')]) {
        result=unavailable;
        time+=5000;
        await tick();
        assert.equal(scans.timers.size,0);
    }
    console.log('Empty cache, repeated unjoined refresh, returning results and radio holds passed.');
    console.log('Hotspot-only, pause, menus, cache-only mode, radio hold and disconnect passed.');
    console.log('Hide, restore and cancel passed using the controller and touch targets.');
    console.log('Settings, visibility, single-hotspot fallback and full list recovery passed.');
    console.log('Default prefix action, hidden names and optional name preference passed.');
    console.log('App startup, touch selection, buttons, pause, interval and visibility passed.');
};
