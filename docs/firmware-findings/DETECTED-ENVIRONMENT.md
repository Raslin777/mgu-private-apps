# Detected environment: lanes, objects, signs, traffic lights

> Part of the [firmware findings](README.md) in this repository. Working notes, published as written
> apart from references to material that is not published.

Written 2026-11-22 for the 2020 750i (G11/G12) from files only. **Corrected
2026-11-28 with what the car sent** on one drive: see "Seen on the car" below.
The file evidence turned out to be a poor guide to what the car sends, so read
that section first.

Sources: **[catalog]** owner's interface catalog, **[hu-cfg]** the head unit's
vsomeip configuration, **[hu-fw]** head-unit firmware image, **[bdc-gw]** BDC
gateway table 413b 012_039_003, **[ista]** ISTA database, **[car]** photos of
the Road Sight 0.1.0 app's pages taken on the car on 2026-11-28.

All 20 services in this group are **read-only**: 58 notifications, no setter and
no method. An app can listen; it cannot influence the camera.

## Seen on the car

One drive of about 45 minutes on 2026-11-28, Road Sight 0.1.0 subscribed to 29
services. Counts are from its overview page near the end of the drive. [car]

| Service | Id | Events heard | Messages | Rate | What it carried |
|---|---|---|---|---|---|
| `LaneBoundaries` | `0xD024` | 2 of 2 | 45,418 | 17/s | 4 lane lines: offset, heading, curvature, valid length; lane width 2.8 |
| `LaneBoundariesLegacy` | `0xD537` | 9 of 9 | 370,480 | 145/s | raw lane values; the "next left / right" block was unfilled |
| `Lanes` | `0xD004` | 3 of 3 | 90,362 | 33/s | not photographed |
| `Road` | `0xD029` | 1 of 1 | 5,394 | 2/s | not photographed |
| `LanePreciseLocalization` | `0xD009` | 0 of 1 | 0 | | offered by a unit, sent nothing |
| `SignRecognitionFrontCamera` | `0xD00A` | 1 of 1 | 130 | only while a sign is in view | sign type, shape, side, position in metres, speed unit MPH |
| `SignRecognitionFrontCameraLegacy` | `0xD534` | 1 of 2 | 2,610 | 10/s in bursts | not photographed |
| `TrafficSignRecognition` (`de.bmw.dass`) | `0x3540` | 1 of 1 | 5,483 | 2/s | speed-limit class 8, unit code 1, raw |
| `TrafficLightRecognitionFrontCameraLegacy` | `0xD536` | 1 of 1 | 24,727 | 17/s while sending | light ID 3, position 252 / 124 / 86, status 0, arrow 0, colour 2, quality 10 |
| `ObjectRecognitionFrontCamera2` | `0xF139` | 8 of 8 | 359,528 | 133/s | 7 tracked objects with speed, acceleration, heading |
| `DAADataServer` | `0xD539` | 7 of 7 | 211,592 | 75/s | object lists, road model, traffic density per lane |
| `GapVehicleAhead` (`de.bmw.dass`) | `0x3539` | 3 of 3 | 135,436 | 50/s | vehicle ahead: id, type, stopped or moving, gap 28 (raw) |
| `ParkDistanceInformation` (`de.bmw.dass`) | `0x3532` | 2 of 2 | 1,605 | on change, up to 4/s | 8 front and 8 rear sectors; 253 with nothing near, 121 and 163 at the rear left |
| `environmentalconditions.Weather` | `0xD028` | 1 of 1 | 13,544 | 5/s | CLEAR, range of sight UNKNOWN |
| `EgoMotionLegacy` | `0xD027` | 2 of 2 | 90,288 | 33/s | own motion as raw numbers with offsets |

Not offered on this drive (subscription accepted, no availability and no data):
`LaneBoundariesLegacy2`, `SemanticLaneDescription`, `LaneChangeInformation`,
`RecogFrontCameraLightDetection`, `ObjectRecognitionFrontCamera` (the first
one), `FusedSensorDetectionData`, `RecogFrontCameraObjectlist`,
`ObjectListSuAAR`, `LateralCollisionAvoidance`, the three
`AssistedDrivingView...` services, `BlockageAndWeatherFrontCameraMain` and
`AutonomousDrivingOffboardRoadApproval`. `learning.RoadSegmentData` and
`learning.Learning` were not tried.

What that settles:

- **Named values arrive.** The head unit hands an app each event as named
  members, with enum values as their names (`ELEMENT_MEASURED`, `DIAMOND`,
  `CAR_WITH_OR_WITHOUT_TRAILER`). [car]
- **The newer services use plain units.** Lane width 2.8, a lane line 1.45 to
  the left, a sign 10.2 ahead, 4.9 to the right and 3.1 up, headings of 3.14
  for oncoming traffic: metres and radians, x ahead and y to the left fit all
  of them, except a lane line's angle, which is in degrees (see below). One
  reported sign matched the sign visible through the windscreen
  in type of shape, side and rough position. This is a fit to a handful of
  values, not a calibration. [car]
- **The legacy services are raw.** Traffic-light colour, speed-limit class,
  gap to the vehicle ahead and own motion are numbers without a unit or a value
  table. They have to be matched on the car.
- **The traffic-light event does not run all the time.** It had 24,727
  messages against 45,418 for `LaneBoundaries` at the same rate over the same
  drive. It may only send while the camera follows a light; that is not
  confirmed. [car]
- **Traffic-light colour codes 0 and 2 are matched.** With Road Sight 0.4.0 on
  the evening of 2026-11-28 the owner watched lights and the app's panel
  together: colour code 0 is red, 2 is green. Yellow has not been seen. Code 3
  appeared once for 3 s between two red phases; codes 1 and 3 are not matched.
  Two lights as sent: ID 60, colour 0, status 0, arrow 1, quality 6, position
  109 / 122 / 48; and ID 4, colour 0, status 0, arrow 0, quality 6, position
  82 / 125 / 61. [car]
- **A lane line's angle in `LaneBoundaries` is in degrees, not radians.**
  Corrected on 2026-11-29. The photo of the first line was read again at full
  resolution: angle 0.4478 (it had been copied down as 0.0478), for a measured
  line with existence probability 1 on a straight road. As radians that is 26
  degrees across the lane. Road Sight 0.4.0 and 0.4.1 read it as radians: 0.4.0
  drew lines 20 to 30 degrees off the car's direction, and 0.4.1, which left
  out anything above 0.2, showed almost none. An earlier version of this note
  took those steep lines for junction markings; that was wrong. Road users'
  headings in `ObjectRecognitionFrontCamera2` are radians (3.14 for oncoming
  traffic). No program in the head unit uses the angle, so this rests on the
  car's values. [car]
