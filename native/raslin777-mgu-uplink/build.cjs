'use strict';
const {execFileSync} = require('child_process');
const env = Object.assign({},process.env,{CGO_ENABLED:'0',GOOS:'linux',GOARCH:'amd64'});
require('fs').mkdirSync('build',{recursive:true});
execFileSync('go',['build','-trimpath','-buildvcs=false','-ldflags=-s -w','-o','build/raslin777-mgu-uplink','.'],{env,stdio:'inherit'});
