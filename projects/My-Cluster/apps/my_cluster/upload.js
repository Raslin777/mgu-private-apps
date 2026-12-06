'use strict';
// Theme page: a small web page served by the head unit itself while it is
// switched on from the car screen. A phone on the car's Wi-Fi reaches it by
// scanning a QR code; a PC on the same network by typing the address. No
// outside server is involved.
//
// The page can do three things: send a theme to the head unit, choose which
// theme the app draws, and remove a theme that was sent earlier. Nothing it
// does reaches the car: the app only reads the car's signals, and this page
// only changes the app's own themes.
//
// A theme is sent as idv7lol Studio saves it: its theme file (.idv7theme) or
// a compiled one (.idv7pkg). The head unit only ever takes the compiled
// kind. A theme file is compiled first, in the browser that opened the page,
// by idv7lol's own compiler, which this app hands to the page as one file
// (page_compiler.js, made by the build); what comes out is sent and checked
// like any compiled theme.
//
// The page is plain HTTP on the car's own network. A pairing code shown on
// the head-unit screen is needed before the page can do anything, and the
// page switches itself off when it has not been used for a while.
//
// Adapted from the phone page of the owner's DME Backup app.
//
// Node 8: CommonJS, builtins only.
const fs = require('fs');
const http = require('http');
const os = require('os');
const crypto = require('crypto');
const paths = require('path');

const PORT = 8379;
// The compiler the page loads: a file of this app, made by the build.
const COMPILER = paths.join(__dirname, 'page_compiler.js');
const MAX_BODY = 4 * 1024;
const MAX_FILE = 32 * 1024 * 1024;
const MAX_TRIES = 5;
const LOCK_MS = 30000;
const IDLE_MS = 15 * 60 * 1000;
const HOTSPOT = '172.16.222.';
const PACKAGE = /\.idv7pkg$/i;
const SOURCE = /\.idv7theme$/i;
const HEADERS = Object.freeze({
    'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'none'; script-src 'unsafe-inline' 'self'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'"
});

function sameText(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    const digest = v => crypto.createHash('sha256').update(v).digest();
    return crypto.timingSafeEqual(digest(a), digest(b));
}
function addresses() {
    const found = [];
    const all = os.networkInterfaces();
    Object.keys(all).forEach(name => (all[name] || []).forEach(entry => {
        if (entry.family === 'IPv4' && !entry.internal) found.push(entry.address);
    }));
    // The car's hotspot address first: that is the network a phone joins.
    return found.sort((a, b) => (a.indexOf(HOTSPOT) === 0 ? 0 : 1) - (b.indexOf(HOTSPOT) === 0 ? 0 : 1));
}
function reason(error) { return String((error && error.message) || error).slice(0, 300); }
function megabytes(bytes) { return (bytes / 1048576).toFixed(bytes < 10485760 ? 1 : 0) + ' MB'; }
// The name a browser gave the file, sent percent-encoded in a header. Only its
// last part is kept, so a name can never point outside a folder.
function fileName(header) {
    if (typeof header !== 'string' || !header || header.length > 600) return '';
    let name;
    try { name = decodeURIComponent(header); } catch (e) { return ''; }
    name = name.split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').trim();
    return name.length > 0 && name.length <= 120 ? name : '';
}

