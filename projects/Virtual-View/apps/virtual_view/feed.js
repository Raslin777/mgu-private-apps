'use strict';
const net = require('net');
const SOCKET = '/run/virtual-view-feed/ctl.sock';
const MAX = 960*512*4;
const ERRORS = ['Receiver error', 'Decoder unavailable', 'BMW media library unavailable',
    'BMW stream unavailable', 'Decoder error', 'No camera packets',
    'No decodable picture', 'App identity could not be verified', '3D video mode unconfirmed'];

// The socket is a byte stream. Bound lengths before allocation and keep just
// one outstanding request.
class Reader {
    constructor(done) {this.done=done; this.reset();}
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
                if (!w && !h) throw Error(ERRORS[seq] || ERRORS[0]);
                if(!seq || w<1 || h<1 || w>960 || h>512 || w*h*4>MAX) throw Error('Invalid image size');
                this.body={w,h,seq}; this.buf=Buffer.alloc(w*h*4); this.pos=0;
            } else {
                const picture=this.body;picture.data=this.buf;this.reset();this.done(picture);
            }
        }
    }
}

function open(frame, failed) {
    const socket = net.createConnection(SOCKET);
    let closed = false, timer, waiting = true, last = 0;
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
        last = pic.seq;
        waiting = false;
        frame(pic);
        if (!closed) timer = setTimeout(() => { waiting = true; socket.write('N'); }, 125);
    });
    socket.once('connect', () => { if (!closed) socket.write('V'); });
    socket.on('error', () => fail('Camera receiver unavailable'));
    socket.on('close', () => fail('Camera stream ended'));
    socket.on('data', buf => {
        if (closed) return;
        try { reader.push(buf); } catch (e) { fail(e.message); }
    });
    return {close};
}
module.exports = {Reader,open};
