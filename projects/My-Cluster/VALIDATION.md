# Validation: My Cluster 0.2.6

## 0.2.6: room in the data folder, and how much there is (2026-12-12)

The owner's photo: Install of Code Rain 1.6.1 refused with *the app cannot
write to its data folder (Unknown system error -122)*. Node 8 has no name for
errno 122, which on Linux is EDQUOT (disk quota exceeded); the store's own
installer clears an app user's quota on `/var/opt` when it uninstalls an app
(`deploy/unit/mgu-deploy.js`), so the app manager sets one. The quota's size
is not known here. Measured on the PC with the eight themes of the My Cluster
library:

| Theme | Package | Pictures unpacked (0.2.5) | Packed at level 6 (0.2.6) | Packing on the PC |
|---|---|---|---|---|
| Code Rain 1.6.1 | 1854 KB | 10998 KB | 1667 KB | 64 ms |
| all eight | 7423 KB | 46074 KB | 5792 KB | |

Level 9 packs Code Rain 4 % smaller in 544 ms; the head unit packs at 6.

| Check | Result |
|---|---|
| A theme installed: its folder | `meta.json`, `theme.json`, `pictures.wad`; each picture read back as it came |
| A theme kept loose as 0.2.5 did, on show while it is packed | shown from its loose pictures, then from the new file; every picture the same; the loose copy gone |
| Shrink: every loose theme packed, largest first | room freed is reported; nothing left to pack the second time |
| A half copy (`.tmp-…`) and the write test's file | removed; the themes untouched |
| The car's case, with a made-up quota (writes past it fail as Node 8 fails them, errno -122) | the first write finds no room; the loose themes are packed; the update goes in; no half copy |
| No room and nothing to pack | *My Cluster has used all the room the head unit gives it (disk quota). Delete a theme you do not use (Themes tab, Delete), then try again.*; the old copy stays; no half copy |
| The app's packing | one theme at a time, none while the car moves, the theme on show keeps every picture |
| `df` (busybox, coreutils with a long device name) and `quota` (over its limit with a star and exit code 1, no limit, a wrapped line, an older quota without `-w`) | read; a missing command leaves its number *not shown* |
| Status tab, Themes tab, Settings row | drawn by the preview with made-up answers: *Head unit: 1.3 GB free of 7.6 GB · My Cluster: 44.1 MB used of 50.0 MB allowed, 5.9 MB left*; *5.9 MB free* beside a theme on offer; *42 KB in the car* beside a sent theme |
| One file runs a command | the package test allows `child_process` in `space.js` only, `execFile` of `df` and `quota` only, no shell |
| `node --test tests/*.test.cjs` | all pass |
| `node tools/check-node8.cjs` (Node 8.16.2) | all modules compile; a new storage pass packs, reads back, reads -122 as a full quota and reads both commands' answers; the check now ends by itself (Node 8's `clearInterval` left the new start-up timers of a stopped core running) |

Not seen on a car: the quota's size, whether `df` and `quota` are on the head
unit and answer the app's user, how long packing a theme takes there, and that
Code Rain installs once the themes are packed.

## 0.2.5: Delete in the Themes tab (2026-12-12)

The owner asked for a delete for each theme on the theme selection screen.
Run on the built app's page (tools/preview.cjs, stand-ins for the car):

| Check | Result |
|---|---|
| A sent theme in the middle, the kit running the screen | a red Delete under the theme after it; the first press asks (*Yes, delete*), the theme stays; the second deletes it, the Theme setting and the cluster go to Night Minimal, the page says *Removed …* |
| Theme pressed between the two presses | the theme stays; Delete asks again from the start |
| A driving mode that had the deleted theme | shows the Theme setting's theme |
| A theme that comes with the app | no Delete |
| `node --test tests/*.test.cjs` | all pass |
| `node tools/check-node8.cjs` (Node 8.16.2) | all modules compile; the page pass draws the Delete screen too |


## 0.2.4: the Theme setting kept by the app (2026-12-12)