class ThemePage {
    // options.handlers:
    //   state()             what the page shows: { status, themes: [{ key, name, uploaded, current }] }
    //   allowed()           '' or why no theme can be taken right now (the car is moving, ...)
    //   receive(name, size) a new receiver { write(chunk), end() -> { key, name } or a promise of it, abort() };
    //                       throws when the file cannot be taken; end() throws when the package is refused
    //   choose(key)         draw this theme; '' or why not
    //   remove(key)         remove a theme that was sent earlier; '' or why not
    constructor(options) {
        this.handlers = options.handlers;
        this.now = options.now || Date.now;
        this.addresses = options.addresses || addresses;
        this.createServer = options.createServer || http.createServer;
        this.port = options.port === undefined ? PORT : options.port;
        this.idleMs = options.idleMs === undefined ? IDLE_MS : options.idleMs;
        this.maxBytes = options.maxBytes === undefined ? MAX_FILE : options.maxBytes;
        this.compilerFile = options.compilerFile === undefined ? COMPILER : options.compilerFile;
        this.onChange = options.onChange || (() => {});
        this.server = null;
        this.sockets = [];
        this.token = null;
        this.tries = 0;
        this.lockedUntil = 0;
        this.receiving = false;
        this.lastUse = 0;
        this.idleTimer = null;
        this.note = '';
        this.newCode();
    }
    newCode() { this.code = String(100000 + crypto.randomBytes(4).readUInt32BE(0) % 900000); }
    get running() { return !!this.server; }
    get paired() { return !!this.token; }
    // What the head-unit screen shows. The code is in the address fragment, so
    // scanning pairs without typing; a fragment is never sent in the page request.
    info() {
        const list = this.addresses();
        const url = host => 'http://' + host + ':' + this.port + '/';
        return {
            running: this.running, paired: this.paired, code: this.code, note: this.note,
            url: list.length ? url(list[0]) + '#' + this.code : null,
            shown: list.length ? url(list[0]) : null,
            others: list.slice(1, 3).map(url)
        };
    }
    start() {
        if (this.server) return Promise.resolve();
        return new Promise((resolve, reject) => {
            const listen = port => {
                const server = this.createServer((req, res) => this.handle(req, res));
                server.on('connection', socket => {
                    this.sockets.push(socket);
                    socket.on('close', () => { this.sockets = this.sockets.filter(s => s !== socket); });
                });
                server.once('error', error => {
                    if (error.code === 'EADDRINUSE' && port !== 0) listen(0);
                    else reject(new Error('The theme page could not start: ' + (error.code || error.message)));
                });
                server.listen(port, '0.0.0.0', () => {
                    this.server = server;
                    this.port = server.address().port;
                    this.note = '';
                    this.lastUse = this.now();
                    this.idleTimer = setInterval(() => this.checkIdle(), 15000);
                    if (this.idleTimer.unref) this.idleTimer.unref();
                    this.onChange();
                    resolve();
                });
            };
            listen(this.port);
        });
    }
    // Off means off: the port is closed, open connections are cut (a theme on
    // its way is dropped), and the paired phone and its token are forgotten.
    stop(note) {
        clearInterval(this.idleTimer);
        this.idleTimer = null;
        if (this.server) this.server.close();
        this.server = null;
        this.sockets.forEach(socket => { try { socket.destroy(); } catch (e) { /* already gone */ } });
        this.sockets = [];
        this.token = null;
        this.tries = 0;
        this.note = note || '';
        this.newCode();
        this.onChange();
    }
    checkIdle() {
        if (!this.server || this.receiving || this.idleMs <= 0) return;
        if (this.now() - this.lastUse >= this.idleMs) this.stop('The theme page switched itself off after ' + Math.round(this.idleMs / 60000) + ' minutes without use.');
    }

