# Licences and provenance

My Cluster is free software under the **GNU General Public License, version 3
or (at your option) any later version** (`LICENSE`). It comes with no warranty.

It is a changed copy of the car app of **idv7lol** 0.2.34
(`https://github.com/ALMSTRA/idv7lol`, folder `apps/idv7lol`, commit
`28098e2965a56a27e43cd6008da9665658d2185d`), Copyright (C) 2026 idv7lol
contributors, GPL-3.0-or-later. The changes are Copyright (C) 2026 Raslin777
and were made on 2026-12-05 (versions 0.1.0 to 0.1.2), 2026-12-06
(versions 0.2.0 and 0.2.1) 2026-12-11 (version 0.2.2) and 2026-12-12 (versions 0.2.3, 0.2.4, 0.2.5 and 0.2.6). Since 0.2.2 the kit
and the theme compiler are taken at idv7lol commit
`6ea6e491fab2290e7e73b76d18f685b81f2c819a` (car app 0.2.35), whose
`options.js` and `check_control.js` are in the app unchanged (and
`usb_themes.js` was, until 0.2.6 changed it).
My Cluster is not idv7lol and not a release of that project.

`apps/my_cluster/NOTICE` is the notice that goes into the package. It lists,
file by file, what is new, what was changed, what was left out and what is
unchanged, and it carries the licence texts of the third-party parts. In
short:

| Part | From | Licence |
|---|---|---|
| `main.js`, `core.js` | written for this app from idv7lol's `main.js` | GPL-3.0-or-later |
| `mode.js`, `upload.js`, `pictures.js`; since 0.2.0 `online.js`, `sources.js`, `library_keys.js`; since 0.2.2 `drive_themes.js` (made after idv7lol 0.2.35's); since 0.2.4 `setting_theme.js`; since 0.2.6 `space.js` | new, written for this app | GPL-3.0-or-later |
| `page.js`, `vehicle.js`, `signals.js`, `engine.js`, `themes_index.js`, `app.json`; since 0.2.0 `store.js`; since 0.2.6 `usb_themes.js` (idv7lol 0.2.35's) | idv7lol's, changed (each file says how, at its top; `signals.js` and `engine.js` since 0.1.2) | GPL-3.0-or-later |
| `conditions.js`, `etc2.js`, `fuel.js`, `shaders.js`, `text.js`, `tz.js`, `units.js`, `theme_idv7lol_night_minimal.js`; since 0.2.0 `net.js`, `certs.js`, `store_keys.js`; since 0.2.2 `options.js`, `check_control.js` (`usb_themes.js` until 0.2.5) | idv7lol's, unchanged | GPL-3.0-or-later |
| `cluster_render_client.js` | Robert Nisipeanu, `robertnisipeanu/idrive-apps` (`native/cluster-render/js`), unchanged, as idv7lol ships it | MPL-2.0 |
| `font_sans.js`, `font_sans.wad` | atlases baked from the Barlow font family, as idv7lol ships them | SIL OFL 1.1 (`LICENSES/OFL-1.1-Barlow.txt`) |
| the app kit in the package (`javascript/kit`) | `cauliflowermossgrape/idrive7-apps`, as it is in idv7lol's repository at commit `6ea6e49` (the same kit as at `28098e2`); fetched by `tools/build.py`, not kept in this repository | MIT (`LICENSES/MIT-app-kit.txt`) |
| `page_compiler.js` in the package (made by the build, not kept in this repository) | idv7lol's theme compiler: `packages/theme-compiler`, `theme-schema`, `theme-engine` and `vehicle-signals` at commit `6ea6e49`, unchanged, made into one file for a browser; fetched by `tools/build.py` | GPL-3.0-or-later |
| zod 4.6.7, inside `page_compiler.js` | `colinhacks/zod`, the library idv7lol's theme schema is written with; installed by `npm ci` in `tools/compiler`, not kept in this repository | MIT (`LICENSES/MIT-zod.txt`) |
| `tools/compiler` (`pack.js`, `web.js`, `cli.js`, `bundle.mjs`, `zod-locales.js`) | written for this app: the few lines that hand the compiler a theme file, and its build | GPL-3.0-or-later |
| esbuild 0.28.2 | used by the build only; not in the package and not in this repository | MIT |
| `themes/g12-arrowhead-serif.idv7theme`, `themes/g12-chicane.idv7theme`, and what the build makes of them in the package (`theme_g12_*.js`, `theme_g12_*.wad`) | two themes made for this app, with their pictures, which were drawn for them. Copyright (C) 2026 Raslin777. Saved by idv7lol Studio; compiled by the build with idv7lol's theme compiler | CC BY 4.0, as each file says (`https://creativecommons.org/licenses/by/4.0/`) |
| `icon.png`, `tools/icon.svg` | drawn for this app | GPL-3.0-or-later |
| the tools and tests here | written for this app (`tools/build.py` and `tools/catalog.py` follow the owner's other apps) | GPL-3.0-or-later |

Left out of idv7lol's app: fifteen of its sixteen themes with their pictures,
and its icon. Versions 0.1.x also left out its online store (`store.js`,
`net.js`, `certs.js`, `store_keys.js`); 0.2.0 brings those back, `store.js`
changed to read more than one library.

Since 0.2.0 the app can fetch themes, when its driver switches that on, from
public repositories on GitHub and from idv7lol.com. idv7lol.com is the store
of the idv7lol project and is run by that project; a theme there is its
author's, under the terms that site gives. The app gets internet from
`mgu-uplink`, a service of the MGU Store that is installed on its own and is
not part of this repository or of the package.

The app talks to **Cluster renderer** (`cluster-render`), a separate service
by Robert Nisipeanu that is installed on its own through MGU Store. That
service is not part of this repository or of the package; only its small
client file is, unchanged.

BMW's `oap-sdk` is not included in this repository or in the package. The app
uses the one already on the head unit. No BMW file, no key and no BMW picture
or logo is included. The kit's translation tables and its dictionary of log
words, both made for all of the kit's apps, are not in the package.

Three themes are included: idv7lol's Night Minimal and the two made for this
app. The two were each drawn after a picture their author chose; every
picture in them was drawn for them, and they carry no maker's badge or logo.
Version 0.1.1 also brought a theme called Red Team, as a changed copy of its
author's file. Its author wants it as made, so since 0.1.2 it is not part of
this repository or of the package.
Themes you make or send stay yours and stay on your car. A theme you put in
a library is public.

Not affiliated with, endorsed by or supported by BMW AG or by the idv7lol
project.
