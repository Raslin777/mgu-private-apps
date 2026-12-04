# External Lights 0.2.10

## A smaller package — December 4, 2026

0.2.10 changes nothing in the app. The app kit's build puts the kit's own
translation tables, for all of the kit's apps, into every package it makes.
This app is in English, and the kit that runs in the car reads its one
`locale.json` and never those tables, so the build now leaves them out. The
package is about 130 KB smaller; every other file in it is the one of 0.2.9,
apart from the version number in four of them. A package without the tables
has not been installed or run on the HU.

69 tests: 67 pass, 2 optional checks skipped (ISTA file, HU catalog). Node
8.16.2 compatibility passes.

## 0.2.9

## Session request framing candidate — November 15, 2026

An HU screenshot shows successful `22 F150` and `22 D542` reads from requested
source F4, followed by `7F 10 13` for both extended-session setup and default-
session cleanup. This attempt never reached the lamp write. The screenshot
also shows a fresh powertrain Park value and zero speed.

The transport now submits session control and tester-present subfunctions
through TASU's separate UInt8 `subroutineID`, with empty `udsData` and length
zero: session setup uses SID 10 / sub 03; cleanup uses SID 10 / sub 01;
keepalive uses SID 3E / sub 00. This applies to normal F2 and address tests.
Read and lamp-write payloads are unchanged. There is no automatic fallback,
padding, alternate-source retry or permission inference from a successful read.

**This is a candidate fix, not a confirmed on-car encoding.** The local HU
schema verifies these API fields exist but does not specify their service-
specific encoding. The previous TX display describes intended UDS bytes, not
captured vehicle-bus traffic, so it cannot prove what malformed bytes caused
NRC 13. The tests page now includes outgoing TASU API fields as well as all
raw replies. Session refusal identifies its phase and says the lamp write was
not sent. A positive `50 03` is still required before any lamp command.

Verify setup/cleanup on the HU while parked. No firmware condition, gateway
filter or security requirement has been bypassed or established by this change.

## 0.2.8

## Speed check switched off for testing — November 15, 2026

Version 0.2.8 also switches the zero-speed check off at the owner's request,
for testing. With the Park check already off (0.2.7), the app no longer blocks
the Address tests **Write test** (left indicator, 0.5 s) for any vehicle
state: it runs with no speed signal, in any selector position, and while
moving. Stop, the diagnostic link/session checks and the lamp-off and
default-session cleanup are unchanged.

The lighting page still shows the speed warning (moving, or speed missing or
stale); it blocks nothing. Speed and both selector signals are still shown on
the tests page. To restore a check set `SPEED_CHECK` or `PARK_CHECK` to `true`
in `apps/external_lights/vehicle.js` and rebuild. Not installed or run on the
HU.

66 tests: 64 pass, 2 optional checks skipped (ISTA file, HU catalog). Node
8.16.2 and the SDK-free build pass.

## 0.2.7

## Park check switched off for testing — November 15, 2026

Version 0.2.7 switches the Park check off at the owner's request, for testing.
The Address tests **Write test** (left indicator, 0.5 s) now needs only a fresh
speed sample of zero; the selector position no longer blocks it, and the
lighting page no longer warns about Park. Missing, stale or non-zero speed
still blocks the write test and still shows a warning.

`DataPowerTrain2` and `statusGearboxDrive` are still subscribed, shown with
their ages on the tests page and logged, so the selector signal can still be
checked on the HU. Nothing else changed: same requests, same sessions, same
lamps. To restore the check set `PARK_CHECK = true` in
`apps/external_lights/vehicle.js` and rebuild. Not installed or run on the HU.

65 tests: 63 pass, 2 optional checks skipped (ISTA file, HU catalog). Node
8.16.2 and the SDK-free build pass.


## Park signal compatibility — November 15, 2026

Version 0.2.6 subscribes to the documented `DataPowerTrain2` selector signal
as well as `statusGearboxDrive`. The pinned app kit notes that some cars never
publish the older gearbox event. That missing input could leave the previous
app unable to confirm Park even while the cluster displayed P.

The enums are decoded separately: gearbox stage P is 1, while powertrain
selection P is 3 (powertrain 1 is Neutral). Only an explicit fresh P, with
fresh zero speed and no conflicting fresh selector value, confirms Park.
Neutral, N/P ambiguity, invalid values, missing/stale data and movement remain
blocked for address-test writes. This is a signal compatibility change; the
write safeguard has not been removed.

The tests page now displays both raw selector values, their ages, and the
speed sample/age so an unavailable signal is distinguishable from an actual
non-P selection. Selector-value changes are logged. This fallback still needs
verification on the owner's HU; the screenshot alone does not prove which
selector event is absent. The screenshot's `62 D5 42 ...` is a successful read,
not a write result; its write attempt was stopped by the app's Park check.

