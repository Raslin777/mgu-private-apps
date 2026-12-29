'use strict';
// One HTTPS request from the head unit: a GET, or a POST of some JSON.
//
// An app on the head unit has no internet of its own. The uplink service gives it to the apps whose package says
// "mguInternet": true, through a phone's hotspot, a USB-tethered phone or an LTE stick:
//
// - while it is online it writes its lease to the app's data folder, uplink.json: { interface, ip, prefix, router,
//   dns[], leaseSeconds, updated }, and keeps one of its own in /run/mgu-uplink. Neither there: no connection.
// - the head unit's own resolver does not reach the internet, so names are looked up through the lease's dns servers.
// - the head unit's clock may be days off. Node checks a certificate as usual; when its only complaint can be the
//   dates, the chain is checked again without them (certs.js) and the host name with tls.checkServerIdentity. Nothing
//   is sent before that passes.
//
// https only, one list of hosts, no redirects, a size limit, and a limit on every wait.
//
// Errors carry short fixed texts. What is sent holds the driver's secret: nothing that was sent may turn up in an error,
// and nothing is logged here.
const fs = require('fs');
const path = require('path');
const dns = require('dns');
const net = require('net');
const tls = require('tls');
const https = require('https');
const zlib = require('zlib');
const { URL } = require('url');
const certs = require('./certs');
const { lookupBound } = require('./dnsbound');

// A network that has moved on leaves a connection silent, never reset: these bound each wait.
const CONNECT_MS = 15000;
const IDLE_MS = 30000;
const DATE_ERRORS = ['CERT_NOT_YET_VALID', 'CERT_HAS_EXPIRED'];
const LEASE_FILE = 'uplink.json';
const SHARED_LEASE = '/run/mgu-uplink/lease.json';
const SAID = 2048;             // bytes of a refusal that go along with its error
const UNPACK = 64 * 1024;      // bytes unpacked at a time
const SEND_MOST = 64 * 1024;
// Headers that are for this file alone to set, and those of a caller's that are no secret.
const OURS = new RegExp('^(host|connection|keep-alive|upgrade|expect|te|trailer|content-length|transfer-encoding|' +
  'accept-encoding|proxy-.*)$', 'i');
const PLAIN = /^(accept|accept-language|user-agent)$/i;

// An error of this file, with a fixed text.
class NetError extends Error {}
// Node's own errors name the server, and some hold what was sent or came back. Only their code goes on.
function plain(e) {
  if (e instanceof NetError) return e;
  const code = e && /^[A-Z][A-Z0-9_]{1,50}$/.test(String(e.code)) ? e.code : '';
  const err = new NetError('connection failed' + (code ? ' (' + code + ')' : ''));
  if (code) err.code = code;
  return err;
}

function leaseIn(file) {
  try {
    const l = JSON.parse(fs.readFileSync(file, 'utf8'));
    const servers = (Array.isArray(l.dns) ? l.dns : []).filter(s => typeof s === 'string' && net.isIP(s));
    if (!servers.length) return null;
    const lease = { dns: servers, interface: String(l.interface || '') };
    if (typeof l.dnsSource === 'string' && net.isIP(l.dnsSource) === 4) lease.dnsSource = l.dnsSource;
    return lease;
  } catch (e) {
    return null;
  }
}
// The uplink's lease: { dns: [..], interface }, or null while offline. Only tests give another `shared`.
function readLease(dataDir, shared) {
  return (dataDir ? leaseIn(path.join(dataDir, LEASE_FILE)) : null) || leaseIn(shared || SHARED_LEASE);
}

// A `lookup` for tls.connect that asks these dns servers; undefined (the system's) for none. Its stop() ends a
// question that is out.
function lookupVia(servers, source) {
  if (!servers || !servers.length) return undefined;
  if (source) return lookupBound(servers, source);
  const resolver = new dns.Resolver();
  resolver.setServers(servers);
  const lookup = (hostname, options, cb) => {
    const done = typeof options === 'function' ? options : cb;
    resolver.resolve4(hostname, (err, addrs) => {
      if (err || !addrs.length) done(err || new NetError('no address for the server'));
      else if (options && options.all) done(null, addrs.map(address => ({ address, family: 4 })));  // a newer Node's way
      else done(null, addrs[0], 4);
    });
  };
  lookup.stop = () => resolver.cancel();
  return lookup;
}

// Why sock's certificate is refused once its dates are left out; null if it is not.
function refusedButForDates(sock, host, ca) {
  const peer = sock.getPeerCertificate(true);
  const chain = [];
  for (let c = peer; c && c.raw && !chain.some(d => d.equals(c.raw)); c = c.issuerCertificate) chain.push(c.raw);
  const why = certs.verifyChain(chain, ca ? certs.pemCerts(ca) : certs.nodeRoots());
  if (why) return why;
  return tls.checkServerIdentity(host, peer) ? 'not for this server' : null;
}
function refusedFor(sock, host, ca) {
  const code = String(sock.authorizationError);
  if (DATE_ERRORS.indexOf(code) >= 0) return refusedButForDates(sock, host, ca);
  // That it is for another server Node 8 says in a sentence, with the names of both.
  return /^[A-Z0-9_]+$/.test(code) && code.indexOf('ALTNAME') < 0 ? code : 'not for this server';
}

