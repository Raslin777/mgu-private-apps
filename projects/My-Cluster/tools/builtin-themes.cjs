'use strict';
// The themes that come with My Cluster, made from their theme files.
//   node tools/builtin-themes.cjs <compile-theme.cjs> <themes folder> <app folder> <folder to write to>
// For every theme the app's list (themes_index.js) says has pictures of its own:
//  1. its theme file (<themes folder>/<id>.idv7theme, as idv7lol Studio saves it) is compiled
//     with idv7lol's theme compiler - the same compile the theme page does in a browser;
//  2. the result goes through the app's own check, the one a theme sent to the app goes
//     through (usb_themes.js readPackage), and what the check hands back is what is kept;
//  3. the theme is written as the module the list names, its pictures as the picture file
//     the list names (pictures.js), into <folder to write to>.
// A theme with an error or a warning stops the build. <app folder> is the app's own source, whose
// check and list are used; <folder to write to> is the build's copy of the app: the files made
// here are not kept among the app's own.
const fs = require('fs');
const path = require('path');

// One fixed time goes into the compiled themes, so that the same sources give the same package.
const MADE = new Date('2026-12-05T00:00:00Z');

async function main(argv) {
    if (argv.length !== 4) { console.log('usage: node tools/builtin-themes.cjs <compile-theme.cjs> <themes folder> <app folder> <folder to write to>'); return 2; }
    const compiler = require(path.resolve(argv[0]));
    const sources = path.resolve(argv[1]);
    const app = path.resolve(argv[2]);
    const out = path.resolve(argv[3]);
    const index = require(path.join(app, 'themes_index'));
    const { readPackage } = require(path.join(app, 'usb_themes'));
    const { pack, open } = require(path.join(app, 'pictures'));
    const SHADERS = require(path.join(app, 'shaders'));
    const { BASE_VERSION } = require(path.join(app, 'core'));
    const wanted = index.themes.filter(t => t.pictures);
    const have = fs.readdirSync(sources).filter(f => /\.idv7theme$/.test(f)).map(f => f.replace(/\.idv7theme$/, '')).sort();
    const listed = wanted.map(t => t.id).sort();
    if (JSON.stringify(have) !== JSON.stringify(listed))
        throw new Error('The themes folder holds ' + have.join(', ') + ' and the app\'s list names ' + listed.join(', '));
    for (const entry of wanted) {
        const made = 'theme_' + entry.id.replace(/-/g, '_');
        if (entry.module !== made || entry.pictures !== made + '.wad')
            throw new Error(entry.id + ': the list should name ' + made + ' and ' + made + '.wad');
        for (const file of [made + '.js', made + '.wad'])
            if (fs.existsSync(path.join(app, file))) throw new Error(file + ' is made by the build; it must not be among the app\'s own files');
        const compiled = await compiler.compileFile(path.join(sources, entry.id + '.idv7theme'), { now: () => MADE });
        const findings = (compiled.errors || []).concat(compiled.warnings || []);
        if (!compiled.ok || findings.length)
            throw new Error(entry.id + ' did not compile cleanly: ' + findings.map(f => f.code + ' ' + f.message).join('; '));
        const checked = readPackage(compiled.bytes, { appVersion: BASE_VERSION, shaders: SHADERS, fonts: index.fonts });
        const theme = checked.theme;
        if (theme.id !== entry.id || theme.name !== entry.name)
            throw new Error(entry.id + ': the list calls it ' + entry.name + ', the theme file ' + theme.name + ' (' + theme.id + ')');
        if (JSON.stringify(Object.keys(theme.palettes).sort()) !== JSON.stringify(entry.palettes.slice().sort()))
            throw new Error(entry.id + ': the list\'s palettes are not the theme\'s: ' + Object.keys(theme.palettes).join(', '));
        if ((theme.fonts || []).some(f => index.fonts.indexOf(f) < 0)) throw new Error(entry.id + ' needs a font the app does not have');
        const packed = pack(checked.images);
        const head = '\'use strict\';\n/* Made by tools/builtin-themes.cjs from themes/' + entry.id + '.idv7theme with the theme compiler of idv7lol. Do not edit. */\n';
        fs.writeFileSync(path.join(out, made + '.js'), head + 'module.exports = ' + JSON.stringify(theme) + ';\n');
        fs.writeFileSync(path.join(out, made + '.wad'), packed);
        // read back the way the head unit will, and compare with what the check handed over
        const load = open(path.join(out, made + '.wad'));
        for (const image of theme.images)
            if (!Object.prototype.hasOwnProperty.call(checked.images, image.file)) throw new Error(entry.id + ': no picture for the layer ' + image.key);
        for (const name of Object.keys(checked.images))
            if (!load(name).equals(checked.images[name])) throw new Error(entry.id + ': ' + name + ' does not come back as it went in');
        let raw = 0;
        Object.keys(checked.images).forEach(name => { raw += checked.images[name].length; });
        console.log('theme ' + entry.name + ': ' + (theme.pieces.length + theme.images.length) + ' layers, ' + Object.keys(checked.images).length + ' pictures, ' +
            Math.round(raw / 1024) + ' KiB of pixels kept in ' + Math.round(packed.length / 1024) + ' KiB');
    }
    return 0;
}

main(process.argv.slice(2)).then(code => { process.exitCode = code; }, e => { console.error(e.message || e); process.exitCode = 1; });
