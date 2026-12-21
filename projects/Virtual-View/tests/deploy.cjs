// Exercise the pinned Store installer with its test filesystem and fake systemctl.
// Neither application's receiver is executed in this test.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {createRequire} = require('node:module');
const store = path.resolve(process.argv[2]);
const receiver = path.resolve(process.argv[3]);
const read = file => fs.readFileSync(file,'utf8');

// The upstream test runner defines fakeRoot locally. Stop before its suite loop.
const runner = path.join(store,'deploy/test/run.js');
const source = read(runner).replace(/^#!.*\n/,'');
const end = source.indexOf('let crashed = null;\ntry {');
assert(end > 0, 'Review the Store test runner before using a different revision');
const {fakeRoot,donorRoot,T} = new Function('require','__dirname',
    source.slice(0,end)+'\nreturn {fakeRoot,donorRoot,T};')(createRequire(runner),path.dirname(runner));

function inspect(id,artifact,endpoint) {
    const socket = id+'.socket', service = id+'.service';
    const root = fakeRoot();
    assert.equal(root.env.MGU_DEPLOY_FAKE_ROOT,'1');
    const run = (extra={}) => {
        const before = root.systemctlCalls().length;
        const result = root.run(['install','--artifact',artifact,'--yes'],extra);
        assert.equal(result.status,0,result.out);
        return {out:result.out, calls:root.systemctlCalls().slice(before)};
    };
    const first = run();
    const current = root.p('var/opt/'+id+'/current');
    const spec = JSON.parse(read(path.join(current,'component.json')));
    assert.equal(spec.id,id);
    assert.equal(fs.readlinkSync(current),'versions/'+spec.version);
    assert.equal(fs.statSync(path.join(current,id)).mode & 0o777,0o755);
    const systemd = root.p('etc/systemd/system');
    const link = path.join(systemd,'sockets.target.wants',socket);
    assert.equal(fs.readlinkSync(link),'../'+socket);
    // Use real systemctl in offline mode. The fixture's is-enabled stub only
    // checks for a unit file, which would miss a broken wants link.
    const enabled = () => execFileSync('/usr/bin/systemctl',['--root='+root.R,
        'is-enabled',socket],{encoding:'utf8'}).trim();
    assert.equal(enabled(),'enabled');
    console.log('PASS systemctl --root is-enabled',socket,'enabled');
    assert(!fs.existsSync(path.join(systemd,'multi-user.target.wants',service)));
    const listener = read(link).split(/\r?\n/);
    for(const line of ['ListenStream='+endpoint,'SocketMode=0660','SocketGroup=tm_oap_app',
        'DirectoryMode=0755','WantedBy=sockets.target']) assert(listener.includes(line),line);
    const unit = read(path.join(systemd,service)).split(/\r?\n/);
    for(const line of ['Requires='+socket,'User=hmi_5000','Group=hmi_5000',
        'ExecStart=/var/opt/'+id+'/current/'+id,'Restart=on-failure','RestartSec=5'])
        assert(unit.includes(line),line);
    const list = read(root.p('etc/recmgr-restartlist.conf'));
    for(const section of ['Whitelist','WhitelistExitSuccess'])
        assert(list.split('['+section+']')[1].split('[')[0].split('\n').includes(id));
    assert(first.calls.includes('daemon-reload'));
    assert(!first.calls.includes('start '+socket));
    assert(root.status().pending_reboot.some(p=>p.id===id && p.reason==='starts at the next boot'));
    console.log('PASS',id,spec.version,'enabled at boot, waiting for recmgr');

    // Simulate a new boot with the listener missing. The fake boot updates the
    // boot ID and time only. It does not start any systemd targets itself.
    root.reboot(Math.floor(Date.now()/1000)+2);
    const failed = run({FAKE_FAIL:'start '+socket});
    assert(failed.out.includes('could not start '+socket),failed.out);
    assert.equal(enabled(),'enabled');
    assert.equal(root.status().components.find(c=>c.id===id).stale,null);
    console.log('PASS',id,'forced socket failure produced a warning despite successful install');
    fs.unlinkSync(link);
    const repaired = run();
    assert.equal(fs.readlinkSync(link),'../'+socket);
    assert.equal(enabled(),'enabled');
    assert(repaired.calls.includes('start '+socket),repaired.out);
    assert.equal(read(root.unitFile(socket+'.active')).trim(),'active');
    assert(!root.systemctlCalls().some(c=>['start '+service,'restart '+service].includes(c)));
    const again = run();
    assert(!again.calls.some(c=>['start '+socket,'restart '+socket].includes(c)));
    console.log('PASS',id,'reinstall repaired link, started socket once, left service to activation');
}

function upgrade(old,active) {
    const id = 'virtual-view-feed', socket = id+'.socket';
    const root = fakeRoot({recmgr:[id]});
    const install = file => {
        const result = root.run(['install','--artifact',file,'--yes']);
        assert.equal(result.status,0,result.out);
        return result.out;
    };
    const unit = root.p('etc/systemd/system/'+socket);
    install(old);
    assert(read(unit).includes('ListenStream=/run/'+id+'/ctl.sock'));
    assert.equal(read(root.unitFile(socket+'.active')).trim(),'active');
    if(active) fs.writeFileSync(root.unitFile(id+'.service.active'),'active\n');
    const output = install(receiver);
    assert(read(unit).includes('ListenStream=/dev/shm/'+id+'/ctl.sock'));
    assert.equal(root.systemctlCalls().includes('restart '+socket),!active,output);
    if(active) assert(output.includes(socket+' changes with the next boot'),output);
    console.log('PASS upgrade from 0.5.9',active?'busy service defers socket change to boot':'idle service switches socket immediately');
}

function lifecycle() {
    const tool='virtual-view-feed',app='virtual_view';
    const root=donorRoot({recmgr:[tool]});
    assert.equal(root.env.MGU_DEPLOY_FAKE_ROOT,'1');
    const installed=id=>root.status().components.find(c=>c.id===id);
    const run=(args,code=0)=>{
        const r=root.run(args.concat('--yes'));
        assert.equal(r.status,code,r.out);
        return r.out;
    };
    const origins=root.p('var/opt/mgu-updater/state/origins.json');
    fs.mkdirSync(path.dirname(origins),{recursive:true});
    for(const v of ['0.5.11','0.5.12']) {
        run(['install','--artifact',path.resolve(tool+'@'+v+'.tgz')]);
        assert.equal(installed(tool).version,v);
        if(v==='0.5.12') assert(root.systemctlCalls().includes('restart '+tool+'.service'));
        run(['install','--artifact',path.resolve(app+'@'+v+'.tgz')]);
        assert.equal(installed(app).version,v);
        const uid=JSON.parse(read(root.entry(app))).userId;
        const pkg=JSON.parse(read(path.join(root.home(uid),'source/package.json')));
        assert.deepEqual(pkg.requires,{[tool]:v});
        fs.writeFileSync(origins,JSON.stringify({[app]:{source:'test',requires:pkg.requires}}));
        fs.writeFileSync(root.unitFile(tool+'.service.active'),'active\n');
        console.log('PASS installed receiver and app',v);
    }
    const refusal=run(['uninstall',tool],2);
    assert(refusal.includes(tool+' is required by '+app),refusal);
    assert.equal(installed(tool).version,'0.5.12');
    console.log('PASS removal refused while required',refusal.trim());
    run(['uninstall',app]);
    assert(!installed(app) && installed(tool));
    run(['uninstall',tool]);
    assert(!installed(tool));
    for(const ext of ['.socket','.service']) {
        assert(root.systemctlCalls().includes('stop '+tool+ext));
        assert(!fs.existsSync(root.p('etc/systemd/system/'+tool+ext)));
    }
    assert(!fs.existsSync(root.tool(tool)));
    console.log('PASS tool removed after app, including active socket and service');
}

async function main() {
    if(process.argv[3]==='lifecycle') return lifecycle();
    inspect('virtual-view-feed',receiver,'/dev/shm/virtual-view-feed/ctl.sock');
    if(process.argv[4]) {
        const dir = path.resolve(process.argv[4]);
        const pack = require(path.join(store,'native/mgu-updater/js/sources.js')).packComponent;
        const spec = JSON.parse(read(path.join(dir,'component.json')));
        const files = fs.readdirSync(dir).map(name=>({name,data:fs.readFileSync(path.join(dir,name))}));
        const artifact = path.join(T,spec.id+'@'+spec.version+'.tgz');
        fs.writeFileSync(artifact,await pack(spec,files));
        inspect('szs-sidecam',artifact,'/dev/shm/szs-sidecam/sidecam.sock');
    }
    if(process.argv[5]) for(const active of [false,true]) upgrade(path.resolve(process.argv[5]),active);
}
main().finally(()=>fs.rmSync(T,{recursive:true,force:true})).catch(e=>{console.error(e);process.exitCode=1;});
