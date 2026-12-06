// My Cluster - your own idv7lol themes on a BMW iDrive 7 instrument cluster
// Copyright (C) 2026 Raslin777
// SPDX-License-Identifier: GPL-3.0-or-later
//
// The same compile on a PC, for a theme file you have there:
//   node tools/compile-theme.cjs <theme.idv7theme> [more ...] --out <folder>
// It writes <id>.idv7pkg for each, the file the theme page and a USB stick
// take. Nothing is sent anywhere.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { decodePng } from '@idv7lol/theme-compiler/png';
import { pack } from './pack.js';

export function decodePicture(url) {
    if (typeof url !== 'string' || url.indexOf('data:image/png;base64,') !== 0)
        return Promise.reject(new Error('not a picture inside the file'));
    return Promise.resolve(decodePng(new Uint8Array(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'))));
}

function show(label, list) {
    for (const f of list) console.log('  ' + label + (f.where ? ' [' + f.where + ']' : '') + ' ' + f.code + ': ' + f.message);
}

export async function compileFile(file, opts) {
    const packed = await pack(readFileSync(file, 'utf8'), decodePicture, opts);
    if (!packed.ok) return packed;
    return Object.assign({}, packed, { bytes: gzipSync(Buffer.from(packed.json), { level: 9 }) });
}

async function main(argv) {
    const at = argv.indexOf('--out');
    const out = at >= 0 ? argv[at + 1] : '';
    const files = argv.filter((a, i) => a !== '--out' && (at < 0 || i !== at + 1));
    if (!out || !files.length) {
        console.log('usage: node tools/compile-theme.cjs <theme.idv7theme> [more ...] --out <folder>');
        return 2;
    }
    mkdirSync(out, { recursive: true });
    let failed = 0;
    for (const file of files) {
        const r = await compileFile(file);
        if (!r.ok) {
            failed += 1;
            console.log('NOT COMPILED ' + file);
            show('error  ', r.errors);
            show('warning', r.warnings);
            continue;
        }
        const target = join(out, r.fileName);
        writeFileSync(target, r.bytes);
        console.log('OK ' + r.name + ' -> ' + target + '  (' + r.layers + ' layers, ' + r.bytes.length + ' bytes, ' + r.warnings.length + ' warnings)');
        show('warning', r.warnings);
    }
    return failed ? 1 : 0;
}

if (require.main === module) main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { console.error(e); process.exitCode = 1; });
