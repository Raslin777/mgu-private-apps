'use strict';
// Render the packaged selector with the low-speed availability label. No camera input.
const path = require('path');
const dir = path.resolve(process.argv[2]);
const {Canvas} = require(path.join(dir,'kit/canvas'));
const {draw} = require(path.join(dir,'view'));
const cv = new Canvas(1600,520);
draw(cv,{blocked:'',busy:false,selection:null,message:''});
require('fs').writeFileSync(process.argv[3],cv.png());
