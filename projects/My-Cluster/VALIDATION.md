# Validation: My Cluster 0.1.1

**Nothing here has run on a car.** Everything below was checked on a PC,
against stand-ins for the car's signals, for the render service and for the
kit's start-up. The stand-ins can only be as right as the reading of the
code they stand in for.

## Checked on a PC

| Check | Result |
|---|---|
| `node --test tests/*.test.cjs` | 66 tests pass |
| `node tools/check-node8.cjs` (Node 8.16.2, the head unit's version) | all 21 app modules compile; the theme page pass, the core pass, the page pass and the built-in themes pass succeed |
| `python tools/build.py` | `my_cluster@0.1.1.tgz`, 2.7 MB packed, about 4.8 MB unpacked; every packaged script passes `node --check`; no `node_modules`, no BMW SDK, none of the kit's translation tables, nor its dictionary of log words |
| `node tools/preview.cjs` | the built app's entry file starts on stand-ins and draws its eight screens |

What the tests cover:

- **The driving-mode rule** (`mode.js`, 7 tests): Comfort only shows in
  Comfort and nowhere else; a car that has not named its mode is in no mode;
  *Comfort and Adaptive* adds Adaptive only; *Any driving mode* shows always;
  an unknown setting counts as Comfort only; idv7lol's decoder gives the
  values the rule uses.
- **The core** (`core.js`, 18 tests): off by default; with Show on the
  layout goes up in Comfort, down in Sport, Sport Plus, Eco Pro and Adaptive
  and up again in Comfort; the setting widens it; the kit's *Stop all* takes
  it down; the bottom strip is left to the car by default; the clock follows
  the car's clock; a theme sent to the app is checked, stored, listed, chosen,
  drawn and removed; a package made for a newer idv7lol is refused with the
  reason, as are a file that is no package, one that is too large and one
  that is cut off; nothing changes while the car moves; a whole theme over
  HTTP through the real page code; a theme whose files are not there leaves
  the theme on show as it is.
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
- **The engine unit** (`vehicle.js`, 4 tests): by default no diagnostic link
  is opened and nothing is asked; with the setting on it is asked, read
  only; switching it off stops it; the driving mode the car names reaches
  the app.
- **The page** (`page.js`, 6 tests): the tabs; what the status says in each
  state; the Theme page tab off and on; the Themes tab.
- **The package** (8 tests): it is this app and version; it starts with the
  head unit and asks for no internet; it holds the current source, the
  licences and the notice; it leaves out the SDK, the kit's translation
  tables and dictionary of log words, the store and every theme but the
  four that come with it; each of the three themes made for this app is,
  layer for layer and picture for picture, what the theme page would take
  from its file in `themes/`; each of the four goes on the cluster of the
  stand-in car with all its layers, the engine takes every picture from the
  theme's picture file, nothing is logged as wrong and nothing is written
  to the data folder; it holds the compiler for the theme page, made by the
  build; the settings it comes with;
  every signal it takes from the car is read or watched only.

No test reaches the network beyond this PC's own loopback address, and none
reaches a car.

## The three themes made for this app

- Each compiles with idv7lol's compiler with no error and no warning (38,
  48 and 47 layers), and the build stops if one does not.
- Two of them are byte for byte the files idv7lol Studio 0.2.0-beta.7
  saved. The third, Red Team, is the Studio's file with one picture layer
  pointed at another picture inside the same file, and two pictures that
  no layer uses taken out.
- Under Node 8.16.2 each of the four themes is started from the built app's
  own files and put on the stand-in cluster in Comfort; the 70 picture
  layers of the three unpack to 12.8 MiB of pixels, each at the size its
  layer needs.
- **Not seen:** any of them on a real cluster, or in the Studio's own
  preview as built here. The stand-in for the render service counts calls;
  it draws nothing.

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
| Does the car send its driving mode the way idv7lol's decoder expects, in every mode? | the layout stays hidden and the Themes tab says *Hidden: no driving mode yet*; *Show in: Any driving mode* shows it regardless |
| Does Cluster renderer draw the whole panel on this cluster? | the Themes tab says *Renderer not connected* or *Layout failed*; the factory cluster stays |
| Does leaving the bottom strip to the car look right with a given theme? | set *Bottom strip* to *Covered by the layout* |
| Do the three themes made for this app look on the cluster as they were drawn (see-through pictures over gauges, Red Team's needles, the speed numerals)? | choose Night Minimal, or change the theme's file in `themes/` with idv7lol Studio and send it through the theme page |
| Does unpacking a theme's pictures hold up the head unit when the theme is chosen (about 4 MB a theme, a few ms on a PC)? | the layout comes up a moment later; Night Minimal has no pictures |
| Does a phone on the car's hotspot reach the theme page? | use a USB stick (`idv7lol/themes`) |
| Does the page work in a phone's browser? | it was driven in a desktop browser at phone width, not on a phone |
| Does a phone's browser compile a theme file (Safari on an iPhone, Chrome on Android)? | send the compiled theme instead: the `.idv7pkg` from the Studio (*Build & Deploy*, *Compile theme*) or from `compile-theme.cjs` on a PC |
| Does MGU Store accept `requires` on `cluster-render` and `mgu-deploy` from other sources? | install Cluster renderer first, by hand |
| Does the car's clock give the right time zone? | set *Time zone* to *Fixed offset* |
| How much room do sent themes take on the head unit? | the app allows itself 50 MB and at most 20 themes |

## First run on a car

1. Parked. Install Cluster renderer, then My Cluster.
2. If idv7lol is installed, switch its Show off.
3. Open My Cluster. Settings: *Show on the cluster* On. Leave *Show in* on
   *Comfort only*.
4. In Comfort the cluster should change to Night Minimal and the Themes tab
   should say *On the cluster*. Then choose Arrowhead Serif, Chicane and Red
   Team in turn (setting *Theme*) and look at each. If it says *Hidden: no driving mode yet*, the
   car's driving mode is not arriving: note what the Status tab's *Drive
   mode* line says.
5. Switch to Sport: the factory cluster should come back within a second or
   two, and the tab should say *Hidden: the car is in Sport*. Back to
   Comfort: the layout should return.
6. Press **Theme page**, join the hotspot with a phone, open the address,
   send one theme file (`.idv7theme` or `.idv7pkg`), pick it. Press **Theme
   page** again to switch it off.
7. Switch the car off and on again without opening the app: does the layout
   come up in Comfort by itself?
8. Settings: *Show on the cluster* Off gives the cluster back to the car at
   any time.