- **One lane line as the car sends it:** `laneBoundaryInvalidFlags` 254,
  `ELEMENT_MEASURED`, existence probability 1, both vertical curvatures 0,
  `LANE_BOUNDARY_MODEL_AVAILABLE`; `pointSegment1` flags 252, x 0, y 1.45;
  `baseSegment1` flags 252, angle 0.4478, curvature -0.0006;
  `parametersSegment1` flags 252, curvatureChange 0, validLength 20.87;
  `parametersSegment2` flags 255, 0, 0; id 6, accuracyLevel 255. The lane
  width came as 2.8 with flags 254. [car]
- **The "invalid" flags, read off that message:** a set bit marks a number of
  that part as not given, counted from bit 0 for the part's first number, and
  the unused bits are set too. 252 = both numbers given, 255 = none (the second
  curve piece, all zeros), 254 on the line = existence probability given, the
  two vertical curvatures not. One message; not confirmed further. [car]
- **The order of the four lines** is left, right, second left, second right.
  The head unit's positioning service stores entry 0 as the left lane boundary,
  1 as the right, 2 as the second left and 3 as the second right
  (`LaneBoundariesImpl::onLaneBoundariesEvent` in
  `/usr/lib/navsens/libnavsens_mgu.so`, 21-11 image). It fits the car: entry 0
  was 1.45 to the left. [firmware + car]
- **Speed-limit class, one observation:** class 9 while the instrument cluster
  showed a 45 mph limit. [car]
- **Parking sensors report while driving**, not only when parking. The values
  are probably centimetres with 253 for "nothing in range", and which sector
  number is the outermost is not known. [car]

## Where the data comes from

| Unit | ISTA variant | Address | Role |
|---|---|---|---|
| Front camera | `kafasg11` "Camera-based driver assist system" | 0x5D | detects lane markings, signs, traffic lights, objects |
| Driver-assistance computer | `sas_g11` "Optional extra system" | 0x22 | fuses camera and radar; object lists, road model |
| BDC gateway | `swfl_0000413a` | 0x40 | republishes some camera results as "Legacy" SOME/IP events |
| Head unit | MGU | 0x63 | client: navigation and the assisted-driving display |

Three routes exist, with different strength of evidence:

1. **Republished by the BDC gateway.** The gateway table lists the events
   (record kind 0x21, UDP port 30501). The camera sends them on a vehicle bus
   and the gateway turns them into SOME/IP. [bdc-gw]
2. **Sent to the head unit by the assistance computer.** The head unit's own
   configuration rate-limits `LaneBoundariesLegacy2` to one event per 200 ms.
   A rate limit only exists for events that really arrive. [hu-cfg]
3. **Defined, with a client library on the head unit, but no evidence the car
   sends it.** The head unit carries generated client code for every service in
   this group (`libde.bmw.environmentalmodel.proxy.someip`), which shows the
   software supports them, not that this car's units offer them. [hu-fw]

The head unit's navigation sensor library (`/usr/lib/navsens/libnavsens_mgu.so`)
uses `LaneBoundaries`, `Lanes` and lane-change data, for lane-level positioning.
[hu-fw]

### Who in the head unit uses the lane data (traced 2026-11-29)

Every file extracted from the 21-11 image was searched for the interface
names, and the one user was disassembled. [hu-fw]

- **`LaneBoundaries` has one real user: the positioning service.**
  `LaneBoundariesImpl::onLaneBoundariesEvent` hands the first four entries of
  `laneBoundaryFront` to `updateLaneBoundary`, which copies four things per
  line: existence probability, colour, type, and the sideways offset
  (`pointSegment1.y`, logged as "laneBoundaryDistance"). It marks all four as
  valid without looking at the "invalid" flags, and it never reads angle,
  curvature or valid length. Entry 0 goes to the left boundary, 1 to the right,
  2 to the second left, 3 to the second right.
- The other files that name `LaneBoundaries` are the generated client library,
  `libnavsens_pf.so`, `libsensors-service.so`, `gnssd` and the GNSS libraries
  (all positioning). `/usr/bin/sdip-ar` names the curve types, but only in code
  that writes events out as JSON (`commonapicollector`, `serializeToJson`): a
  data collector by its symbol names, not traced further.
- ~~Nothing in the head unit draws lanes.~~ Wrong: that search covered only
  the first firmware set. `SAbController` and `HmiDisplayClusterScenes`, in the
  second set, read `DAADataServer` and build the Assisted Driving View (below).
- **The lane picture BMW shows is drawn by the instrument cluster**, and not
  from this data: see the next section.

### How the instrument cluster draws its lanes (traced 2026-11-29)

The cluster's firmware (`IC_HIGH__BO_G4_1`, version 090_005_001 from the ISTA
data for the 7 Series platform) was unpacked on the build PC. It is
Bosch software on an Intel processor under Green Hills INTEGRITY, without a
symbol table. What follows comes from the names, scene paths and service list
left in its main program; no function was disassembled. [ic-fw]

- **The cluster never receives lane geometry.** Its SOME/IP services are
  `DISTRIBUTEDRENDERING` (scene provider, scene renderer, resources: BMW's
  RAMSES, through which the head unit draws the map and other content into the
  cluster), `DCSM`, `DisplayDataServer`, `REMOTEINSTRUMENTCLUSTER.DisplaySink`,
  `KombiInterface`, `HMIControl`, `Showroom`, `ConsumptionHistory`,
  `BcPersonal`, `StartupSync`, `ResetLogic`, a test and a tracing service.
  `DAADataServer`, `LaneBoundaries`, `RoadModel`, the `AssistedDrivingView...`
  services, "clothoid" and "curvature" do not occur anywhere in the program.
- **Its lane picture is a fixed 3D model.** The driver-assistance display is
  one scene part (`...|FAS|ACCBars_MinStatus_SA|...`) holding the distance
  bars, the car ahead, a steering wheel and two "rails": `rail_A` and
  `rail_B` under `LSARails`, each with a shadow, plus two lane-change arrows.
- **A rail has no shape input.** Its inputs are `LaneA` / `LaneB` (shown or
  not), `LaneAOpa` / `LaneBOpa` (opacity), `LaneAGreen`, `LaneARed`,
  `LaneBGreen`, `LaneBRed` (colour), and for a lane change
  `LaneChangeTransformX`, `LaneChangeTransformZ` and the arrows' opacity. The
  rail's shader takes a texture, a colour, a mask and three numbers that shift
  its far end sideways and stretch it (`u_shiftXTop`, `u_stretchX`,
  `u_stretchZ`, `u_lanechange`). The colours are fixed palette entries
  (`KI_FAS_ACTIVE` green, `KI_FAS_BRIGHTGREY`, `KI_FAS_RED`, `KI_FAS_WHITE`,
  `KI_FAS_YELLOW`).
- **What sets those inputs** is a small status interface of the steering and
  lane assistant: `HmiAggrLDMSta_GetCurrentLaneMarkingColor`,
  `GetRuekoLaneMarkingColor`, `IsCurrentLaneMarkingLength`,
  `GetRuekoSteeringWheelColor` and `IsRuekoSteeringWheelBig`. A colour per
  marking and a flag for its length: status values, no positions.
