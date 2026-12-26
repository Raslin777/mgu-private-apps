# Custom MGU apps

Apps and supporting tools for BMW iDrive 7 (MGU), installed through **MGU Store**.
Versions and download links were checked against GitHub Releases on **November 28, 2026**.

**You are welcome to reuse this code** in your own projects. Please credit me if
you do: see [Use this code](#use-this-code).

What we learned about the car's firmware along the way is written up under
[Firmware findings](#firmware-findings).

## Apps

| App | Published version | What it does | Source and setup | Download |
|---|---|---|---|---|
| Virtual View | 0.5.14 | All eight live 3D views verified in-car. Requires ICAM2 Surround View and the bundled background receiver. Supports Intel hardware decoding with OpenH264 fallback. Uses Intel Media SDK headers from [SzymonStach19’s Blind Spot project](https://github.com/SzymonStach19/szs-blindspot/tree/fd35123bf5261092a7dfdf23d2a52ffcb2388c74/native/szs-sidecam/vendor/waze-on-cluster/mfx). | [Guide and source](projects/Virtual-View/README.md) | [Release](https://github.com/Raslin777/mgu-private-apps/releases/tag/virtual-view-v0.5.14) |
| Signal Watch | 0.5.1 | Wi-Fi dashboard with five-second refresh even without a joined network. Install Raslin777 Wi-Fi Uplink for individual access points. This version has been tested locally. | [Guide and source](projects/Signal-Watch/README.md) | [Release](https://github.com/Raslin777/mgu-private-apps/releases/tag/signal-watch-v0.5.1) |
| Adaptive Check | 0.1.0 | Shows what the Adaptive driving mode is doing and why: works out its state by the car's own rules, 50 times a second, lists which rule voted, and shows the chassis setting the suspension unit was really given beside it. Read-only: it listens, and asks five control units for values. **Not car-tested.** | [Guide and source](projects/Adaptive-Check/README.md) | [Release](https://github.com/Raslin777/mgu-private-apps/releases/tag/adaptive-check-v0.1.0) |
| AI Terminal | 0.3.0 | Ask Claude/OpenAI, create files and run approved commands; QR phone setup and chat. | [Guide](docs/AI_TERMINAL.md) · [Source](apps/mgu_ai_terminal) | [Release](https://github.com/Raslin777/mgu-private-apps/releases/tag/ai-terminal-v0.3.0) |
| AWD Diagnostic | 0.1.0 | Read AWD status and run the temporary PAD diagnostic for the G12 750i xDrive. | [Procedure](#awd-diagnostic) · [Source](apps/awd_diag) | [Release](https://github.com/Raslin777/mgu-private-apps/releases/tag/awd-diag-v0.1.0) |
| Better Lighting | 0.1.1 | Ambient colours, favourites, breathe/pulse/rainbow effects and driving-mode profiles. | [Guide and source](projects/BettetLighting/README.md) | [Release](https://github.com/Raslin777/mgu-private-apps/releases/tag/better-lighting-v0.1.1) |
| Button Tester | 0.1.0 | Shows live which steering wheel buttons, stalk positions (turn signals, BC, high beam), dash preset buttons 1-8, centre stack keys, iDrive controller moves and switches (Auto Start/Stop, DSC, driving mode) reach the head unit, with an event log and the state of each service. Read-only: it only listens. | [Guide and source](projects/Button-Tester/README.md) | [Release](https://github.com/Raslin777/mgu-private-apps/releases/tag/button-tester-v0.1.0) |
| Camera Cluster | 0.1.1 | Show the front or rear camera in the instrument cluster's centre map area. | [Guide and source](projects/Camera-Cluster/README.md) | [Release](https://github.com/Raslin777/mgu-private-apps/releases/tag/camera-cluster-v0.1.1) |
| Cluster 3D | 0.19.2 | 3D instrument cluster with 16 included themes and photorealistic downloads such as Grand Touring, including Crystal Deck Nav with a live road map, the photorealistic Pacific GT 3D, Crystal 3D, Crystal Deck 3D and Classic Black 3D, [previews before installation](projects/Cluster-3D/previews/theme-gallery.png), drive mode selection, wheel-angle steering in Alpine GT, adjustable cluster fit, M-Track handoff, optional iDrive performance monitor and automatic [theme catalog](https://github.com/Raslin777/Cluster-3D-Themes) checks. Display off by default. Tested locally only. | [Guide and source](projects/Cluster-3D/README.md) | [Release](https://github.com/Raslin777/mgu-private-apps/releases/tag/cluster-3d-v0.19.1) |
| Cluster 3D Panel Test | 0.1.0 | Optional parked takeover test. Uses a modified shared renderer on ID7 with Cluster renderer 0.10.0. Off by default. Tested in simulation only. | [Setup and removal](projects/Cluster-3D/native/panel-test/README.md) | [Release](https://github.com/Raslin777/mgu-private-apps/releases/tag/cluster-3d-v0.13.10) |
| DME Backup | 0.1.1 | Read-only backup of the engine control unit's readable flash onto the head unit, by memory reads only, with a temporary phone page (QR code on the car screen) to download the backup and to compare it with a stock file. **Will not work if the car is tuned:** an unlocked or tuned control unit refuses the read. No backup has been made on a car yet. | [Guide and source](projects/DME-Backup/README.md) | [Release](https://github.com/Raslin777/mgu-private-apps/releases/tag/dme-backup-v0.1.1) |
| External Lights | 0.2.10 | Exterior lamp effects, individual lamp tests and diagnostic-address comparisons. | [Guide and source](projects/external_lights/README.md) | [Release](https://github.com/Raslin777/mgu-private-apps/releases/tag/external-lights-v0.2.10) |
| Ghost Race | 0.1.0 | Race a saved run instead of a car beside you: 0-60 mph, 1/8 mile, 1/4 mile and 60-130 mph, against one of 8,451 stock cars, another driver from the online leaderboard, or your own best. Start lights, both cars side by side on the centre screen and the instrument cluster, a time slip, filters, groups of cars and racers, and a question before any run is posted. For a drag strip or a closed course only. **Not car-tested.** | [Guide with pictures](projects/Ghost-Race/README.md) | [Release](https://github.com/Raslin777/mgu-private-apps/releases/tag/ghost-race-v0.1.0) |
| HUD Blindspot | 0.1.9 | Small translucent left/right blind-spot indicators on the HUD, with saved position controls, and the traffic light's red or green beside the left one. | [Guide and source](projects/HUD-Blindspot/README.md) | [Release](https://github.com/Raslin777/mgu-private-apps/releases/tag/hud-blindspot-v0.1.9) |
| Live GPS | 0.1.1 | A live map of the roads around the car (OpenStreetMap, saved on the head unit) with Waze's reports on it: police, accidents, hazards, closed roads and traffic, about one request a minute, also a route to a place you search for. Reports for the other side of the road are marked as such. Needs your own [OpenWeb Ninja](https://www.openwebninja.com/api/waze) API key, typed in the app, and internet through the Store's uplink. Not an app by Waze. **Not car-tested.** | [Guide and source](projects/Live-GPS/README.md) | [Release](https://github.com/Raslin777/mgu-private-apps/releases/tag/live-gps-v0.1.1) |
| My Cluster | 0.2.6 | Your own [idv7lol](https://github.com/ALMSTRA/idv7lol) themes on the instrument cluster, only in the driving modes you choose (Comfort by default; the factory cluster shows in the others), since 0.2.2 a theme of its own or Off for each mode, theme options and readout slots, and BMW's Check Control pop-ups left free, since 0.2.3 animated pictures stepped by the app itself (they stood still on the car), since 0.2.4 a Theme list with every theme in the car, so a downloaded theme stays picked after a restart, since 0.2.5 Delete for each sent or downloaded theme in the Themes tab, since 0.2.6 themes kept packed (an install failed when the room the head unit gives the app was used up) and the free space shown, with the car's own bottom strip left free. Three themes come with it; more come online once you switch that on: from the [Cluster-Github-Themes](https://github.com/Raslin777/Cluster-Github-Themes) library, from libraries you add by their GitHub name, and from idv7lol.com. A changed copy of idv7lol's car app (GPL-3.0-or-later), not an idv7lol release. 0.1.1 ran on one car; 0.2.6 is not car-tested. | [Guide and source](projects/My-Cluster/README.md) | [Release](https://github.com/Raslin777/mgu-private-apps/releases/tag/my-cluster-v0.2.6) |
| Road Sight (KAFAS viewer) | 0.9.8 | A calm, live picture of the road as the car sees it: lanes (two each side from the car, more from the navigation's lane row), road users as lit 3D models (kept in the picture, see-through, while another vehicle hides them), signs, traffic lights, weather and obstacles at the bumpers, from the front camera, the parking sensors, the head unit's own scene for the Assisted Driving View and the navigation. Where you allow it, a downloaded map (OpenStreetMap) comes first: its lanes are the road that is drawn, with side roads, traffic lights and stop signs, and the camera overrides it only when it is sure of something else; a setting draws the road from that map alone, and another fetches it for 100 miles round the car, within a set room on the head unit. In a car park of that map, its ground and aisles are drawn. Distances to road users are checked against the car's own speed. Plus a list of every value the car sends. | [Guide and source](projects/Road-Sight/README.md) | [Release](https://github.com/Raslin777/mgu-private-apps/releases/tag/road-sight-v0.9.8) |

These are the **published downloads**, not unreleased local builds. Look for
**Road Sight** in the Store when looking for the KAFAS app.

**Smaller packages, December 4, 2026.** Better Lighting 0.1.1, Camera Cluster
0.1.1, DME Backup 0.1.1, External Lights 0.2.10 and HUD Blindspot 0.1.9 change
nothing in the apps. The app kit's build put the kit's own translation tables,
for all of the kit's apps, into every package; these English apps never read
them, so the builds now leave them out, as Road Sight does from 0.9.8. Each
package is about 130 KB smaller, and every other file in it is the one of the
version before, apart from the version number. AI Terminal and AWD Diagnostic
are as they were. No package without the tables has run on a car.

## Supporting tools

| Tool | Version | Used by | Source and setup | Download |
|---|---|---|---|---|
| Raslin777 Wi-Fi Uplink | 0.4.1 | BSSID feed and dashboard refresh for Signal Watch 0.5.1 with the Store closed. Keep the built-in MGU Store uplink installed. | [Guide and source](native/raslin777-mgu-uplink/README.md) | [Release](https://github.com/Raslin777/mgu-private-apps/releases/tag/signal-watch-v0.5.1) |
| AI Terminal root helper | 0.1.1 | Optional helper for approved root commands in AI Terminal. | [Guide](docs/AI_TERMINAL.md) · [Source](native/mgu-ai-root) | [Release](https://github.com/Raslin777/mgu-private-apps/releases/tag/ai-terminal-v0.3.0) |
| Camera Cluster feed | 0.1.0 | Required camera-stream feed for Camera Cluster. | [Guide](projects/Camera-Cluster/README.md) · [Source](projects/Camera-Cluster/native/camera-cluster-feed) | [Release](https://github.com/Raslin777/mgu-private-apps/releases/tag/custom-apps-2026-11-14) |

Camera Cluster also needs **Cluster renderer 0.5.3 or newer**. HUD Blindspot
needs **Cluster renderer 0.6.7 or newer**. My Cluster needs **Cluster renderer
0.8.7 or newer**. Cluster 3D needs **Cluster renderer 0.9.0 or newer**, and so does Ghost Race
for its picture on the cluster. Install that separate dependency
from the upstream [robertnisipeanu/idrive-apps](https://github.com/robertnisipeanu/idrive-apps) Store source.

## Install through MGU Store

1. Add **Raslin777/mgu-private-apps** as a GitHub source.
2. Select **Releases**, then **Check now** or refresh the source.
3. Choose the app by its name above and install its latest version. Install
   the supporting tools and renderer listed for it as well.

The [shared catalog](https://github.com/Raslin777/mgu-private-apps/releases/tag/catalog)
identifies apps and supporting tools separately. If a working tool such as
Raslin777 Wi-Fi Uplink still shows **Install**, select **Check now** on the
existing Releases source and reopen the tool page. An installed tool should
show its version and **Remove**.

The [catalog workflow](.github/workflows/store-catalog.yml) refreshes the
shared listing from stable releases. Maintainers can also run **Refresh MGU
Store catalog** from GitHub Actions after changing release assets.

If an account token is needed, add it under **Settings → Accounts**, including
through the Store's phone access page. A fine-grained GitHub token only needs
repository **Contents: Read-only** access for installation.

All current app packages target **iDrive 7**. Several are offline-tested
prototypes; consult each project's validation and compatibility notes for
its actual vehicle-testing status.

## Firmware findings

To build these apps we read the car's interface catalog and firmware, and wrote
down what we found. It is in
[docs/firmware-findings](docs/firmware-findings/README.md): five documents for
a 2020 750i (G12) with the MGU head unit, every statement tagged with its
source. **Most of it comes from files only. What was seen on the car is
marked, and none of the writes described was sent to a car.** No BMW file is
included: these are our notes about them.

- **What the car really sends about the road.** On one drive a read-only app
  subscribed to 29 driver-assistance services, and 14 sent data: lane lines,
  tracked objects, a road model, signs, the traffic light, weather, the
  parking sensors. The newer services use metres and radians (a lane line's
  angle is in degrees); the "Legacy" ones send raw numbers. A road user's
  distance is not the gap to it: judged from photos, the camera counts from
  the car's rear axle to the middle of the road user. The files were a
  poor guide: the best-supported service was not offered, and six with no
  file evidence sent data.
- **Who draws the Assisted Driving View.** The assistance computer sends its
  model to the head unit (`DAADataServer`). A head-unit program,
  `SAbController`, filters it into a scene (`SichtAbsicht`, `0xFB09`), the HMI
  builds a 3D scene from that, and the instrument cluster renders it. The
  cluster's own lane "rails" are a fixed model that never gets lane geometry.
- **The road ahead from the navigation's map.** The head unit runs a map
  service for apps (`MapData`, `0xFB16`): the path ahead as a chain of links,
  and per link nine things: the kind of street, the road class, the direction
  of travel, two average speeds, the speed limit, the shape points, dangerous
  curves and traffic lights. On the car the path arrives and every question
  is answered. **Corrected on 2026-12-01:** an earlier version said an app
  gets the lane count per link. It does not. The program's own list has it;
  its interface for apps passes on nine attributes, and the lane count is
  not one of them.
- **Lanes from the navigation.** The row of lanes with arrows that the
  head-up display shows before a turn is a field an app can listen to
  (`Guidance.currentLaneGuiding`): each lane with its arrows, the lanes to
  take, and the lane the car is in. Only while route guidance shows it. It
  reaches an app: seen on the test car on 2026-12-01. Its values have not
  been photographed.
- **What the body computer's gateway serves.** Its routing table lists the
  SOME/IP members it handles: 371 members of 67 services, 99 of them writes it
  accepts. Twelve services that act on the car (locking, horn and welcome
  light, alarm, roof, ride height, parking brake, vehicle state and others)
  are traced as far as the files go.
- **Blind-spot warning.** Followed through the body computer's code: the
  mirror lamp state can be read with one diagnostic identifier (`D347`) and is
  sent on a CAN frame the gateway forwards to no bus. No SOME/IP service
  brings it to the head unit on this car.
- **Ride height.** The SOME/IP write exists, but the 7 Series suspension unit
  does not list its message as an input. A diagnostic job is the one route the
  files support. The exact bytes for the reads and the write are given.

Several of the traced services act on the car physically. Read the
[safety note](docs/firmware-findings/README.md#safety) before trying any.

## Use this code

You are welcome to use my code and notes from this repository in your own
projects: copy them, change them, build on them. Much of this was worked out
with AI assistance and a lot of tokens: reading firmware, finding which
services a car sends, working out what their values mean. Reuse that instead
of paying for the same work again.

**Please credit me if you use my work.** A line such as "Based on work by
Raslin777, https://github.com/Raslin777/mgu-private-apps" in your README, your
app's About text or the file you took is enough.

- This covers what I wrote. Parts that come from other people keep their own
  licences and credits, and you need to keep those too. The `NOTICE.md`
  files list them: among others the MIT app kit by cauliflowermossgrape,
  which the apps here are built with, and Robert Nisipeanu's cluster
  renderer client (MPL-2.0).
- Cluster 3D includes GPL-3.0-or-later components. See its [notices](projects/Cluster-3D/NOTICE.md).
- My Cluster is different: it is a changed copy of idv7lol's car app and is
  under the GPL-3.0-or-later as a whole. A project that takes code from it has
  to be under that licence too, and keep the notices in its `NOTICE` file.
- Ghost Race uses network and certificate code of the idv7lol contributors, so as
  a whole it is under the GPL-3.0-or-later. The files written for it are also
  available under MIT. See its [notices](projects/Ghost-Race/NOTICE.md).
- Live GPS uses network and certificate code of the idv7lol contributors, so as
  a whole it is under the GPL-3.0-or-later. The files written for it are also
  available under MIT. See its [notices](projects/Live-GPS/NOTICE.md).
- Adaptive Check, Road Sight and HUD Blindspot carry an MIT licence file. Keeping its
  copyright line in your copy is that licence's one condition, and it is the
  credit asked for here.
- It comes as it is, without warranty. These are hobby apps for a car and
  several have not run on one: read a project's validation notes before you
  rely on anything in it.

## App notes

### Adaptive Check

Version **0.1.0** (December 9, 2026) is the first. In the Adaptive driving mode the car moves by itself
between a Comfort, a softer and a Sport chassis state. The app runs the same rules on the same inputs, as
far as an app can get them, and shows the result beside the chassis setting the suspension unit was really
given: where the two differ, the car is right. The accelerator pedal, which six of the twenty rules need, is
not sent to apps, so the app asks the gearbox for it by a read-only diagnostic read; the chassis setting comes
from the suspension unit the same way. Nothing is written to the car. **It has not run on a car**: whether
those control units answer through the head unit is what its first run shows, on its "Reads" page. No
source was found for two rules (bends ahead on the map) or for the built-up area flag. See its
[README](projects/Adaptive-Check/README.md) and [validation notes](projects/Adaptive-Check/VALIDATION.md).

### AI Terminal

QR pairing opens a phone page for API-key setup, typing requests, reading
output and stopping work. It uses your own Claude or OpenAI **API key**;
ChatGPT/Claude account sign-in is not implemented. Command approval stays
on the head-unit screen. The phone page uses HTTP on the car's Wi-Fi.

The published AI Terminal package **includes the original root RSA key at
the owner's explicit request**. The source keeps its null key placeholder.
API credentials and helper tokens are configured separately.

[Setup and build guide](docs/AI_TERMINAL.md) · [Review notes](REVIEW_NOTES.md) · [Validation](VALIDATION.md).

### AWD Diagnostic

**Alpha.** This temporarily puts the supported car into RWD diagnostic mode
until the ignition is cycled. It targets the 2020 750i xDrive (G12) with the
IB_G05 and VIP_G05 ECU pair.

1. With the vehicle parked, enter PAD mode with the engine off.
2. Use **Read AWD status** to identify the ECUs and read the VIP status flag.
3. Select **Arm PAD test**, then **Confirm PAD test**. The app rechecks identity
   and status and requires fresh zero-speed and zero-RPM readings.
4. Cycle the ignition afterwards and use **Read AWD status** to check the
   ECU's reported AWD state again.

PAD mode is confirmed by the operator; actual vehicle behavior requires a
live check. See [BMW SIB 27 02 20](https://static.nhtsa.gov/odi/tsbs/2025/MC-11016472-0001.pdf).

### Better Lighting

Ambient-light colours and effects, saved favourites and a look for each
driving mode. See the [project guide](projects/BettetLighting/README.md)
for its BDC driver, configuration and offline-test limits.

### Camera Cluster

Front, Rear and Off controls for the cluster's centre map area. Install the
Camera Cluster feed tool and upstream Cluster renderer before using the app.
Camera availability and the actual video path still need vehicle verification.
See the [camera setup and evidence](projects/Camera-Cluster/README.md).

### External Lights

Version **0.2.10** is 0.2.9 in a smaller package (see [Apps](#apps)).

Version 0.2.9 includes corrected TASU session-request framing and displays
outgoing request details and raw replies. A successful read does not establish
that a lamp write will be accepted.

This testing build has the app's Park/speed checks switched off; vehicle ECU
conditions can still reject a request. See the [version history and test notes](projects/external_lights/README.md)
for the exact behavior and remaining limits.

### Ghost Race

![A quarter mile against a stock car, both cars side by side](projects/Ghost-Race/previews/race.png)

Version **0.1.0** (December 26, 2026) is the first one published. You race a run
that was saved, so you need no second car: a stock car, another driver from the
[leaderboard](https://github.com/Raslin777/Ghost-Race-Times/blob/main/LEADERBOARD.md)
or your own best, over 0-60 mph, 1/8 mile, 1/4 mile or 60-130 mph. Nearly all stock
times are estimates, not tests.

Posting needs a name, the Store's uplink and your yes to that run. The name comes
back after a reinstall, because the app sends a scrambled number made from the head
unit's serial number. **For a drag strip or a closed course only. It has not run on a
car.** The [guide](projects/Ghost-Race/README.md) goes through every feature with
pictures and says what leaves the car. See also the
[validation notes](projects/Ghost-Race/VALIDATION.md).

### HUD Blindspot

Version **0.1.9** is 0.1.8 in a smaller package (see [Apps](#apps)).

Version 0.1.8 added the way to the settings. Up to 0.1.7 the app had its
settings and no button that opens them, so the traffic light's switch and the
choice of the data source could not be reached. Settings is now a tab at the
top of the screen, beside the app's name (or the last button of the bar,
where the head unit draws the bar itself). Not seen on a car.

Version 0.1.7 added the traffic light: a small signal head right beside the
left indicator, with its red or its green lamp lit while the car's front
camera follows a light of that colour, and nothing in its place otherwise. It
has its own switch in Settings. The colour comes from the camera's read-only
traffic light event; of its colour codes, red and green were matched on the
owner's car, and any other code shows nothing. Not run on a car.

Version 0.1.6 made the mirror status read (D347) sturdier on a diagnostic
channel it shares with other apps: a reply with extra bytes is used, one
refusal no longer stops the reads, another app's transport errors no longer
end a read, and a value survives one lost read.

Version 0.1.5 followed a car result: 0.1.4 showed the SOME/IP provider as
unavailable on the owner's car and never changed. **Auto** still prefers the
SOME/IP warning feeds, and now falls back to the read-only BDC mirror status
read (D347) when SOME/IP has no valid state. *SOME/IP only* never falls back.
A new **Check** page shows, for each connection, whether it is receiving,
offered but silent, not offered by any unit, refused, or missing its definition,
with a plain conclusion. Not yet run on a car.

The HUD contains only two small amber indicators (faint outlines while
enabled, filled on an active warning) and, where switched on, the traffic
light beside the left one. Size, opacity, height and independent
left/right positions are saved. Data status and raw replies stay on the
centre screen. Physical mirror-LED agreement and signal timing remain
unverified. See [source and validation](projects/HUD-Blindspot/README.md).

### Live GPS

Version **0.1.1** (December 25, 2026) is the first one published. A live map on the
centre screen: roads from OpenStreetMap, and on them what Waze's drivers report,
through the OpenWeb Ninja API with your own key. You type the key in the app; it
is saved on the head unit, not encrypted. At most one request goes out by itself
in the time you set, one minute by default, and the app stops at a monthly limit
you choose. It draws a route's line, but gives no turn-by-turn directions.

Roads are fetched the first time you drive somewhere, stay on the head unit, and
are checked for changes after a start. The package asks for 100 MB of room for
that. Whether the head unit accepts this is not known. **It has not run on a
car.** On a PC it was tried with a real key and real reports. A simulated drive
in the settings shows it without a key. See the
[guide](projects/Live-GPS/README.md), which also says what is sent where, and the
[validation notes](projects/Live-GPS/VALIDATION.md).

### My Cluster

Version **0.2.2**, not car-tested (0.1.1 ran on one car, below). The owner's
own app for idv7lol themes: it
draws a theme made with idv7lol Studio on the whole instrument cluster, but
only in the driving modes you give a theme (Comfort only at first). In every
other mode, and until the car has named its mode, the factory cluster shows.
The cluster's bottom strip is left to the car by default.

New in 0.2.2, as idv7lol's car app 0.2.35 has them: *Settings > Theme per
driving mode* gives Comfort, Adaptive, Sport, Sport Plus, Eco Pro and Track
each a theme of its own, the Theme setting's theme, or Off (the factory
cluster). Off takes the layout down at once; a change from one theme to
another waits until the new mode has held 6 s. *Settings > Theme options*
lists the choices a theme offers inside itself, such as which reading a
panel shows (themes made with idv7lol Studio 0.2.2). While the cluster
lists a new Check Control message, the pop-up's area is kept free of the
layout (Cluster renderer 0.8.15 or newer; it can be switched off).

Since 0.2.0 more themes come online. With *Settings > Online themes* on
(it is off after the install), internet in the car and the car parked, the
Themes tab also shows the themes of three kinds of library and installs the
one you pick: the
[Cluster-Github-Themes](https://github.com/Raslin777/Cluster-Github-Themes)
library ([gallery](https://raslin777.github.io/Cluster-Github-Themes/)),
whose list is signed and which takes new themes by pull request; libraries
you add by their GitHub name (*Libraries > Add a library*), which nobody
checked and which the app marks so; and idv7lol.com, the original
project's own store. For now the Cluster-Github-Themes library holds only
the two themes that also come with the app, so it has nothing to offer yet;
since 0.2.1 the app says so (*2 themes, both already in the car*) and marks
those two in the Themes tab (*Also in My Cluster library*). The app no longer
takes themes from a USB stick. A **Theme page** button still switches on a
small web page on the car's own network that takes a theme as idv7lol
Studio saves it (`.idv7theme`) or a compiled one, behind a code shown on
the car screen and only while the car stands still; on the one car it was
tried on, the head unit did not let a phone reach that page.

Three themes come with it: idv7lol's Night Minimal and two made for this
app for the cluster of a 2020 7 Series with US units (Arrowhead Serif and
Chicane). Their sources are in the project's `themes` folder. Version 0.1.1
also brought one called Red Team; it is not part of the app or of this
repository's tree any more.

Version 0.1.1 ran on one car on 2026-12-05. It drew its themes on the
cluster and followed the driving mode, and two faults showed: after a
minute or so the app named *Sport* in every mode (it asked the car's sport
display for the mode and read "Sport" out of that display's field names),
and on that cluster's M Sport display the layout flashed. 0.1.2 reads the
mode from the driving-mode message only, so *Comfort only* asks for no
layout in Sport, and it takes a layout down that the cluster keeps taking
off the screen. Neither change has been seen on the car yet.

It is a changed copy of the car app of [idv7lol](https://github.com/ALMSTRA/idv7lol)
0.2.34, with three files of its 0.2.35, under the GPL-3.0-or-later, and not a release of that project. It
needs Cluster renderer 0.8.7 or newer, and for online themes the head unit
needs internet (a phone's hotspot, through the MGU Store's uplink). It
starts with the head unit; Show is off after the install. Whether the head
unit starts it by itself, whether it gets internet and whether a theme
arrives from a library have not been seen on a car. See the
[guide, what was changed and validation](projects/My-Cluster/README.md).

### Road Sight (KAFAS viewer)

The published **0.9.8** app listens to **70 notifications across 27 services**:
the 15 the test car (a 2020 G12 750i) offered on its first drive, the head unit's
own scene for the Assisted Driving View and two services of the navigation,
which that car also sends, the route guidance, whose lane row reached the app
there, three that have not been seen there (two older lane signals, one of
newer assistance computers), and, from 0.9.2, five position services, which
have not been tried there. It asks the head unit's map service read-only
questions about the road ahead, through the one method it declares, which a
setting switches off. From 0.9.0 it can also fetch road data from
OpenStreetMap's public server; it opens no connection until a setting allows
it. From 0.9.2 it listens to where the car is, for that map; the position
stays in the app. It does not start by itself and does not write to any
car-side service.

It opens on a drive view: the road drawn from a memory between frames, so that
the picture stays calm. Road users are lit 3D models where the head unit's
graphics renderer draws the page (from 0.9.6 built in parts: body, cabin of
glass, wheels, lamps), and flat-sided ones without it.
The lanes come from the car: its own and two on each side, each with its
direction. While route guidance shows its lane row, that row is on the screen
as a plate, the way the instrument cluster shows it, with the rows for further
along the route above it; the lanes your way that the car does not report are
drawn from it, with its arrows on the road. From 0.9.3, where a downloaded map
has the road, that map's lanes come first (below). The navigation's map service gives
the kind of road, a divider and the road beyond the camera's reach; it gives
an app no lane count. A Map page lists what the map sent. A details view shows
each moment as the car sent it, with every number. An overview reports service
availability, event counts, rates and ages, and one page per service lists the
latest reported values.

0.9.8 answers two more of 2026-12-04. The owner asked for parking lots from
the map: the car parks of the squares near the car are fetched as a small
layer of their own (their outlines and aisles, 15 KB a square in a city), and
where the car is in one the drive view draws its ground and its aisles and
says what the map says of it. It is a sketch placed by the car's position,
not exact to a space, and it shows no spaces, free or taken. And the owner
asked that the app be mindful of the head unit's storage. The package of
0.9.7 asked the head unit for 20 MB while its map was allowed 512 MB; if the
head unit holds an app to that figure, the 100-mile download of 0.9.7 stops
at about 20 MB. From 0.9.8 the package asks for 100 MB, the map takes 64 MB
of it unless a setting says 16, 32 or 80, and when a square does not fit, the
squares furthest from the car are removed first: the map on the head unit is
always the nearest squares that fit, which in a built-up region is less than
the whole 100 miles. Whether the head unit enforces the figure, or accepts
100 MB, is not known. Neither has run on a car.

0.9.7 answers two things of 2026-12-04. The owner reported, for the third
time, that road users are about half as far away as the picture shows. No sum
of the app doubles a distance, so the app now measures what the camera's
number counts in, against the car's own speed: a parked or stopped road user
comes nearer exactly as fast as the car drives. Once it is sure (12 samples
from 5 road users that agree) it corrects the distances by itself and keeps
the scale for the next drive; until then nothing changes. A setting sets it
by hand: as sent, half, or a third. And a setting, off by default, fetches
the downloaded map for 100 miles round the car: about 3400 squares in about
400 questions to the public server, the nearest first, over as many drives
as it takes. That is hours of the app running and some hundreds of MB of
mobile data; from 0.9.8 the map keeps to a set room on the head unit (above).
Neither has run on a car.

0.9.6 builds every vehicle model anew, as the owner asked on 2026-12-02: a
body with the wheel arches cut out of it, a cabin of glass standing on it,
wheels with rims and spokes, lamps that go round the corners, a grille, sills
and mirrors, and an outline that is no longer stepped. A van, a bus and a
lorry have bodies of their own. All cars are one generic saloon, since the
camera sends no make, no shape and no colour; no maker's model is copied. The
models take about 1.7 times the triangles of 0.9.5 and twice the app's own
work per picture (on a PC 4.1 ms, where 0.9.5 took 1.9 ms), so the app
measures the time a picture takes and builds them simpler above 22 ms.
Whether the head unit needs that step has not been seen.

0.9.5 keeps a road user that the camera stops reporting. It is moved on along
its lane and drawn see-through for as long as there is a reason why the
camera may not see it (6 s behind another vehicle, 12 s out of the camera's
view), and found again by kind, direction, size and place when the camera
reports it under a new number. The camera sends nothing else to tell road
users apart. 0.9.5 also added light: lit models, glowing lamps, soft shade,
the own lane lit ahead of the car.

0.9.4 added a setting, off by default, that draws the whole road from the
downloaded map alone: the camera then only says which lane the car is in and
where the road users are. It added distance marks in the car's lane, every
50 ft or 20 m, because the strongly foreshortened picture showed no scale and
a car labelled 70 ft looked 20 ft away, and a calmer look. 0.9.4, 0.9.5 and
0.9.6 were published together, as 0.9.6.

0.9.3 puts the downloaded map first, as the owner asked on 2026-12-02. Up to
0.9.2 the camera's lanes were the road, and the map added to them where its
count fitted; on a road without painted lines, where the camera reports no
lane, nothing of the road was drawn. Now the map's lanes for the stretch the
car is on are the road that is drawn: the lanes your way, the lanes against,
a middle lane. The camera says where they lie and which one the car is in,
and overrides them only where it is sure of more lanes, of the road's end on
both sides of fewer, or of a lane against on a one-way road, for a second and
a half. A road without paint is drawn from the map, with the car taken to be
in the middle of its lane. Where the map gives no lane count, one lane each
way is drawn, without a line between them. The map's course of the road is
drawn at once, and from the car itself where the camera sees no line. A
setting turns all of it back to 0.9.2. How sure the camera has to be, and for
how long, are first choices that have not been tuned on a road.

0.9.2 made the app read the car's position itself. 0.9.1 ran on the test car
on 2026-12-01, standing: the head unit reached the internet, but the
navigation's map sent no course of the road, so the app did not know where
the car was and fetched nothing. Since then the app listens to five position
services of the head unit, seven sources used in a fixed order. How four of
the sources write a position was read in the head unit's software; the other
three are used only once the car itself has confirmed a reading of them.
Where the navigation sends no course of the road, the road ahead is worked
out from the downloaded map, which is a guess at every fork. The position is
not shown, not logged and not sent, and a setting switches the reading off.
The Map data page no longer says "line" for the road's course, which the
owner had read as lane paint, and names its two buttons "Get map" and
"Remove map".

0.9.1 added the way to the settings. Up to 0.9.0 the app had its settings and
no button that opens them, so nothing could be switched on or off, and the
map download of 0.9.0 could not be allowed. Settings is a tab at the top of
the screen, beside the app's name (or the last button of the bar, where the
head unit draws the bar itself).

0.9.0 added a downloaded map, for what neither the car nor the head unit's map
service gives an app without a route: how many lanes the road has, the arrows
in them, where side roads join, and where traffic lights and stop signs
stand. The road data comes from OpenStreetMap's public server in squares of
about 5 km, on the press of a button, and is kept on the head unit; the app
lays it onto the head unit's own path ahead. It is off until a setting allows
it, needs the Store's internet uplink, and sends the server the name of a map
square and nothing about the car. Lane counts are mapped on main roads
mostly; where nothing is mapped, nothing was added up to 0.9.2. 0.8.2 had made the
distance over a road user the gap to it (the camera counts from the car's
rear axle to the middle of the road user) and drew only the camera's list of
road users ahead of the car, against ghost cars.

The release includes the app package, catalog and checksums. Versions 0.1.0,
0.4.0, 0.4.1, 0.5.1, 0.7.0, 0.8.0 and 0.9.1 ran on the test car; 0.4.2, 0.5.0,
0.6.0, 0.6.1 and 0.9.2 to 0.9.8 have not, and for 0.8.1, 0.8.2 and 0.9.0 it is
not known. With 0.9.1 the Settings tab was there and the head unit reached the
map server once, which answered with an error of its own; no square of the
map has been fetched on a head unit yet. The car's own position has not been
read on a car, and no road has been drawn from the downloaded map on one. How long
a picture with the models of 0.9.6 takes on the head unit has not been measured. The gap rests on photos, not on a measurement; the measuring of 0.9.7 has not run on a car, the map for 100 miles has not been fetched by a head unit, and neither the car parks nor the map's room of 0.9.8 has run on one. No value of a map answer
or of the navigation's lane row has been photographed on a car. Preview images use invented values. See
the [guide, service list and validation](projects/Road-Sight/README.md).

## Build and repository layout

- [AWD Diagnostic](apps/awd_diag): build with python build_awd.py from the repository root.
- [AI Terminal](apps/mgu_ai_terminal) and its [optional root helper](native/mgu-ai-root):
  use the [build instructions](docs/AI_TERMINAL.md), including the existing
  owner-requested RSA packaging option.
- [Adaptive Check](projects/Adaptive-Check), [Better Lighting](projects/BettetLighting), [Camera Cluster](projects/Camera-Cluster),
  [External Lights](projects/external_lights), [Ghost Race](projects/Ghost-Race), [HUD Blindspot](projects/HUD-Blindspot),
  [Live GPS](projects/Live-GPS), [My Cluster](projects/My-Cluster) and [Road Sight](projects/Road-Sight): each has its own app, tests, documentation
  and build tools. Run python tools/build.py from the chosen project folder,
  following its README for prerequisites.

The emulator is excluded. API credentials and extracted BMW SDK, firmware
and schema files are not release inputs to commit. The AI Terminal RSA
inclusion described above is intentional.

To publish an installable app, attach its matching app-id@version.tgz or
.mgu package to a **published** GitHub release. MGU Store skips drafts and
prereleases. Include the corresponding catalog/checksums when available.

[Custom-app review notes](docs/CUSTOM_APPS_REVIEW_2026-11-14.md) ·
[All releases](https://github.com/Raslin777/mgu-private-apps/releases).
