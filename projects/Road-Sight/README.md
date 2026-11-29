# Road Sight

An iDrive 7 (MGU) app that draws what the car's front camera and parking
sensors report (lane lines, other road users, signs, the traffic light it
follows, obstacles at the bumpers) and lists every value behind the picture.
It only listens.

**Status:** versions 0.1.0 and 0.4.0 ran on one car (a 2020 G12 750i). The
scene page drew road users, brake lights, signs, the traffic-light codes and
the parking sensors there. Its lane lines were wrong at junctions, which 0.4.1
corrects. **0.4.1 itself has not run on a car yet.**

## The scene page

![Scene](preview/scene.png)

Drawn by `tools/preview.cjs` with the app's own drawing code and **invented
values**. This is not a capture from a car.

The app opens on this page. It is redrawn several times a second from the
latest values, seen from behind and above your own car.

| Drawn | Taken from | What is used |
|---|---|---|
| Lane lines and the road between them | `LaneBoundaries` | each line's offset, heading and curve; solid, dashed or double; white or yellow |
| Other road users as boxes | `ObjectRecognitionFrontCamera2` | position, size, class (car, truck, motorbike, cyclist, pedestrian), heading |
| Their brake lights and indicators | `ObjectRecognitionFrontCamera2` | brake light and flashing status per road user |
| Signs on posts | `SignRecognitionFrontCamera` | place, shape, type, the number on a speed limit |
| A signal head in the top right corner | `TrafficLightRecognitionFrontCameraLegacy` | shown while the camera follows a light; red or green lit, other codes as a number |
| Parking sensors, bottom left | `ParkDistanceInformation` | 8 sectors at each bumper, shown while one reports something |

The road user ahead in your own lane is drawn in green with its distance. The
panel on the right shows:

- **Ahead in your lane:** distance, class, braking or moving, speed.
- **Signs:** the signs in view, or the last one seen and how long ago. Below
  them the older signal's speed-limit class as a raw code.
- **Traffic light:** the light's number and colour, then its colour code,
  status, arrow, quality and position codes as the car sends them, and how
  long each colour lasted ("So far").
- **Road:** lane width, number of lines drawn, the lines that were left out
  and why (or visibility and weather when none was), how many road users are
  tracked and how old the data is.

Lane and road-user values older than 1.5 s are not drawn. Signs stay for 2.5 s
after the last message (the car only sends them while a sign is in view), and
the panel names the last sign for two minutes.

### Traffic lights

The car sends a traffic light as numbers. Two colour codes have been matched
on the test car, by its owner watching the light and the panel together on
2026-11-28:

| Colour code | Colour |
|---|---|
| 0 | red |
| 2 | green |
| 1, 3 | not matched |

The signal head lights the red or the green lamp for those two. For any other
code all three lamps stay dark and the code is shown as a number. Nothing is
guessed: yellow has not been seen yet. Code 3 was seen once, for 3 s between
two red phases.

The panel keeps a record of how long each colour lasted, for example
`green 6 s > red 22 s` or `red 3 s > code 3 for 3 s > red 41 s`. A photo of the
panel after a light went from green through yellow to red would settle the
yellow code. The record is kept by the app's background part, so it should
carry on while another screen is shown; that has not been checked on a car.

Where the light stands is not drawn: its three position numbers are not
decoded.

### Lane lines

The camera sends four lines, each as a curve with a status and its own
existence probability. Not all of them are lanes. On the test car, standing at
a junction, it also reported lines 20 to 30 degrees off the car's direction,
and version 0.4.0 drew them straight across the picture. From 0.4.1 a line is
drawn only if it keeps to all of these:

| What | Limit |
|---|---|
| The camera's own existence probability | at least 50 % |
| Direction against the car's | within 0.2 rad, about 11 degrees |
| Bend | no tighter than a 33 m radius, tightening by at most 0.002 per m² |
| Distance to the side, at the car | within 12 m |
| Length the camera vouches for | at least 3 m |

