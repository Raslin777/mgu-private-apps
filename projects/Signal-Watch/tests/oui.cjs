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