62 tests pass, one optional HU catalog check is skipped, and Node 8.16.2 and
the SDK-free build pass.

## Address tests navigation correction — November 15, 2026

Version 0.2.5 fixes an integration mistake in 0.2.4: the pinned renderer owns
only the first canvas screen, while Address tests was added as a second
canvas. Address tests now draws inside MAIN_GFX on the same single rendering
loop as the lighting view. Opening it and using Back no longer opens another
RHMI canvas or leaves a competing page rendering path.

The footer changes with the view: **Read test**, **Next address**, **Earlier**,
**Write test**, and **Back**. The second button shows **Stop test** during a
test, **Stop show** if lighting still needs stopping, or **Later** when idle.
Returning restores the normal lighting controls. Source selections and reply
history are preserved across Back/reopen. Diagnostic requests and write-test
Park/speed checks are unchanged.

57 tests pass; one optional HU catalog check is skipped. Node 8.16.2 and the
SDK-free build pass. The navigation regression holds the tests view across
150 redraws and repeated Back/reopen cycles and checks that only MAIN_GFX is
used. Offline previews were inspected; the fix still needs HU confirmation.

## Diagnostic address tests — November 15, 2026

Open **Address tests** from the main screen. Use **Next address** to select
F2 (baseline), F1, F4 or F5; the same selection is available in settings.

- **Read test** sends `22 D5 42` to BDC 40 from the requested source. A positive
  read confirms a D542 reply, not permission to write or actual lamp output.
- **Write test** performs identity/D542 preflight and confirms session 03 on
  the requested source, attempts the left indicator for 500 ms, then sends
  lamp-off and default-session cleanup. It requires fresh telemetry confirming
  Park and zero speed. Missing/stale data or movement prevents activation.
  These checks are repeated before activation; movement or Stop during the
  test initiates cleanup. Cleanup is best effort, not a physical guarantee.
- **Stop test** cancels further activation. **Earlier / Later** review the
  replies, including setup and cleanup. TX, UDS RX and matching raw TASU frames
  remain visible on both success and refusal. The latest 40 exchanges are kept
  on this page until the app closes; full audit records go to the platform log.

Lighting shows and address tests cannot run together. Stop the show and wait
for cleanup before testing. Normal lighting commands still use F2; selecting
a test source does not change the lighting-show source. No failed request is
automatically retried under another address. The main lighting screen also
shows its latest successful TX/RX, not only failures.

The selected source is the address requested through the HU's TASU API.
Whether that HU accepts or overrides another source has not been verified
on the car. A positive command response is not measured illumination.
56 tests pass, one optional HU catalog check is skipped, and Node 8.16.2
compatibility and SDK-free package checks pass.

## TASU rejection and session handling — November 15, 2026

Version 0.2.3 fixes the request waiter's handling of separate TASU routing
rejections and transport errors. They are reported as TASU failures with their
original codes, rather than being silently ignored until a timeout. An inner
ECU reply such as `7F 2E 22` remains an ECU NRC and is not relabelled as a
gateway-mode error. Complete matching TASU response frames are retained in
the platform log and bounded exchange audit. Timeouts and failed method calls
remove their listeners, and overlapping requests are rejected.

The app already requires a matching `50 03` extended-session reply. It now
retains that confirmation, invalidates it on a disconnection or observed
session response from another client, and explains on an NRC22 screen whether
session 03 had been confirmed. An extended session and the gateway's Tester
Assistant routing mode are separate states; session 03 does not satisfy all
ECU prerequisites. The particular prerequisite behind the owner's observed
NRC22 remains unconfirmed. This update is not a verified cure for that ECU
refusal or a firmware change.

Source address F2, supported ECU requests, movement-warning behavior and the
pinned app kit are unchanged. No gateway-mode changes, tester impersonation
or automatic retries after NRC22 are added. Shared diagnostic events still
cannot uniquely attribute a negative response to one client when another
client sends the same service; stop other diagnostic apps first.

## Diagnostic error details — November 15, 2026

Version 0.2.2 translates NRCs (including 22: Conditions not correct) and shows
the failed step, ECU address, full TX request and RX reply. Cleanup failures
are displayed separately and cannot overwrite the original command refusal.
Timeouts, malformed replies and unrelated replies are distinguished from a
valid negative response. A new run clears the previous failure details.

Source review of upstream Ambient Config confirms its movement guard applies
to the full light show (`gateWhy(..., 'show')`); with its other requirements
met, the strobe gate does not reject movement. This was checked directly with
the upstream pure gate functions. Its BDC function path also uses 10 03 and
2E D542, while other modes use different headlight/output-control functions.
That source does not establish which request failed on this car. NRC 22 alone
is not evidence of a universal HU speed lock, or of a specific failed condition.

