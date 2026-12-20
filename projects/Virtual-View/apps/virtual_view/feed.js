'use strict';
const net = require('net');
const fs = require('fs');
// The old socket can remain active during a Store update until the next boot.
const DIR='/dev/shm/virtual-view-feed';
const SOCKETS = [DIR+'/ctl.sock','/run/virtual-view-feed/ctl.sock'];
function missingReason() {
    for(const path of ['/dev/shm',DIR,SOCKETS[0]]) {
        try { fs.lstatSync(path); }
        catch(e) {
            if(e.code!=='ENOENT') return 'Cannot inspect receiver path ('+(e.code || 'error')+')';
            if(path==='/dev/shm') return 'Shared memory missing (ENOENT)';
            if(path===DIR) return 'Receiver folder missing (ENOENT)';
            return 'Receiver folder present, socket missing (ENOENT)';
        }
    }
    return 'Receiver path changed (ENOENT)';
}
function ownedSocket() {
    // /dev/shm is shared. systemd creates the directory and socket as root.
    try {
        const parent=fs.lstatSync(DIR),sock=fs.lstatSync(SOCKETS[0]);
        return parent.isDirectory() && parent.uid===0 && !(parent.mode&0o022) &&
            sock.isSocket() && sock.uid===0 && !(sock.mode&0o002);
    } catch(e) {return false;}
}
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
    if(code==='ENOENT') return missingReason();
    const reason={ECONNREFUSED:'Receiver service is not listening', EACCES:'Receiver socket access denied',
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

function open(frame, failed, progress, now=Date.now) {
    let socket=null, retries=0;
    let closed = false, timer, waiting = true, last = 0;
    let stage='connection', decoder='';
    let alarm=null, roundStart=0, lastError='';
    // A delayed JS timer must not strand the next attempt. The controller
    // also checks this deadline when it handles a fresh vehicle update.
    function disarm() {
        if(alarm) clearTimeout(alarm.timer);
        alarm=null;
    }
    function arm(ms,fn) {
        disarm();
        const entry=alarm={due:now()+ms};
        entry.run=()=>{
            if(closed || alarm!==entry) return;
            disarm();
            fn();
        };
        entry.timer=setTimeout(entry.run,ms);
    }
    function tick() {
        if(alarm && now()>=alarm.due) alarm.run();
    }
    function mark(name) {
        if(name===STAGES[4] || name===STAGES[5]) decoder=name;
        stage=name;
        if(progress && !closed) progress(name);
    }
    function close() {
        closed = true;
        disarm();
        if(timer!=null) clearTimeout(timer);
        if(socket) socket.destroy();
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
    function connect(index) {
        if(closed) return;
        if(index===0) roundStart=now();
        let connected=false;
        let current;
        try { current=socket=net.createConnection(SOCKETS[index]); }
        catch(e) { return fail(socketFailure(e.code,'connection')); }
        const endpoint=index===0?'Shared socket':'Legacy socket';
        function retry(code) {
            disarm();
            socket=null;
            current.destroy();
            if(index===0 && code==='ENOENT') return connect(1);
            lastError=code==='ETIMEDOUT' ? endpoint+' connect timeout (ETIMEDOUT)' :
                socketFailure(code,'connection');
            if(retries++>=2) return fail(lastError);
            mark('Waiting for receiver');
            if(!closed) arm(Math.max(0,roundStart+3000-now()),()=>connect(0));
        }
        arm(1200,()=>retry('ETIMEDOUT'));
        current.once('connect', () => {
            if(closed || current!==socket) return;
            disarm();
            lastError='';
            if(index===0 && !ownedSocket()) return fail('Receiver socket ownership unconfirmed');
            connected=true;
            mark('Receiver startup');
            current.write('V');
        });
        current.on('error', e => {
            if(closed || current!==socket) return;
            // Retry only before the first request. Never replay a session or
            // mask an authorization, protocol or camera error.
            if(!connected && ['ENOENT','ECONNREFUSED','ETIMEDOUT'].includes(e.code)) return retry(e.code);
            fail(socketFailure(e.code,stage));
        });
        current.on('close', () => {
            if(current===socket) fail(socketFailure('EOF',stage));
        });
        current.on('data', buf => {
            if(closed || current!==socket) return;
            try { reader.push(buf); } catch (e) { fail(e.message); }
        });
    }
    connect(0);
    return {close,tick,connectionError:()=>lastError};
}
module.exports = {Reader,open,socketFailure};
