# My Cluster (0.2.6)

An iDrive 7 (MGU) head-unit app that draws your own
[idv7lol](https://github.com/ALMSTRA/idv7lol) themes on the instrument
cluster, **only in the driving modes you choose** (Comfort by default), since
0.2.2 with **a theme of its own or Off for each driving mode**. More
themes come **from online libraries**, picked and installed in the app
itself (see [Online themes](#online-themes)), or from a small web page the
app serves on the car's own network (which the one car it was tried on does
not let a phone reach: see [Your own themes](#your-own-themes)).

It is a changed copy of the car app of idv7lol 0.2.34 (GPL-3.0-or-later). It
is **not** an idv7lol release, and questions about it do not belong with that
project. `apps/my_cluster/NOTICE` lists what was changed.

**Status: 0.2.6 is not car-tested.** Version 0.1.1 ran on one car on
2026-12-05: it drew its themes on the cluster and followed the driving mode,
and two faults showed (below). 0.1.2 changed both; 0.2.0 adds online themes,
0.2.1 says where a library's themes are when the car has them already,
0.2.2 adds a theme per driving mode, theme options and the Check Control area,
0.2.3 moves animated pictures on the car itself (they stood still on the G12),
0.2.4 keeps a sent or downloaded theme as the Theme after a restart,
0.2.5 adds Delete for each sent or downloaded theme in the Themes tab,
0.2.6 keeps a theme's pictures packed (an install failed for want of room)
and shows how much room there is.
These were built and tested on a PC only, including under the head unit's
Node 8. See [What a car has shown](#what-a-car-has-shown),
[What is not verified](#what-is-not-verified-on-a-car) and `VALIDATION.md`.

## Changes in 0.2.6

- **A theme installs again when the room for the app is used up.** On the
  owner's G12, Install of Code Rain 1.6.1 failed with *the app cannot write
  to its data folder (Unknown system error -122)*. Error 122 on the head unit
  is EDQUOT: the app manager gives each app only so much room on the head
  unit (a disk quota), and My Cluster had used all of it. A theme that was
  sent or downloaded kept every picture unpacked, as many bytes as it has
  pixels: Code Rain alone took 11 MB, the eight themes of the My Cluster
  library 46 MB. An update also needed room for a second copy while it was
  written, and a failed install left its half copy behind.
  Since 0.2.6 a theme's pictures are packed in one file in its folder, as
  the three themes that come with the app have always kept theirs: Code Rain
  takes 1.7 MB, the eight 5.8 MB. The themes already in the car are packed
  one at a time from a little after the app starts, only while the car
  stands still; each picture is read back and compared before the loose
  copy goes. What a failed install left is removed at the start. When an
  install still finds no room, the themes not packed yet are packed at once
  and the install is tried again. If there is still no room, the Themes tab
  says so in words (*My Cluster has used all the room the head unit gives
  it (disk quota). Delete a theme you do not use (Themes tab, Delete), then
  try again.*), and the copy already in the car stays as it was.
- **How much room there is.** The Status tab has a *Storage* line: the head
  unit's free space, My Cluster's own room (used, allowed and left), and
  what its data folder and themes take. Settings has a *Storage* row with
  the short version; pressing it asks again. In the Themes tab a theme on
  offer shows the room left next to its size, and a theme in the car that
  was sent or downloaded shows what it takes (what Delete gives back). To
  read the two numbers the app asks the head unit's own `df` and `quota`, by
  name, with fixed arguments and no shell, in the background with a 4 s
  limit; both only read. It runs no other program. A head unit without one
  of them shows that number as not shown.

## Changes in 0.2.5

- **Delete in the Themes tab.** A theme in the car that was sent or
  downloaded has a red **Delete** button under the theme after it, while it
  is in the middle of the tab. Press it, then **Yes, delete**: the theme
  leaves the head unit. Theme (or a swipe) before the second press leaves it
  where it is. The three themes that come with the app have no Delete. The
  Theme setting goes to Night Minimal if it had the deleted theme, and a
  driving mode that had it shows the Theme setting's theme. The button is
  on the page where the kit draws the screen; on a screen the car draws by
  itself, *Theme on show (sent or downloaded)* in Settings removes the theme
  on show, as before.

## Changes in 0.2.4

- **The theme picked last comes back after a restart.** On the owner's G12 a
  theme that was sent or downloaded (Code Rain, for one) did not come back
  after the car was switched off and on. The Theme setting was drawn by the
  app kit: on the head unit's own settings screen as a drop-down whose rows
  are fixed when the app is built, which are only the three themes that come
  with the app. With another theme picked, the kit set that drop-down to its
  first row, Night Minimal, at every start, and the car can take that as a
  choice. Since 0.2.4 the kit no longer draws the setting: **Settings > Theme**
  is a row of the app's own at the bottom of Settings, next to *Theme per
  driving mode*, and lists every theme in the car by its name. A change of
  the setting, and the theme it holds when the app starts, go to the log
  (Settings > QR log). Not seen on the car yet: whether the head unit's
  drop-down was what changed it there is still to be confirmed.

## Changes in 0.2.3

- **Animated pictures move.** On the owner's G12 every animated picture of a
  theme stood on its first frame (Code Rain's rain, for one): the engine handed each one to the renderer as a looping animation
  (cluster-render's `animate`), and on that car the loop never played, while
  needles and bars, whose values the engine sends itself, moved. Since 0.2.3
  the engine steps the frames itself: each tick it works out the frame each
  animated picture is on and sends it when it changed, as it sends a needle's
  angle. Speed-tied animations (faster with the speed or the revs) go on from
  where they are at the new speed. The shift lights' flash and the start-up
  sweep are stepped the same way. Rotation and scale tracks of a component
  are still left to the renderer.

## Changes in 0.2.2

As idv7lol's car app 0.2.35 has them (its kit and theme compiler are now
taken at idv7lol commit `6ea6e49`, release 0.2.2):

- **A theme, or Off, for each driving mode.** Settings, at the bottom:
  *Theme per driving mode* lists Comfort, Adaptive, Sport, Sport Plus,
  Eco Pro and Track. Each takes *Off (factory cluster)*, *Same as Theme*
  or any theme in the car, also one sent or downloaded. Off takes the
  layout down at once (some clusters' M Sport display flashes with a layout
  on it); a change from one theme to another, while a layout is on the
  cluster, waits until the new mode has held 6 s, at most one every 20 s.
  The setting *Show in* of earlier versions is gone from the list: modes
  not set yet start from it (Comfort only by default, so after the update
  nothing changes until a mode is set).
- **Options inside a theme and readout slots.** A theme made with idv7lol
  Studio 0.2.2 can offer choices (colours, which reading goes in a panel).
  Settings, *Theme options*: the options of the theme on show. A choice
  draws the layout again once. A theme without options says *None in this
  theme*.
- **BMW's Check Control pop-ups.** While the cluster lists a new Check
  Control message (`KombiIF` `statusMenuCCMessage`), a cut-out keeps the
  pop-up's area (740, 570, 580 x 150, from another project's photo) free of
  the layout, so the pop-up shows; it closes after the message. Needs
  cluster-render 0.8.15 or newer; Settings, *Check Control pop-ups*, can
  switch it off.

## Changes in 0.2.1

- **A library's themes that are in the car already are named, not left
  out without a word.** The Themes tab offers only themes the car does not
  have, so a library that lists only themes the car has (the My Cluster
  library lists Arrowhead Serif and Chicane, which come with the app)
  seemed to offer nothing although the Libraries tab counted its themes.
  Now the Libraries tab says how many of a library's themes are in the car
  already (*2 themes, both already in the car*), and the Themes tab marks a
  theme of the car that a library lists too: *Also in My Cluster library*.

## Changes in 0.2.0

- **Online themes.** With *Settings > Online themes* on, internet in the car
  and the car parked, the Themes tab shows the themes of the libraries after
  the ones in the car, and installs the one you pick. It is off until you
  switch it on. Three kinds of library are read:
  the **My Cluster library** (a public repository on GitHub, its list
  signed), **libraries you add** by their GitHub name, and **idv7lol.com**,
  the original project's own store.
- **A Libraries tab**: the libraries with what each one lists, *Add a
  library*, *Remove*, and idv7lol.com's code for a phone.
- **Themes no longer come from a USB stick.** The app does not look at
  sticks any more. See [Your own themes](#your-own-themes) for what that
  means for a theme that is not public.
- The app now asks the head unit for internet (`mguInternet`), which 0.1.x
  did not.

## Changes in 0.1.2

- **The driving mode is read from the car's driving-mode message only.**
  0.1.1 (like idv7lol 0.2.34) also asked the car's sport display for the mode
  when the mode had not changed for a minute, and read "Sport" out of the
  names of that display's fields. After a minute or so in any mode the app
  said *Sport*, and with *Show in: Comfort only* the layout went away.
- **The layout no longer fights the cluster.** If the cluster takes the
  layout off the screen five times within five seconds, the app takes it
  down and leaves it down for five minutes, then tries once more. If it
  flashes again at that try, it stays down until the driving mode or *Show
  in* changes, Show is pressed or a theme is picked. The Themes tab then
  says *Held off after flashing*. This is for a cluster display that does
  not take a layout at all (below: the M Sport display).
- **Red Team does not come with the app any more.** 0.1.1 brought it as a
  changed copy of its author's file; its author wants it as made. If it was
  the chosen theme, the app shows Night Minimal until another is picked.
- The package is 1.8 MB (0.1.1: 2.7 MB).

## What is different from idv7lol

| | idv7lol 0.2.34 | My Cluster |
|---|---|---|
| When the layout shows | whenever Show is on (0.2.35: a theme or BMW original per mode, after the mode holds 6 s) | Show on **and** the car in a driving mode whose choice under *Theme per driving mode* is a theme (Comfort only at first). A mode set to Off shows the factory cluster at once, without waiting; so does a car that has not named its mode |
| Bottom strip of the cluster | covered by the layout by default | the **car's own** by default (the layout leaves it free: no black boxes); *Bottom strip: covered by the layout* is the other choice |
| Getting themes onto the car | its online store (idv7lol.com), or a USB stick | **online libraries**: the My Cluster library, libraries you add by their GitHub name, and idv7lol.com, all in one list in the Themes tab; or the **theme page** (below), which takes a theme file as the Studio saves it (`.idv7theme`) or a compiled one (`.idv7pkg`) where the head unit lets a phone reach it. No USB stick |
| Themes that come with it | sixteen | three: idv7lol's Night Minimal and two made for this app (below). The package is 1.8 MB, of which 0.6 MB is those two themes' pictures |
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
- For online themes only: **`mgu-uplink`** from MGU Store and a phone
  hotspot, which is how an app on the head unit gets internet. Without them
  the app says *No internet* and everything else works as before.

If idv7lol itself is also installed, switch its **Show** off (or remove it):
two apps drawing on the cluster at once is not something either was made for.

## Install

Through **MGU Store**: add `Raslin777/mgu-private-apps` as a GitHub source,
select **Releases**, refresh, and install **My Cluster 0.2.6** (or use the
`catalog.json` attached to the release `my-cluster-v0.2.6`).

Then open the app once and go to **Settings**:

1. **Show on the cluster**: On. (It is off after the install.)
2. **Theme per driving mode** (at the bottom of Settings): Comfort shows
   the Theme setting's theme; give Adaptive or another mode a theme of its
   own, or leave it Off.

## Use

The app's page on the central display has eight tabs and five buttons.

| Button | What it does |
|---|---|
| Show | switches the layout on or off (the same as the setting) |
| Theme | the next theme: first the ones in the car, then the ones on offer online |
| Theme page | switches the theme page on, and off again. While a theme that is not in the car is in the middle of the Themes tab, this button is **Install** |
| Page | the next tab (where the tabs cannot be tapped) |
| Settings | all settings |

The **Themes** tab shows the theme on show with its state: *On the cluster*,
*Hidden: the car is in Sport*, *Hidden: no driving mode yet*, *Held off
after flashing*, *Off*, and so on, with the reason underneath. A theme that
is on offer online is marked *Not in the car* and says where it is from.
A theme in the car that was sent or downloaded has **Delete** (press it
twice) under the theme after it.
The **Libraries** tab lists where themes come from. The **Data**,
**Status**, **Signals** and **Renderer** tabs show what the app reads and
what the render service says.

### Online themes

Off until you turn on *Settings > Online themes*. Then, while the car is
parked and the Themes or the Libraries tab is open, the app reads the list
of each library and shows their themes in the Themes tab, after the ones in
the car: a sketch of the theme, its name, author, version and size, and the
library it is from.

- **Install** asks once more (*Yes, install*), fetches the theme, checks it
  and puts it on show. Driving off or switching Online themes off ends a
  download. A theme the app already has, and the three that come with it,
  are not offered again; another version of one in the car is offered as
  such.
- Where the list is long, *10 back* and *10 ahead* skip through it, and the
  button under the left neighbour jumps to the next library (on a screen the
  car draws by itself there are only the bar's buttons: Theme and Install).
- **The My Cluster library** is a public repository on GitHub,
  [Raslin777/Cluster-Github-Themes](https://github.com/Raslin777/Cluster-Github-Themes)
  ([gallery](https://raslin777.github.io/Cluster-Github-Themes/)), with a
  list signed by its owner's key. The app is built with the public half of
  that key, takes the list only with a good signature, and never an older one
  than it saw last. A theme gets there by pull request and the owner's merge;
  the library's README says how. *On the day of this version the library
  holds the two themes that also come with the app, so the app has nothing to
  offer from it until another theme is merged there.*
- **Libraries you add**: Libraries tab, *Add a library*, then the name of a
  public GitHub repository as `owner/repository` (five at most). Its themes
  are marked *a library you added: nobody checked it*, because nobody signs
  its list. *Remove* takes the library off the list and leaves its themes in
  the car.
- **idv7lol.com**, the store of the project this app is made from. Its list
  is signed with idv7lol's key, which the app checks. The Libraries tab also
  shows a code to scan with a phone: on the site's page for your car, pick a
  theme and send it, and the app installs it while it is open. That site
  belongs to idv7lol's author, not to this app: whether it keeps serving a
  changed copy of its app is its author's choice, and themes there are made
  for idv7lol itself.

Every theme, whichever library it is from, is taken only when its size and
checksum are the ones its list names, and is then put through the same check
as a theme sent to the theme page. A theme is data for the app's own drawing
code; it brings no program.

**What leaves the car.** Requests for files, and nothing about the car in
them: no vehicle number, no position, no signal. GitHub
(`raw.githubusercontent.com`) and idv7lol.com (`www.idv7lol.com`) see the
address of the phone's connection and the app's name and version, as any
web server does. idv7lol.com is also asked, each time the app looks, whether
anything was sent to this car, with a 20-character random code the app made
once (the one in the QR code). With Online themes off the app asks nothing.

**Room and data.** A theme may be 8 MiB compiled at most; its size is shown
before you install it and is what the download costs in mobile data. The
head unit keeps at most 20 themes that were sent or downloaded; one with
many pictures takes about 4 MB there. Delete one in the Themes tab, or
remove the one on show with the setting *Theme on show (sent or downloaded)*.

### The themes that come with it

| Theme | |
|---|---|
| Night Minimal | idv7lol's own: a thin rev arc over a large speed. Three palettes |
| Arrowhead Serif | two large arrows at the edges of the display, silver rails, the speed in serif numerals between them |
| Chicane | a blue bracket for the speed and a red one for the revs; a wide band inside each fills with the value |

Pick one with the setting *Theme*, with the Theme button or on the theme
page. The last two were made for the cluster of a 2020 7 Series (G11/G12)
with US units: mph, miles, degrees F and mpg are written into them, so the
*Units* setting does not change their scales. Each was drawn after a picture
its author chose, all of its artwork drawn anew for the theme. Their numbers other than the large speed are in the
car's plain typeface, the only one the car writes live text in, and the gear
is the car's own display. Chicane has been photographed on a real cluster
once, in Sport (2026-12-05, below); neither has been checked there against
its drawing.

Their sources are the two files in `themes/`, as idv7lol Studio saves
them; open one there to change it, and send the changed file through the
theme page (it then shows next to the one that came with the app). In the
app their pictures stay packed, 0.6 MB for the two, and take no room in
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

**Through a library.** Put the theme file in a library (the My Cluster
library by pull request, or a public repository of your own made from it)
and install it in the car from the Themes tab. Anything in a library is
public.

**Not from a USB stick any more.** 0.1.x took compiled themes from a stick;
0.2.0 does not look at sticks. On a head unit that does not let a phone
reach the theme page, a theme therefore reaches the car only through a
library, which means it is public. A theme that must stay private has no
way into such a car with this version.

**With the theme page** (parked). On the one car this was tried on
(2026-12-05) a phone on the car's hotspot could **not** open the page: the
head unit does not let the page's port through. Where it does:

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

Themes you send or download stay on the head unit (at most 20) until you
delete them in the Themes tab, or remove them with the page or with the
setting *Theme on show (sent or downloaded)*.

## Settings

| Setting | Default | |
|---|---|---|
| Show on the cluster | Off | the main switch |
| Theme (a row at the bottom, since 0.2.4) | Night Minimal | every theme in the car: the three that come with the app and the ones sent or downloaded, by name |
| Theme per driving mode (a row at the bottom) | Comfort: Same as Theme; the other modes Off | for each of Comfort, Adaptive, Sport, Sport Plus, Eco Pro, Track: Off, Same as Theme, or any theme in the car |
| Theme options (a row at the bottom) | the theme's own | the options of the theme on show, if it has any |
| Check Control pop-ups | Keep their area free | or draw the layout there too |
| Palette | Automatic | Automatic takes the theme's palette for the driving mode; or one fixed palette of the theme |
| Online themes | Off | On reads the libraries while the car is parked and a tab that shows their themes is open |
| Theme on show (sent or downloaded) | Keep | Remove deletes the theme on show from the head unit |
| Storage (a row at the bottom, since 0.2.6) | - | not a setting: the room My Cluster has left and the head unit's free space; a press asks again |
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
nothing on the car. With *Online themes* on it fetches files from the
libraries' two hosts and sends nothing about the car ([Online
themes](#online-themes)); with it off (the default) it makes no connection
out of the car. With *Boost and fuel % from the engine unit* on, it sends
read requests to the engine unit through the head unit's diagnostic relay,
with the kit's read-only filter in front; with it off (the default) nothing
is sent there at all. Drawing on the cluster goes through Cluster renderer;
switching Show off, leaving the allowed driving mode, the kit's *Stop all*,
or removing the app gives the cluster back to the car.

Factory warnings and the car's own tell-tales are the car's. Keep them in
view; do not cover the bottom strip unless your theme was made for it.

## What a car has shown

Version 0.1.1 on one 2020 7 Series (G12), 2026-12-05, as its driver reported
it, with two photos of the cluster:

- The app runs, Cluster renderer draws its layout on that cluster, and the
  mode the app names follows the switch between Comfort, Adaptive and Sport.
- **After a few minutes the app said *Sport* in every mode.** The cause was
  found in the code (see [Changes in 0.1.2](#changes-in-012)) and is changed
  there. Not yet seen gone on the car.
- **With the car in Sport the cluster flashed** between its own Sport
  display and the theme, several times a second. It goes with the display,
  not with the app's reading of the mode: that cluster has a standard
  display and an **M Sport display**, the layout stays on the standard one
  and flashes whenever the M Sport one is up. Why that display does not
  keep a layout is not known; nothing in the app asks for the screen again
  and again (it waits 1.2 s before it draws, and does not contend for the
  slot). So a layout must not be asked for there. With *Show in: Comfort
  only* (the default) 0.1.2 does not ask for it in Sport; with a wider
  setting it flashes, and the app then takes it down as written above.
  Neither has been seen on the car yet.
- One photo, taken in Sport, shows the car's own Sport instruments inside
  the theme, a black box round the gear and the range, time and temperature
  twice. A theme made for Comfort is not expected to fit the Sport display;
  what it looks like in Comfort was not photographed.
- A phone on the car's hotspot could not open the theme page.

## What is not verified on a car

None of 0.1.2, 0.2.0 and 0.2.1 has run on a car as far as these notes go. In particular:

- **online themes as a whole**: whether the head unit gives this app
  internet through `mgu-uplink` and a phone hotspot (the package asks for it
  the way the kit's builder writes it), how long a list or a theme takes
  over a phone's connection, and how the Themes tab handles on the car's
  screen with a long list. On a PC (2026-12-06) the app's own request code,
  under the head unit's Node 8 and with the certificates it brings, fetched
  a file from GitHub's file host and read idv7lol.com's list: 79 themes,
  signed, all 79 pass the app's check of a list. No theme was installed from
  either;
- whether **idv7lol.com answers this app** as it answered that check, which
  named itself differently. Its author can change or close it at any time;
- the **My Cluster library** from a car: on a PC, once (2026-12-06), the
  app's own request and checks read its signed list with the key built in,
  and both of its themes, from GitHub. No car has read it, and no theme was
  ever installed from it: the two it holds come with the app;
- whether the two changes of 0.1.2 end the false *Sport* and the flashing;
- whether the render service reports each time the cluster takes the layout
  off, which is what the five-in-five-seconds rule counts;
- the moment of the switch from Comfort to Sport: the render service keeps
  the screen for up to three seconds after the app lets go of it, and
  whether the M Sport display flashes during those seconds is not known;
- in which driving modes a given cluster shows its M Sport display;
- whether the head unit **starts the app by itself** and the layout comes up
  without opening the app (the package asks for it the way the kit's builder
  writes it; if it does not, open the app once after the car starts);
- what the car **sends for the driving mode** in Eco Pro and Sport Plus. If
  the mode never arrives, the layout stays hidden (the Themes tab says
  *Hidden: no driving mode yet*); *Show in: Any driving mode* shows it
  regardless;
- how the two themes made for this app look on a real cluster next to their
  drawings: how the car lays see-through pictures over gauges and the speed
  numerals switched by rule are known from idv7lol's source and its compiler
  only;
- the theme page in a real phone browser (it was driven in a desktop browser
  at phone width), including compiling a theme file there;
- whether MGU Store fetches the components the catalog's `requires` names
  from other sources;
- the car's clock as the source of the time zone.

## Build and test

```
npm ci --ignore-scripts --prefix tools/compiler   # once: the two libraries the compiler's build needs
node --test tests/*.test.cjs      # 145 tests; the package and compiler tests need a build
node tools/check-node8.cjs        # the app's modules and six passes under Node 8.16.2
python tools/build.py             # dist/my_cluster@0.2.6.tgz, without BMW's SDK
node tools/preview.cjs            # 15 simulated pictures of the app's page (preview/), online ones from made-up libraries
node tools/demo.cjs               # the theme page on this PC, to look at in a browser
node .cache/compiler/compile-theme.cjs <theme.idv7theme> --out <folder>   # compile a theme file on this PC
node tools/check-package.cjs <file.idv7pkg>   # would the app take this compiled theme?
python tools/catalog.py --base-url https://github.com/Raslin777/mgu-private-apps/releases/download/my-cluster-v0.2.6
```

No test reaches the network: the libraries are stand-ins served from memory,
with keys made for each run.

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

With the same compiler the build makes the two themes in `themes/` into
the form the app draws: each is compiled, put through the check a theme
sent to the app goes through, and written as a theme module and one file of
packed pictures (`tools/builtin-themes.cjs`; `apps/my_cluster/pictures.js`
reads that file on the head unit). A theme with a compiler warning stops
the build.

## Licence

GPL-3.0-or-later, as idv7lol. The two theme files in `themes/` are under
CC BY 4.0, as each file says. See `LICENSE`, `NOTICE.md` and
`apps/my_cluster/NOTICE` (which goes into the package). Not affiliated with,
endorsed by or supported by BMW AG or by the idv7lol project.
