# Road Sight

An iDrive 7 (MGU) app that draws what the car's front camera reports (lane
lines, other road users, signs) and lists every value behind the picture. It
only listens.

**Status:** the list pages ran on one car (a 2020 G12 750i) with version 0.1.0.
**The scene page, new in 0.3.0, has not run on a car yet.**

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

The road user ahead in your own lane is drawn in green with its distance. The
panel on the right shows:

- **Ahead in your lane:** distance, class, braking or moving, speed.
- **Signs:** the signs in view, or the last one seen and how long ago.
- **Traffic light:** the raw codes the car sends. They are not matched to
  colours yet, so no lamp is lit.
- **Road:** lane width, number of lines seen, visibility, weather, how many
  road users are tracked and how old the data is.

Lane and road-user values older than 1.5 s are not drawn. Signs stay for 2.5 s
after the last message (the car only sends them while a sign is in view), and
the panel names the last sign for two minutes.

### Assumed, not verified on a car

- Distances are metres, speeds metres per second, angles radians.
- x points ahead of the car and y to its left.
- The road-user lists of the separate events line up entry by entry.
- Where the car's own zero point is. The own car is drawn with it near the
  front axle.
- Lane lines are drawn 8 m back from where the camera's description starts, so
  the part beside your own car is an extension, not a measurement.

### Not in the picture

- Traffic-light colour (raw codes only, see above).
- The older services' raw numbers (legacy lanes, legacy signs, own motion,
  parking distance). They are on the list pages.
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
| Signs | SignRecognitionFrontCameraLegacy | `0xD534` | 10 a second |
| Signs | TrafficSignRecognition | `0x3540` | 2 a second |
| Lights | TrafficLightRecognitionFrontCameraLegacy | `0xD536` | 17 a second |
| Objects | ObjectRecognitionFrontCamera2 | `0xF139` | 133 a second (8 events) |
| Objects | DAADataServer | `0xD539` | 75 a second (7 events) |
| Objects | GapVehicleAhead | `0x3539` | 50 a second |
| Objects | ParkDistanceInformation | `0x3532` | 4 a second |
| Conditions | Weather | `0xD028` | 5 a second |
| Conditions | EgoMotionLegacy | `0xD027` | 33 a second |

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
mean. It can be late, incomplete or wrong. Do not use it to judge distance or
traffic, and do not operate the screen while driving.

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

- **0.3.0** Scene page. Services cut to the 15 the test car offers. Headings
  moved down (the display covers the top strip of the drawing area). Long
  values now keep their start and their end instead of being cut off.
- **0.2.0** Signs, traffic lights and cars only. Not published.
- **0.1.0** 29 services, list pages only.