    send(res, status, body, type) {
        const data = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8');
        res.writeHead(status, Object.assign({ 'content-type': type || 'application/json; charset=utf-8', 'content-length': data.length }, HEADERS));
        res.end(data);
    }
    // Answers a request whose body will not be read, then drops the connection.
    turnAway(req, res, status, message) {
        const data = Buffer.from(JSON.stringify({ error: message }), 'utf8');
        res.writeHead(status, Object.assign({ 'content-type': 'application/json; charset=utf-8', 'content-length': data.length, connection: 'close' }, HEADERS));
        res.end(data, () => { try { req.destroy(); } catch (e) { /* already gone */ } });
    }
    // For a paired phone that is sending a file which cannot be taken: the file
    // is let through unread, so the phone gets the reason and not a broken
    // connection. A file far too large is turned away instead.
    refuse(req, res, length, status, message) {
        if (!(length <= 2 * this.maxBytes)) { this.turnAway(req, res, status, message); return; }
        let size = 0, cut = false;
        req.on('data', chunk => {
            size += chunk.length;
            if (size > 2 * this.maxBytes && !cut) { cut = true; req.destroy(); }
        });
        req.on('error', () => { cut = true; });
        req.on('end', () => { if (!cut) this.send(res, status, { error: message }); });
    }
    // Only requests addressed to this head unit by IP are served, which stops
    // a web site from reaching the page through a name it controls.
    hostAllowed(header) {
        if (typeof header !== 'string') return false;
        return this.addresses().concat(['127.0.0.1']).some(a => header === a + ':' + this.port || (this.port === 80 && header === a));
    }
    authorised(req) {
        const ok = this.token !== null && sameText(req.headers['x-link-token'], this.token);
        if (ok) this.lastUse = this.now();
        return ok;
    }
    state() {
        const s = this.handlers.state() || {};
        return { status: String(s.status || ''), themes: Array.isArray(s.themes) ? s.themes : [], maxBytes: this.maxBytes, busy: this.receiving };
    }

    handle(req, res) {
        const path = String(req.url || '').split('?')[0];
        if (!this.hostAllowed(req.headers.host)) { this.turnAway(req, res, 403, 'Open the address shown on the car screen'); return; }
        if (req.method === 'GET' && path === '/') { this.send(res, 200, PAGE, 'text/html; charset=utf-8'); return; }
        if (req.method === 'GET' && path === '/compiler.js') { this.compiler(req, res); return; }
        if (req.method === 'GET' && path === '/api/state') {
            if (!this.authorised(req)) { this.send(res, 401, { error: 'Not paired' }); return; }
            this.send(res, 200, this.state());
            return;
        }
        if (req.method === 'POST' && path === '/api/theme') { this.upload(req, res); return; }
        if (req.method !== 'POST' || ['/api/pair', '/api/choose', '/api/remove'].indexOf(path) < 0) { this.turnAway(req, res, 404, 'Not found'); return; }
        if (String(req.headers['content-type'] || '').split(';')[0].trim() !== 'application/json') { this.turnAway(req, res, 415, 'JSON only'); return; }
        let size = 0, done = false;
        const chunks = [];
        req.on('data', chunk => {
            if (done) return;
            size += chunk.length;
            if (size > MAX_BODY) { done = true; this.turnAway(req, res, 413, 'Too large'); return; }
            chunks.push(chunk);
        });
        req.on('error', () => { done = true; });
        req.on('end', () => {
            if (done) return;
            let body;
            try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { body = null; }
            if (!body || typeof body !== 'object' || Array.isArray(body)) { this.send(res, 400, { error: 'Bad request' }); return; }
            if (path === '/api/pair') { this.pair(res, body); return; }
            if (!this.authorised(req)) { this.send(res, 401, { error: 'Not paired' }); return; }
            this.act(res, path === '/api/choose' ? 'choose' : 'remove', body.key);
        });
    }

    // The compiler for theme files. It is the same file for everyone and holds
    // nothing of this car, so it needs no pairing; it runs in the browser that
    // asked for it, never here.
    compiler(req, res) {
        if (!this.compilerFile) { this.turnAway(req, res, 404, 'Not found'); return; }
        fs.readFile(this.compilerFile, (error, data) => {
            if (error) { this.send(res, 404, { error: 'This app has no theme compiler in it' }); return; }
            res.writeHead(200, Object.assign({ 'content-type': 'text/javascript; charset=utf-8', 'content-length': data.length }, HEADERS));
            res.end(data);
        });
    }

    // One phone at a time. Five wrong codes lock pairing briefly and change the code.
    pair(res, body) {
        if (this.now() < this.lockedUntil) { this.send(res, 429, { error: 'Too many tries. Wait, then use the new code on the car screen.' }); return; }
        if (!sameText(String(body.code || ''), this.code)) {
            if (++this.tries >= MAX_TRIES) { this.tries = 0; this.lockedUntil = this.now() + LOCK_MS; this.newCode(); this.onChange(); }
            this.send(res, 403, { error: 'Wrong code' });
            return;
        }
        this.tries = 0;
        this.token = crypto.randomBytes(32).toString('hex');
        this.lastUse = this.now();
        this.newCode();
        this.onChange();
        this.send(res, 200, { token: this.token });
    }

