'use strict';
const net = require('net');
const SOCKET = '/run/virtual-view-feed/ctl.sock';
const MAX = 960*512*4;
const ERRORS = ['Receiver error', 'Decoder unavailable', 'BMW media library unavailable',
    'BMW stream unavailable', 'Decoder error', 'No camera packets',
    'No decodable picture', 'Receiver rejected the app identity', '3D video mode unconfirmed',
    'App registration missing', 'Receiver cannot read app registration',
    'App registration invalid', 'Camera packet subscription failed',
    'Packets received, no complete picture', 'Incomplete camera packets',
    'Decoder needs an independent picture', 'Missing H.264 stream headers'];
const STAGES=['Starting decoder','Joining camera stream','Waiting for camera packets','Decoding first picture',
    'Intel hardware','OpenH264'];
function socketFailure(code,stage) {
    const reason={ENOENT:'Receiver socket missing. Check Store restart',
        ECONNREFUSED:'Receiver service is not listening', EACCES:'Receiver socket access denied',
        EPERM:'Receiver socket access denied'}[code] || (stage+' failed');
    return reason+' ('+(code || 'closed')+')';
}

// The socket is a byte stream. Bound lengths before allocation and keep just
// one outstanding request.
class Reader {
    constructor(done,progress) {this.done=done; this.progress=progress; this.reset();}
    reset() {this.buf=Buffer.alloc(12);this.pos=0;this.body=null;}
    push(buf) {
        let i=0;
        while (i<buf.length) {
            const len=Math.min(this.buf.length-this.pos,buf.length-i);
            buf.copy(this.buf,this.pos,i,i+len);this.pos+=len;i+=len;
            if (this.pos!==this.buf.length) continue;
            if (!this.body) {
                if (this.buf.readUInt32BE(0)!==0x56563501) throw Error('Receiver version mismatch');
                const w=this.buf.readUInt16BE(4), h=this.buf.readUInt16BE(6), seq=this.buf.readUInt32BE(8);
                if (!w && !h) {
                    if (!STAGES[seq-100]) throw Error(ERRORS[seq] || ERRORS[0]);
                    this.reset();
                    if(this.progress) this.progress(STAGES[seq-100]);
                    continue;
                }
                if(!seq || w<1 || h<1 || w>960 || h>512 || w*h*4>MAX) throw Error('Invalid image size');
                this.body={w,h,seq}; this.buf=Buffer.alloc(w*h*4); this.pos=0;
            } else {
                const picture=this.body;picture.data=this.buf;this.reset();this.done(picture);
            }
        }
    }
}

function open(frame, failed, progress) {
    const socket = net.createConnection(SOCKET);
    let closed = false, timer, waiting = true, last = 0;
    let stage='connection', decoder='';
    function mark(name) {
        if(name===STAGES[4] || name===STAGES[5]) decoder=name;
        stage=name;
        if(progress && !closed) progress(name);
    }
    function close() {
        closed = true;
        clearTimeout(timer);
        socket.destroy();
    }
    function fail(reason) {
        if (closed) return;
        close();
        failed(reason);
    }
    const reader = new Reader(pic => {
        if (closed) return;
        if (!waiting || pic.seq <= last) return fail('Camera stream interrupted');
        if(!last) mark('Receiving video');
        last = pic.seq;
        pic.decoder=decoder;
        waiting = false;
        frame(pic);
        if (!closed) timer = setTimeout(() => { waiting = true; socket.write('N'); }, 125);
    },mark);
    socket.once('connect', () => {
        if (!closed) { mark('Receiver startup'); socket.write('V'); }
    });
    socket.on('error', e => fail(socketFailure(e.code,stage)));
    socket.on('close', () => fail(socketFailure('EOF',stage)));
    socket.on('data', buf => {
        if (closed) return;
        try { reader.push(buf); } catch (e) { fail(e.message); }
    });
    return {close};
}
module.exports = {Reader,open,socketFailure};
