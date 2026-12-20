'use strict';
// Render the packaged selector with the ready label. No camera input.
const path = require('path');
const dir = path.resolve(process.argv[2]);
const {Canvas} = require(path.join(dir,'kit/canvas'));
const record = require(path.join(dir,'kit/record'));
const {draw} = require(path.join(dir,'view'));
const frame = new record.Recorder(1600,520);
draw(frame,{blocked:'',busy:false,selection:null,message:''},null,record);
const cv = new Canvas(1600,520);
record.play(frame.words(),cv);
require('fs').writeFileSync(process.argv[3],cv.png());