- **The cluster does not make the Assisted Driving View itself.** It has a
  slot for content provided from outside (`DCSM_SA`, with widgets named
  `SA_AdpCluster` and `SA_MinimalStatus...`), and renders what the head unit
  sends into it. The rails above are its own small status display beside that
  view.

**Corrected on 2026-11-29.** An earlier version of this section said that this
firmware has no 3D view of the surroundings, that neither unit draws lanes, and
that the road model has no reader. The owner pointed out that the cluster does
show an Assisted Driving View with lanes and cars in other lanes. The mistake
was to search only the head unit's first firmware set (`swfl`); its programs
for this are in the second set (`swfk`). See the next section.

### Who makes the Assisted Driving View (traced 2026-11-29)

From the head unit's `swfk` packages (018_027_001, the 21-07 data for the 7
Series platform). [hu-fw]

1. The assistance computer sends `DAADataServer`: road model, object lists,
   object assignment, lane information and the 256-byte FAS view block.
2. **`/usr/bin/SAbController`** in the head unit reads all seven events. Its
   package describes it as the "Sicht/Absicht" middleware: it takes the raw
   environment model from the assistance computer through `DAADataServer`,
   post-processes and filters it, and sends out a scene description that the
   HMI receives and renders. The model itself is
   `/usr/lib/libSAbModel.so.1.2`.
3. The scene description is the service
   **`de.bmw.infotainment.navigation.sichtabsicht.SichtAbsicht`** (`0xFB09`,
   instance `Main_Instance`), event `cyclicSceneUpdate`, with the fields
   `operatingState`, `configuration`, `assistViewStatus` and
   `widgetConfiguration`. It is in the owner's app catalog, so an app can ask
   for it. [catalog]
4. `/usr/bin/HmiDisplayClusterScenes` (and `HmiMain3D`) name the Assisted
   Driving View and use RAMSES: they build the 3D scene, which the cluster
   renders in its `DCSM_SA` slot.

What the scene holds [catalog]: a display state; the own car (sideways
position, speed, lane id, cruise control state with set and actual distance and
following state, lane assistant state with a manoeuvre and how the left and
right line are to be shown, including "warning lane change" and "warning lane
departure"); a list of detected objects (id, class from motorbike to bus, lane
id, position, speed, length, width, height, highlight none / following /
warning); and the lanes (id, available, centre, width). Lanes have no curve.

The model's settings, by the names left in `SAbController`: `neighborLaneYMin`,
`neighborLaneYMax`, `neighborLaneHysteresis`, `neighborLaneMinEgoVelocity`,
`objectMinSpeed`, `objectMinXForSelection`, `objectExpireTime`,
`laneExpireTime`, `objectExistenceProbabilityThreshold`,
`newLaneExistenceProbabilityThreshold`, `egoLaneDisplacementMax`,
`egoLaneDisplacementRate`, `egoLaneChangeThreshold`,
`maxValidEgoLaneCenterlineYDeviation`, `maxViewingDistanceEgoLaneStandStill`,
`xCompressionEnabled` with a compression curve, `emulateAccDistance`,
`pullFollowedObjectToEgoLane`, `predictLostObjects`,
`useLaneTypeForVisibilityCheck`, `suppressLanesBasedOnMap`,
`laneDepartureWarningMinimumDisplayTime`,
`laneChangeWarningMinimumDisplayTime`, `minElapsedChangeObjectClass`,
`minElapsedLockObjectClass` and about thirty more. It reads an optional file
`/usr/share/SAbModel.txt`, which is not in the packages; the default values are
in the program and were not read.