The owner reported that the theme picked last does not come back after the
car is switched off and on. On the PC the app saves the setting and starts
again with it, with Code Rain 1.6.1, Brass Nixie and Red Team from the library
as sent themes. What only the car has is the head unit's own settings screen:
its Theme drop-down has three rows (the themes that come with the app), and at
every start the kit sets it to the row of the theme picked, or to the first,
Night Minimal, for any other theme. 0.2.4 hides the setting from the kit and
lists every theme in the car in a row of the app's own.

| Check | Result |
|---|---|
| A sent theme picked in the new list, the app started again on the same data folder and settings | the same theme at the start and on the cluster in Comfort; the log says `theme at start: usb:code-rain` |
| The built package | the setting is hidden; the head unit's settings screen has no Theme drop-down (no `SET_CLUSTERTHEME`), the other settings keep theirs |
| The new list with the kit's own sheet.js | opens on the themes with the one picked in focus; a pick or Back closes it; the kit's own list has no Theme row |
| `node --test tests/*.test.cjs` | all pass |
| `node tools/check-node8.cjs` (Node 8.16.2) | all modules compile; every pass succeeds |

Still to see on the car: a sent theme picked, the car switched off and on,
the same theme on the cluster; and in the QR log the line `theme at start:`
with it.


## 0.2.3: animated pictures stepped by the app (2026-12-12)

The owner reported that on the G12 **none of the animations work**: every
animated picture stayed on its first frame, while needles and bars moved.
Needles and bars are sent by the engine itself (`cr.uniform` each tick); the
pictures' frames, the shift lights' flash and the start-up sweep were handed to
the renderer as looping animations (`cr.animate`), which idv7lol's own README
says it has not seen on a car. 0.2.3 steps all three in the engine.

| Check | Result |
|---|---|
| Code Rain 1.6 in My Cluster's engine on the PC, with the stand-in renderer's `animate` turned into a no-op (as the car behaves) | 0 `animate` calls; the background and ring rain change every 100 ms, as compiled; the start-up sweep runs and the rings settle on the reading |
| `node --test tests/*.test.cjs` | all pass (the package test after the build) |
| `node tools/check-node8.cjs` (Node 8.16.2) | all modules compile; every pass succeeds |

