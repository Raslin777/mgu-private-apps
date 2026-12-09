# Adaptive Check 0.1.0

Shows what the **Adaptive** driving mode is doing, and why. In Adaptive the car
moves by itself between a Comfort, a softer and a Sport chassis state, by a set
of rules about how the car is being driven and what road it is on. This app

- takes the same inputs the car uses, as far as an app can get them,
- runs the same rules on them, 50 times a second,
- shows the state the rules arrive at and which rule voted for it, and
- shows beside it **the chassis setting the suspension unit was really given**.

Where the two differ, the car is right and the app is wrong: the difference is
the thing to look at.

**Read-only.** The app listens to values the car sends to the head unit and
asks five control units for values with "read data by identifier". It changes
nothing in the car: no coding, no writing, no session, no actuator test.

**Offline-tested, not car-tested.** Nothing in 0.1.0 has run on a car. Which
values arrive and which control units answer is exactly what the first run
will show; the pages "Inputs" and "Reads" are there for that.

![The Adaptive page, simulated](preview/1-adaptive.png)

The other pages: [Rules](preview/2-rules.png), [Inputs](preview/3-inputs.png),
[Reads](preview/4-reads.png). The pictures in `preview/` are drawn from a
made-up drive. They are not photographs and not evidence of anything measured.

## Install and use

1. In MGU Store, add `Raslin777/mgu-private-apps` as a **Releases** source,
   refresh, and install **Adaptive Check 0.1.0**. Alternatively use the
   release's `catalog.json`. The app needs no other app.
2. Open **Adaptive Check**. It does not start by itself: it works from the
   moment it is opened.
3. Select the **Adaptive** driving mode and drive. The first page compares
   the two states and counts how long they agreed.

Buttons: **Next page** / **Previous page**, **Ask all reads again** (tries every
diagnostic read once more, also the ones that were resting), **Reset counts**,
**Write to log** (writes every input, read and rule as lines to the app's log,
for sending on; no position is among them), **Settings**.

Do not operate the app while driving. Have a passenger look, or use
**Write to log** when parked.

## The pages

| Page | What is on it |
|---|---|
| Adaptive | The state the rules arrive at, the vote counts of the three columns, whether the car is in the low-speed zone, what holds a change back. Beside it the chassis setting the suspension unit was given, whether the two agree, for how much of the time in Adaptive they agreed, and the damper valve currents. Below: the last rules that fired with their votes, and the live values the rules compare. |
| Rules | The 20 rules that are switched on, each as running, waiting for an input or without any source, with its votes and how often it fired. |
| Inputs | Every input: its value, where it comes from, and whether it is arriving. |
| Reads | Every diagnostic read: the control unit, the identifier, answered / refused (with the reason) / no answer, how often, and the bytes of the last reply. |

## What it reads

### Values the car sends by itself

Subscriptions only. "Seen" means the value has been seen arriving at an app on
the test car (a 2020 G12 750i); the others are in the head unit's list of
forwarded values but have not been seen yet.

| Input | Service | Seen |
|---|---|---|
| Selected driving mode | `drivingexcitement.FES` | yes |
| Speed | `vehicle.Vehicle2` | yes |
| Engine speed | `vehicle.CDS` | yes |
| Acceleration forward and sideways, yaw rate | `vehicle.CDS2` | not yet |
| Steering angle | `drivingexcitement.XView` | not yet |
| Gearbox program (D / S / M) | `misc.MDrive` | not yet |
| Forward gear engaged | `infrastructure.VehicleInformation` | not yet |
| Car parked | `infrastructure.VehicleCondition` | yes |
| Turn indicator | `body.Light` | not yet |
| Cruise control on | `displaydata.DisplayDataServer2`, older cars `displaydataserver.DisplayDataServer` | not yet |
| Distance to the vehicle ahead | `dass.GapVehicleAhead` | yes; its unit is not settled |
| Speed limit shown | `dass.TrafficSignRecognition` | yes, once |
| Type of street | `navigation.currentlinkinfo.CurrentLinkInfo` | not yet |

From the navigation only the street type is taken. The same message carries
the number of the road link the car is on; the app does not keep, show or log
it.

### Diagnostic reads

The accelerator pedal is not sent to apps at all, and six rules need it. So
the app asks the control units, with service 22 only, one request at a time.