// A TLS connection to target ({ host, port }) whose certificate checks out, dates aside. opts: { dns, connectMs, ca }.
// cb(err, socket) once; socket.datesIgnored names the date error that was left out, when one was. Returns { abort() }.
function secureConnect(target, opts, cb) {
  let done = false;
  let sock = null;
  const host = target.host;
  const lookup = lookupVia(opts.dns, opts.dnsSource);
  const connectMs = opts.connectMs || CONNECT_MS;
  const finish = (err, s) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    cb(err ? plain(err) : null, s);
  };
  const stop = text => {
    if (done) return;
    finish(new NetError(text));
    if (lookup) lookup.stop();
    if (sock) sock.destroy();
  };
  // a timer of its own: Node 8's socket timeout can fire at up to twice its time
  const timer = setTimeout(() => stop('no connection in ' + Math.round(connectMs / 1000) + ' s'), connectMs);
  sock = tls.connect({
    host, port: target.port, servername: net.isIP(host) ? undefined : host, lookup,
    ca: opts.ca || undefined, rejectUnauthorized: false,
  }, () => {
    if (done) return;
    if (!sock.authorized) {
      // Whatever Node throws over a strange certificate would get to nobody here, and end the app.
      let why;
      try { why = refusedFor(sock, host, opts.ca); } catch (e) { why = 'it could not be checked'; }
      if (why) {
        sock.destroy();
        finish(new NetError('certificate refused: ' + why));
        return;
      }
      sock.datesIgnored = sock.authorizationError;
    }
    finish(null, sock);
  });
  sock.on('error', finish);
  return { abort: () => stop('cancelled') };
}

// The headers of a request, the caller's in front of this file's own; null where one of them cannot be sent as it is.
function headersOf(opts) {
  const out = {
    'User-Agent': opts.userAgent || 'GhostRace (iDrive app)', Accept: '*/*',
    'Accept-Encoding': opts.gzip ? 'gzip' : 'identity',
  };
  // Of two that differ in capitals only, Node sends the last.
  Object.assign(out, opts.headers);
  const good = n => /^[A-Za-z0-9_-]{1,64}$/.test(n) && typeof out[n] === 'string' && /^[\x20-\x7e]*$/.test(out[n]);
  return Object.keys(out).every(good) && !Object.keys(opts.headers || {}).some(n => OURS.test(n)) ? out : null;
}

// What a server may repeat in a refusal and must not get any further: the caller's headers and what the address asks
// for, whole, and each number in it with a point, for that is a place on the map. The longest first.
function secretsOf(target, headers) {
  const more = headers || {}, list = Object.keys(more).filter(n => !PLAIN.test(n)).map(n => more[n]);
  list.push(target.search.slice(1));
  target.searchParams.forEach(v => list.push(v, encodeURIComponent(v), ...(v.match(/-?\d+\.\d+/g) || [])));
  return list.filter(s => s.length > 3).sort((a, b) => b.length - a.length);
}
// The same for what was sent: the texts in it that are long enough to be a secret.
function secretsIn(json) {
  return json && typeof json === 'object' ? Object.keys(json).map(k => json[k]).filter(v => typeof v === 'string' && v.length >= 32) : [];
}
// An answer other than 200 as an error. Its headers and its first words go along for the caller, but are not shown when
// somebody prints the error.
function refusal(res, said, secrets) {
  const without = text => secrets.reduce((t, s) => t.split(s).join('***'), text);
  const e = new NetError('HTTP ' + res.statusCode), headers = {};
  Object.keys(res.headers).forEach(n => { headers[n] = without(String(res.headers[n])); });
  e.status = res.statusCode;
  Object.defineProperty(e, 'headers', { value: headers });
  Object.defineProperty(e, 'body', { value: without(said).slice(0, SAID) });
  return e;
}