A line that fails one is left out, and the Road card says why (`Left out:
31 deg off`). A line the camera marks as predicted (carried on from memory,
not seen at this moment) is drawn fainter.

Each line has a near and a far curve piece. Whether the far piece's length is
its own or is counted from the start of the line is not known. It is taken as
counted from the start, so a line is never drawn further than the camera
vouches for; it may end sooner than the camera sees.

These limits are a judgement from two photos of the picture, not from recorded
values, and they have not run on a car.

### Parking sensors

A small top view of the car with eight sectors fanned around each bumper. A
sector that reports something is green, amber below 120 and red below 60; the
text under the car gives the smallest reading at each bumper and its sector
(`rear 121 at L1`). The drawing appears only while a sector reports something.
Otherwise one line says "parking sensors: nothing near".

On the test car the sensors reported in normal traffic, not only when parking.

### Assumed, not verified on a car

- Distances are metres, speeds metres per second, angles radians.
- x points ahead of the car and y to its left.
- The road-user lists of the separate events line up entry by entry.
- Where the car's own zero point is. The own car is drawn with it near the
  front axle.
- Lane lines are drawn 8 m back from where the camera's description starts, so
  the part beside your own car is an extension, not a measurement.
- Which reported lines are lanes, and how far the far curve piece reaches
  (see "Lane lines").
