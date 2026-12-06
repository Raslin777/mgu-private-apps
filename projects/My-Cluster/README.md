# My Cluster (0.1.1)

An iDrive 7 (MGU) head-unit app that draws your own
[idv7lol](https://github.com/ALMSTRA/idv7lol) themes on the instrument
cluster, **only in the driving modes you choose** (Comfort by default), and
serves a small web page on the car's own network to send themes to it from a
phone or PC.

It is a changed copy of the car app of idv7lol 0.2.34 (GPL-3.0-or-later). It
is **not** an idv7lol release, and questions about it do not belong with that
project. `apps/my_cluster/NOTICE` lists what was changed.

**Status: not car-tested.** The app was built and tested on a PC, including
under the head unit's Node 8. It has not run on a car. See
[What is not verified](#what-is-not-verified-on-a-car) and `VALIDATION.md`.

## What is different from idv7lol

| | idv7lol 0.2.34 | My Cluster |
|---|---|---|
| When the layout shows | whenever Show is on | Show on **and** the car in a driving mode that the setting *Show in* allows: Comfort only (default), Comfort and Adaptive, or any mode. In every other mode, and until the car has named its mode, the factory cluster shows |
| Bottom strip of the cluster | covered by the layout by default | the **car's own** by default (the layout leaves it free: no black boxes); *Bottom strip: covered by the layout* is the other choice |
| Getting themes onto the car | its online store, or a USB stick | the **theme page** (below), which takes a theme file as the Studio saves it (`.idv7theme`) or a compiled one (`.idv7pkg`), or a USB stick. No store, and the app asks for no internet |
| Themes that come with it | sixteen | four: idv7lol's Night Minimal and three made for this app (below). The package is 2.7 MB, of which 1.5 MB is those three themes' pictures |
| Runs | while Show is on | starts with the head unit, so the layout comes up without opening the app |
| Engine unit | asked for boost and fuel percentage over the diagnostic link | **not asked** unless the setting *Boost and fuel % from the engine unit* is switched on (read-only requests when it is) |
| Clock in a theme | a time zone picked from a list | the **car's own clock** by default; a fixed offset or one of idv7lol's listed zones are the other choices |

Everything else is idv7lol's: the theme format, the theme check, the engine
that draws the layers, the units, the palettes.

## What it needs on the car

- iDrive 7 (MGU) with **MGU Store**.
- **Cluster renderer** (`cluster-render` 0.8.7 or newer, from
  `robertnisipeanu/idrive-apps`), installed through MGU Store. It is the
  service that draws on the cluster; My Cluster only tells it what to draw.
  Whether it draws on a given cluster is decided by that service.
- The store's deploy tool `mgu-deploy` 0.8.27 or newer (the catalog asks for
  it, as idv7lol's does).

If idv7lol itself is also installed, switch its **Show** off (or remove it):
two apps drawing on the cluster at once is not something either was made for.

## Install

Through **MGU Store**: add `Raslin777/mgu-private-apps` as a GitHub source,
select **Releases**, refresh, and install **My Cluster 0.1.1** (or use the
`catalog.json` attached to the release `my-cluster-v0.1.1`).

Then open the app once and go to **Settings**:

1. **Show on the cluster**: On. (It is off after the install.)
2. **Show in**: leave on *Comfort only*, or pick another choice.

## Use

The app's page on the central display has seven tabs and five buttons.

| Button | What it does |
|---|---|
| Show | switches the layout on or off (the same as the setting) |
| Theme | the next theme |
| Theme page | switches the theme page on, and off again |
| Page | the next tab (where the tabs cannot be tapped) |
| Settings | all settings |

The **Themes** tab shows the theme on show with its state: *On the cluster*,
*Hidden: the car is in Sport*, *Hidden: no driving mode yet*, *Off*, and so
on, with the reason underneath. The **Data**, **Status**, **Signals** and
**Renderer** tabs show what the app reads and what the render service says.

### The themes that come with it

| Theme | |
|---|---|
| Night Minimal | idv7lol's own: a thin rev arc over a large speed. Three palettes |
| Arrowhead Serif | two large arrows at the edges of the display, silver rails, the speed in serif numerals between them |
| Chicane | a blue bracket for the speed and a red one for the revs; a wide band inside each fills with the value |
| Red Team | red on black: two six-sided dials with glowing needles, a red dragon over circuit traces in the middle |

Pick one with the setting *Theme*, with the Theme button or on the theme
page. The last three were made for the cluster of a 2020 7 Series (G11/G12)
with US units: mph, miles, degrees F and mpg are written into them, so the
*Units* setting does not change their scales. Each was drawn after a picture
its author chose, all of its artwork drawn anew for the theme. Their numbers other than the large speed are in the
car's plain typeface, the only one the car writes live text in, and the gear
is the car's own display. **None of them has been seen on a real cluster.**

Their sources are the three files in `themes/`, as idv7lol Studio saves
them; open one there to change it, and send the changed file through the
theme page (it then shows next to the one that came with the app). In the
app their pictures stay packed, 1.5 MB for all three, and take no room in
the app's data folder. A theme you send is unpacked there instead: about
4 MB for a theme with as many pictures as these.

### Your own themes

A theme is made in **idv7lol Studio**, which saves it as a `.idv7theme`
file. The car app draws the compiled form of a theme, a `.idv7pkg` file. You
do not have to compile it yourself: **the theme page takes the `.idv7theme`
file as it is** and compiles it in the browser of the phone or PC before it
is sent, with idv7lol's own compiler (the one the Studio uses under *Build &
Deploy*). A `.idv7pkg` the Studio saved (*Build & Deploy*, then *Compile
theme*) is taken as well. Either way the app checks what arrives the way
idv7lol does and refuses a theme that does not pass, with the reason.

**With the theme page** (parked):

1. Press **Theme page**. The tab shows an address, a QR code and a six-digit
   code.
2. Join the car's Wi-Fi hotspot with a phone or PC and open the address (or
   scan the code).