// GET url, or POST opts.json to it (201 is good then too). opts: { hosts: [host names it may go to], maxBytes, dns, userAgent, headers: { name: value }, gzip (ask for a
// packed answer and unpack it; maxBytes then holds for what arrives and for what comes out), connectMs, idleMs, ca,
// onProgress(bytes, total|null), connect (tests) }.
// cb(err, buffer, { status, headers, wire }) exactly once; wire: bytes that arrived. An answer other than 200 is an
// error with status, headers and body (its first 2 KB as text); where the connection did not come about, the error has
// unreached: true. Returns { abort() }, which ends it with the error 'cancelled'.
function get(url, opts, cb) {
  let settled = false;
  let req = null;
  let timer = null;
  let link = null;      // the connection, while it is being made
  let unzip = null;
  const settle = (err, buf, info) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    if (link && link.abort) link.abort();
    if (req) req.abort();
    if (unzip) {
      // Not closed at once: this may be a call from inside it, and Node 8 would go on with what is closed and crash.
      unzip.destroy();
      setImmediate(() => unzip.close());
    }
    cb(err, buf, info);
  };
  let fail = e => settle(plain(e));
  let trouble = e => fail(e);   // with the connection
  const handle = { abort: () => settle(new NetError('cancelled')) };
  const refuse = text => { setImmediate(() => settle(new NetError(text))); return handle; };

  let target;
  try { target = new URL(url); } catch (e) { return refuse('bad address'); }
  if (target.protocol !== 'https:' || target.username || target.password) return refuse('only https is fetched');
  if (!opts.hosts || opts.hosts.indexOf(target.hostname) < 0) return refuse('not a server this app asks');
  const maxBytes = opts.maxBytes;
  if (!(maxBytes > 0)) return refuse('no size limit given');
  const headers = headersOf(opts);
  if (!headers) return refuse('bad header');
  let body = null;
  if (opts.json !== undefined) {
    body = Buffer.from(JSON.stringify(opts.json), 'utf8');
    if (body.length > SEND_MOST) return refuse('too much to send');
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = String(body.length);
  }

  const idleMs = opts.idleMs || IDLE_MS;
  const port = Number(target.port) || 443;
  const connect = opts.connect || secureConnect;
  const agent = new https.Agent({ keepAlive: false });
  // Returns nothing: Node would take that for the connection.
  agent.createConnection = (_options, done) => {
    link = connect({ host: target.hostname, port }, opts, (err, sock) => {
      link = null;
      if (settled) {
        if (sock) sock.destroy();
        done(new NetError('cancelled'));
      } else if (err) {
        const e = plain(err);
        e.unreached = true;
        done(e);
      } else done(null, sock);
    });
  };
  // the headers, then each part of the body, within idleMs (the connection has its own limit)
  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(() => fail(new NetError('no data for ' + Math.round(idleMs / 1000) + ' s')),
      idleMs + (req && req.socket ? 0 : opts.connectMs || CONNECT_MS));
  };

  const answer = res => {
    if (settled) return;
    trouble = () => fail(new NetError('connection lost'));
    wait();
    const info = { status: res.statusCode, headers: res.headers, wire: 0 };
    const refused = res.statusCode !== 200 && !(body && res.statusCode === 201);
    const parts = [];
    let bytes = 0;
    const end = () => {
      if (settled) return;
      const said = Buffer.concat(parts, bytes);
      if (!refused) { settle(null, said, info); return; }
      settle(refusal(res, said.toString('utf8', 0, 2 * SAID), secretsOf(target, opts.headers).concat(secretsIn(opts.json))), undefined, info);
    };
    // A refusal stays one, however much of its text arrives.
    if (refused) fail = end;
    const stated = Number(res.headers['content-length']);
    const total = isFinite(stated) && stated >= 0 ? stated : null;
    if (!refused && total !== null && total > maxBytes) { fail(new NetError('too large')); return; }
    const take = c => {
      if (settled) return;
      bytes += c.length;
      if (!refused && bytes > maxBytes) { fail(new NetError('too large')); return; }
      parts.push(c);
      if (refused && bytes >= 2 * SAID) end();
    };
    const packing = String(res.headers['content-encoding'] || 'identity').trim().toLowerCase();
    if (opts.gzip && packing !== 'identity') {
      if (packing !== 'gzip' && packing !== 'x-gzip') { fail(new NetError('broken answer')); return; }
      // Unpacked in small parts off the main thread, so that one that holds gigabytes is stopped at the limit.
      unzip = zlib.createGunzip({ chunkSize: UNPACK });
      unzip.on('error', () => fail(new NetError('broken answer')));
      unzip.on('data', take);
      unzip.on('end', end);
    }
    res.on('data', c => {
      if (settled) return;
      info.wire += c.length;
      if (info.wire > maxBytes) { fail(new NetError('too large')); return; }
      if (unzip) unzip.write(c); else take(c);
      if (settled) return;
      wait();
      if (opts.onProgress && !refused) opts.onProgress(info.wire, total);
    });
    res.on('aborted', () => trouble());
    res.on('error', () => trouble());
    res.on('end', () => {
      if (settled) return;
      if (total !== null && info.wire !== total) { trouble(); return; }
      // All of it is here. A server may cut the connection now, while the answer is still being unpacked.
      trouble = () => {};
      if (unzip) unzip.end(); else end();
    });
  };

  try {
    const to = { method: body ? 'POST' : 'GET', hostname: target.hostname, port, path: target.pathname + target.search, headers, agent };
    req = https.request(to, answer);
  } catch (e) {
    return refuse('the request could not be made');
  }
  req.on('error', e => trouble(e));
  wait();
  req.end(body || undefined);
  return handle;
}

module.exports = { CONNECT_MS, IDLE_MS, LEASE_FILE, SHARED_LEASE, readLease, lookupVia, secureConnect, get };