This release changes diagnostics, not ECU checks. Movement remains warning-only.
34 tests pass; one optional catalog test is skipped; Node 8 checks pass. The
new error display was rendered offline and visually checked with simulated data.

## Installation correction — November 15, 2026

Version 0.2.1 requests subscription-only access to the event-only gearbox
field, matching the upstream app kit. Version 0.2.0 incorrectly requested a
getter as well. This is a manifest compatibility fix; installation on the
head unit still needs confirmation.

## Current behavior — November 15, 2026

Movement, stale/missing speed and unconfirmed Park are warning-only, as
requested by the owner. They do not block effects. This supersedes the
stationary-only behavior in the historical 0.1.0 notes below.

Every new run requires available TASU, a nonempty BDC identity reply to
`22 F1 50`, a nonempty D542 read reply, then a matching `50 03` response to
extended-session setup. Read support does not prove that every lamp is fitted.
Session keepalive (`3E 00`), lamp commands and default-session cleanup (`10 01`)
are serialized. Writes are not automatically replayed after uncertain replies.
Stop and errors attempt lamp-off/default-session cleanup; shutdown is best
effort within the platform grace period. No physical shutoff deadline is claimed.
Raw requests, replies, timing and cleanup results go to the platform log and
a bounded in-memory audit.

Other BDC DID replies, including Better Lighting's ambient traffic, block new
work for five seconds and stop active work. Stop Better Lighting and other
diagnostic clients first. This detects observed traffic; it is not exclusive
ownership of TASU and cannot distinguish another client's identical D542
request. This release does not change other installed apps.

Selectable functions are indicators, parking lights, reversing lights and
rear fog with opt-in. Shows use that subset. Brake/tail, low beam, DRL,
high beam and other experimental functions are disabled at the player and
request-controller boundaries. No FLE/FLM guessing or output probing is added.
The complete diagnostic table is retained for reference only.

The screen labels the picture as **Commands accepted (not measured light
output)**. Actual illumination and restoration require a real car test.
34 tests pass, one optional catalog check is skipped, and the local ISTA
reference check, Node 8 compatibility check and SDK-free build pass.
No live car connection was made. See [VALIDATION.md](VALIDATION.md).

Install the packaged version from this repository's Releases source in MGU Store.
Build with `python tools/build.py`; tests use `npm test`.