3. Enter the code if the page asks for it.
4. Choose the theme's file (`.idv7theme` or `.idv7pkg`) and send it. A
   `.idv7theme` is compiled on the phone or PC first, which takes a moment;
   if the theme has a fault, the page says what the Studio's check says. The
   page lists the themes on the car; pick the one to show, or remove one you
   sent.
5. Press **Theme page** again to switch the page off. It also switches
   itself off after 15 minutes without use.

The page is plain HTTP on the car's own network, behind the code. It takes
changes only while the car stands still, takes a theme of up to 32 MiB
compiled, and sends nothing anywhere: it has no connection out of the car.
The compiler runs in the browser that opened the page, not on the head unit,
and reads only the pictures inside the theme file.

**With a USB stick**: copy `.idv7pkg` files to a folder `idv7lol/themes` on
the stick and plug it in. That is idv7lol's own way and still works. A stick
takes compiled themes only: compile in the Studio, or on a PC with
`node .cache/compiler/compile-theme.cjs my-theme.idv7theme --out <folder>`
(after a build of this project).

Themes you send stay on the head unit (at most 20) until you remove them with
the page or with the setting *Theme on show (sent or from USB)*.

## Settings

| Setting | Default | |
|---|---|---|
| Show on the cluster | Off | the main switch |
| Show in | Comfort only | Comfort only, Comfort and Adaptive, Any driving mode |
| Theme | Night Minimal | the four themes that come with the app; sent themes are picked with the Theme button or the theme page |
| Palette | Automatic | Automatic takes the theme's palette for the driving mode; or one fixed palette of the theme |
| Theme on show (sent or from USB) | Keep | Remove deletes the theme on show from the head unit |
| Bottom strip | The car's own | or covered by the layout |
| Units | Auto | Auto follows the car's own units |
| Start-up sweep | On | |
| Map in the theme | On | for themes with a map window |
| Texts drawn by the renderer | Off | |
| Boost and fuel % from the engine unit | Off | On asks the engine unit over the diagnostic link (read-only requests) |
| Time zone | The car's clock | or a fixed offset from UTC, or one of idv7lol's listed zones |
| Demo data | Auto | made-up values until the car answers; they never go to the cluster by themselves |
| Fuel tank size | 0 (not set) | for themes that show litres |

