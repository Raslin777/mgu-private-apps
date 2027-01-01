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
    'Decoder needs an independent picture', 'Missing H.264 stream headers',
    'Another Virtual View session is streaming'];
const STAGES=['Starting decoder','Joining camera stream','Waiting for camera packets','Decoding first picture',
    'Intel hardware','OpenH264','Receiver ready'];
// Where the Intel decoder gave up, as intel.h numbers it.
const INTEL=['','graphics device','libraries','display','session','headers','setup','decode','timeout',
    'damaged picture','scaling','no picture'];
function intelNote(value) { return 'Intel: '+(INTEL[value>>8] || 'unknown')+' '+(value&255); }
// Picture numbers run from 1 to 0xfffff and start again.
function newer(seq,last) { const n=(seq-last)&0xfffff; return n>0 && n<0x80000; }
function socketFailure(code,stage) {
    if(code==='ENOENT') return missingReason();
    const reason={ECONNREFUSED:'Receiver service is not listening', EACCES:'Receiver socket access denied',
        EPERM:'Receiver socket access denied'}[code] || (stage+' failed');
    return reason+' ('+(code || 'closed')+')';
}

// The socket is a byte stream. Bound lengths before allocation and keep just
// one outstanding request.
class Reader {
    constructor(done,progress) {
        this.done=done; this.progress=progress;
        this.head=Buffer.alloc(12); this.ring=[]; this.turn=0;
        this.reset();
    }
    reset() {this.buf=this.head;this.pos=0;this.body=null;}
    // At 30 pictures a second a new buffer each would outrun Node 8's garbage
    // collector. The app shows at most the last one while the next arrives.
    space(size) {
        this.turn=(this.turn+1)%3;
        let b=this.ring[this.turn];
        if(!b || b.length!==size) b=this.ring[this.turn]=Buffer.alloc(size);
        return b;
    }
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
                // Bits 20 and up say why Intel is not in use.
                this.body={w,h,seq:seq&0xfffff}; this.why=seq>>>20; this.buf=this.space(w*h*4); this.pos=0;
            } else {
                const picture=this.body;picture.data=this.buf;
                if(this.why) picture.note=intelNote(this.why);
                this.reset();this.done(picture);
            }
        }
    }
}

// One connection for the lifetime of the app. A failed or completed stream
// returns to idle on a new socket. Reconnection never replays a V request.
function createLink(now, log) {
    let socket=null, session=null, ready=false, closed=false, hello=false;
    let problem='Connecting to receiver', next=0, deadline=0, heartbeat=0;
    function status(value) {
        if(problem===value) return;
        problem=value;
        if(log) log(value || 'Receiver ready');
    }
    function drop(reason) {
        const old=socket, active=session, readyBeforeDrop=ready;
        socket=session=null;
        ready=hello=false;
        deadline=0;
        if(active) clearTimeout(active.timer);
        if(old) old.destroy();
        if(closed) return;
        if(!reason || readyBeforeDrop) next=now()+(reason?3000:0);
        status(reason || 'Connecting to receiver');
        if(active && reason) active.failed(reason);
    }
    function send(byte) {
        try { socket.write(byte); }
        catch(e) { drop(socketFailure(e.code,'Receiver write')); }
    }
    function greet() {
        hello=true;
        deadline=now()+4500;
        send('H');
    }
    function progress(name) {
        if(name==='Receiver ready' && hello) {
            hello=false;
            ready=true;
            deadline=0;
            heartbeat=now()+10000;
            status('');
            return;
        }
        if(!session || hello || name==='Receiver ready') throw Error('Unexpected receiver response');
        if(name===STAGES[4] || name===STAGES[5]) session.decoder=name;
        session.stage=name;
        session.progress(name);
    }
    function picture(pic) {
        const s=session;
        if(!s || hello || !s.waiting || !newer(pic.seq,s.last)) throw Error('Camera stream interrupted');
        if(!s.last) progress('Receiving video');
        s.last=pic.seq;
        s.waiting=false;
        pic.decoder=s.decoder;
        s.frame(pic);
        // The receiver answers with the next new picture, so it sets the pace.
        if(session===s) s.timer=setTimeout(()=>{
            if(session!==s) return;
            s.waiting=true;
            send('N');
        },0);
    }
    function connect(index) {
        if(!index) next=now()+3000;
        let current, connected=false;
        try { current=socket=net.createConnection(SOCKETS[index]); }
        catch(e) { return drop(socketFailure(e.code,'connection')); }
        deadline=now()+1200;
        const reader=new Reader(picture,progress);
        current.once('connect',()=>{
            if(socket!==current) return;
            if(!index && !ownedSocket()) return drop('Receiver socket ownership unconfirmed');
            connected=true;
            greet();
        });
        current.on('data',buf=>{
            if(socket!==current) return;
            try { reader.push(buf); }
            catch(e) { if(socket===current) drop(e.message); }
        });
        current.on('error',e=>{
            if(socket!==current) return;
            if(!connected && !index && e.code==='ENOENT') {
                socket=null;
                current.destroy();
                return connect(1);
            }
            drop(socketFailure(e.code,session?session.stage:'Receiver connection'));
        });
        current.on('close',()=>{
            if(socket===current) drop(hello && !ready ? 'No receiver reply. Check receiver update' :
                socketFailure('EOF',session?session.stage:'Receiver connection'));
        });
    }
    function tick() {
        if(closed) return;
        const time=now();
        if(!socket) {
            if(time>=next) connect(0);
        } else if(deadline && time>=deadline) {
            const phase=!hello ? 'Receiver connect' : ready ? 'Receiver heartbeat' : 'Receiver handshake';
            drop(phase+' timeout (ETIMEDOUT)');
        } else if(ready && !session && !hello && time>=heartbeat) greet();
    }
    function open(frame,failed,onProgress) {
        if(!ready || session || closed) throw Error(problem || 'Receiver unavailable');
        const s=session={frame,failed,progress:onProgress,stage:'Receiver startup',last:0,
            decoder:'',waiting:true,timer:null};
        onProgress(s.stage);
        if(session===s) send('V');
        return {close(){ if(session===s) drop(''); }};
    }
    return {
        tick, open, issue:()=>problem,
        close() { closed=true; drop(''); }
    };
}
module.exports = {Reader,createLink,socketFailure};