    // Choose or remove a theme by the key the state listed it under.
    act(res, what, key) {
        if (typeof key !== 'string' || !key || key.length > 100) { this.send(res, 400, { error: 'Bad request' }); return; }
        if (!this.state().themes.some(theme => theme && theme.key === key)) { this.send(res, 404, { error: 'That theme is not in the car any more' }); return; }
        let why;
        try { why = this.handlers[what](key); } catch (e) { why = reason(e); }
        if (why) { this.send(res, 409, { error: String(why).slice(0, 300) }); return; }
        this.onChange();
        this.send(res, 200, this.state());
    }

    // The file's bytes are handed to the receiver as they arrive. Who sends,
    // what the file is called and how large it is are checked before any of it
    // is read; whether it is a theme this app can draw is the receiver's check.
    upload(req, res) {
        if (!this.authorised(req)) { this.turnAway(req, res, 401, 'Not paired'); return; }
        if (String(req.headers['content-type'] || '').split(';')[0].trim() !== 'application/octet-stream') { this.turnAway(req, res, 415, 'Send the file as it is'); return; }
        const announced = String(req.headers['content-length'] || '');
        if (!/^[0-9]{1,12}$/.test(announced)) { this.turnAway(req, res, 411, 'The size of the file must be given'); return; }
        const length = Number(announced);
        const name = fileName(req.headers['x-file-name']);
        if (!name) { this.refuse(req, res, length, 400, 'The file has no usable name'); return; }
        if (SOURCE.test(name)) {
            this.refuse(req, res, length, 415, 'This is a theme file (.idv7theme) as it is. The page compiles it before it is sent: open the page again from the car screen and choose the file there.');
            return;
        }
        if (!PACKAGE.test(name)) { this.refuse(req, res, length, 415, 'Send a theme from idv7lol Studio: a .idv7theme or a .idv7pkg file.'); return; }
        if (length === 0) { this.refuse(req, res, length, 400, 'The file is empty'); return; }
        if (length > this.maxBytes) { this.refuse(req, res, length, 413, 'This file is ' + megabytes(length) + '. A theme may be ' + megabytes(this.maxBytes) + ' at most.'); return; }
        let why;
        try { why = this.handlers.allowed ? this.handlers.allowed() : ''; } catch (e) { why = reason(e); }
        if (why) { this.refuse(req, res, length, 409, String(why).slice(0, 300)); return; }
        if (this.receiving) { this.refuse(req, res, length, 409, 'Another theme is being sent'); return; }
        let receiver;
        try { receiver = this.handlers.receive(name, length); }
        catch (e) { this.refuse(req, res, length, 409, reason(e)); return; }
        this.receiving = true;
        let received = 0, over = false;
        const close = () => { over = true; this.receiving = false; this.lastUse = this.now(); };
        const broken = (status, message) => {
            if (over) return;
            close();
            try { receiver.abort(); } catch (e) { /* nothing was kept */ }
            if (status) this.turnAway(req, res, status, message);
        };
        req.on('data', chunk => {
            if (over) return;
            received += chunk.length;
            if (received > length) { broken(400, 'More data than announced'); return; }
            try { receiver.write(chunk); } catch (e) { broken(500, 'The theme could not be saved: ' + reason(e)); }
        });
        req.on('aborted', () => broken(0));
        req.on('error', () => broken(0));
        req.on('close', () => broken(0));
        req.on('end', () => {
            if (over) return;
            if (received !== length) { broken(400, 'The file did not arrive whole'); return; }
            // from here the file is whole: a dropped connection no longer undoes it
            over = true;
            const finish = (status, body) => {
                this.receiving = false;
                this.lastUse = this.now();
                this.onChange();
                this.send(res, status, body);
            };
            Promise.resolve().then(() => receiver.end()).then(
                result => finish(200, { installed: { key: String((result && result.key) || ''), name: String((result && result.name) || name) }, state: this.state() }),
                error => { try { receiver.abort(); } catch (e) { /* nothing was kept */ } finish(422, { error: 'The car did not take this theme: ' + reason(error) }); }
            );
        });
    }
}