## Read only

The app reads signals the head unit already offers and watches them. It sets
nothing on the car. With *Boost and fuel % from the engine unit* on, it sends
read requests to the engine unit through the head unit's diagnostic relay,
with the kit's read-only filter in front; with it off (the default) nothing
is sent there at all. Drawing on the cluster goes through Cluster renderer;
switching Show off, leaving the allowed driving mode, the kit's *Stop all*,
or removing the app gives the cluster back to the car.

Factory warnings and the car's own tell-tales are the car's. Keep them in
view; do not cover the bottom strip unless your theme was made for it.

## What is not verified on a car

Nothing here has run on a car. In particular:

- whether the head unit **starts the app by itself** and the layout comes up
  without opening the app (the package asks for it the way the kit's builder
  writes it; if it does not, open the app once after the car starts);
- what the car **sends for the driving mode** in each mode. The rule uses
  idv7lol's decoder as it is. If the mode never arrives, the layout stays
  hidden (the Themes tab says *Hidden: no driving mode yet*); *Show in: Any
  driving mode* shows it regardless;
- whether **Cluster renderer** draws the whole panel on a given cluster;
- how the three themes made for this app look on a real cluster. How the
  car lays see-through pictures over gauges, the picture needles of Red
  Team and the speed numerals switched by rule are known from idv7lol's
  source and its compiler only;
- whether a phone on the car's **hotspot reaches the theme page**, and the
  page in a real phone browser (it was driven in a desktop browser at phone
  width), including compiling a theme file there;
- whether MGU Store accepts the catalog's `requires` on components from other
  sources;
- the car's clock as the source of the time zone.

## Build and test

```
npm ci --ignore-scripts --prefix tools/compiler   # once: the two libraries the compiler's build needs
node --test tests/*.test.cjs      # 66 tests; the package and compiler tests need a build
node tools/check-node8.cjs        # the app's modules and four passes under Node 8.16.2
python tools/build.py             # dist/my_cluster@0.1.1.tgz, without BMW's SDK
node tools/preview.cjs            # simulated pictures of the app's page (preview/)
node tools/demo.cjs               # the theme page on this PC, to look at in a browser
node .cache/compiler/compile-theme.cjs <theme.idv7theme> --out <folder>   # compile a theme file on this PC
node tools/check-package.cjs <file.idv7pkg>   # would the app take this compiled theme?
python tools/catalog.py --base-url https://github.com/Raslin777/mgu-private-apps/releases/download/my-cluster-v0.1.1
```

`tools/build.py` fetches the app kit from idv7lol's repository at one fixed
commit (the commit the unchanged modules are from), takes BMW's SDK out of
the kit's build steps, and leaves the kit's translation tables and its
dictionary of log words (both made for all of the kit's apps) out of the
package. BMW's `oap-sdk` is neither in this repository nor in the package:
the head unit has its own.

From the same commit it takes idv7lol's theme compiler (four packages of
TypeScript) and makes it into the one file the theme page hands to a browser
(`page_compiler.js` in the package; `tools/compiler` holds the few lines
around it). That step uses esbuild 0.28.2 and zod 4.6.7, the versions
idv7lol's own lock file names, pinned in `tools/compiler/package-lock.json`
and installed without install scripts. Neither the compiler's source nor
those libraries are kept in this repository.

With the same compiler the build makes the three themes in `themes/` into
the form the app draws: each is compiled, put through the check a theme
sent to the app goes through, and written as a theme module and one file of
packed pictures (`tools/builtin-themes.cjs`; `apps/my_cluster/pictures.js`
reads that file on the head unit). A theme with a compiler warning stops
the build.

## Licence

GPL-3.0-or-later, as idv7lol. The three theme files in `themes/` are under
CC BY 4.0, as each file says. See `LICENSE`, `NOTICE.md` and
`apps/my_cluster/NOTICE` (which goes into the package). Not affiliated with,
endorsed by or supported by BMW AG or by the idv7lol project.
