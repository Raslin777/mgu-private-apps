'use strict';
// A source-bound IPv4 DNS lookup for the MGU's Node 8 (whose Resolver cannot
// bind a local address). Only the lease's DNS servers are asked; HTTPS still
// validates the peer and hostname. UDP with TCP fallback on truncation.
const dgram = require('dgram');
const net = require('net');
const crypto = require('crypto');
const WAIT = 2500;
function error(code) { const e = new Error('DNS lookup failed'); e.code = code; return e; }
function question(host) {
  const name = String(host).toLowerCase().replace(/\.$/, ''), labels = name.split('.');
  if (!name || name.length > 253 || labels.some(l => !/^[a-z0-9-]{1,63}$/.test(l))) throw error('ENOTFOUND');
  const h = Buffer.alloc(12); crypto.randomBytes(2).copy(h); h.writeUInt16BE(0x0100, 2); h.writeUInt16BE(1, 4);
  return { name, packet: Buffer.concat([h].concat(labels.map(l => Buffer.concat([Buffer.from([l.length]), Buffer.from(l)])), [Buffer.from([0, 0, 1, 0, 1])])) };
}
function nameAt(b, start) {
  let at = start, end, labels = [], steps = 0, length = 0;
  while (at < b.length && ++steps <= 128) {
    const n = b[at++];
    if (!n) return { name: labels.join('.').toLowerCase(), end: end === undefined ? at : end };
    if ((n & 0xc0) === 0xc0) {
      if (at >= b.length) break;
      const to = ((n & 0x3f) << 8) | b[at++];
      if (to >= at - 2) break; // compression pointers must point backwards
      if (end === undefined) end = at;
      at = to; continue;
    }
    if (n > 63 || at + n > b.length || (length += n + 1) > 253) break;
    labels.push(b.toString('ascii', at, at + n)); at += n;
  }
  throw error('EBADRESP');
}
function answer(b, q) {
  if (b.length < 12 || b.readUInt16BE(0) !== q.packet.readUInt16BE(0)) throw error('EBADRESP');
  const flags = b.readUInt16BE(2);
  if (!(flags & 0x8000) || flags & 0x7800 || b.readUInt16BE(4) !== 1) throw error('EBADRESP');
  const match = nameAt(b, 12);
  let at = match.end;
  if (match.name !== q.name || at + 4 > b.length || b.readUInt16BE(at) !== 1 || b.readUInt16BE(at + 2) !== 1) throw error('EBADRESP');
  if (flags & 0x0200) return { truncated: true };
  if ((flags & 15) === 3) throw error('ENOTFOUND');
  if (flags & 15) throw error('ESERVFAIL');
  at += 4;
  const records = [], count = b.readUInt16BE(6);
  if (count > 1024) throw error('EBADRESP');
  for (let i = 0; i < count; i++) {
    const owner = nameAt(b, at); at = owner.end;
    if (at + 10 > b.length) throw error('EBADRESP');
    const type = b.readUInt16BE(at), cls = b.readUInt16BE(at + 2), len = b.readUInt16BE(at + 8);
    at += 10;
    if (at + len > b.length) throw error('EBADRESP');
    if (cls === 1 && type === 1 && len === 4) records.push({ name: owner.name, ip: Array.from(b.slice(at, at + 4)).join('.') });
    if (cls === 1 && type === 5) { const target = nameAt(b, at); if (target.end !== at + len) throw error('EBADRESP'); records.push({ name: owner.name, alias: target.name }); }
    at += len;
  }
  let name = q.name, seen = [];
  for (let i = 0; i < 16; i++) {
    const ips = records.filter(r => r.name === name && r.ip).map(r => r.ip);
    if (ips.length) return { ips: Array.from(new Set(ips)) };
    const next = records.find(r => r.name === name && r.alias);
    if (!next) { if (name !== q.name) return { alias: name }; break; }
    if (seen.indexOf(next.alias) >= 0) break;
    seen.push(name); name = next.alias;
  }
  throw error('ENODATA');
}
// One server. Every socket gets the lease's source IP, including TCP fallback.
function ask(server, source, q, cb, port) {
  let sock, timer, done = false, received = Buffer.alloc(0);
  const close = () => { if (sock) { try { if (typeof sock.destroy === 'function') sock.destroy(); else sock.close(); } catch (e) {} sock = null; } };
  const finish = (e, result) => { if (done) return; done = true; clearTimeout(timer); close(); cb(e, result); };
  const wait = () => { clearTimeout(timer); timer = setTimeout(() => finish(error('ETIMEOUT')), WAIT); };
  const tcp = () => {
    close(); wait();
    try {
      sock = net.connect({ host: server, port, localAddress: source }, () => {
        const len = Buffer.alloc(2); len.writeUInt16BE(q.packet.length, 0); sock.write(Buffer.concat([len, q.packet]));
      });
      sock.on('error', finish); sock.on('end', () => finish(error('EBADRESP')));
      sock.on('data', c => {
        received = Buffer.concat([received, c]);
        if (received.length < 2) return;
        const size = received.readUInt16BE(0);
        if (received.length < size + 2) return;
        if (received.length !== size + 2) { finish(error('EBADRESP')); return; }
        try { const r = answer(received.slice(2), q); if (r.truncated) throw error('EBADRESP'); finish(null, r); } catch (e) { finish(e); }
      });
    } catch (e) { finish(e); }
  };
  try {
    sock = dgram.createSocket('udp4'); wait();
    sock.on('error', finish);
    sock.on('message', (b, from) => {
      if (from.address !== server || from.port !== port || b.length < 2 || b.readUInt16BE(0) !== q.packet.readUInt16BE(0)) return;
      try { const r = answer(b, q); if (r.truncated) tcp(); else finish(null, r); } catch (e) { finish(e); }
    });
    sock.bind(0, source, () => { if (!done && sock) sock.send(q.packet, 0, q.packet.length, port, server, e => { if (e) finish(e); }); });
  } catch (e) { finish(e); }
  return () => { if (done) return; done = true; clearTimeout(timer); close(); };
}
function lookupBound(servers, source, port) {
  const usable = servers.filter(s => net.isIP(s) === 4), active = new Set();
  const lookup = (host, options, callback) => {
    const cb = typeof options === 'function' ? options : callback;
    let stopped = false, cancel = null, aliases = 0, at = 0, q;
    const stop = () => { stopped = true; if (cancel) cancel(); active.delete(stop); };
    const finish = (err, ips) => { if (stopped) return; stop(); if (err) cb(err); else if (options && options.all) cb(null, ips.map(address => ({ address, family: 4 }))); else cb(null, ips[0], 4); };
    const next = last => {
      if (stopped) return;
      if (at === usable.length) { finish(last || error('ENOTFOUND')); return; }
      cancel = ask(usable[at++], source, q, (err, result) => {
        if (stopped) return;
        if (err) { next(err); return; }
        if (result.alias && ++aliases <= 8) {
          try { q = question(result.alias); } catch (e) { finish(e); return; }
          at = 0; next(); return;
        }
        if (!result.ips) { finish(error('ENODATA')); return; }
        finish(null, result.ips);
      }, port || 53);
    };
    active.add(stop);
    try { q = question(host); } catch (e) { setImmediate(() => finish(e)); return; }
    setImmediate(next);
  };
  lookup.stop = () => Array.from(active).forEach(stop => stop());
  return lookup;
}
module.exports = { lookupBound, question, answer };
