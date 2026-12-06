// My Cluster - your own idv7lol themes on a BMW iDrive 7 instrument cluster
// Copyright (C) 2026 Raslin777
// SPDX-License-Identifier: GPL-3.0-or-later
//
// The compiler as the theme page loads it: it runs in the browser of the
// phone or PC that opened the page, never on the head unit. The page gives
// it the text of a .idv7theme file and gets back the bytes of the .idv7pkg
// file to send to the head unit, which checks them as it checks any package.
import { pack } from './pack.js';

// Pictures are read the way idv7lol Studio reads them: by the browser, off a
// canvas. Only pictures inside the file are read (data: addresses); a theme
// file cannot make the browser fetch anything.
function decodePicture(url) {
    return new Promise((resolve, reject) => {
        if (typeof url !== 'string' || url.indexOf('data:image/png;base64,') !== 0) {
            reject(new Error('not a picture inside the file'));
            return;
        }
        const img = new Image();
        img.onload = () => {
            try {
                const c = document.createElement('canvas');
                c.width = img.naturalWidth;
                c.height = img.naturalHeight;
                const ctx = c.getContext('2d', { willReadFrequently: true });
                ctx.drawImage(img, 0, 0);
                const d = ctx.getImageData(0, 0, c.width, c.height);
                const out = {
                    width: d.width,
                    height: d.height,
                    rgba: new Uint8Array(d.data.buffer, d.data.byteOffset, d.data.byteLength),
                };
                // a phone keeps few canvases; give this one back at once
                c.width = 0;
                c.height = 0;
                resolve(out);
            } catch (e) {
                reject(e);
            }
        };
        img.onerror = () => reject(new Error('not a picture this browser can read'));
        img.src = url;
    });
}

let table = null;
function crc32(data) {
    if (!table) {
        table = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
            table[n] = c >>> 0;
        }
    }
    let crc = 0xffffffff;
    for (let i = 0; i < data.length; i++) crc = table[(crc ^ data[i]) & 255] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
}

// A gzip file whose data is stored, not compressed: for a browser that has no
// CompressionStream. Larger, but the same file to the head unit.
export function gzipStored(data) {
    const blocks = Math.max(1, Math.ceil(data.length / 65535));
    const out = new Uint8Array(10 + blocks * 5 + data.length + 8);
    out.set([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 255]);
    let o = 10;
    for (let b = 0; b < blocks; b++) {
        const from = b * 65535;
        const n = Math.min(65535, data.length - from);
        out[o++] = b === blocks - 1 ? 1 : 0;
        out[o++] = n & 255;
        out[o++] = n >>> 8;
        out[o++] = ~n & 255;
        out[o++] = (~n >>> 8) & 255;
        out.set(data.subarray(from, from + n), o);
        o += n;
    }
    const crc = crc32(data);
    const size = data.length >>> 0;
    for (let i = 0; i < 4; i++) out[o++] = (crc >>> (8 * i)) & 255;
    for (let i = 0; i < 4; i++) out[o++] = (size >>> (8 * i)) & 255;
    return out;
}

async function gzip(data) {
    if (typeof CompressionStream === 'function' && typeof Blob === 'function' && typeof Response === 'function') {
        try {
            const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('gzip'));
            return new Uint8Array(await new Response(stream).arrayBuffer());
        } catch (e) {
            /* stored below */
        }
    }
    return gzipStored(data);
}

// text: the text of a .idv7theme file.
// Gives a promise of { ok: true, id, name, fileName, bytes, layers, warnings }
// or { ok: false, errors, warnings }. opts is for tests: { decode, gzip, now }.
export async function compile(text, opts) {
    const o = opts || {};
    const packed = await pack(text, o.decode || decodePicture, o);
    if (!packed.ok) return packed;
    const bytes = await (o.gzip || gzip)(packed.json);
    return {
        ok: true,
        id: packed.id,
        name: packed.name,
        fileName: packed.fileName,
        bytes: bytes,
        layers: packed.layers,
        warnings: packed.warnings,
        errors: [],
    };
}