The new workflow was independently implemented after reviewing public
[Ambient Config](https://github.com/cauliflowermossgrape/idrive7-apps/blob/main/apps/ambient_config/strobe.js),
[Light Show](https://github.com/eroobeeroo/idrive7-apps/blob/main/apps/light_show/lamps.js)
and [svietlik](https://github.com/egzey0/svietlik/blob/main/PROTOCOL.md).

## Historical 0.1.0 design notes (superseded above)

A head-unit app (iDrive 7) that plays light shows on the car's **exterior lamps** and can flash each lamp on its
own, in the manner of light-show. It runs only while the car stands.

**Not car-tested, and the request it sends has never been sent to a car by this project.** It was found in
ISTA's description of the body controller and checked on a PC against a simulated car. Read "Before the first
try" before installing it.

## How the lamps are switched

The body controller (BDC, address 0x40) of the G11 has a diagnostic function for exactly this. From
`C:\EC-APPS\ISTA\Ecu\bdc_g11.prg` (the same function is in `bdc.prg`, `bdc_g05.prg` and `bcp_sp21.prg`):

| | |
|---|---|
| Function | `LEUCHTEN_FUNKTION`, "Steuern der Lampenfunktion" |
| Identifier, services | `0xD542`, `22` and `2E` |
| Argument 1 | `ELEMENT`, signed int (2 bytes, high first), a value of `TAB_LAMPEN_FUNKTION` |
| Argument 2 | `ZEIT`, signed int (2 bytes, high first), in units of 10 ms; 0 = off; up to 32767 (327 s) "as far as allowed for the lamp" |

So one request is `2E D5 42 | lamp (2 bytes) | time (2 bytes)`. High beam for half a second is
`2E D5 42 00 05 00 32`. **The lamp goes off by itself when its time is over.** A flash is one request, and a
lamp can never be left on by a crash, a lost link or a closed app.

The lamps the app uses (`apps/external_lights/lamps.js`), with the table's values:

`01` side lights, `03` low beam, `04` daytime lights, `05` high beam, `06` / `07` indicator left / right,
`08` front fog, `09` / `0A` cornering light left / right, `0C` brake lights, `0E` rear fog, `0F` reversing
lights, `10` / `11` parking light left / right, `12` hazard lights, `15` search light, `16` lit grille.

Left out on purpose: `13` interior light and `14` ambient light (not exterior), `0D` BFD / ESS (the emergency
stop signal) and `19` OVT.

The request goes through the head unit's diagnostic service (`InternalTasu`, the kit's `kit/diag.js`), the same
link Better Lighting uses. That is the only diagnostic call in the app: no session change, no other service, no
other control unit, no coding (`tests/package.test.cjs` holds the source to that).

## What the app does

- **Shows** (`shows.js`): Front to rear, Front and rear in turn, Left and right in turn, Heartbeat, Strobe.
  A show repeats until Stop, until the car moves, or until its time is up (1, 3 or 10 minutes; 3 by default).
- **Lamp test**: pick a lamp with Next lamp, Flash lamp switches it on for one second.
- **Buttons**: Start, Stop, Next show, Next lamp, Flash lamp. They are the head unit's own buttons, so they work
  with and without the kit's touch renderer.
- **The screen** shows the car from above with the lamps the app believes are on, the state, the car's speed,
  and the real time from a request to its answer.
- **High beam and rear fog light** are in shows and tests only when the setting "High beam and rear fog light
  too" is switched on. It is off by default: both dazzle people nearby.

Because the link takes one request at a time and each takes about 200 ms (the kit author's figure, not
confirmed for this car), a show is lamps coming on one after the other, about three a second. Lamps never
switch in the same instant, except the hazard lights, which are one function.

## Safety rules in the code

`apps/external_lights/player.js`:

- **Only while the car stands.** Speed comes from `Vehicle2.statusCarSpeed2` through the kit's `parked.js`.
  Above 3 km/h no show or test starts, and a running show ends within a quarter of a second, with "off" sent for
  every lamp still on. With no speed signal at all (a bench) the kit counts the car as standing.
- **Short on-times.** In the shows a lamp is on for at most half a second; the longest any request may ask for
  is 10 s (the car's own limit is 327 s).
- **Pacing**, as in Better Lighting: one request at a time, the answer awaited, 20 ms rest, never more than 10
  requests a second. The shows use about three.
- **No repeats on trouble.** A refusal ends the show. Three requests without an answer end the show. A lamp the
  car refuses as unknown (`7F 2E 31`) is tried once and left out.
- **It keeps its timing.** A request that could not go out within 150 ms of its moment is dropped, not queued.
- **Not started with the car.** No `autostart`: nothing is sent unless the app is open and Start or Flash lamp
  was pressed.

Using the exterior lamps for a show is for a parked car on private ground. On a public road it can be illegal
and can mislead other drivers (brake lights, indicators, hazard lights). That is the owner's call; the app only
makes sure it cannot happen while driving.

## Layout

```
apps/external_lights/
  lamps.js    the lamp table and the request bytes
  shows.js    the shows: which lamp when, for how long
  player.js   plays a show: pacing, standing check, stop, failures
  view.js     the screen
  main.js     buttons, settings, the kit's link and speed check
```

## Building

Needs Python 3.11+, Node 20+ (for the tests), git.

```bash
python tools/build.py
```

clones the kit at its pinned commit into `.cache/idrive-kit` (from a sibling project's copy if there is one,
else from GitHub), builds with BMW's SDK left out, and writes `dist/external_lights@0.1.0.tgz`. MGU Store
supplies the SDK on the head unit.

```bash
npm test
```

```bash
npm run check:node8
```

```bash
python tools/catalog.py
```

```bash
node tools/preview.cjs
```

Two tests check against files that are not in the repository. Point `EXTERNAL_LIGHTS_PRG` at
`C:\EC-APPS\ISTA\Ecu\bdc_g11.prg` and `EXTERNAL_LIGHTS_CATALOG` at the head unit's `someip-interfaces.json` to
run them.

## Before the first try

What can go wrong, most likely first:

1. **The body controller refuses.** `7F 2E 7F` or `7E` would mean it wants the extended diagnostic session,
   `33` a security unlock, `22` another car state. The app shows which and stops. It does not open a session by
   itself; say so if you want that added.
2. **A lamp behaves differently from its name**: an indicator may blink at the car's own rate or stay on; the
   headlight units (FLE) may fade in or ignore very short times.
3. **A fault entry or a check-control message** for a lamp that was switched this way. ISTA can clear fault
   memory; whether any appears is not known.
4. **The byte layout is wrong** (it is read from the description's argument table, not from a capture). Then
   the car answers `7F 2E 13` or `31` and nothing lights.

A careful first try: park, ignition on, engine off, nobody in front of the car. Next lamp until "Daytime
lights", Flash lamp once, and look at the car and at the screen's top line. Then the brake lights, then a show.
The surest check beforehand is the one that found the interior light's request: run the lamp test in ISTA with
Wireshark on the ENET cable and compare its bytes with `2E D5 42 …` (`BMWCOLOR/tools/parse_ista_pcap.py`).