| Read | Control unit | Identifier | Every |
|---|---|---|---|
| Accelerator pedal, % | Gearbox (18) | `DA2C` | 0.5 s |
| Kick-down switch | Gearbox | `DA1F` | 1 s |
| Brake light switch | Gearbox | `DA28` | 1 s |
| Gear and drive stage (D, or the S/M gate) | Gearbox | `DA2E` | 2.5 s |
| Selector lever | Gearbox | `DA27` | on a check only |
| **Chassis setting given** (3 Sport, 4 Comfort, 5 Comfort Plus) | Suspension unit (76) | `DD3D` | 2.5 s |
| Side force, speed, mode value | Suspension unit | `DD3A` | 2.5 s |
| Damper valve currents, mA | Suspension unit | `DC0A` | 3 s |
| Speed limit from the map and the camera | Front camera (5D) | `D3AA` | 3 s |
| Yaw rate | Brake unit (29) | `DBD9` | stand-in |
| Acceleration sideways / forward | Brake unit | `DBDA` / `DBDB` | stand-in |
| Brake pressure | Brake unit | `DBE5` | stand-in |
| Steering (pinion) angle | Steering (30) | `DB57` | stand-in |

A stand-in is asked only while the car does not send that value by itself (or,
for the brake pressure, while the brake light switch read gives nothing).

**None of these reads has been tried on a car through the head unit.** On the
test car only the body unit has ever answered a diagnostic request from an
app. A unit may answer, refuse or stay silent. The app copes with all three:
a read that is refused three times in a row rests for a minute, a unit that
answers nothing rests for 45 seconds, and the page "Reads" says which it was.
With the pedal read missing the six pedal rules show "waiting: pedal" and the
others still run.

### What no app can get

Looked for in the head unit's services and in the diagnostic descriptions of
the control units, and not found:

- **The Adaptive state itself.** It lives in the brake unit, and that unit's
  diagnostic description lists no read for it. Its result, the chassis
  setting, is what the suspension unit read above shows.
- **Bends ahead on the map** (2 rules: "Easy bend ahead", "Fast bend ahead").
  The car's own map-ahead data goes to the brake unit, not to apps.
- **The built-up area flag.** The low-speed zone then rests on the street type
  alone.

## The rules

25 rules are looked at every 20 ms; 20 are switched on. Each rule that fires
gives votes to three columns: **Comfort**, **soft** (the town state: Comfort
Plus on cars that have it) and **Sport**.

| Rule | Fires when | Votes C / soft / S |
|---|---|---|
| Following a vehicle | 7 s behind a vehicle within the following distance for the speed, not accelerating, no indicator, not in S | +100 / 0 / 0 |
| Sporty bend | the side force peaks above the sporty level for the speed | 0 / 0 / +100 |
| Gentle acceleration peak | the total acceleration peaks clearly below the ordinary level | +40 / 0 / 0 |
| Strong acceleration peak | it peaks clearly above | 0 / 0 / +40 |
| Overtaking | indicator on, above 60 km/h, closing on or out-accelerating the vehicle ahead | 0 / 0 / +100 |
| Strong pedal, then hard pull | much pedal for the speed, and within 3 s the car pulls harder than ordinary | 0 / 0 / +40 |
| Pedal after moving to S | more than 30 % pedal within 7 s of moving the lever to S | 0 / 0 / +100 |
| Well over the speed limit | 3 s at more than 1.25 times a limit above 85 km/h, with pedal | -100 / 0 / +100 |
| Calm while in Sport | 10 s of little acceleration while the state is Sport | +100 / 0 / -100 |
| Kick-down | full pedal for a quarter of a second | -100 / 0 / +100 |
| Gentle bend | through a bend tighter than 300 m with little side force | +100 / 0 / 0 |
| Coasting | 5 s in gear with no pedal and no brake | +100 / 0 / 0 |
| Easy / fast bend ahead on the map | *no source* | +40 / 0 / -10 and -40 / 0 / +100 |
| Left-right steering | more than four swings of over 20 degrees, each within 2 s | 0 / 0 / +100 |
| Entering the low-speed zone | see below | 0 / +100 / 0 |
| Leaving the low-speed zone | see below | +100 / -100 / 0 |
| Hard braking | braking harder than the hard level for the speed | 0 / 0 / +100 |
| Cruise control switched on | at the moment it is switched on | +100 / 0 / 0 |
| Half pedal at high revs, hard pull | half pedal or more at high engine speed, and within 3 s a hard pull | 0 / 0 / +40 |