**Answered on 2026-11-29: an app is granted this service and the scene
arrives.** With Road Sight 0.5.1 on the car, the road users taken from it and
its hands-off state showed (the owner's report, without photos). [car]

Still not known: how often the scene is sent and whether it is sent while the
view is not shown, and its exact units and zero point. No value of it has been
photographed.

Not known: which firmware version the owner's cluster runs, and where the
status values come from (which bus messages the cluster turns into them).

### The road model the car sends

`DAADataServer` (`0xD539`), which this car sends, carries more than object
lists. From the catalog: [catalog]

- `RoadModel`: `leftLane`, `egoLane`, `rightLane`. Each has a centre line
  (`numSegments`, a start point, five chain pieces of angle, curvature,
  curvature change and valid length, and a confidence per piece), a width with
  its confidence, a lane-ending type, an existence probability and a track id.
- `ObjectListMerged`: six objects with heading, curvature, length, width,
  range, lane (`objLaneFrr`, `objLaneLine`), movement direction, indicator
  status and gap values.
- `LaneInformation`: lane type and traffic density for the left, own and right
  lane.
- `FASView`: a 256-byte block ("FAS" is BMW's abbreviation for driver
  assistance).

Three lanes as centre line plus width is a tidier description of the road
than `LaneBoundaries`, the camera's raw line list. The head unit's `SAbController` reads it to make the scene for the
Assisted Driving View (see below). The
values of `RoadModel` have not been seen on the car; Road Sight 0.4.2 prints
the own lane's numbers as sent so that a photo shows them.
## Road data from the navigation system (looked up 2026-11-29)

Asked for Road Sight: what can the navigation tell an app about the road?
From the catalog, and from the list of installed packages in the head unit's
21-07 software (the opkg database in `swfk_000073b7`; a `...stub.someip`
library means the head unit provides that interface). **Nothing here has been
tried on the car**, and the car's own software version is not known.
[catalog] [hu-fw]

| Interface | Id | In the 21-07 software | What it carries |
|---|---|---|---|
| `navigation.currentlinkinfo.CurrentLinkInfo` | `0xFB23` | provider library | field `currentLinkInfo`: street type (one-way or both directions, with or without dividing, urban, city motorway, highway, federal highway, entry, exit), functional road class, a gantry flag. The field also has a setter: never call it |
| `navigation.guiding.Guidance` | `0xFB1A` | provider and client | `currentRoad` (name), `nextIntersection` (name, distance), `isOnGuidableRoad`, `guidanceState`, `currentLaneGuiding` (rows of lanes with turn directions, solid or dashed markers, the lane the car is in, the recommended lane) |
| `navigation.positioning.Positioning` | `0xFB0C` | provider and client | `currentLocation` (heading, map-matching status, location), `rawPositionData` |
| `navigation.foresight.LanePosition` | `0x3117` | **no library** | lanes at the car from the map: type, markings, own lane and confidence |
| `navigation.foresight.MapApiLinksSD` | `0xB085` | **no library** | map links around the car: shape points, curvature, lane counts, traffic lights, the most probable path |
| `navigation.externalize.adasng.CCP` | `0xB082` | **no library** | lane count, road class, ramp, roundabout, urban flags, speed limit |
| `navigation.ADAS` | `0xB51D` | in the base navigation library | the "nav graph" (curve, slope and speed-limit profiles, junction and traffic-light offsets). Every field has a setter and no notifier: the head unit writes it out to the car. An app cannot listen to it |
| `navigation.mapdata.MapData` | `0xFB16` | **provider: `/usr/bin/mapdataservice`** | field `mpp` (the most probable path as a chain of map links, with side paths) and method `getDataAttributesForLinks`: per link nine attributes (street type, road class, direction of travel, two average speeds, speed limit, shape points, dangerous curve, traffic light). **No lane count**: see the correction of 2026-11-30 below |

**Corrected the same day, after a deeper look.** The first version of this
section said the map's road shape and lane count ahead are not available to
an app. That was wrong: it had only looked for interface libraries by name.
The owner asked for a deeper check; every version of every head-unit `swfk`
package in the ISTA data (346 package files) and the unpacked 21-11 `swfl` set
were then searched, each stored file unpacked in memory. [hu-fw]

- **`mapdataservice` is the way in.** Its package describes it as an API for
  OAP apps "to access MPP Structure and attributes", on the path and in its
  side branches. It runs as `nav_mapdataservice` where the navigation variant is
  "row" or "asia", provides `MapData` (`0xFB16`, instance `Main_Instance`) and
  `VolatileMapData`, and keeps a path of at least 3 km
  (`/etc/mapdataservice/mppconfiguration.ini`: `MppMininumLengthCm = 300000`,
  `MppTreeDepth = 1`). In `swfk_00005cc6`, versions 016_020_004 and 018_027_001.
- **Its attribute names and numbers,** from the name table in the program (a
  list of string pointers at `0x592740`, index = number, 0 is "Invalid"):
  1 AbsoluteDirectionAngle, 2 AdasAccuracy, 3 AdminRoadClass, 4 AverageSpeedMap,
  5 AverageSpeedWithTraffic, 6 Bridge, 7 ControlledAccess, 8 CountryCode,
  9 CrossingRestriction, 10 Curvature, 11 DangerousCurve, 12 DrivingSide,
  13 Forest, 14 FunctionalRoadClass, 15 LaneConnectivity, 16 LaneType,
  17 NumberOfLanes, 18 Parking, 19 Ramp, 20 Roundabout, 21 RouteType,
  22 ShapePoints, 23 SlopePercent, 24 SpecialSpeed, 25 SpeedLimit,
  26 SpeedLimitSource, 27 SpeedLimitUnit, 28 StreetType, 29 TollGate,
  30 TrafficLight, 31 TravelDirection, 32 Tunnel, 33 Urban,
  34 VariableSpeedSign, 35 WarningSign. ~~That the service's interface
  (`AttributeId`, a plain number in the catalog) uses these same numbers is
  assumed; no function was disassembled.~~ **Wrong: these are the program's
  own numbers, not the interface's. See the correction of 2026-11-30 below.**
- The method is a question an app has to ask (a read). The other method,
  `configureMpp`, changes the service's settings and should not be called.
- **What stays not available:** `foresight.LanePosition`,
  `foresight.MapApiLinksSD` and `externalize.adasng.*` have no program in any
  package version. The 21-11 `swfl` set has a user `nav_adasng` and names a
  process `adasng_server` in a table, but no such program is in the packages.
  Other "LanePosition" hits are the navigation's internal Genivi interface.
- **The nav graph is one-way.** The table of the head unit's CAN-to-SOME/IP
  pairs (made for these notes, not published) lists every `navigation.ADAS`
  member as "head unit -> car" except `resynchronisationNavigationGraph`. The
  programs that write it are `AdasMgu` ("Harman AdasMgu (ADAS 2.1)") and
  `mapdataservice`, both through the client side of the interface.
- `CurrentLinkInfo` is provided by `NavController` (the name occurs 31 times
  in it; the provider library is installed).
- `RoadOutputAssistedDrivingView` is named nowhere in the head unit's programs,
  only in the interface catalog the head unit carries. If it is sent, a unit in
  the car sends it.

Road Sight 0.6.0 subscribes to `CurrentLinkInfo`, five fields of `Guidance`,
`MapData.mpp` and `RoadOutputAssistedDrivingView`, and asks `MapData` for the
attributes of the links ahead (shown as sent; nothing drawn from them yet).
Whether an app is granted any of this is not known.

**Corrected on 2026-11-30, after Road Sight 0.7.0 ran on the car: an app
gets nine attributes from `MapData`, and a lane count is not one of them.**
[car] [hu-fw]

- **On the car** (one photo of the app's Map page, numbers re-read at full
  resolution): the service is offered and sends `mpp` (52 links, 3.2 km, the
  lengths fit centimetres); 712 calls of `getDataAttributesForLinks` were
  answered and none failed; asked for the numbers 1 to 35 on the current
  link, the answer held 1 2 3 4 5 6 7 9; asked for 12, 15, 16, 17, 19, 20, 22,
  28, 30, 31 on the links ahead, the answers held nothing.
- **In the program** (`mapdataservice`, 21-07, x86-64): the handler of the
  call (`0xcaac0`) converts each `AttributeFilter` with the function at
  `0xcce90`: `id - 1`, and if that is above 8 the result is 0 ("Invalid"),
  else a look-up in a table of nine 32-bit numbers at `0x2de180`:
  **28, 14, 31, 4, 5, 25, 22, 11, 30**. The function after it (`0xcceb0`) is
  the reverse, for the answer: the program's number minus 4, a table of 28
  entries at `0x2de100` that holds 4, 5, 8, 2, 7, 6, 1, 9, 3 at the places of
  4, 5, 11, 14, 22, 25, 28, 30, 31 and 0 elsewhere. The two agree.
- **So the interface's `AttributeId` is:** 1 StreetType, 2
  FunctionalRoadClass, 3 TravelDirection, 4 AverageSpeedMap, 5
  AverageSpeedWithTraffic, 6 SpeedLimit, 7 ShapePoints, 8 DangerousCurve, 9
  TrafficLight. This fits the value union of the interface member for member
  (`adasStreetTypeValue`, `frcValue`, `travelDirectionValue`, numbers,
  `coordinateListValue`, `curveSpeedVariations`, `trafficLightValue`), which
  has no member for lanes, and it fits the car: 8 (dangerous curve) was the
  one number missing on a straight stretch.
- **The lesson:** a name table in a program is that program's own list. What
  an interface accepts is decided by the function that reads the request; it
  has to be found and read before a number is used.
- NumberOfLanes, LaneType and LaneConnectivity are things the program gets
  from the navigation's internal interface (below) and does not pass on to
  apps in this version. No app-side route to them is known.
- **The speed in BMW's scene is metres a second:** the distance Road Sight
  counted from `egoVehicle.absoluteVelocityX` between link changes came to
  0.93 of the map's link lengths (median of the last five links). [car]
- **`CurrentLinkInfo.offset` is not the car's place on the link:** it stood at
  163.894 while the car was 75 m (by that count) into a link of 164 m. It
  looks like the point where the link was entered, in metres, sent when the
  link changes. Not confirmed. [car]
- **Where the lanes can come from instead:** `environmentalmodel.Lanes`
  (`0xD004`), event `LanesDetection`, which the car sends 33 times a second:
  existence probability and type (hard shoulder, car-pool, oncoming
  direction, ego direction) for the lane to the left, the one beyond it, the
  right, the one beyond it, the own lane, and the same again as "foresight".
  Two lanes on each side is all the car reports. Its values have not been
  photographed. [catalog] [car: that it is sent]
- **And from the navigation's lane row** (the owner's observation from the
  head-up display, 2026-12-01: before an exit it shows a row of lanes with
  arrows and marks the car's lane). In the catalog: [catalog]
  - `navigation.guiding.Guidance` (`0xFB1A`), field `currentLaneGuiding`
    (getter 25, notifier `0x8013`, event group 19): `rows[]`, each with
    `lanes[]` (`directionToFollow`, `otherDirections`, `directionsToFollow`
    from NONE 0, STRAIGHT_ON 1, LEFT 2, SLIGHT_LEFT 3, HARD_LEFT 4, RIGHT 5,
    SLIGHT_RIGHT 6, HARD_RIGHT 7, UTURN_RIGHT 8, UTURN_LEFT 9; `isHighlighted`;
    `additionalLaneInfo` NONE, ELLIPSIS, BUS, HOV, SCOOTER, BIKE, TOLL_ETC,
    TOLL_CASH, TOLL_ETC_CASH, BLOCKED), `laneMarkers[]` (SOLID 1, DASHED 2),
    `recommendedCarPositionLaneIndex`, `bargraphProgress`; and beside the rows
    `carPositionLaneIndex`. A lane count and the car's lane, but only while
    route guidance shows the row.
  - `infotainment.LaneGuiding` (`0xB075`), fields `laneGuiding`
    (`currentGuidingHighlightedLanes`, `currentGuidingBestLanes`,
    `currentLane`, `laneShift`, distances, `statusLaneGuiding`) and
    `extendedLaneGuiding`: the same row in a short form. The head unit's own
    service table lists it at the head unit's address, port 30506.
  - `infotainment.FeedbackLaneGuiding` (`0xB01B`), event
    `correctionDataLaneGuiding`: `currentNumberOfLanes`, `nextNumberOfLanes`,
    `currentLane`, best and highlighted lanes, distances, and `useXPadData`
    (INVALID, DATA_VALID_USEABLE, DATA_VALID_NO_CONTRADICTION, DATA_VALID,
    ONLY_CURRENT_LANE_VALID): by its names, a unit of the car telling the
    navigation how many lanes there are and which one the car is in. Not in
    the head unit's service tables read so far; who sends it, and whether
    without route guidance, is not known. If it does, it is a lane count on
    every road.
  Road Sight 0.8.0 draws the lanes and arrows from `currentLaneGuiding` and
  lists the other two as sent.
- **`currentLaneGuiding` reaches an app: seen on the car on 2026-12-01**
  (one photo, Road Sight 0.8.0 beside the instrument cluster, standing in a
  queue, the status bar showing the destination flag). The cluster showed two
  rows: two lanes straight on, and above them three lanes with a right-turn
  arrow in grey. Road Sight had an arrow in each of the two lanes of the
  nearer row. So `rows[0]` is the road the car is on and the further rows
  follow; the lanes listed from the left fits; a lane's `isHighlighted` is
  narrower than "the route goes through this lane" (one of two straight-on
  lanes had it, the cluster drew both white). Each row is a ranged guidance
  event: it also carries `distanceToDestination` and `length`. The values
  themselves have not been photographed. [car]

**Where the camera's list of road users counts from, judged on 2026-12-01
from three photos** (the owner reported that a car shown as 10 m away is about
that many feet away). [car: photos]

- `ObjectRecognitionFrontCamera2`, event `ObjectPosition`: `positionX` is a
  Float. The form this car sends (`ObjectPositionInfo2`: flags, `positionX`,
  `positionY`) has no member naming the point of the road user the position
  refers to; the older form (`ObjectPositionInfo`) has `referencePoint` in the
  position entry. Road Sight had looked for it in the recognition entry, where
  no form has it. [catalog]
- Three photos show the app's number and the vehicle itself through the
  windscreen. Standing behind an SUV: 11 sent, about 4 m between the bumpers
  (its tail 400 of 2000 pixels wide). Standing behind a high van: 14 sent,
  about 5 to 6 m (325 of 1849 pixels). A car crossing ahead: 30 sent, and
  small in the picture, 30 m away or more. Distances judged from the vehicles'
  width, taking the phone's lens as about 70 degrees wide and the phone 2.7 m
  behind the nose: good to about a metre and a half.
- So: not feet (the crossing car would be 9 m away), and not the gap. Metres
  from the middle of the rear axle to the middle of the road user fit all
  three (G12: 4.1 m from the axle to the nose; plus half the other vehicle).
  Not settled: whether the zero is exactly the rear axle, and what length the
  camera gives a vehicle seen from behind.
- Beside the 11, the same photo has the older signal
  (`GapVehicleAhead.gapVehicleDrivingAhead`, a UInt8) at 37. Not explained:
  37 tenths of a metre would be the gap; 37 steps of 0.3 m would be 11 m.
- BMW's scene (`SichtAbsicht`) also carries the cruise control's own
  distances: `egoVehicle.accState.desiredDistance` and `actualDistance`
  (Float). Units and zero not seen.
- Road Sight 0.8.2 (published 2026-12-01, not run on the car) shows the gap made this way, in feet
  where the car counts in miles, prints the number as sent beside it in the
  details view, and ahead of the car draws only the camera's list: the ghost
  cars the owner still saw with 0.8.0 (out of the own car, or split off
  another car, slower, more at speed) are one vehicle in two lists that do
  not agree on its distance.

**Lanes ahead from `MapData`, read from the catalog and the program on
2026-11-29 (asked: can the lanes each way be had in advance).** ~~Nothing tried
on the car.~~ Superseded where it speaks of lane counts: see the correction
above. [catalog] [hu-fw]

- Every value in an answer carries a `direction` (`DIRECTION_POSITIVE` 1,
  `DIRECTION_NEGATIVE` 2, `DIRECTION_BOTH` 3), a `scope` (link, point, range)
  and a `range` on the link. A lane count can therefore come per direction and
  change along a link. Whether the map fills both directions is not known.
- A question names each link with `isPositiveDirection`. Road Sight 0.6.x asks
  only in the car's direction. Asking the same link the other way is the
  obvious way to the lanes against; untried.
- The value is a union: `intValue`, `boolValue`, `floatValue`, `doubleValue`,
  `stringValue`, `travelDirectionValue` (NO 1, POSITIVE 2, NEGATIVE 3, BOTH 4),
  `byteBufferValue`, `frcValue`, `adasStreetTypeValue`, `coordinateListValue`
  (WGS84 points), `curveSpeedVariations`, `trafficLightValue`. There is no
  lane-type member: how `LaneType` (16) and `LaneConnectivity` (15) are
  written (number or byte buffer) has to be read off a real answer.
- The program takes these from the navigation's internal interface
  (`org.genivi.navigation.AdasCanPropTypes`: `NumberOfLanesLinkValues`,
  `LaneTypeLinkValues`, `LaneConnectivityLinkValues`,
  `TravelDirectionLinkValues`), so the map does hold them.
- `mpp` has no position of the car on the first link: per link only the
  descriptor, `isPositiveDirection`, `length` (unit assumed cm, as in the
  settings file) and `nextLinks` with a `drivingRanking`. The place on the path
  has to be counted from the moment the first link changes, or taken from
  `Positioning.currentLocation` (`0xFB0C`).
- The service starts only where `/run/variant/navigation/row` or `.../asia`
  exists and `/run/variant/hwvariant/base` does not. Which variant the test
  car has is not known.
- On a road with a divider the other carriageway is a link of its own and is
  not on the path.
- `CurrentLinkInfo.currentLinkInfo` also carries the link's descriptor, an
  `offset` (Float, unit not stated) and `vehicleOrientation` (Bool): the car's
  place on its link, if the offset can be understood.

**Road Sight 0.7.0 ran on the car on 2026-11-30** and drew nothing from the
map, for the reason above. The owner also reported ghost cars in the own lane
(one coming out of the own car and moving slowly ahead, one splitting off from
the car in front and dropping back). Likely cause, from the names of
`SAbController`'s settings, not from a recording: BMW's scene squeezes
distances for its view (`xCompressionEnabled`, `xCompressionLogFactor`,
`xCompressionCurve`, `viewingDistanceCompressionCurve`,
`xDisplayDistanceOffsetAcc`) and carries lost road users on
(`predictLostObjects`), so its road users are not where the camera has them.
The program reads its settings from `/usr/share/SAbModel.txt`, which is not in
the 21-07 package; the model itself is `/usr/lib/libSAbModel.so.1.2` (no
readable text). **Road Sight 0.8.0** (published 2026-12-01, ran on the car that day) asks
for the nine numbers, takes the lanes from `LanesDetection`, and matches BMW's
road users to the camera's by lane and by where squeezing could have put them.

**Road Sight 0.7.0 (published 2026-11-29)** used
this: it asks each of the first eight links of the path once in the car's
direction and once against it, keeps the answers, and draws the lanes against,
missing lanes the car's way, a divider and the road's line beyond the camera.
It guards each assumption: a lane count marked for both directions is not
drawn until a link has answered differently each way; the unit of the lengths
is read off the shape points; the place on the path is counted from the last
link change (before that: `offset` taken as a share of the link). Its Map page
(Next from the scene) shows what the map answered in words and the values of
the current link as sent, without coordinates or link numbers. **A photo of
that page is the evidence still missing for every point above.**

One more candidate from the car's side, **not tried on the car yet**:
`de.bmw.dass.pad.communication.RoadOutputAssistedDrivingView` (`0x31AE`),
events `roadSegmentUpdate` (up to 50 lane segments, each with a centre line of
points, its neighbours and successors, lane type, road type, existence
probability and whether it is on the most probable path; lane boundaries with
their own geometry) and `egoVehiclePositionUpdate`. It is the fullest road
description in the catalog. The head unit's 21-07 software has no library for
`de.bmw.dass.pad`, so it probably belongs to newer cars; one optional
subscription would tell. (The three `AssistedDrivingView...` services that the
car did not offer on 2026-11-28 are other interfaces.)

Car data Road Sight 0.5.1 subscribes to and does not use for the picture:
`ObjectProbability` and `ObjectPositionStandardDeviation`
(`ObjectRecognitionFrontCamera2`), `LaneInformation` and, beyond printing its
own lane, `RoadModel` (`DAADataServer`), `EgoMotionLegacy`.

## Evidence per service

The third column is what the files suggested on 2026-11-22; the last is what
the car did on 2026-11-28.

| Service | Id | Events | Evidence in the files | On the car |
|---|---|---|---|---|
| `LaneBoundariesLegacy2` | `0xD540` | 7 | strong: head unit rate-limits it to 200 ms (vsomeip_debounce.json) | **not offered** |
| `LaneBoundariesLegacy` | `0xD537` | 9 | good: BDC gateway table (6 of 9 events) | sends, all 9 events |
| `SignRecognitionFrontCameraLegacy` | `0xD534` | 2 | good: BDC gateway table (event 0x8001) | sends, 1 of 2 events |
| `TrafficLightRecognitionFrontCameraLegacy` | `0xD536` | 1 | good: BDC gateway table | sends, not all the time |
| `LaneBoundaries` | `0xD024` | 2 | some: used by the head unit navigation sensor library | sends |
| `Lanes` | `0xD004` | 3 | some: used by the head unit navigation sensor library | sends |
| `learning.RoadSegmentData` | `0x1537` | 1 | none: client library only | not tried |
| `ObjectRecognitionFrontCamera` | `0xD007` | 7 | none: client library only | not offered |
| `learning.Learning` | `0xD008` | 1 | none: client library only | not tried |
| `LanePreciseLocalization` | `0xD009` | 1 | none: client library only | offered, silent |
| `SignRecognitionFrontCamera` | `0xD00A` | 1 | none: client library only | **sends** while a sign is in view |
| `EgoMotionLegacy` | `0xD027` | 2 | none: client library only | **sends** |
| `environmentalconditions.Weather` | `0xD028` | 1 | none: client library only | **sends** |
| `Road` | `0xD029` | 1 | none: client library only | **sends** |
| `environmentalconditions.BlockageAndWeatherFrontCameraMain` | `0xD103` | 1 | none: client library only | not offered |
| `LaneChangeInformation` | `0xD108` | 1 | none: client library only | not offered |
| `FusedSensorDetectionData` | `0xD111` | 1 | none: client library only | not offered |
| `roadforesight.AutonomousDrivingOffboardRoadApproval` | `0xD125` | 1 | none: client library only | not offered |
| `DAADataServer` | `0xD539` | 7 | none: client library only | **sends**, all 7 events |
| `ObjectRecognitionFrontCamera2` | `0xF139` | 8 | none: client library only | **sends**, all 8 events |

The ranking did not hold. The one service rated "strong" is not offered, and
six rated "none" send data, among them the two richest (`DAADataServer`,
`ObjectRecognitionFrontCamera2`). A rate limit in the head unit's
configuration and a client library show what the software supports, not what
this car's units send. Only subscribing on the car answers that.

## How to pull the data from an app

1. **Declare each event in the app manifest** (`app.json`, under the signals
   section). Events go in `_broadcasts`; mark the block optional so the app
   still installs and runs if the car does not offer the service:

```json
"de.bmw.environmentalmodel.LaneBoundariesLegacy2": {
  "_instances": "1",
  "_optional": "lane markings from the front camera",
  "_broadcasts": ["laneMarkingList", "laneMarkingEgoLeftHandGeometry", "laneMarkingEgoLeftHandProperty",
                  "laneMarkingEgoRightHandGeometry", "laneMarkingEgoRightHandProperty",
                  "laneMarkingExtensionLeftRight", "laneMarkingNext"]
},
"de.bmw.environmentalmodel.SignRecognitionFrontCameraLegacy": {
  "_instances": "1", "_optional": "traffic signs",
  "_broadcasts": ["RecognitionTrafficSignCamera", "recognitionTrafficSignCamera2"]
},
"de.bmw.environmentalmodel.TrafficLightRecognitionFrontCameraLegacy": {
  "_instances": "1", "_optional": "traffic lights",
  "_broadcasts": ["RecognitionTrafficLightCamera"]
}
```

2. **Subscribe** with the app kit's watcher, one handler per event. This is the
   call the public cluster apps use for assistance events:

```javascript
const IFACE = 'de.bmw.environmentalmodel.LaneBoundariesLegacy2';
ctx.signals.watch(IFACE, '1', {
    laneMarkingEgoLeftHandGeometry: (v) => onLeft(v),
    laneMarkingEgoRightHandGeometry: (v) => onRight(v),
    laneMarkingList: (v) => onList(v)
}, ctx.log).then((s) => ctx.log.info(IFACE + (s.error ? ' error: ' + s.error : ' subscribed')));
```

3. **The handler receives named values**, not bytes: an object whose keys are
   the member names in the tables below, with enum members as their names.
   Confirmed on the car. The byte layouts matter only for checking a capture.

4. **Access.** Installing the app grants its user id the interfaces the
   manifest declares; nothing else is needed for a read.

5. **First run.** Count events per service and log the first payload of each.
   "Subscribed" with a count of zero means the service is not offered on this
   car. The examples above use `LaneBoundariesLegacy2`, which this car turned
   out not to offer; use `LaneBoundaries` (`0xD024`) for lanes instead.

On the wire a subscription is a service-discovery "subscribe eventgroup" sent by
the head unit's router; the provider then sends each event as a notification:
service id, event id, length, `00 00`, session, `01`, interface version, `02`,
`00`, payload.

## Payloads

A summary follows. The full layouts, generated from the interface catalog,
are not published. Sizes
are payload bytes; transport is UDP unless noted.

| Service | Event | Id | Eventgroups | Bytes |
|---|---|---|---|---|
| `LaneBoundariesLegacy2` | `laneMarkingList` | `0x8001` | [1] | 13 |
| `LaneBoundariesLegacy2` | `laneMarkingEgoLeftHandGeometry` | `0x8002` | [1] | 12 |
| `LaneBoundariesLegacy2` | `laneMarkingEgoLeftHandProperty` | `0x8003` | [1] | 14 |
| `LaneBoundariesLegacy2` | `laneMarkingEgoRightHandGeometry` | `0x8004` | [1] | 12 |
| `LaneBoundariesLegacy2` | `laneMarkingEgoRightHandProperty` | `0x8005` | [1] | 14 |
| `LaneBoundariesLegacy2` | `laneMarkingExtensionLeftRight` | `0x8006` | [1] | 4 |
| `LaneBoundariesLegacy2` | `laneMarkingNext` | `0x8007` | [1] | 31 |
| `LaneBoundariesLegacy` | `LaneMarkingEGOLeftHandProperty` | `0x8001` | [1, 2] | 14 |
| `LaneBoundariesLegacy` | `LaneMarkingEGORightHandProperty` | `0x8002` | [1, 2] | 14 |
| `LaneBoundariesLegacy` | `LaneMarkingEGOLeftHandGeometry` | `0x8003` | [1, 2] | 12 |
| `LaneBoundariesLegacy` | `LaneMarkingEGORightHandGeometry` | `0x8004` | [1, 2] | 12 |
| `LaneBoundariesLegacy` | `LaneList` | `0x8005` | [1, 2] | 12 |
| `LaneBoundariesLegacy` | `LaneBoundariesExtensionNextLeftRight` | `0x8006` | [2] | 78 |
| `LaneBoundariesLegacy` | `laneMarkingAdjacentProperty` | `0x8007` | [1] | 13 |
| `LaneBoundariesLegacy` | `laneMarkingNextLeftGeometry` | `0x8008` | [1] | 12 |
| `LaneBoundariesLegacy` | `laneMarkingNextRightGeometry` | `0x8009` | [1] | 12 |
| `SignRecognitionFrontCameraLegacy` | `RecognitionTrafficSignCamera` | `0x8001` | [1] | 11 |
| `SignRecognitionFrontCameraLegacy` | `recognitionTrafficSignCamera2` | `0x8002` | [2] | 750 |
| `TrafficLightRecognitionFrontCameraLegacy` | `RecognitionTrafficLightCamera` | `0x8001` | [1] | 9 |
| `LaneBoundaries` | `LaneChange` | `0x8002` | [2] | 12 |
| `LaneBoundaries` | `LaneBoundaries` | `0x8003` | [3] | 1193 |
| `Lanes` | `LanesDetection` | `0x8001` | [1] | 101 |
| `Lanes` | `LaneChange` | `0x8002` | [1] | 17 |
| `Lanes` | `VerticalCurvatureEgoLane` | `0x8003` | [1] | 24 |
| `learning.RoadSegmentData` | `RoadSegmentDataByteStream` | `0x8001` | [1] | 1376 |
| `ObjectRecognitionFrontCamera` | `ObjectRecognition` | `0x8001` | [1] | 268 |
| `ObjectRecognitionFrontCamera` | `ObjectPosition` | `0x8002` | [1] | 1099 |
| `ObjectRecognitionFrontCamera` | `ObjectMovement` | `0x8003` | [1] | 1019 |
| `ObjectRecognitionFrontCamera` | `ObjectPositionStandardDeviation` | `0x8005` | [1] | 1019 |
| `ObjectRecognitionFrontCamera` | `ObjectMovementStandardDeviation` | `0x8006` | [1] | 1019 |
| `ObjectRecognitionFrontCamera` | `ObjectProbability` | `0x8007` | [1] | 419 |
| `ObjectRecognitionFrontCamera` | `ObjectSensorSpecificFrontCamera` | `0x8009` | [1] | 219 |
| `learning.Learning` | `Bytestream` | `0x8001` | [1] | 1026 |
| `LanePreciseLocalization` | `LplData` | `0x8001` | [1] | 36 |
| `SignRecognitionFrontCamera` | `TrafficSignRecognitionFrontCamera` | `0x8001` | [1] | 710 |
| `EgoMotionLegacy` | `ProperMotionVehicle` | `0x8001` | [1] | 24 |
| `EgoMotionLegacy` | `ProperMotionVehicleStandardDeviation` | `0x8002` | [1] | 15 |
| `environmentalconditions.Weather` | `RecognitionWeather` | `0x8001` | [1] | 3 |
| `Road` | `LaneChangeFused` | `0x8001` | [1] | 18 |
| `environmentalconditions.BlockageAndWeatherFrontCameraMain` | `blockageAndWeatherFrontcameraMain` | `0x8001` | [1] | 88 |
| `LaneChangeInformation` | `laneChange` | `0x8001` | [1] | 29 |
| `FusedSensorDetectionData` | `objects` | `0x8001` | [1] | variable (TCP) |
| `roadforesight.AutonomousDrivingOffboardRoadApproval` | `autonomousDrivingRoadApprovalOffboard` | `0x8002` | [1] | 32 |
| `DAADataServer` | `ObjectInformation1` | `0x8001` | [1] | 1027 |
| `DAADataServer` | `ObjectInformation2` | `0x8002` | [1] | 512 |
| `DAADataServer` | `ObjectAssignment` | `0x8003` | [1] | 1193 |
| `DAADataServer` | `RoadModel` | `0x8004` | [1] | 407 |
| `DAADataServer` | `LaneInformation` | `0x8005` | [1] | 171 |
| `DAADataServer` | `ObjectListMerged` | `0x8006` | [1] | 641 |
| `DAADataServer` | `FASView` | `0x8007` | [1] | 267 |
| `ObjectRecognitionFrontCamera2` | `ObjectRecognition` | `0x8001` | [1, 2] | 164 |
| `ObjectRecognitionFrontCamera2` | `ObjectPosition` | `0x8002` | [1, 2] | 463 |
| `ObjectRecognitionFrontCamera2` | `ObjectMovement` | `0x8003` | [1, 2] | 523 |
| `ObjectRecognitionFrontCamera2` | `ObjectPolarCoordinates` | `0x8004` | [2] | 728 |
| `ObjectRecognitionFrontCamera2` | `ObjectPositionStandardDeviation` | `0x8005` | [1, 2] | 443 |
| `ObjectRecognitionFrontCamera2` | `ObjectMovementStandardDeviation` | `0x8006` | [1, 2] | 523 |
| `ObjectRecognitionFrontCamera2` | `ObjectProbability` | `0x8007` | [1, 2] | 183 |
| `ObjectRecognitionFrontCamera2` | `ObjectSensorSpecificFrontCamera` | `0x8009` | [1, 2] | 403 |

### What the main events carry

**Lane markings (`LaneBoundariesLegacy2`, `0xD540`)**

- `laneMarkingList` (13 bytes): checksum, alive counter, timestamp (seconds,
  nanoseconds), data qualifier, routing and integrity flags. Read it first: it
  says whether the rest is valid.
- `laneMarkingEgoLeftHandGeometry` / `...RightHandGeometry` (12 bytes each):
  `range` (how far ahead the marking is seen) and four polynomial coefficients
  (`coefficient0`..`3`, UInt16 each). Coefficient 0 is the lateral offset of the
  marking, 1 its heading, 2 curvature, 3 curvature change. **The scale and
  offset of the raw numbers are not in the catalog**; the invalid value is
  `0x03FF` for 0..2 and `0x0FFF` for 3, which shows they are 10-bit and 12-bit
  raw values.
- `laneMarkingEgoLeftHandProperty` / `...RightHandProperty` (14 bytes each):
  marking id, existence probability, measurement status, type (solid, dashed
  and so on), colour, branch and its distance, width of the neighbouring lane.
  All raw UInt8; value tables not in the catalog.
- `laneMarkingNext` (31 bytes): the same for the next markings left and right.
- `laneMarkingExtensionLeftRight` (4 bytes): boundary width and ratio.

**Traffic signs (`SignRecognitionFrontCameraLegacy`, `0xD534`)**

- `RecognitionTrafficSignCamera` (11 bytes), one sign per event: sign id, type,
  two add-on types, recognition quality, value (the number on a speed sign),
  speed unit, position X / Y / Z, status. Raw UInt8.
- `recognitionTrafficSignCamera2` (750 bytes): header, then a fixed block of 20
  signs (33 bytes each) and 20 quality records; `numberSigns` says how many are
  filled. This one has named value tables in the catalog.

**Traffic lights (`TrafficLightRecognitionFrontCameraLegacy`, `0xD536`)**

- `RecognitionTrafficLightCamera` (9 bytes): light id, position X / Y / Z,
  status, arrow, direction it applies to, colour, recognition quality.

On the car this event came with a light as ID 3, position 252 / 124 / 86,
status 0, arrow 0, direction 0, colour 2, quality 10. The catalog's defaults
(ID 63, positions 255, the rest 15) are what "no light" would look like.
Colour 0 is red and colour 2 is green (matched on the car, see "Seen on the
car").

**Objects and road (`DAADataServer`, `0xD539`)**: sends on the car, all 7
events, about 75 messages a second together.

- `ObjectInformation1` (1,027 bytes): up to 20 objects with type, lane,
  position, size, relative speed.
- `ObjectInformation2` (512 bytes): 20 x 25 bytes of object motion.
- `ObjectAssignment` (1,193 bytes): 20 x 59 bytes, lane assignment per object.
- `ObjectListMerged` (641 bytes), `RoadModel` (407 bytes), `LaneInformation`
  (171 bytes), `FASView` (267 bytes).

These exceed one Ethernet frame, so they travel as segmented or fragmented UDP.

## Not established

- **Units and scaling** of the legacy lane, sign and traffic-light values. They
  are raw bus values; the catalog names them but gives no factor. They can be
  fitted on the car (for example lane offset against a known lane width).
- **Which unit's IP address** offers each service. The head unit's router finds
  it by service discovery, so an app does not need it.
- **What traffic-light colour codes 1 and 3 mean** (0 is red and 2 is green),
  and what the status, arrow and position codes are. A light followed from
  green through yellow to red settles the yellow code.
- **Which of the lines in `LaneBoundaries` are lanes.** What its "invalid"
  flags mean bit by bit, and whether the second curve piece's valid length is
  its own length or the distance where the line ends.
- **Which parking-sensor sector is where**, and that the values are
  centimetres.
- ~~Whether this car's assistance equipment sends the newer services.~~
  Answered on 2026-11-28: `DAADataServer`, `Lanes`, `LaneBoundaries` and
  `ObjectRecognitionFrontCamera2` send; `ObjectRecognitionFrontCamera` (the
  first one) is not offered.
- **Why the BDC table lists only 6 of the 9 `LaneBoundariesLegacy` events** and
  one of the two sign events: the others may not be produced on this platform.
- **Which GWTB file the car carries** (the 413b family was parsed).
