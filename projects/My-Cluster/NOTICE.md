# Licences and provenance

My Cluster is free software under the **GNU General Public License, version 3
or (at your option) any later version** (`LICENSE`). It comes with no warranty.

It is a changed copy of the car app of **idv7lol** 0.2.34
(`https://github.com/ALMSTRA/idv7lol`, folder `apps/idv7lol`, commit
`28098e2965a56a27e43cd6008da9665658d2185d`), Copyright (C) 2026 idv7lol
contributors, GPL-3.0-or-later. The changes are Copyright (C) 2026 Raslin777
and were made on 2026-12-05. My Cluster is not idv7lol and not a release of
that project.

`apps/my_cluster/NOTICE` is the notice that goes into the package. It lists,
file by file, what is new, what was changed, what was left out and what is
unchanged, and it carries the licence texts of the third-party parts. In
short:

| Part | From | Licence |
|---|---|---|
| `main.js`, `core.js` | written for this app from idv7lol's `main.js` | GPL-3.0-or-later |
| `mode.js`, `upload.js` | new, written for this app | GPL-3.0-or-later |
| `page.js`, `vehicle.js`, `themes_index.js`, `app.json` | idv7lol's, changed (each file says how, at its top) | GPL-3.0-or-later |
| `conditions.js`, `engine.js`, `etc2.js`, `fuel.js`, `shaders.js`, `signals.js`, `text.js`, `tz.js`, `units.js`, `usb_themes.js`, `theme_idv7lol_night_minimal.js` | idv7lol's, unchanged | GPL-3.0-or-later |
| `cluster_render_client.js` | Robert Nisipeanu, `robertnisipeanu/idrive-apps` (`native/cluster-render/js`), unchanged, as idv7lol ships it | MPL-2.0 |
| `font_sans.js`, `font_sans.wad` | atlases baked from the Barlow font family, as idv7lol ships them | SIL OFL 1.1 (`LICENSES/OFL-1.1-Barlow.txt`) |
| the app kit in the package (`javascript/kit`) | `cauliflowermossgrape/idrive7-apps`, as it is in idv7lol's repository at the commit above; fetched by `tools/build.py`, not kept in this repository | MIT (`LICENSES/MIT-app-kit.txt`) |
| `icon.png`, `tools/icon.svg` | drawn for this app | GPL-3.0-or-later |
| the tools and tests here | written for this app (`tools/build.py` and `tools/catalog.py` follow the owner's other apps) | GPL-3.0-or-later |

Left out of idv7lol's app: its online store (`store.js`, `net.js`,
`certs.js`, `store_keys.js`), fifteen of its sixteen themes with their
pictures, and its icon.

The app talks to **Cluster renderer** (`cluster-render`), a separate service
by Robert Nisipeanu that is installed on its own through MGU Store. That
service is not part of this repository or of the package; only its small
client file is, unchanged.

BMW's `oap-sdk` is not included in this repository or in the package. The app
uses the one already on the head unit. No BMW file, no key and no BMW picture
or logo is included. The kit's translation tables and its dictionary of log
words, both made for all of the kit's apps, are not in the package.

No theme other than idv7lol's Night Minimal is included. Themes you make or
send stay yours and stay on your car.

Not affiliated with, endorsed by or supported by BMW AG or by the idv7lol
project.
