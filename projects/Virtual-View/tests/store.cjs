// Run the upstream extraction and validation functions with a temporary
// staging directory. Never invoke the installer entry point or install.
'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert');
const root=path.resolve(process.argv[2]);
const dist=path.resolve(process.argv[3] || 'dist');
const catalog=require(path.join(root,'native/mgu-updater/js/catalog.js'));
const stage=fs.mkdtempSync(path.join(os.tmpdir(),'virtual-view-stage-'));
process.env.MGU_DEPLOY_VAR_OPT=stage;
try {
    const code=fs.readFileSync(path.join(root,'deploy/unit/mgu-deploy.js'),'utf8').replace(/^#!.*\n/,'');
    const end=code.indexOf('process.exitCode = main();');
    assert(end>0);
    const validate=new Function('require','__dirname',code.slice(0,end)+'\nreturn validateArtifact;')(require,stage);
    const {components}=catalog.parse(fs.readFileSync(path.join(dist,'catalog.json'),'utf8'));
    assert.equal(components.length,2);
    for(const c of components) {
        assert.equal(c.version,require('../apps/virtual_view/app.json').version);assert.equal(c.mguHmi.join(),'ID7');
        const file=path.join(dist,c.artifact.name);
        const digest=require('crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex');
        assert.equal(c.artifact.sha256,digest);
        const artifact=validate(file,stage);
        assert.equal(artifact.id,c.id);assert.equal(artifact.kind,c.kind);assert.equal(artifact.version,c.version);
        if(c.kind==='app') {
            assert.equal(c.id,'virtual_view');assert.equal(c.requires['virtual-view-feed'],require('../apps/virtual_view/app.json').version);
        } else {
            assert.equal(c.id,'virtual-view-feed');
            const spec=JSON.parse(fs.readFileSync(path.join(artifact.dir,'component.json'),'utf8'));
            assert.equal(c.requires['mgu-deploy'],'0.7.11');
            assert.deepStrictEqual(spec.requires,c.requires);
            assert.deepStrictEqual(spec.enable,[{unit:c.id+'.socket',target:'sockets.target'}]);
            assert.deepStrictEqual(spec.restart,[c.id+'.service']);
            assert.deepStrictEqual(spec.recmgr,[c.id]);
            assert.deepStrictEqual(spec.crashNames,[c.id]);
        }
        console.log('PASS Store validator',c.id,c.version);
    }
} finally {fs.rmSync(stage,{recursive:true,force:true});}
