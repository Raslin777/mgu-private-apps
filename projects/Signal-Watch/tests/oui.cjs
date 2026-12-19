'use strict';
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const net = require('net');

module.exports = async function test(js, Recorder, render, preview) {
    const { Rules, normalize, enrich, readPoints } = require(path.join(js,'oui'));
    const { Watch, parseStatus } = require(path.join(js,'watch'));
    const { drawRules } = require(path.join(js,'view'));
    const { Filters } = require(path.join(js,'filters'));
    const { drawFilters } = require(path.join(js,'view'));
    const { Canvas } = require(path.join(js,'kit/canvas'));
    const { play } = require(path.join(js,'kit/record'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(),'sw-test-'));
    const socket = process.platform === 'win32' ? '\\\\.\\pipe\\sw-test-'+process.pid : path.join(dir,'feed.sock');
    const reply={schema:1,available:true,points:[
        {ssid:'Studio WiFi',bssid:'00:11:22:AA:BB:01',signal:-44},
        {ssid:'Studio WiFi',bssid:'10:22:33:aa:bb:02',signal:-62},
        {ssid:'Other',bssid:'10:22:33:AA:BB:03',signal:-112},
        {ssid:'Studio WiFi',bssid:'00:00:00:00:00:00',signal:-45}
    ]};
    const server=net.createServer(c => c.end(JSON.stringify(reply)+'\n'));
    await new Promise(resolve => server.listen(socket,resolve));
    try {
        assert.equal(normalize('10-aa-bb'),'10:AA:BB');
        assert.equal(normalize('112233'),null);
        assert.equal(normalize('ffaa:bb'),null);
        const rules=new Rules(dir);
        rules.open([],false);
        rules.press('WATCH');
        for (const digit of '102233') {
            for(let i=0;i<Number(digit);i++) rules.press('PAUSE');
            rules.press('NEXT');
        }
        const screenshot=name=>{
            const rec=new Recorder(1600,520);
            drawRules(rec,rules,()=>{});
            const cv=new Canvas(1600,520);
            play(rec.words(),cv);
            fs.writeFileSync(path.join(preview,name+'.png'),cv.png());
        };
        screenshot('editor');
        rules.press('WATCH');
        rules.add('10-22-33');
        assert.deepEqual(new Rules(dir).list,['10:22:33']);
        const data={wifi:{enabled:true,link:'idle',networks:[
            {ssid:'Studio WiFi',signal:-44},{ssid:'Home Office',signal:-51,saved:true},
            {ssid:'Garage',signal:-68},{ssid:'Guest',signal:-77},{ssid:'Library',signal:-85}
        ]}};
        const parsed = enrich(parseStatus(data),await readPoints(socket));
        const w = new Watch();
        for (let i=0;i<32;i++){
            parsed.rows[0].db=-48+Math.round(Math.sin(i*0.48)*3);
            w.update(parsed,i*5000);
        }
        const cfg={prefixes:rules.list,threshold:-65,interval:5};
        const model=w.model(158000,cfg);
        assert.equal(model.hits.length,1);
        assert.equal(model.hits[0].db,-62);
        assert.equal(model.rows.filter(row => row.label === 'Studio WiFi').length,2);
        assert.equal(model.rows.find(row => row.hit).address,'10:22:33:AA:BB:02');
        assert(model.rows.some(row => row.label === 'Other' && row.db === -112 && !row.hit));
        assert.equal(w.model(158000,{...cfg,threshold:-55}).hits.length,0);
        assert.equal(w.model(158000,{...cfg,threshold:null}).hits.length,0);
        const masked=w.model(158000,{...cfg,mask:true});
        assert(!/10:22|Studio/.test(JSON.stringify(masked)));
        render('oui-alert',model);
        render('oui-masked',masked);
        w.paused=true;
        assert.equal(w.model(158000,cfg).hits.length,0);
        w.paused=false;
        w.update(parseStatus(data),160000);
        assert.equal(w.model(160000,cfg).hits.length,0);
        assert.equal(w.model(160000,cfg).rows.length,5);
        const hidden = {schema:1,available:true,points:[
            {ssid:'',bssid:'10:22:33:44:55:66',signal:-45},
            {ssid:'\x00\x00',bssid:'02:DE:AD:11:22:33',signal:-55},
            {ssid:'',bssid:'10:22:33:44:55:66',signal:-80}
        ]};
        const hiddenOnly = () => enrich(parseStatus({wifi:{enabled:true,link:'idle',networks:[]}}),hidden);
        w.update(hiddenOnly(),161000);
        assert.equal(w.rows.length,2);
        assert.equal(w.selection().address,'10:22:33:44:55:66');
        hidden.points[0].signal=-61;
        w.update(hiddenOnly(),162000);
        assert.equal(w.selection().address,'10:22:33:44:55:66');
        const hm = w.model(163000,cfg);
        assert.deepEqual(hm.rows[1].samples,[-45,-61]);
        assert.equal(hm.hits[0].label,'Hidden network');
        assert.equal(hm.hits.length,1);
        assert(!JSON.stringify(w.model(163000,{...cfg,mask:true})).includes('10:22'));
        render('hidden',hm);
        w.update(enrich(parseStatus(data),{...reply,points:reply.points.concat(hidden.points)}),164000);
        render('mixed',w.model(165000,cfg));
        const filters=new Filters(dir);
        const sample=enrich(parseStatus({wifi:{enabled:true,link:'idle'}}),{schema:1,available:true,points:[
            {ssid:'Guest',bssid:'10:22:33:AA:BB:01',signal:-43},
            {ssid:'Guest',bssid:'10:22:33:AA:BB:02',signal:-45},
            {ssid:'guest',bssid:'10:22:33:AA:BB:03',signal:-46},
            {ssid:'',bssid:'10:22:33:AA:BB:04',signal:-47}
        ]});
        const fw=new Watch(filters);
        fw.update(sample,0);
        const act=index=>{
            filters.open(fw.selection());
            filters.index=index;
            assert(filters.press('WATCH'));
            fw.applyFilters();
        };
        const namesOnly=fw.model(0,{...cfg,maskNames:true});
        assert(!JSON.stringify(namesOnly).includes('Guest'));
        assert.equal(namesOnly.rows[0].address,'10:22:33:AA:BB:01');
        const addressesOnly=fw.model(0,{...cfg,maskAddresses:true});
        assert.equal(addressesOnly.rows[0].label,'Guest');
        assert(!JSON.stringify(addressesOnly).includes('10:22:33'));
        act(0);
        assert.equal(fw.rows.length,3);
        assert.equal(fw.model(0,cfg).hits.length,3);
        assert.equal(fw.selection().address,'10:22:33:AA:BB:02');
        fw.toggle();
        act(1);
        assert.equal(fw.watched,null);
        assert.equal(fw.rows.length,2);
        assert.equal(fw.selection().name,'guest');
        filters.open(fw.selection());
        const rec=new Recorder(1600,520);
        drawFilters(rec,filters,cfg,()=>{});
        const img=new Canvas(1600,520);
        play(rec.words(),img);
        fs.writeFileSync(path.join(preview,'filters.png'),img.png());
        assert(!/Guest|guest|10:22:33/.test(JSON.stringify(filters.items({maskNames:true,maskAddresses:true}))));
        const reboot=new Watch(new Filters(dir));
        reboot.update(sample,1);
        assert.equal(reboot.model(1,cfg).hits.length,2);
        const byAddress=new Watch(new Filters(dir));
        byAddress.update(sample,0);
        byAddress.toggle();
        byAddress.filters.open(byAddress.selection());
        assert(byAddress.filters.press('WATCH'));
        byAddress.applyFilters();
        assert.equal(byAddress.model(0,cfg).watch,null);
        act(1);
        assert.equal(fw.selection().name,'');
        act(0);
        assert.equal(fw.rows.length,0);
        assert.equal(fw.model(1,cfg).hits.length,0);
        render('all-filtered',fw.model(1,cfg));
        act(0);
        assert.equal(fw.selection().address,'10:22:33:AA:BB:04');
        assert.equal(fw.rows.length,1);
        fw.paused=true;
        act(1);
        assert.equal(fw.rows.length,2);
        assert.equal(fw.model(1,cfg).hits.length,0);
        const namesOnlyWatch=new Watch(new Filters(dir));
        namesOnlyWatch.update(parseStatus({wifi:{enabled:true,link:'idle',networks:[{ssid:'Guest',signal:-44}]}}),0);
        assert.equal(namesOnlyWatch.rows.length,0);
        console.log('SSID and BSSID filters, exact case, persistence, independent masking and empty-list recovery passed.');
        reply.points=Array.from({length:504},(_,i)=>({
            ssid:'Extra network '+i, signal:-60,
            bssid:'02:11:22:33:'+Math.floor(i/256).toString(16).padStart(2,'0')+':'+(i%256).toString(16).padStart(2,'0')
        }));
        reply.points.push({ssid:'Outside summary',bssid:'10:22:33:00:01:01',signal:-111},
                          {ssid:'',bssid:'10:22:33:00:01:02',signal:-127});
        assert(JSON.stringify(reply).length>32768);
        const dense=new Watch();
        dense.update(enrich(parseStatus({wifi:{enabled:true,link:'idle'}}),await readPoints(socket)),0);
        dense.move(-1);
        assert.equal(dense.selection().db,-127);
        assert.equal(dense.rows.length,506);
        assert.equal(dense.model(0,cfg).hits.length,0);
        const all=dense.model(0,{...cfg,threshold:-110});
        assert.deepEqual(all.hits.map(r=>r.db),[-111,-127]);
        assert.equal(all.rows[505].label,'Hidden network');
        assert.equal(dense.model(0,{...cfg,threshold:null}).rows.length,506);
        render('weak',all);
        const unnamed=new Watch();
        const source={wifi:{enabled:true,link:'online',ssid:'Office',signal:-49}};
        reply.points=[{bssid:'10:22:33:00:00:01'}, {bssid:'10:22:33:00:00:02',ssid:null,signal:-88},
            {bssid:'02:11:22:00:00:03',signal:-61},{bssid:'02:11:22:00:00:04',ssid:'   ',signal:-93},
            {bssid:'02:11:22:00:00:05',ssid:'Office',signal:-49}];
        const multi=enrich(parseStatus(source),await readPoints(socket));
        unnamed.update(multi,0);
        unnamed.move(-1);
        assert.equal(unnamed.selection().db,null);
        const am=unnamed.model(0,cfg);
        assert.equal(am.hidden,4);
        assert.equal(am.hits.length,0);
        assert.equal(am.rows[4].samples.length,0);
        assert.equal(unnamed.model(0,{...cfg,threshold:-110}).hits.length,2);
        render('address-only',am);
        const single=enrich(parseStatus(source),{...reply,points:reply.points.slice(-1)});
        unnamed.update(single,5000);
        unnamed.update(single,120000);
        const recent=unnamed.model(120000,{...cfg,threshold:-110});
        assert.equal(recent.recent,4);
        assert.equal(recent.hits.length,0);
        assert.equal(recent.rows[1].samples.length,1);
        render('one-current',recent);
        assert.equal(recent.mode,'One result');
        const cached=new Watch();
        const cachedFeed=(age,signal)=>enrich(parseStatus(source),{schema:1,available:true,points:[
            {ssid:'Office',bssid:'02:11:22:00:00:05',signal,age:0},
            {ssid:'',bssid:'10:22:33:00:00:02',signal:-51,age}
        ]});
        cached.update(cachedFeed(0,-49),1000);
        cached.move(1);
        assert.equal(cached.model(1000,cfg).mode,'Recent readings');
        assert.equal(cached.model(1000,cfg).hits.length,1);
        cached.update(cachedFeed(65,-58),66000);
        const unchanged=cached.model(66000,cfg);
        assert.equal(unchanged.mode,'List unchanged');
        assert.equal(unchanged.listSeconds,65);
        assert.equal(unchanged.hits.length,0);
        assert.equal(unchanged.rows.find(r=>r.selected).samples.length,1);
        render('unchanged',unchanged);
        cached.update(cachedFeed(0,-61),69000);
        assert.equal(cached.model(69000,cfg).hits.length,1);
        cached.update({...cachedFeed(0,-51),scanning:true},70000);
        assert.equal(cached.model(70000,cfg).mode,'Scan reported');
        cached.update(multi,72000);
        assert.equal(cached.model(72000,cfg).mode,'Cached list');
        assert.equal(cached.model(72000,cfg).listSeconds,0);
        cached.update(parseStatus(source),74000);
        assert.equal(cached.model(74000,cfg).mode,'No BSSID feed');
        console.log('Radio age, unchanged membership, stale suppression, recovery and feed loss passed.');
        unnamed.update(single,300000);
        assert.equal(unnamed.rows.length,1);
        unnamed.update(multi,301000);
        unnamed.update({issue:'off'},302000);
        assert.equal(unnamed.rows.length,0);
        console.log('Omitted SSIDs, address-only rows, recent expiry and suppression of stale alerts passed.');
        rules.open([parsed.rows[0]],false);
        assert.equal(rules.items()[rules.index].value,'00:11:22');
        rules.press('WATCH');
        assert.equal(rules.list.length,2);
        screenshot('rules');
        rules.press('NEXT');rules.press('WATCH');
        assert.equal(rules.page,'confirm');
        rules.press('WATCH');
        assert.deepEqual(new Rules(dir).list,['10:22:33']);
        console.log('OUI entry, persistence, multiple BSSIDs, masking, mute, removal and local socket passed.');
    } finally {
        await new Promise(resolve=>server.close(resolve));
        fs.rmSync(dir,{recursive:true,force:true});
    }
};
