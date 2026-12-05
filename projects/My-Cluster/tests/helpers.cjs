'use strict';
// Shared by the tests: temporary folders, and one request to a page under test.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

function tempDir(name) { return fs.mkdtempSync(path.join(os.tmpdir(), 'my-cluster-' + name + '-')); }
// Best effort: on Windows a file that was just written can still be held for a moment.
function removeDir(dir) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* left for the system's own clean-up */ }
}

// One request to the page under test. body: Buffer, string or object (sent as JSON).
// options.pieces sends the body in several writes; options.cutAfter drops the connection after that many bytes.
function ask(page, method, url, options) {
    const o = options || {};
    return new Promise((resolve, reject) => {
        const headers = Object.assign({}, o.headers || {});
        let body = o.body;
        if (body && !Buffer.isBuffer(body) && typeof body !== 'string') { body = JSON.stringify(body); headers['content-type'] = 'application/json'; }
        if (o.token) headers['x-link-token'] = o.token;
        if (body !== undefined && headers['content-length'] === undefined) headers['content-length'] = Buffer.byteLength(body);
        const req = http.request({ host: '127.0.0.1', port: page.port, method: method, path: url, headers: headers, agent: false }, res => {
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => {
                const raw = Buffer.concat(chunks);
                let json = null;
                try { json = JSON.parse(raw.toString('utf8')); } catch (e) { json = null; }
                resolve({ status: res.statusCode, headers: res.headers, raw: raw, json: json });
            });
        });
        req.on('error', o.expectError ? () => resolve({ status: 0 }) : reject);
        if (o.host) req.setHeader('host', o.host);
        if (o.cutAfter !== undefined) {
            req.write(body.slice(0, o.cutAfter), () => setTimeout(() => req.destroy(), 30));
            return;
        }
        req.end(body);
    });
}

module.exports = { tempDir, removeDir, ask };
