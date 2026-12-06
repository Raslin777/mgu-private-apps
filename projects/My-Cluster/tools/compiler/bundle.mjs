// My Cluster - your own idv7lol themes on a BMW iDrive 7 instrument cluster
// Copyright (C) 2026 Raslin777
// SPDX-License-Identifier: GPL-3.0-or-later
//
// Makes one file of idv7lol's theme compiler (TypeScript, four packages of
// its repository) and the library its schema is written with:
//   node tools/compiler/bundle.mjs <idv7lol folder> --web <file> --node <file>
// --web   the file the theme page loads in a browser
// --node  the same compile for a PC (tools/compile-theme.cjs)
// Needs `npm ci --ignore-scripts` in this folder once. Reads no network.
import { build } from 'esbuild';
import { existsSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const value = (name) => (args.indexOf(name) >= 0 ? args[args.indexOf(name) + 1] : '');
const source = resolve(args[0] || '');
const web = value('--web');
const node = value('--node');
const revision = value('--revision') || 'unknown';

const packages = ['theme-compiler', 'theme-schema', 'theme-engine', 'vehicle-signals'];
for (const name of packages)
    if (!existsSync(join(source, 'packages', name, 'src', 'index.ts'))) {
        console.error('No idv7lol compiler source in ' + source + ' (packages/' + name + ')');
        process.exit(1);
    }
if (!web && !node) {
    console.error('usage: node bundle.mjs <idv7lol folder> --web <file> --node <file>');
    process.exit(2);
}

const alias = { '@idv7lol/theme-compiler/png': join(source, 'packages', 'theme-compiler', 'src', 'font', 'png.ts') };
for (const name of packages) alias['@idv7lol/' + name] = join(source, 'packages', name, 'src', 'index.ts');

const notice =
    '/* The theme compiler of idv7lol (packages theme-compiler, theme-schema, theme-engine and\n' +
    ' * vehicle-signals of https://github.com/ALMSTRA/idv7lol at commit ' + revision + '),\n' +
    ' * Copyright (C) 2026 idv7lol contributors, GNU General Public License version 3 or later,\n' +
    ' * with zod 4.6.7, Copyright (c) 2025 Colin McDonnell, MIT License, made into one file for My Cluster.\n' +
    ' * Source of this file: tools/compiler in projects/My-Cluster of\n' +
    ' * https://github.com/Raslin777/mgu-private-apps and the idv7lol commit above. No warranty. */';

// zod's own list of languages is swapped for the English-only one beside this file
const englishOnly = {
    name: 'english-only',
    setup(b) {
        b.onResolve({ filter: /locales\/index\.js$/ }, (a) =>
            a.importer.split(sep).join('/').includes('/node_modules/zod/') ? { path: join(here, 'zod-locales.js') } : null,
        );
    },
};

const common = {
    bundle: true,
    alias,
    plugins: [englishOnly],
    nodePaths: [join(here, 'node_modules')],
    legalComments: 'none',
    logLevel: 'warning',
    banner: { js: notice },
};

if (web)
    await build(Object.assign({}, common, {
        entryPoints: [join(here, 'web.js')],
        outfile: resolve(web),
        platform: 'browser',
        format: 'iife',
        globalName: 'MyClusterCompiler',
        target: ['es2019'],
        minify: true,
    }));
if (node)
    await build(Object.assign({}, common, {
        entryPoints: [join(here, 'cli.js')],
        outfile: resolve(node),
        platform: 'node',
        format: 'cjs',
        target: ['node18'],
    }));
console.log('compiler made' + (web ? ' ' + web : '') + (node ? ' ' + node : ''));
