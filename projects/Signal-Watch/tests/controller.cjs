'use strict';

const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

module.exports = async function test(js, Recorder) {
    const api = require(path.join(js, 'watch'));
    const controls = {}, labels = {}, config = {refresh: '3', threshold: '-65', privacy: 'show'};
    let app, tick, change, frame, status, time = 100000, reads = 0, visible = true, onVisible;
    let result = api.parseStatus({wifi: {enabled:true, link:'idle', networks:[
        {ssid:'Strong',signal:-41}, {ssid:'Other',signal:-62}
    ]}});
    const modules = {
        './kit/mgu': {run: obj => { app = obj; }},
        './oui': require(path.join(js,'oui')),
        './watch': {...api, readStatus: async () => { reads++; return result; }},
        './view': {drawRules: require(path.join(js,'view')).drawRules,draw(cv, model, select) {
            status = model;
            require(path.join(js,'view')).draw(cv,model,select);
        }}
    };
    vm.runInNewContext(fs.readFileSync(path.join(js,'app.js'),'utf8'),{
        require: name => modules[name], Date: {now: () => time}
    });
    await app.start({
        loop: (id, fps, cb) => { tick = cb; return {kick() {}}; },
        canvas: (w,h) => new Recorder(w,h),
        settings: {get: k => config[k], onChange: cb => { change = cb; }},
        ui: {
            text: (id,label) => { labels[id]=label; },
            onClick: (id,cb) => { controls[id] = cb; },
            onVisible: cb => { onVisible = cb; },
            isVisible: () => visible,
            image: (name,cv) => { assert.equal(name,'MAIN_GFX'); frame = cv; }
        }
    });
    await tick();
    assert.equal(frame.targets.length,2);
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
    change();
    await tick();
    assert.equal(labels.WATCH,'Remove OUI');
    config.watchBy='name';
    change();
    await tick();
    assert.equal(labels.WATCH,'Watch name');
    result=hidden('');
    change();
    await tick();
    assert.equal(labels.WATCH,'Remove OUI');
    result=hidden('');
    result.rows[0].db=-127;
    config.threshold='-65';
    change();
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
    console.log('Default prefix action, hidden names and optional name preference passed.');
    console.log('App startup, touch selection, buttons, pause, interval and visibility passed.');
};