**None of 0.2.5, 0.2.4, 0.2.3, 0.2.2, 0.2.1, 0.2.0 and 0.1.2 has run on a car as far as these notes go.** Version 0.1.1 ran on one car on
2026-12-05; what it showed is under [Seen on a car](#seen-on-a-car-version-011). All
else below was checked on a PC, against stand-ins for the car's signals, for
the render service, for the kit's start-up and, since 0.2.0, for the online
libraries and the head unit's internet. The stand-ins can only be as
right as the reading of the code they stand in for: the false *Sport* of
0.1.1 passed every test of 0.1.1, because the stand-in car never sent its
sport display.

## Checked on a PC

| Check | Result |
|---|---|
| `node --test tests/*.test.cjs` | 122 tests pass (0.2.2: `tests/drive_features.test.cjs` adds ten: the start from *Show in*, the per-mode choices and their list, Off at once and the 6 s hold for a theme change, Adaptive with its own theme in the app, the Check Control cut-out opened and closed, and a package's options checked, kept and applied) |
| `node tools/check-node8.cjs` (Node 8.16.2, the head unit's version) | all 31 app modules compile (0.2.2: `drive_themes.js`, `options.js`, `check_control.js` among them); the theme page pass, the core pass, the online pass, the page pass and the built-in themes pass succeed |
| `python tools/build.py` | `my_cluster@0.2.2.tgz`, 1.8 MB packed (1,832,489 bytes), about 3.9 MB unpacked; the theme compiler for the theme page 356 KB (idv7lol commit `6ea6e49`, which compiles options); every packaged script passes `node --check`; no `node_modules`, no BMW SDK, none of the kit's translation tables, nor its dictionary of log words; no private key in any file |
| `node tools/preview.cjs` | the built app's entry file starts on stand-ins and draws its fourteen screens, the online ones from made-up libraries (one of them lists a theme that comes with the app, as the real My Cluster library does) |

What the tests cover:

- **The driving-mode rule** (`mode.js`, 9 tests): Comfort only shows in
  Comfort and nowhere else; a car that has not named its mode is in no mode;
  *Comfort and Adaptive* adds Adaptive only; *Any driving mode* shows always;
  an unknown setting counts as Comfort only; the decoder gives the values
  the rule uses; a message that is not the driving-mode message names no
  mode, the sport display with "Sport" in its field names included; a bare
  value is still read.
- **The core** (`core.js`, 31 tests): off by default; with Show on the
  layout goes up in Comfort, down in Sport, Sport Plus, Eco Pro and Adaptive
  and up again in Comfort; the setting widens it; the kit's *Stop all* takes
  it down; the bottom strip is left to the car by default; the clock follows
  the car's clock; a theme sent to the app is checked, stored, listed, chosen,
  drawn and removed; a package made for a newer idv7lol is refused with the
  reason, as are a file that is no package, one that is too large and one
  that is cut off; nothing changes while the car moves; a whole theme over
  HTTP through the real page code; a theme whose files are not there leaves
  the theme on show as it is; a cluster that takes the layout off five times
  in five seconds gets it taken down and held, while a single take-off, the
  renderer's own lingering and take-offs spread over a longer time do not
  count; the hold ends by itself, with a change of the driving mode, with
  Show and with a picked theme; a layout that flashes again at the try
  after the hold stays down, ten minutes on too, until the driving mode
  changes; one that stayed up for a minute after that try starts counting
  anew; no Red Team comes with the app, and one the driver sends to the
  theme page is the only one. Since 0.2.0: online themes are off by default
  and then nothing is asked; a theme installed from a library goes on show
  and can be removed with the setting; a theme that comes with the app is
  not removed; another version of the theme on show takes its place on the
  cluster; a download ends when the car moves or the setting goes off;
  without the uplink's lease the app says *No internet*; no USB stick is
  looked at.
- **Online themes** (`online.js`, `store.js`, `sources.js`, 18 tests): the
  three kinds of library and what is read from each; the name of a
  repository as a driver may type it, and what is refused; a signed list
  with a wrong, a missing or a changed signature is refused, and an older
  list than the last one seen; an added library is read without a
  signature and marked; a list names a theme by its place in the library
  or, for idv7lol.com, by its address, and nothing outside either; one
  request at a time across all libraries; a library that fails says so and
  the others go on; a theme is taken only with the size and checksum of the
  list, then through the app's check; a download is cut off when the car
  moves or the setting goes off; another version and a theme of the same id
  from elsewhere are told apart; libraries are added, removed and kept, five
  at most; what somebody sent from idv7lol.com's page is taken only when the
  signed list names it; the request code refuses plain HTTP, other hosts,
  redirects and a file over its limit.
- **The picture file** (`pictures.js`, 3 tests): the pictures of a theme
  that comes with the app go into one file and come out as they went in,
  each on its own; a name that is no picture is refused; a file that is
  not a picture file, is cut short or was changed says so instead of
  handing out wrong pixels.
- **The theme page** (`upload.js`, 14 tests): the page is one
  self-contained document with strict headers; nothing works without the
  code from the car screen, and wrong codes lock pairing; a file arrives
  whole; one file at a time; what is not a compiled theme is turned down with
  the reason; nothing is taken while the car says no or there is no room; a
  file that stops half way is dropped; choosing and removing; off means off,
  and the page switches itself off when unused; what the car screen shows;
  file names; the compiler for theme files is handed to the browser and no
  other file of the app is; the page compiles a theme file before it sends
  it and tells a renamed file by how it begins.
- **The theme compiler** (`page_compiler.js` from the build, 6 tests): a
  small theme file with a picture becomes a package that the app's own
  check takes; the file for the browser and the PC tool make the same
  package; a theme with a fault, a file that is no theme, and a picture
  that is missing or will not decode are turned down with the reason; only
  pictures inside the file are read and the file calls nowhere; a browser
  without gzip of its own still sends a file the car inflates; the file
  names its sources and licences.
- **The engine unit** (`vehicle.js`, 5 tests): by default no diagnostic link
  is opened and nothing is asked; with the setting on it is asked, read
  only; switching it off stops it; the driving mode the car names reaches
  the app; the sport display never changes the driving mode, in Comfort for
  five minutes of its messages, and its boost value still arrives.
- **The page** (`page.js`, 16 tests): the tabs; what the status says in each
  state, *Held off after flashing* included; the Theme page tab off and on;
  the Themes tab, with a theme on offer (where it is from, a library nobody
  checked, a download under way, another version), its buttons where the
  kit runs the screen and none where the car draws it, *10 back* and *10
  ahead* for a long list only; the Libraries tab off, on, with an added
  library, while a name is typed (its 43 keys) and with idv7lol.com's code.
- **The package** (8 tests): it is this app and version; it starts with the
  head unit and asks for internet; online themes are off as it comes; it
  holds the current source, the licences and the notice; no file of it holds
  a private key; of its own files only `net.js` reaches for the network, and
  the hosts it names are GitHub's file host and idv7lol.com; it leaves out
  the SDK, the kit's translation tables and dictionary of log words and
  every theme but the three that come with it; each of the two themes made for this app is,
  layer for layer and picture for picture, what the theme page would take
  from its file in `themes/`; each of the three goes on the cluster of the
  stand-in car with all its layers, the engine takes every picture from the
  theme's picture file, nothing is logged as wrong and nothing is written
  to the data folder; it holds the compiler for the theme page, made by the
  build; the settings it comes with;
  every signal it takes from the car is read or watched only.

No test reaches the network beyond this PC's own loopback address, and none
reaches a car. The online libraries are stand-ins served from memory, their
lists signed with keys made for each run; a stand-in that is asked for
anything it does not hold fails the test.

## Asked once by hand: the real hosts (2026-12-06)

Not a test and not part of the build: one run on a PC of the app's own
request code (`net.js`, `certs.js`) and list check (`store.js`) under Node
8.16.2, with a plain client name instead of the app's and nothing about a
car.

| Asked | Result |
|---|---|
| a public file on `raw.githubusercontent.com` (idv7lol's licence text) | 35,149 bytes; the host's certificate passes with the roots Node 8 brings |
| a file that is not there, same host | `HTTP 404`, reported as an error |
| idv7lol.com's list (`www.idv7lol.com/car/v1/catalog.json`) | 166,019 bytes, signed with idv7lol's key; 79 themes listed and all 79 pass the app's check of a list; packages of 1 KB to 1.0 MB, all on that host |

| the My Cluster library, `Raslin777/Cluster-Github-Themes`, read as the app reads it: signed, with the key built into the app | list of 3,863 bytes, signature good, 2 themes, both pass the app's check of a list; both packages fetched (549,743 and 297,531 bytes), size and checksum as listed, both pass the app's check of a package; the same list without its signature is refused |
| the same repository named in small letters, read as a library a driver added | the same list and packages |

No theme was fetched from idv7lol.com and none was installed in these runs.
They say nothing about the head unit's internet, and idv7lol.com may answer
the app's own name differently, or not at all, whenever its author decides
so. The list the library signed that day is kept with the tests
(`tests/fixtures/`), so the tests show without a network that the key in the
app is the one the library signs with.

## The two themes made for this app

- Each compiles with idv7lol's compiler with no error and no warning (38
  and 48 layers), and the build stops if one does not.
- Both are byte for byte the files idv7lol Studio 0.2.0-beta.7 saved.
- Under Node 8.16.2 each of the three themes is started from the built app's
  own files and put on the stand-in cluster in Comfort; the 46 picture
  layers of the two unpack to 8.5 MiB of pixels, each at the size its
  layer needs.
- **Seen:** Chicane on a real cluster, in one photo taken with the car in
  Sport (below). **Not seen:** either of them in Comfort next to its
  drawing, or in the Studio's own preview as built here. The stand-in for
  the render service counts calls; it draws nothing.
- Version 0.1.1 brought a third, Red Team, as a changed copy of its
  author's file. Its author wants it as made, so it is not in this
  repository or in the package since 0.1.2.

## Seen on a car (version 0.1.1)

One 2020 7 Series (G12), 2026-12-05, as its driver reported it, with two
photos of the cluster. Nobody read the app's log or its Status tab.

| Seen | What follows |
|---|---|
| The app runs and its layout is on the cluster | Cluster renderer draws the whole panel on this cluster |
| The mode the app names follows the switch between Comfort, Adaptive and Sport | the car's driving-mode message arrives and is read |
| Left alone for a few minutes, the app names *Sport* in every mode, and goes back to it after each switch | cause found in the code: with no mode message for 60 s, 0.1.1 asked the sport display for the mode and read "Sport" out of the names of its fields. Changed in 0.1.2 (`signals.js`, `vehicle.js`); **not yet seen gone on the car** |
| With the car in Sport the cluster flashes between its own Sport display and the theme, several times a second. The driver, later: the cluster has a standard display and an M Sport display; the layout stays on the standard one and flashes whenever the M Sport one is up | the flashing goes with the **M Sport display**, not with the app's reading of the mode. Why that display does not keep a layout is not known: the app waits 1.2 s before it draws and does not contend for the slot, so it is the cluster's doing. What *Show in* was set to is not known; for the layout to be asked for in Sport it cannot have been *Comfort only*. 0.1.2: nothing but the driving-mode message names the mode, so *Comfort only* asks for no layout in Sport; and a layout the cluster takes off five times in five seconds is taken down for five minutes, then, if it flashes again at the next try, until the driving mode changes (`engine.js`). Whether the render service reports each of those take-offs is not known |
| Photo in Sport: the car's own Sport instruments inside the theme, a black box round the gear, range, time and temperature twice | a theme made for Comfort over the Sport display. Comfort was not photographed |
| A phone on the car's hotspot cannot open the theme page | the head unit does not let the page's port through. In 0.1.x a USB stick was the other way in (not tried); 0.2.0 takes none, and online libraries are the other way |

## Tried in a browser on the PC

The theme page was opened in a Chromium browser at phone width against
`tools/demo.cjs`: the page as the head unit serves it, with the app's own
check behind it.

- Three theme files saved by idv7lol Studio 0.2.0-beta.7 (0.4 to 9.3 MB, 38
  to 48 layers, their pictures inside) were chosen, compiled in the page in
  under a second each, sent, and taken by the check.
- For two of them the Studio's own compiled package was at hand. What the
  page sent was the same, field for field and picture for picture; only the
  time stamps differ. The PC tool (`compile-theme.cjs`) gives the same.
- A compiled package went straight through. A file of another kind and a
  theme with a fault were turned down with the reason. A theme file
  without its file extension was recognised.
- The three compiled themes also pass the app's check under Node 8.16.2
  (`tools/check-package.cjs`).

That is one browser engine on a PC. No phone was used.

## Read, not run

- idv7lol's `main.js`, `page.js`, `usb_themes.js`, `vehicle.js`, `app.json`
  and `NOTICE`, and the `build()` step of the kit's builder, were read in
  full before they were changed or used.
- The rest of idv7lol's app (the drawing engine, the renderer client, the
  shaders) and the kit's runtime were searched for network, process and file
  access rather than read line by line. Found: connections to unix sockets
  only (the render service, the kit's own renderer), no other program
  started, and a read-only filter in front of the diagnostic link.
- idv7lol's theme compiler (about 14,000 lines in four packages) was not
  read line by line. Read: its compile step, its package writer, its entry
  for Node, its PNG reader and the schema's rule for pictures. The file
  made of it was searched for network calls (none), and its output was
  compared with the Studio's (above).

## Not verified on a car

| Question | What happens if the answer is no |
|---|---|
| Does the head unit start the app by itself (`mguAppStartType: autostart`)? | the layout comes up only after the app was opened once since the car started |
| Does 0.1.2 keep the mode it was told, however long the car stays in it? | the Themes tab says *Hidden: the car is in Sport* in Comfort again: note the *Drive mode* line of the Status tab |
| Is the switch from Comfort to Sport clean (the render service keeps the screen for up to 3 s after the app lets go)? | a few seconds of flashing at each switch into Sport: note how long |
| Does the flashing in Sport stop? Does the render service report each time the cluster takes the layout off? | the layout flashes as before and the Themes tab never says *Held off after flashing*: switch Show off in Sport and note the *panel* line of the Status tab |
| Does the car send its driving mode the way the decoder expects in Eco Pro and Sport Plus? | the layout stays hidden and the Themes tab says *Hidden: no driving mode yet*; *Show in: Any driving mode* shows it regardless |
| Does leaving the bottom strip to the car look right with a given theme? | set *Bottom strip* to *Covered by the layout* |
| Do the two themes made for this app look on the cluster as they were drawn (see-through pictures over gauges, the speed numerals)? | choose Night Minimal, or change the theme's file in `themes/` with idv7lol Studio and send it through the theme page |
| Does unpacking a theme's pictures hold up the head unit when the theme is chosen (about 4 MB a theme, a few ms on a PC)? | the layout comes up a moment later; Night Minimal has no pictures |
| Does the head unit give the app internet (`mgu-uplink`, a phone hotspot, `mguInternet` in the package)? | the Themes and Libraries tabs say *No internet*; no theme can be added on a car whose head unit also keeps a phone from the theme page |
| Do the lists and a theme arrive over a phone's connection within the app's waits? | a library says it did not load, or a download fails with the reason; the app asks again while the tab is open |
| Does idv7lol.com answer the app (it names itself *My-Cluster*)? | that library says it did not load; the others are not affected |
| Which screen does the car give the app: the kit's own (buttons on the page) or the car's (bar buttons only)? | on the car's own there is no *10 back/ahead* and no jump to the next library: a long list is walked with Theme, one at a time |
| Does a theme from idv7lol.com made for idv7lol's own app draw as intended here? | the app refuses what it cannot draw, with the reason; what it takes may still differ in the bottom strip, which this app leaves to the car by default |
| Does the page work in a phone's browser, where a phone can reach it? | it was driven in a desktop browser at phone width, not on a phone |
| Does a phone's browser compile a theme file (Safari on an iPhone, Chrome on Android)? | send the compiled theme instead: the `.idv7pkg` from the Studio (*Build & Deploy*, *Compile theme*) or from `compile-theme.cjs` on a PC |
| Does MGU Store fetch `cluster-render` and `mgu-deploy` from other sources when the catalog's `requires` names them? | install Cluster renderer first, by hand |
| Does the car's clock give the right time zone? | set *Time zone* to *Fixed offset* |
| How much room do sent themes take on the head unit? | the app allows itself 50 MB and at most 20 themes |

## Next run on a car

1. Parked. Install My Cluster 0.2.5 over the version in the car (Cluster renderer is on the
   car already; 0.8.15 or newer for the Check Control cut-out). If idv7lol is installed, its
   Show stays off.
2. Settings: *Show on the cluster* On. At the bottom, *Theme per driving mode*: Comfort
   *Same as Theme*, Adaptive a theme of its own, the rest Off. Renderer tab: does the line
   say *cut-outs: yes*?
3. In Comfort the cluster should show the chosen theme and the Themes tab
   should say *On the cluster*. **Leave the car in Comfort for five
   minutes.** The layout should stay; the *Drive mode* line of the Status
   tab should go on saying Comfort.
4. Switch to Sport: the M Sport display should come up and stay, and the
   tab should say *Off in Sport*. Does it flash in the first seconds after
   the switch? Back to Comfort: the layout should return. Switch to
   Adaptive: the layout should stay, and after about 6 s change to
   Adaptive's theme.
4a. Check Control: parked, open a door (or anything that brings a Check
   Control pop-up). Does the pop-up show whole through the layout, and does
   the layout close over it again afterwards? Does the Renderer tab say
   *(Check Control area free)* while it shows?
5. If it still flashes in any mode: note what the Themes tab says (*Held off
   after flashing* or not) and the *Drive mode* and *panel* lines of the
   Status tab, then switch Show off.
6. In Comfort, a photo of each theme: is there a black box round the gear,
   is anything shown twice?
7. Online themes (parked, the phone's hotspot on, `mgu-uplink` installed):
   Settings, *Online themes* On. Libraries tab: what does each library say?
   (The My Cluster library should say *2 themes, both already in the car*;
   in the Themes tab, Arrowhead Serif and Chicane should say *Also in My
   Cluster library*.) Themes tab: do themes marked *Not in the car* follow
   the three in the car? Are there buttons on the page (*Install*, *10 back*), or only the
   bar's? Install one from idv7lol.com: does it come on show? Note any
   message as written.
8. Switch the car off and on again without opening the app: does the layout
   come up in Comfort by itself?
9. Settings: *Show on the cluster* Off gives the cluster back to the car at
   any time.
