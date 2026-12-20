'use strict';
const net = require('net');
const {free} = require('./model');
const SOCKET = '/run/virtual-view-feed/ctl.sock';
const MAX = 960*512*4;
const ERRORS = ['Receiver error', 'Decoder unavailable', 'BMW media library unavailable',
    'BMW stream unavailable', 'Test photo decode failed', 'No camera packets',
    'No decodable picture', 'App identity could not be verified'];

// The socket is a byte stream. Bound lengths before allocation and keep just
// one outstanding request. A test response cannot become a camera response.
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
                if (this.buf.readUInt32BE(0)!==0x56563200) throw Error('Receiver version mismatch');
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

class Preview {
    constructor(c,connect) {
        this.c=c;
        this.connect=connect || (()=>net.createConnection(SOCKET));
        this.page=false;this.status='Choose a test';this.kind='idle';
        this.picture=null;this.stamp=0;this.end=0;this.socket=null;this.serial=0;
    }
    close() {
        const s=this.socket;this.socket=null;
        if(s) s.destroy();
    }
    clear(message) {
        this.close();this.end=0;this.kind='idle';this.status=message || 'Choose a test';
        if (this.picture) this.picture.data.fill(0);
        this.picture=null;this.serial++;
    }
    back() {this.clear();this.page=false;}
    armed() {return this.kind==='waiting' || this.kind==='receiving';}
    hasWork() {return this.armed() || !!this.socket || !!this.picture;}
    finish(reason) {
        this.c.io.log('Preview: '+reason);
        if(!this.picture || this.kind!=='receiving') {this.clear(reason);return;}
        this.close();this.kind='still';this.status=reason;
        this.end=this.stamp+30000;
    }
    press(key) {
        if(!this.c.io.focused()) return;
        if(this.c.job && !this.page) return;
        if(key==='CAM' || key==='ARM') {
            if(this.page && this.c.job) this.c.finish('Cancelled.');
            if(key==='ARM') this.clear('Cleared');
            else if(this.page) this.back();
            else this.page=true;
            return;
        }
        if(!this.page || this.c.job || this.c.block()) return;
        if(key==='NEXT'){
            this.clear('Decoding test photo');this.kind='sample';
            this.end=this.c.io.now()+8000;this.open(true);
        } else if(key==='PREV' || key==='OPEN') {
            this.clear('Open BMW 3D View');this.kind='waiting';this.end=this.c.io.now()+60000;
            if(key==='OPEN') this.c.press('OPEN');
        }
    }
    open(sample) {
        const ok=()=>!this.c.block() && this.c.io.now()<this.end &&
            (sample ? this.kind==='sample' : this.kind==='receiving' && free(this.c.get('state')));
        if(!ok()) return;
        const sock=this.socket=this.connect();
        let previous=0;
        const fail=why=>{if(sock===this.socket) this.finish(why);};
        const reader=new Reader(frame=>{
            if (this.socket!==sock || !ok()) return;
            if (frame.seq<=previous) throw Error('Repeated frame');
            previous=frame.seq;
            if(!this.picture) this.c.io.log('Preview '+(sample?'test':'camera')+' decoded '+frame.w+'x'+frame.h);
            this.picture=frame;this.serial++;this.stamp=this.c.io.now();
            if(sample) {
                this.close();this.status='Test photo';this.end=this.stamp+30000;
            } else {
                this.status='Camera frame';
                this.pullAt=this.stamp+230;
            }
        });
        sock.on('connect',()=>{if(sock===this.socket && ok()) sock.write(sample?'T':'C');else sock.destroy();});
        sock.on('error',e=>fail('Receiver unavailable (' + (e.code || 'error') + ')'));
        sock.on('close',()=>fail('Receiver closed'));
        sock.on('data',data=>{
            if(sock!==this.socket) return;
            try {reader.push(data);} catch(e) {fail(e.message);}
        });
        sock.setTimeout(7500,()=>fail('Receiver timeout'));
    }
    tick() {
        if(!this.hasWork()) return;
        const t=this.c.io.now(), blocked=this.c.block();
        if(blocked) {this.clear(blocked);return;}
        if(t>=this.end) {
            if(this.armed()) this.finish('Capture window ended');
            else this.clear('Image cleared');
            return;
        }
        const active=free(this.c.get('state'));
        if(this.kind==='waiting' && active) {
            this.kind='receiving';this.pullAt=Infinity;this.status='Waiting for video';
            this.open(false);
        } else if(this.kind==='receiving') {
            if(!active) {this.finish('3D view ended');return;}
            if(this.picture && t-this.stamp>=1200) {this.finish('Stream paused');return;}
            if(this.socket && t>=this.pullAt) {this.pullAt=Infinity;this.socket.write('N');}
        }
    }
    state() {
        const t=this.c.io.now();
        const blocked=this.c.block();
        return {kind:blocked?'idle':this.kind, status:blocked || this.status, pic:blocked?null:this.picture,
            age:this.picture?Math.max(0,Math.floor((t-this.stamp)/1000)):0,serial:this.serial,
            seconds:Math.max(0,Math.ceil((this.end-t)/1000)),blocked:!!blocked,
            target:this.c.target.slot || 'learned', message:this.c.message};
    }
}
module.exports={Preview, Reader};
