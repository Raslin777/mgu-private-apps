# Notices and licenses

Live GPS (`live_gps`) is distributed as a whole under GPL-3.0-or-later
(`LICENSES/GPL-3.0.txt`). Raslin777's own files in it may also be used under
the MIT License (`LICENSES/MIT-Raslin777.txt`). Parts by others keep their own
licenses:

- **iDrive 7 App Kit** (`kit/`): MIT License (`LICENSES/MIT-app-kit.txt`).
- **Ubuntu font family** (the kit's letters and digits, kept as small pictures):
  Copyright 2010, 2011 Canonical Ltd.,
  [Ubuntu Font Licence 1.0](https://ubuntu.com/legal/font-licence).
- **Noto Sans SC** (the kit's Chinese characters): SIL Open Font License 1.1
  (`OFL-NotoSansSC.txt` in the kit's `fonts` folder).
- **idv7lol network helpers** (`net.js`, extended here, and `certs.js`):
  GPL-3.0-or-later, Copyright (C) 2026 idv7lol contributors.

Data the app shows:

- **Roads**: (c) OpenStreetMap contributors, available under the
  [Open Database License 1.0](https://www.openstreetmap.org/copyright). The app
  downloads them on the head unit. `demo.wad`, the roads of the simulated
  drive, is a small part of central Chicago from the same source.
- **Reports, traffic, search and routes**: Waze data through the
  [OpenWeb Ninja Waze API](https://www.openwebninja.com/api/waze), with the
  owner's own API key and plan. None of it is in this package, and no key is.

Live GPS is a private project. It is not made, endorsed or supported by BMW AG,
Waze, Google, OpenWeb Ninja or the OpenStreetMap Foundation. Their names are
used only to say where data comes from or which car the app is for.

No BMW software (`oap-sdk`) is included in this package.

## HUD renderer client

`apps/live_gps/cluster_render_client.js` is Robert Nisipeanu's unmodified
Cluster renderer client, copyright 2026, under MPL-2.0. It comes from
`apps/redline/cluster_render_client.js` in cauliflowermossgrape/idrive7-apps
at 2c6cfdfaa6902f1b469c3784508fadae12b577eb. See LICENSES/MPL-2.0.txt
and the [client source](https://github.com/Raslin777/mgu-private-apps/blob/live-gps-v0.2.0/projects/Live-GPS/apps/live_gps/cluster_render_client.js).
The renderer service is installed separately.