- Traffic light: number 63 or colour 15 (the catalog's defaults) mean "no
  light".
- Parking sensors: the numbers are centimetres, 250 and above mean "nothing in
  range" (the test car sent 253), and sector 1 is the outermost on each side.
  If sector 1 is the innermost instead, each half of the fan is mirrored; the
  sector name in the text is right either way.

### Not in the picture

- Where a traffic light stands, and its yellow phase (see above).
- The older services' raw numbers (legacy lanes, legacy signs, own motion).
  They are on the list pages.
- Blind-spot warnings: the car does not send them to the head unit.

## The list pages

- **Overview:** one row per service with status, how many of its events have
  arrived, total count, rate, time since the last one, and what the test car
  did with it.
- **One page per service:** every event with its count, rate and age, then every
  value of the latest event as `name = value`. Lists show how many entries are
  filled and the first four. Long events split into parts.
- **Log:** the first value of each event is written to the app log once, and
  "Log all" writes the latest value of everything on demand.

![Overview](preview/overview.png)

![A service page](preview/signs.png)

Also drawn with invented values.

## Buttons

| Button | Does |
|---|---|
| Scene | back to the picture |
| Previous / Next | move through the pages |
| Overview | the list of services |
| Live only | hide services that have sent nothing |
| More lines | next part of a long service page |
| Log all | write every latest value to the log |

It does not start by itself; open it from the app menu.

## Services

15 services, 44 subscriptions. "On the test car" is what a 2020 G12 750i did
while driving on 2026-11-28, read from the app's own overview page.

| Group | Service | Id | On the test car |
|---|---|---|---|
| Lanes | LaneBoundaries | `0xD024` | 17 a second |
| Lanes | LaneBoundariesLegacy | `0xD537` | 145 a second (9 events) |
| Lanes | Lanes | `0xD004` | 33 a second |
| Lanes | Road | `0xD029` | 2 a second |
| Lanes | LanePreciseLocalization | `0xD009` | offered, sent nothing |
| Signs | SignRecognitionFrontCamera | `0xD00A` | only while a sign is in view |
| Signs | SignRecognitionFrontCameraLegacy | `0xD534` | 10 a second, in bursts |
| Signs | TrafficSignRecognition | `0x3540` | 2 a second |
| Lights | TrafficLightRecognitionFrontCameraLegacy | `0xD536` | 17 a second, but not all the time (see below) |
| Objects | ObjectRecognitionFrontCamera2 | `0xF139` | 133 a second (8 events) |
| Objects | DAADataServer | `0xD539` | 75 a second (7 events) |
| Objects | GapVehicleAhead | `0x3539` | 50 a second |
| Objects | ParkDistanceInformation | `0x3532` | when a value changes, up to 4 a second |
| Conditions | Weather | `0xD028` | 5 a second |
| Conditions | EgoMotionLegacy | `0xD027` | 33 a second |

The traffic-light service had 24,727 messages near the end of the drive,
against 45,418 for `LaneBoundaries` at the same rate. So it was silent for
nearly half of the drive. It may send only while the camera follows a light;
that is not confirmed. The one photo of its page shows light 3 with colour
code 2 and quality 10.

Version 0.1.0 listed 29 services. The 14 that the test car never offered are
no longer subscribed: `LaneBoundariesLegacy2`, `SemanticLaneDescription`,
`LaneChangeInformation`, `RecogFrontCameraLightDetection`,
`ObjectRecognitionFrontCamera` (the first one), `FusedSensorDetectionData`,
`RecogFrontCameraObjectlist`, `ObjectListSuAAR`, `LateralCollisionAvoidance`,
the three `AssistedDrivingView...` services, `BlockageAndWeatherFrontCameraMain`
and `AutonomousDrivingOffboardRoadApproval`. Another car may offer some of
them; add them back in `tools/gen_services.py` to look.

The exact list is `apps/road_sight/services.js`, generated from your own
interface catalog by `tools/gen_services.py`.

## Reading the overview

| Status | Meaning |
|---|---|
| receiving | events are arriving |
| offered, silent | a unit offers the service but has sent nothing yet |
| not offered | no unit on this car offers it |
| subscribed | the subscription was accepted and nothing has been heard about the service |
| refused | the head unit did not allow the subscription (see the log) |

## Safety

Read-only by construction: for the car-side services the manifest declares
notifications only, with no writable field and no method. A test fails the build
if that changes.

The picture is a viewer for curiosity and for working out what the values
mean. It can be late, incomplete or wrong. Do not use it to judge distance,
traffic, a traffic light or a parking gap, and do not operate the screen while
driving.

## Build

```
python tools/gen_services.py <your catalog.json>   # only after the catalog changes
node --test tests/*.test.cjs
node tools/check-node8.cjs
python tools/build.py
node tools/preview.cjs                             # the pictures above
```

Output: `dist/road_sight@<version>.tgz`. The build uses the pinned MIT app kit
(`cauliflowermossgrape/idrive7-apps` at `2c6cfdf`) and does not include BMW's
SDK. Install the `.tgz` through MGU Store.

## Limits

- The list pages show values as the car sends them. The older services send
  raw numbers without a unit.
- If the head unit refuses a subscription, the overview shows which; the rest
  keep working.
- The scene asks for 8 frames a second. Without the kit's GPU renderer each
  frame is drawn in JavaScript and sent as an image, so the real rate on the
  head unit may be lower. It has not been measured.
- A stray piece of the title shows in the head unit's own header bar next to
  the app name. It is outside the app's drawing area and is not fixed.

## Versions

- **0.4.1** After the first run of the scene on the car. Traffic light: code 0
  lights the red lamp and code 2 the green one, as matched on the car. Lane
  lines: a line is drawn only if it could be a lane the car drives along; the
  others are left out and named. A far curve piece is no longer drawn beyond
  its stated length.
- **0.4.0** Parking sensors drawn. Traffic light shown with all its codes, a
  signal head in the picture and a record of how long each colour code lasted.
  Speed-limit class of the older sign signal. "No data" for the traffic light
  now reads "No light tracked", because the car stops sending when it follows
  none.
- **0.3.0** Scene page. Services cut to the 15 the test car offers. Headings
  moved down (the display covers the top strip of the drawing area). Long
  values now keep their start and their end instead of being cut off.
- **0.2.0** Signs, traffic lights and cars only. Not published.
- **0.1.0** 29 services, list pages only.