**Counting.** Each column has a count from 0 to 100. Votes add to it; a vote
against empties it at once; after a second without votes it drains by one each
cycle. A column wins when it is full and no other is as high. The state then
changes, except that it is held for 5 s after a change and for as long as the
car is cornering. A parked car is in Comfort.

**The low-speed zone.** The car enters it at or below 60 km/h on a town street
(or in a built-up area), and leaves it at 70 km/h or when the street type no
longer fits. Inside it every Comfort vote goes to the soft column, and the
rules "Following", "Sporty bend", "Strong acceleration peak", "Overtaking" and
"Well over the speed limit" do not fire. Motorways never count as a zone.

### What the app assumes

The numbers were worked out by analysis; nothing has been compared with a car
yet. Beyond that, the app assumes:

- the lane the vehicle ahead is in is the car's own, the navigation data is
  valid and the function is released for the country;
- the road is flat (the car corrects "Coasting" for the gradient);
- the steering swing of "Left-right steering" is 20 degrees;
- the speed of the vehicle ahead is the car's own plus the rate at which the
  distance changes, and it is not accelerating;
- the distance to the vehicle ahead is in metres as sent (Settings can halve
  it), speed limits are in mph (Settings: km/h), and the scales of the yaw
  rate and the steering angle services are the usual ones for those signals;
- a missing brake signal counts as "braking" for "Hard braking" only.

A weak point by design: the car looks at its inputs every 20 ms, while values
reach an app a few times a second and the pedal read twice a second. Short
events (a brief kick-down, quick steering swings) can be missed, and a state
change can show up to a few seconds late.

## Settings

| Setting | Choices |
|---|---|
| Diagnostic reads (read-only) | **On** (default): all five units. **Gearbox and suspension unit only**. **Off**: listen only; the link is not even opened. |
| Speed limits on this car are in | **mph** (default), km/h |
| Distance to the vehicle ahead | **As the car sends it** (default), half of it |

## What leaves the head unit

Only `22 xx xx` requests to the five units named above, through the app kit's
read-only diagnostic link (`kit/readonly-diag.js`), which refuses every other
service before it reaches the transport: sessions, resets, clearing faults,
security access, writes, input/output control, routines and downloads. The
app's own code contains no call to the transport. The tests check both. The
app opens no network connection and writes no file but its log.

Diagnostic requests share one channel with the car's own services and with
other apps that read. If another app that polls the car is open at the same
time, both get slower.

## Build and check

Requires Python 3.11+, Git and Node.js on the PC. The builder clones the pinned
MIT app kit into `.cache/idrive-kit` (using a sibling checkout when present)
and produces an SDK-free MGU Store package:

```powershell
python tools/build.py
npm test
npm run check:node8
npm run preview
python tools/catalog.py --base-url https://github.com/Raslin777/mgu-private-apps/releases/download/adaptive-check-v0.1.0
```

For the Node 8 check, supply the official Windows Node v8.16.2 executable at
`.cache/node8.exe`. Artifacts: `dist/adaptive_check@0.1.0.tgz`,
`dist/catalog.json`, `dist/SHA256SUMS.txt`. The package contains no BMW SDK,
firmware, schema or key.

| File | What it is |
|---|---|
| `apps/adaptive_check/adaptive.js`, `tables.js` | the rules and the vote counting; they calculate only |
| `inputs.js` | the inputs, their sources and for how long a value counts |
| `listen.js` | the subscriptions and their scaling |
| `reads.js` | the diagnostic reads, their decoding and pacing |
| `view.js`, `main.js` | the pages and the program |
| `tools/harness.cjs` | a made-up car for the tests, the Node 8 check and the previews |

## First check on the car

Parked, engine running, in this order:

1. Page **Inputs**: which values are green. Selected mode, speed and engine
   speed should be.
2. Page **Reads**: which units answered. The two that matter most are the
   gearbox (pedal) and the suspension unit (chassis setting). For a read that
   is "refused", the reason is beside it; for "answered, not understood" the
   bytes are.
3. Press the pedal a little: "Accelerator pedal" should follow.
4. Switch between Comfort and Sport by hand: "Chassis setting given" should
   change between 4 and 3. That confirms what the value means before it is
   compared with anything.
5. Then drive in Adaptive, and afterwards press **Write to log** while parked.

See [VALIDATION.md](VALIDATION.md) and [NOTICE.md](NOTICE.md).
