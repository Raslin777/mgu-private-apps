# Validation: My Cluster 0.1.0

**Nothing here has run on a car.** Everything below was checked on a PC,
against stand-ins for the car's signals, for the render service and for the
kit's start-up. The stand-ins can only be as right as the reading of the
code they stand in for.

## Checked on a PC

| Check | Result |
|---|---|
| `node --test tests/*.test.cjs` | 51 tests pass |
| `node tools/check-node8.cjs` (Node 8.16.2, the head unit's version) | all 20 app modules compile; the theme page pass, the core pass and the page pass succeed |
| `python tools/build.py` | `my_cluster@0.1.0.tgz`, 1.1 MB packed, about 3 MB unpacked; every packaged script passes `node --check`; no `node_modules`, no BMW SDK, none of the kit's translation tables, nor its dictionary of log words |
| `node tools/preview.cjs` | the built app's entry file starts on stand-ins and draws its eight screens |

What the tests cover:

- **The driving-mode rule** (`mode.js`, 7 tests): Comfort only shows in
  Comfort and nowhere else; a car that has not named its mode is in no mode;
  *Comfort and Adaptive* adds Adaptive only; *Any driving mode* shows always;
  an unknown setting counts as Comfort only; idv7lol's decoder gives the
  values the rule uses.
- **The core** (`core.js`, 17 tests): off by default; with Show on the
  layout goes up in Comfort, down in Sport, Sport Plus, Eco Pro and Adaptive
  and up again in Comfort; the setting widens it; the kit's *Stop all* takes
  it down; the bottom strip is left to the car by default; the clock follows
  the car's clock; a theme sent to the app is checked, stored, listed, chosen,
  drawn and removed; a package made for a newer idv7lol is refused with the
  reason, as are a file that is no package, one that is too large and one
  that is cut off; nothing changes while the car moves; a whole theme over
  HTTP through the real page code.
- **The theme page** (`upload.js`, 12 tests): the page is one
  self-contained document with strict headers; nothing works without the
  code from the car screen, and wrong codes lock pairing; a file arrives
  whole; one file at a time; what is not a compiled theme is turned down with
  the reason; nothing is taken while the car says no or there is no room; a
  file that stops half way is dropped; choosing and removing; off means off,
  and the page switches itself off when unused; what the car screen shows;
  file names.
- **The engine unit** (`vehicle.js`, 4 tests): by default no diagnostic link
  is opened and nothing is asked; with the setting on it is asked, read
  only; switching it off stops it; the driving mode the car names reaches
  the app.
- **The page** (`page.js`, 6 tests): the tabs; what the status says in each
  state; the Theme page tab off and on; the Themes tab.
- **The package** (5 tests): it is this app and version; it starts with the
  head unit and asks for no internet; it holds the current source, the
  licences and the notice; it leaves out the SDK, the kit's translation
  tables and dictionary of log words, the store and every theme but Night
  Minimal; the settings it comes with;
  every signal it takes from the car is read or watched only.

No test reaches the network beyond this PC's own loopback address, and none
reaches a car.

## Read, not run

- idv7lol's `main.js`, `page.js`, `usb_themes.js`, `vehicle.js`, `app.json`
  and `NOTICE`, and the `build()` step of the kit's builder, were read in
  full before they were changed or used.
- The rest of idv7lol's app (the drawing engine, the renderer client, the
  shaders) and the kit's runtime were searched for network, process and file
  access rather than read line by line. Found: connections to unix sockets
  only (the render service, the kit's own renderer), no other program
  started, and a read-only filter in front of the diagnostic link.

## Not verified on a car

| Question | What happens if the answer is no |
|---|---|
| Does the head unit start the app by itself (`mguAppStartType: autostart`)? | the layout comes up only after the app was opened once since the car started |
| Does the car send its driving mode the way idv7lol's decoder expects, in every mode? | the layout stays hidden and the Themes tab says *Hidden: no driving mode yet*; *Show in: Any driving mode* shows it regardless |
| Does Cluster renderer draw the whole panel on this cluster? | the Themes tab says *Renderer not connected* or *Layout failed*; the factory cluster stays |
| Does leaving the bottom strip to the car look right with a given theme? | set *Bottom strip* to *Covered by the layout* |
| Does a phone on the car's hotspot reach the theme page? | use a USB stick (`idv7lol/themes`) |
| Does the page work in a phone's browser? | it was driven over HTTP on a PC, not looked at on a phone |
| Does MGU Store accept `requires` on `cluster-render` and `mgu-deploy` from other sources? | install Cluster renderer first, by hand |
| Does the car's clock give the right time zone? | set *Time zone* to *Fixed offset* |
| How much room do sent themes take on the head unit? | the app allows itself 50 MB and at most 20 themes |

## First run on a car

1. Parked. Install Cluster renderer, then My Cluster.
2. If idv7lol is installed, switch its Show off.
3. Open My Cluster. Settings: *Show on the cluster* On. Leave *Show in* on
   *Comfort only*.
4. In Comfort the cluster should change to Night Minimal and the Themes tab
   should say *On the cluster*. If it says *Hidden: no driving mode yet*, the
   car's driving mode is not arriving: note what the Status tab's *Drive
   mode* line says.
5. Switch to Sport: the factory cluster should come back within a second or
   two, and the tab should say *Hidden: the car is in Sport*. Back to
   Comfort: the layout should return.
6. Press **Theme page**, join the hotspot with a phone, open the address,
   send one `.idv7pkg`, pick it. Press **Theme page** again to switch it off.
7. Switch the car off and on again without opening the app: does the layout
   come up in Comfort by itself?
8. Settings: *Show on the cluster* Off gives the cluster back to the car at
   any time.
