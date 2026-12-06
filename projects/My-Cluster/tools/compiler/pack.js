// My Cluster - your own idv7lol themes on a BMW iDrive 7 instrument cluster
// Copyright (C) 2026 Raslin777
// SPDX-License-Identifier: GPL-3.0-or-later
//
// One theme file as idv7lol Studio saves it (.idv7theme) made into the
// package the car app takes (.idv7pkg, before it is gzip'd). The work is
// idv7lol's own theme compiler, as its Studio uses it under Build & Deploy;
// this file only hands it the theme and the theme's pictures.
import { parseTheme } from '@idv7lol/theme-schema';
import {
    compileTheme,
    buildThemePackage,
    encodeThemePackage,
    packageFileName,
} from '@idv7lol/theme-compiler';

const MOST = 12;

function brief(list) {
    return (list || []).slice(0, MOST).map((f) => ({
        code: String(f.code || ''),
        message: String(f.message || ''),
        where: String(f.componentId || f.path || ''),
    }));
}
function refused(code, message) {
    return { ok: false, errors: [{ code: code, message: message, where: '' }], warnings: [] };
}

// text: the file's text. decode(dataUrl, id) gives a promise of
// { width, height, rgba } (RGBA8, straight alpha) for one embedded picture.
// Gives { ok: true, id, name, fileName, json, layers, warnings } or
// { ok: false, errors, warnings }.
export async function pack(text, decode, opts) {
    const now = opts && opts.now;
    let doc;
    try {
        doc = JSON.parse(text);
    } catch (e) {
        return refused('file.json', 'This is not a theme file from idv7lol Studio.');
    }
    if (!doc || typeof doc !== 'object' || Array.isArray(doc))
        return refused('file.json', 'This is not a theme file from idv7lol Studio.');
    if (doc.idv7pkg !== undefined) return refused('file.package', 'This is a compiled theme already.');

    const images = {};
    const unread = [];
    const parsed = parseTheme(doc);
    if (parsed.ok) {
        const assets = parsed.theme.assets;
        for (const id of Object.keys(assets)) {
            const data = assets[id].data;
            if (!data) {
                unread.push(id + ' (not inside the file)');
                continue;
            }
            try {
                images[id] = await decode(data, id);
            } catch (e) {
                unread.push(id);
            }
        }
    }
    const result = compileTheme(doc, now ? { images: images, now: now } : { images: images });
    if (!result.compiled)
        return { ok: false, errors: brief(result.report.errors), warnings: brief(result.report.warnings) };
    let pkg;
    try {
        pkg = buildThemePackage(result, now ? { now: now } : {});
    } catch (e) {
        return refused(
            'file.picture',
            String((e && e.message) || e) +
                (unread.length ? ' Pictures that could not be read: ' + unread.slice(0, 6).join(', ') + '.' : ''),
        );
    }
    return {
        ok: true,
        id: pkg.id,
        name: pkg.name,
        fileName: packageFileName(pkg.id),
        json: encodeThemePackage(pkg),
        layers: result.compiled.layers,
        warnings: brief(result.compiled.warnings),
        errors: [],
    };
}