const PAGE = [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>My Cluster</title><style>',
    'body{margin:0;font:16px system-ui,sans-serif;background:#0b1018;color:#d1dbea}',
    'main{max-width:640px;margin:0 auto;padding:16px}h1{font-size:20px;color:#eef5ff;margin:0 0 4px}',
    'h2{font-size:16px;color:#eef5ff;margin:0 0 8px}p{margin:6px 0}',
    '#status{color:#6ddbd1;margin:0 0 12px;min-height:20px}',
    'label{display:block;margin:12px 0 4px;color:#9aacc4}',
    'input,button{font:inherit;width:100%;box-sizing:border-box;padding:10px;border-radius:8px;border:1px solid #28384d;background:#141c28;color:#eef5ff}',
    'button{background:#1f6f69;border:0;margin-top:10px;font-weight:600}button:disabled{background:#28384d;color:#7e91aa}',
    '.card{background:#111a26;border-radius:10px;padding:12px;margin:0 0 12px}',
    '.bar{height:12px;background:#28384d;border-radius:6px;overflow:hidden;margin:8px 0}.bar div{height:12px;width:0;background:#6ddbd1}',
    '.hide{display:none}.err{color:#ff6b5e;min-height:20px}.dim{color:#7e91aa;font-size:14px}',
    '.ok{color:#7fd9a0;font-weight:600}#result{white-space:pre-line}',
    '.row{display:flex;align-items:center;gap:8px;padding:8px 0;border-top:1px solid #1c2838}.row:first-child{border-top:0}',
    '.row .name{flex:1;min-width:0;word-break:break-word}.row .name small{display:block;color:#7e91aa}',
    '.row button{width:auto;margin:0;padding:8px 12px}.row button.del{background:#3a2430;color:#ffb3ab}.row button.sure{background:#b3261e;color:#fff}',
    '</style></head><body><main><h1>My Cluster</h1><p id="status"></p>',
    '<section id="pair"><label for="code">Code shown on the car screen</label>',
    '<input id="code" inputmode="numeric" autocomplete="off" maxlength="6"><button id="pairBtn">Link this device</button></section>',
    '<section id="main" class="hide">',
    '<div class="card"><h2>Themes in the car</h2><div id="list"></div><p id="listNote" class="dim"></p></div>',
    '<div class="card"><h2>Add a theme</h2>',
    '<p class="dim">Choose a theme from idv7lol Studio: the theme file it saves (.idv7theme) or a compiled one (.idv7pkg). A theme file is compiled on this device first. The theme is sent to the head unit over the car\'s Wi-Fi and checked there before it is kept.</p>',
    '<input id="file" type="file"><button id="send">Send to the car</button>',
    '<div id="upbar" class="bar hide"><div id="upfill"></div></div><p id="result"></p></div>',
    '<p class="dim">This page only changes which themes this app has and draws. It sends nothing to the car\'s control units. Showing a theme and switching this page off are on the car screen.</p>',
    '</section><p id="err" class="err"></p></main><script>',
    '(function(){var token=null,timer=null,busy=false,armed="",max=0,last="";',
    'try{token=sessionStorage.getItem("t")}catch(e){}',
    'function $(i){return document.getElementById(i)}',
    'function show(v){$("pair").className=v==="pair"?"":"hide";$("main").className=v==="main"?"":"hide"}',
    'function err(m){$("err").textContent=m||""}',
    'function mb(n){return (n/1048576).toFixed(n<10485760?1:0)+" MB"}',
    'function call(method,path,body,done){var x=new XMLHttpRequest();x.open(method,path);',
    'if(token)x.setRequestHeader("x-link-token",token);if(body)x.setRequestHeader("content-type","application/json");',
    'x.onload=function(){var r={};try{r=JSON.parse(x.responseText)}catch(e){}done(x.status,r)};',
    'x.onerror=function(){done(0,{error:"Head unit not reachable"})};x.send(body?JSON.stringify(body):null)}',
    'function unpair(){token=null;last="";try{sessionStorage.removeItem("t")}catch(e){}clearInterval(timer);show("pair");$("status").textContent=""}',
    'function el(tag,text,cls){var e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e}',
    'function act(path,key){err();$("result").textContent="";call("POST",path,{key:key},function(s,r){armed="";if(s===401){unpair();return}',
    'if(s!==200){err(r.error||"That did not work");poll();return}draw(r)})}',
    // the list is rebuilt only when something in it changed, so a tap never lands on a button being replaced
    'function draw(r){show("main");max=r.maxBytes||0;var sig=JSON.stringify([r.status,r.themes,armed]);if(sig===last)return;last=sig;',
    '$("status").textContent=r.status||"";var list=$("list");list.textContent="";',
    'var themes=r.themes||[];themes.forEach(function(t){var row=el("div","","row"),name=el("div","","name");',
    'name.appendChild(document.createTextNode(t.name||t.key));name.appendChild(el("small",(t.current?"On show. ":"")+(t.uploaded?"Sent from this page":"Built in")));',
    'row.appendChild(name);var use=el("button",t.current?"In use":"Use");use.disabled=!!t.current;',
    'use.onclick=function(){act("/api/choose",t.key)};row.appendChild(use);',
    'if(t.uploaded){var del=el("button",armed===t.key?"Really remove":"Remove",armed===t.key?"del sure":"del");',
    'del.onclick=function(){if(armed!==t.key){armed=t.key;draw(r);setTimeout(function(){if(armed===t.key){armed="";poll()}},6000);return}act("/api/remove",t.key)};row.appendChild(del)}',
    'list.appendChild(row)});',
    '$("listNote").textContent=themes.length?"":"No theme is in the car yet. Send one below."}',
    'function poll(){call("GET","/api/state",null,function(s,r){if(s===401){unpair();return}',
    'if(s!==200){$("status").textContent="Head unit not reachable";return}if(!armed)draw(r)})}',
    'function begin(){poll();clearInterval(timer);timer=setInterval(poll,3000)}',
    'function pair(code){err();call("POST","/api/pair",{code:code},function(s,r){if(s!==200){err(r.error||"Could not link");return}',
    'token=r.token;try{sessionStorage.setItem("t",token)}catch(e){}begin()})}',
    '$("pairBtn").onclick=function(){pair($("code").value.trim())};',
    'function fail(m){$("result").className="err";$("result").textContent=m}',
    'function say(m){$("result").className="";$("result").textContent=m}',
    'function over(){busy=false;$("send").disabled=false;$("upbar").className="bar hide";$("result").textContent=""}',
    'function lines(list){return list.slice(0,4).map(function(f){return "- "+f.message+(f.where?" ("+f.where+")":"")}).join("\\n")+(list.length>4?"\\n- and "+(list.length-4)+" more":"")}',
    // the bytes go to the head unit as they are; `notes` is what the compiler remarked on, shown after the theme is in
    'function post(body,name,notes){say("Sending the theme to the head unit");$("upfill").style.width="0";$("upbar").className="bar";',
    'var x=new XMLHttpRequest();x.open("POST","/api/theme");x.setRequestHeader("x-link-token",token);',
    'x.setRequestHeader("content-type","application/octet-stream");x.setRequestHeader("x-file-name",encodeURIComponent(name));',
    'x.upload.onprogress=function(e){if(e.lengthComputable){$("upfill").style.width=Math.round(e.loaded*100/e.total)+"%";',
    'if(e.loaded===e.total)say("The head unit is checking the theme")}};',
    'x.onload=function(){over();var r={};try{r=JSON.parse(x.responseText)}catch(e){}if(x.status===401){unpair();return}',
    'if(x.status!==200){fail(r.error||"The theme was not taken");return}',
    '$("result").className="ok";$("result").textContent=(r.installed&&r.installed.name||"The theme")+" is in the car. Choose Use to draw it."+(notes||"");',
    '$("file").value="";if(r.state)draw(r.state)};',
    'x.onerror=function(){over();fail("The file did not get through to the head unit")};x.send(body)}',
    // the compiler is fetched from the head unit the first time a theme file is chosen
    'function need(done){if(window.MyClusterCompiler){done("");return}var s=document.createElement("script");s.src="/compiler.js";',
    's.onload=function(){done(window.MyClusterCompiler?"":"The compiler did not load on this device")};',
    's.onerror=function(){done("The compiler could not be fetched from the head unit")};document.head.appendChild(s)}',
    // a theme file is compiled here, in this browser, and what comes out is sent like any compiled theme
    'function source(f){say("Fetching the compiler from the head unit");need(function(why){if(why){over();fail(why);return}',
    'say("Reading the theme file");var fr=new FileReader();fr.onerror=function(){over();fail("The file could not be read on this device")};',
    'fr.onload=function(){say("Compiling the theme on this device");setTimeout(function(){var p;',
    'try{p=window.MyClusterCompiler.compile(String(fr.result))}catch(e){over();fail("The theme could not be compiled: "+(e&&e.message||e));return}',
    'p.then(function(r){if(!r.ok){over();fail("The theme did not pass the check. Fix this in idv7lol Studio and send it again:\\n"+lines(r.errors||[]));return}',
    'if(max&&r.bytes.length>max){over();fail("Compiled, this theme is "+mb(r.bytes.length)+". A theme may be "+mb(max)+" at most.");return}',
    'post(new Blob([r.bytes],{type:"application/octet-stream"}),r.fileName,r.warnings&&r.warnings.length?"\\nNotes from the check:\\n"+lines(r.warnings):"")},',
    'function(e){over();fail("The theme could not be compiled: "+(e&&e.message||e))})},50)};fr.readAsText(f)})}',
    // which kind of file it is: by its name, and when a phone gave it another name, by how it begins
    'function kind(f,done){if(/\\.idv7theme$/i.test(f.name)){done("theme");return}if(/\\.idv7pkg$/i.test(f.name)){done("package");return}',
    'var fr=new FileReader();fr.onerror=function(){done("")};fr.onload=function(){var b=new Uint8Array(fr.result),i=0;',
    'if(b[0]===31&&b[1]===139){done("package");return}if(b[0]===239&&b[1]===187&&b[2]===191)i=3;',
    'while(i<b.length&&(b[i]===32||b[i]===9||b[i]===10||b[i]===13))i++;done(b[i]===123?"theme":"")};fr.readAsArrayBuffer(f.slice(0,64))}',
    '$("send").onclick=function(){var f=$("file").files&&$("file").files[0];err();if(busy)return;',
    'if(!f){fail("Choose a file first");return}',
    'busy=true;$("send").disabled=true;say("");kind(f,function(k){',
    'if(!k){over();fail("Choose a theme from idv7lol Studio: a .idv7theme or a .idv7pkg file.");return}',
    'if(k==="theme"){if(f.size>67108864){over();fail("This file is "+mb(f.size)+". A theme file may be 64 MB at most.");return}source(f);return}',
    'if(max&&f.size>max){over();fail("This file is "+mb(f.size)+". A theme may be "+mb(max)+" at most.");return}',
    'post(f,/\\.idv7pkg$/i.test(f.name)?f.name:"theme.idv7pkg","")})};',
    'var h=location.hash.replace("#","");if(h){try{history.replaceState(null,"",location.pathname)}catch(e){}}',
    // a freshly scanned code wins over a token kept from an earlier visit
    'if(/^[0-9]{6}$/.test(h))pair(h);else if(token)begin();',
    '})();</script></body></html>'
].join('\n');

module.exports = { ThemePage, addresses, fileName, PAGE, PORT, IDLE_MS, MAX_FILE, COMPILER };
