'use strict';
// Phone page: a small web page served by the head unit itself while it is
// switched on from the car screen. A phone on the car's Wi-Fi reaches it by
// scanning a QR code. No outside server is involved.
//
// The page can do three things: show how far the read has come, send a stock
// file to be compared with the backup, and download the finished backup. It
// cannot start or stop the read, and nothing it does reaches the car: the
// only part of this app that talks to the car is memread.js.
//
// The page is plain HTTP on the car's own network. A pairing code shown on
// the head-unit screen is needed before the page can do anything, and the
// page switches itself off when it has not been used for a while.
const http = require('http');
const os = require('os');
const fs = require('fs');
const crypto = require('crypto');
const layout = require('./layout');

const PORT = 8378;
const MAX_BODY = 4 * 1024;
const MAX_TRIES = 5;
const LOCK_MS = 30000;
const IDLE_MS = 15 * 60 * 1000;
const TICKET_MS = 2 * 60 * 1000;
const HOTSPOT = '172.16.222.';
const HEADERS = Object.freeze({
    'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'"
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

class PhoneLink {
    // options.handlers:
    //   state()          what the page shows
    //   compare()        a new comparer { write(chunk), end() -> result, abort() }; throws when there is nothing to compare with
    //   compared(result) told the result of a finished comparison
    //   download()       { path, size, name } of the finished backup, or null
    constructor(options) {
        this.handlers = options.handlers;
        this.now = options.now || Date.now;
        this.addresses = options.addresses || addresses;
        this.createServer = options.createServer || http.createServer;
        this.port = options.port === undefined ? PORT : options.port;
        this.idleMs = options.idleMs === undefined ? IDLE_MS : options.idleMs;
        this.onChange = options.onChange || (() => {});
        this.server = null;
        this.sockets = [];
        this.token = null;
        this.ticket = null;
        this.tries = 0;
        this.lockedUntil = 0;
        this.comparing = false;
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
                    else reject(new Error('The phone page could not start: ' + (error.code || error.message)));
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
    // Off means off: the port is closed, open connections are cut, and the
    // paired phone, its token and any download link are forgotten.
    stop(note) {
        clearInterval(this.idleTimer);
        this.idleTimer = null;
        if (this.server) this.server.close();
        this.server = null;
        this.sockets.forEach(socket => { try { socket.destroy(); } catch (e) { /* already gone */ } });
        this.sockets = [];
        this.token = null;
        this.ticket = null;
        this.tries = 0;
        this.note = note || '';
        this.newCode();
        this.onChange();
    }
    checkIdle() {
        if (!this.server || this.comparing || this.idleMs <= 0) return;
        if (this.now() - this.lastUse >= this.idleMs) this.stop('The phone page switched itself off after ' + Math.round(this.idleMs / 60000) + ' minutes without use.');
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
    // For a paired phone that is sending a file which cannot be compared: the
    // file is let through unread, so the phone gets the reason and not a
    // broken connection.
    letPass(req, res, status, message) {
        let size = 0, cut = false;
        req.on('data', chunk => {
            size += chunk.length;
            if (size > 2 * layout.IMAGE_SIZE && !cut) { cut = true; req.destroy(); }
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

    handle(req, res) {
        const path = String(req.url || '').split('?')[0];
        if (!this.hostAllowed(req.headers.host)) { this.turnAway(req, res, 403, 'Open the address shown on the car screen'); return; }
        if (req.method === 'GET' && path === '/') { this.send(res, 200, PAGE, 'text/html; charset=utf-8'); return; }
        if (req.method === 'GET' && path.indexOf('/download/') === 0) { this.download(path, res); return; }
        if (req.method === 'GET' && path === '/api/state') {
            if (!this.authorised(req)) { this.send(res, 401, { error: 'Not paired' }); return; }
            this.send(res, 200, this.handlers.state());
            return;
        }
        if (req.method === 'POST' && path === '/api/compare') { this.compare(req, res); return; }
        if (req.method !== 'POST' || (path !== '/api/pair' && path !== '/api/ticket')) { this.turnAway(req, res, 404, 'Not found'); return; }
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
            this.makeTicket(res);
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
        this.ticket = null;
        this.lastUse = this.now();
        this.newCode();
        this.onChange();
        this.send(res, 200, { token: this.token });
    }

    // The file's bytes are handed to the comparer as they arrive and are not kept.
    // Who sends is checked before any of the file is read.
    compare(req, res) {
        if (!this.authorised(req)) { this.turnAway(req, res, 401, 'Not paired'); return; }
        if (String(req.headers['content-type'] || '').split(';')[0].trim() !== 'application/octet-stream') { this.turnAway(req, res, 415, 'Send the file as it is'); return; }
        const announced = String(req.headers['content-length'] || '');
        if (!/^[0-9]{1,12}$/.test(announced)) { this.turnAway(req, res, 411, 'The size of the file must be given'); return; }
        const length = Number(announced);
        if (length !== layout.IMAGE_SIZE) {
            const text = 'This file is ' + length + ' bytes. A full image of this control unit is ' + layout.IMAGE_SIZE + ' bytes (8 MiB).';
            if (length <= 2 * layout.IMAGE_SIZE) this.letPass(req, res, 400, text); else this.turnAway(req, res, 400, text);
            return;
        }
        if (this.comparing) { this.letPass(req, res, 409, 'A comparison is already running'); return; }
        let comparer;
        try { comparer = this.handlers.compare(); }
        catch (e) { this.letPass(req, res, 409, String(e && e.message || e).slice(0, 200)); return; }
        this.comparing = true;
        let received = 0, over = false;
        const close = () => { over = true; this.comparing = false; this.lastUse = this.now(); };
        const broken = (status, message) => {
            if (over) return;
            close();
            comparer.abort();
            if (status) this.turnAway(req, res, status, message);
        };
        req.on('data', chunk => {
            if (over) return;
            received += chunk.length;
            if (received > length) { broken(400, 'More data than announced'); return; }
            try { comparer.write(chunk); } catch (e) { broken(500, 'The comparison failed: ' + String(e && e.message || e).slice(0, 160)); }
        });
        req.on('aborted', () => broken(0));
        req.on('error', () => broken(0));
        req.on('close', () => broken(0));
        req.on('end', () => {
            if (over) return;
            if (received !== length) { broken(400, 'The file did not arrive whole'); return; }
            close();
            let result;
            try { result = comparer.end(); }
            catch (e) { comparer.abort(); this.send(res, 500, { error: 'The comparison failed: ' + String(e && e.message || e).slice(0, 160) }); return; }
            try { this.handlers.compared(result); } catch (e) { /* the phone still gets its answer */ }
            this.send(res, 200, result);
        });
    }

    // A download cannot carry the token in a header, so the page first asks
    // for a link that works for two minutes. The token never appears in an address.
    makeTicket(res) {
        const file = this.handlers.download();
        if (!file) { this.send(res, 409, { error: 'The backup is not complete yet' }); return; }
        this.ticket = { value: crypto.randomBytes(16).toString('hex'), until: this.now() + TICKET_MS };
        this.send(res, 200, { url: '/download/' + this.ticket.value + '/' + file.name });
    }
    download(path, res) {
        const parts = path.split('/');
        const ticket = this.ticket;
        if (!ticket || parts.length !== 4 || !sameText(parts[2], ticket.value) || this.now() > ticket.until) {
            this.send(res, 403, 'This download link no longer works. Choose Download on the page again.', 'text/plain; charset=utf-8');
            return;
        }
        const file = this.handlers.download();
        if (!file) { this.send(res, 409, 'The backup is not complete.', 'text/plain; charset=utf-8'); return; }
        this.lastUse = this.now();
        res.writeHead(200, Object.assign({
            'content-type': 'application/octet-stream', 'content-length': file.size,
            'content-disposition': 'attachment; filename="' + file.name + '"'
        }, HEADERS));
        const stream = fs.createReadStream(file.path);
        stream.on('error', () => { try { res.destroy(); } catch (e) { /* already gone */ } });
        res.on('close', () => { try { stream.destroy(); } catch (e) { /* already closed */ } });
        stream.pipe(res);
    }
}

const PAGE = [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>DME Backup</title><style>',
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
    '.ok{color:#7fd9a0;font-weight:600}.warn{color:#f2c14e;font-weight:600}',
    '.mono{font:12px ui-monospace,monospace;word-break:break-all}#result p{white-space:pre-wrap;word-break:break-word}',
    '</style></head><body><main><h1>DME Backup</h1><p id="status"></p>',
    '<section id="pair"><label for="code">Code shown on the car screen</label>',
    '<input id="code" inputmode="numeric" autocomplete="off" maxlength="6"><button id="pairBtn">Link this phone</button></section>',
    '<section id="main" class="hide">',
    '<div class="card"><h2>Reading the engine control unit</h2><div class="bar"><div id="fill"></div></div>',
    '<p id="progress"></p><p id="detail" class="dim"></p><p id="problem" class="err"></p></div>',
    '<div class="card"><h2>The backup file</h2><button id="dl" disabled>Download the backup</button><p id="sha" class="dim"></p></div>',
    '<div class="card"><h2>Compare with a stock file</h2>',
    '<p class="dim">Choose the stock file of this control unit: a full image, 8,388,608 bytes. It is sent to the head unit over the car\'s Wi-Fi, compared there with the backup, and not kept.</p>',
    '<input id="file" type="file"><button id="cmp">Compare</button>',
    '<div id="upbar" class="bar hide"><div id="upfill"></div></div><div id="result"></div></div>',
    '<p class="dim">Read only. This page cannot start or stop the read and sends nothing to the car. Start and Stop are on the car screen.</p>',
    '</section><p id="err" class="err"></p></main><script>',
    '(function(){var token=null,timer=null,busy=false,shown="";',
    'try{token=sessionStorage.getItem("t")}catch(e){}',
    'function $(i){return document.getElementById(i)}',
    'function show(v){$("pair").className=v==="pair"?"":"hide";$("main").className=v==="main"?"":"hide"}',
    'function err(m){$("err").textContent=m||""}',
    'function num(n){return String(n).replace(/\\B(?=(\\d{3})+(?!\\d))/g,",")}',
    'function span(s){if(s<90)return s+" s";if(s<5400)return Math.round(s/60)+" min";return (s/3600).toFixed(1)+" h"}',
    'function call(method,path,body,done){var x=new XMLHttpRequest();x.open(method,path);',
    'if(token)x.setRequestHeader("x-link-token",token);if(body)x.setRequestHeader("content-type","application/json");',
    'x.onload=function(){var r={};try{r=JSON.parse(x.responseText)}catch(e){}done(x.status,r)};',
    'x.onerror=function(){done(0,{error:"Head unit not reachable"})};x.send(body?JSON.stringify(body):null)}',
    'function unpair(){token=null;try{sessionStorage.removeItem("t")}catch(e){}clearInterval(timer);show("pair");$("status").textContent=""}',
    'function line(t,c){var p=document.createElement("p");p.textContent=t;if(c)p.className=c;$("result").appendChild(p)}',
    'function render(r){$("result").textContent="";shown=r.at||"";',
    'line(r.headline,r.identical?"ok":"warn");(r.lines||[]).forEach(function(t){line(t,/^SHA-256|^ {2}/.test(t)?"mono dim":"")})}',
    'function poll(){call("GET","/api/state",null,function(s,r){if(s===401){unpair();return}',
    'if(s!==200){$("status").textContent="Head unit not reachable";return}show("main");',
    '$("status").textContent=r.status||"";$("fill").style.width=(r.percent||0)+"%";',
    '$("progress").textContent=r.percent+" %  -  "+num(r.done)+" of "+num(r.total)+" bytes"+(r.address?", next address "+r.address:"");',
    'var d="Blocks of "+r.block+" bytes, "+num(r.requests)+" requests";',
    'if(r.rate)d+=", "+(r.rate/1024).toFixed(1)+" KB a second";if(r.eta!==null&&r.eta!==undefined)d+=", about "+span(r.eta)+" left";',
    '$("detail").textContent=d;$("problem").textContent=r.error||"";$("dl").disabled=!r.complete;$("cmp").disabled=busy||!r.done;',
    'if(!r.done&&!busy)$("result").textContent="Nothing has been read yet, so there is nothing to compare with.";',
    'else if(!shown&&!busy)$("result").textContent="";',
    '$("sha").textContent=r.complete?"SHA-256 "+r.sha256:"The file can be downloaded once every readable byte is in it.";',
    '$("sha").className=r.complete?"mono dim":"dim";',
    'if(r.comparison&&!busy&&r.comparison.at!==shown)render(r.comparison)})}',
    'function begin(){poll();clearInterval(timer);timer=setInterval(poll,2000)}',
    'function pair(code){err();call("POST","/api/pair",{code:code},function(s,r){if(s!==200){err(r.error||"Could not link");return}',
    'token=r.token;try{sessionStorage.setItem("t",token)}catch(e){}begin()})}',
    '$("pairBtn").onclick=function(){pair($("code").value.trim())};',
    '$("dl").onclick=function(){err();call("POST","/api/ticket",{},function(s,r){if(s===401){unpair();return}',
    'if(s!==200){err(r.error||"Not ready");return}location.href=r.url})};',
    '$("cmp").onclick=function(){var f=$("file").files&&$("file").files[0];err();if(busy)return;',
    'if(!f){err("Choose a file first");return}',
    'if(f.size!==8388608){err("This file is "+num(f.size)+" bytes. A full image of this control unit is 8,388,608 bytes.");return}',
    'busy=true;shown="";$("cmp").disabled=true;$("result").textContent="Sending the file to the head unit";$("upfill").style.width="0";$("upbar").className="bar";',
    'function over(){busy=false;$("cmp").disabled=false;$("upbar").className="bar hide";$("result").textContent=""}',
    'var x=new XMLHttpRequest();x.open("POST","/api/compare");x.setRequestHeader("x-link-token",token);',
    'x.setRequestHeader("content-type","application/octet-stream");',
    'x.upload.onprogress=function(e){if(e.lengthComputable)$("upfill").style.width=Math.round(e.loaded*100/e.total)+"%"};',
    'x.onload=function(){over();var r={};try{r=JSON.parse(x.responseText)}catch(e){}if(x.status===401){unpair();return}',
    'if(x.status!==200){err(r.error||"The comparison failed");return}render(r)};',
    'x.onerror=function(){over();err("The file did not get through to the head unit")};x.send(f)};',
    'var h=location.hash.replace("#","");if(h){try{history.replaceState(null,"",location.pathname)}catch(e){}}',
    'if(token)begin();else if(/^[0-9]{6}$/.test(h))pair(h);',
    '})();</script></body></html>'
].join('\n');

module.exports = { PhoneLink, addresses, PAGE, PORT, IDLE_MS, TICKET_MS };
