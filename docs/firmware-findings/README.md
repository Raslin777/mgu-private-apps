# Firmware findings: a 2020 BMW 7 Series (G11/G12) with the MGU head unit

What we learned about the car's software while building the apps in this
repository: which driver-assistance data the car really sends, who draws the
Assisted Driving View, what the navigation's map will tell an app, which
requests the body computer's gateway accepts, and how far a few of them can be
followed through the firmware.

- **Car:** a 2020 750i (G12) with the body computer BDC3, the MGU head unit
  (iDrive 7) and the IC_HIGH instrument cluster.
- **Method:** reading files. The interface catalog from the car's head unit,
  the head unit's firmware and configuration, the body computer's gateway
  table and body program, the instrument cluster's firmware, and BMW's
  diagnostic database. Every statement carries a tag for its source.
- **What was seen on the car is tagged `[car]`:** which services sent data to
  a read-only app on drives on 2026-11-28, 2026-11-29, 2026-11-30 and
  2026-12-01, and values read off photos of that app's pages. Everything else is from files. A file shows what
  the software supports, not what a given car does.
- **None of the writes described here was sent to a car.**
- **No BMW file is in this repository.** These are our notes about them.

## The documents

| Document | Content |
|---|---|
| [DETECTED-ENVIRONMENT.md](DETECTED-ENVIRONMENT.md) | Lanes, objects, signs and traffic lights: what the car sent, where the data comes from, who in the head unit and the cluster uses it, the navigation's map service, how an app subscribes, the payloads |
| [TRACES.md](TRACES.md) | Twelve services that make the car do something (locking, horn and lights, alarm, roof, ride height, parking brake, vehicle state, key, drive mode and others), each followed from the app to the furthest point the files allow |
| [RIDE-HEIGHT.md](RIDE-HEIGHT.md) | Ride height traced end to end, with exact bytes |
| [BLIND-SPOT-ROUTES.md](BLIND-SPOT-ROUTES.md) | Every way to get the blind-spot warning into a head-unit app, with what was checked and the verdict for each |

## The findings in short

1. **What the files suggest and what the car sends are different things.** On
   one 45-minute drive a read-only app subscribed to 29 driver-assistance
   services. 14 sent data and one more was offered and stayed silent. The one
   service the files supported best was not offered, and six with no file
   evidence at all sent data, among them the two richest. A rate limit in the
   head unit's configuration and a client library show what the software
   supports. Only subscribing on the car shows what its units send.
   [DETECTED-ENVIRONMENT](DETECTED-ENVIRONMENT.md)
2. **What it sends about the road.** Four lane lines 17 times a second, with
   offset, heading, curvature and length; tracked objects with speed,
   acceleration and heading; the assistance computer's object lists and road
   model; signs with their position while one is in view; the traffic light
   the camera follows; weather; the vehicle ahead; and the parking sensors,
   also while driving.
3. **Units.** The newer services use metres and radians, x ahead and y to the
   left. One exception cost two app versions: a lane line's angle is in
   degrees. The "Legacy" services send raw numbers without a unit. Of the
   traffic light's colour codes, 0 is red and 2 is green (matched on the car).
   A road user's distance in the camera's list is not the gap to it. Three
   photos that show the number and the vehicle itself (11 with about 4 m
   between the bumpers, 14 with 5 to 6 m, 30 for a car 30 m off or more) fit
   metres counted from the middle of the car's rear axle to the middle of the
   road user, and rule out feet `[car]`.
4. **An app gets named values, not bytes.** The head unit hands each event
   over as named members with enum values as names.
5. **Who draws the Assisted Driving View.** The assistance computer sends its
   environment model to the head unit (`DAADataServer`). A head-unit program,
   `SAbController`, filters it into a scene (`SichtAbsicht`, `0xFB09`): the
   own car, the lanes, the road users to show, the warnings. The HMI builds a
   3D scene from that, and the instrument cluster renders it. An app is
   granted the scene service too (seen on the car).
6. **The cluster's own lane picture is a fixed model.** Its two lane "rails"
   take a colour, an opacity and a shift for a lane change. They never get
   lane geometry.
7. **The navigation's map answers an app, with nine things per link and no
   lane count.** The head unit runs a map service for apps (`MapData`,
   `0xFB16`): the path ahead as a chain of links, and for each link the kind
   of street, the road class, the direction of travel, two average speeds,
   the speed limit, the shape points, dangerous curves and traffic lights. On
   the car the path arrives (52 links, 3.2 km) and every question is answered
   `[car]`. **Corrected on 2026-12-01:** an earlier version of these notes
   said an app gets the lane count per link. That was wrong. The numbers had
   been taken from a list of 35 attribute names in the program, which is its
   own, internal list. The function that reads an app's request puts the
   number through a table of nine entries first, and the car agreed: asked
   for 1 to 35, it answered with 1 to 7 and 9. The lesson: what an interface
   accepts is decided by the code that reads the request, and that code has
   to be read before a number is used.
   [DETECTED-ENVIRONMENT](DETECTED-ENVIRONMENT.md)
8. **Some map feeds in the catalog have no program behind them.** The lane
   position and map-link services of newer software are in the interface
   catalog, but no version of the head unit's packages holds a program that
   provides them. A first search that looked only at library names got this
   wrong for `MapData`; the lesson was to search every package version before
   calling something not available.
9. **Lanes: two on each side from the car, more from the navigation's lane
   row.** The car's lane detection (`Lanes`, event `LanesDetection`, sent 33
   times a second) says whether a lane exists to the left, beyond that one,
   to the right and beyond that one, and of what kind: the car's way,
   against, hard shoulder. The row of lanes with arrows that the head-up
   display shows before a turn is a field of the route guidance service
   (`Guidance.currentLaneGuiding`): each lane with its arrows, the lanes to
   take, the lines between, and the lane the car is in. The lane row reaches
   an app: its arrows were drawn on the test car on 2026-12-01 `[car]`. The
   values of neither have been photographed.
10. **The body computer's gateway lists what it serves.** Its routing table
   holds the SOME/IP members it handles: 371 members of 67 services, 99 of
   them writes it accepts. See below.
11. **Blind spot.** Followed through the body computer's code: the mirror lamp
    state can be read with one diagnostic identifier (`D347`), and the body
    program also sends it on a CAN frame that the gateway forwards to no bus.
    No SOME/IP service brings it to the head unit on this car.
    [BLIND-SPOT-ROUTES](BLIND-SPOT-ROUTES.md)
12. **Ride height.** The SOME/IP write exists and the gateway accepts it, but
    the 7 Series suspension unit does not list the resulting message among its
    inputs: it belongs to the unit the SUVs use. A diagnostic job is the one
    route the files support. [RIDE-HEIGHT](RIDE-HEIGHT.md)

## How a trace is built

1. **Catalog:** the member's service id, method id, data type and value names.
2. **Head unit:** is the member in the head unit's CAN gateway table (then it
   becomes a CAN frame on the head unit's bus), or is it a service another unit
   offers on Ethernet (then the head unit only routes the call)?
3. **Body computer's gateway table:** does the gateway list the member, and on
   which buses does it receive and re-send the CAN frame?
4. **Body computer's program:** which code reads the signal and what it checks.
5. **Diagnostic database:** the message's name, sender and receiver, where it
   has one.

A trace that ends in "not traced further" means the code path stops being
known at that point, not that the function is absent.

## The body computer's gateway has its own SOME/IP list

The gateway table of the BDC (family 413b, for gateway software 413a) holds a
list of 12-byte records at `0x5F04`..`0x7590`:

`{u8 kind, u8 01, u16 service, u16 instance, u16 member id, u16 link, u16 UDP port}`

| kind | count | meaning (from the member ids it carries) |
|---|---|---|
| 0x27 | 99 | field setters and methods: **writes the gateway accepts** |
| 0x2A | 169 | field getters; `link` is an index into a signal table (not decoded) |
| 0x33 | 16 | field notifiers |
| 0x21 | 87 | events of driver-assistance and environment services |

Ports: 30501 for almost all, 30502 / 30503 / 30506 for a few. A second list of
18-byte records at `0x7590`..`0x8E3E` holds 351 notifier entries.

This is file evidence of **which catalog services the body computer really
serves** (67 services). 271 of the 371 members have a name in the catalog; the
rest belong to services the catalog does not contain.

Limits: which gateway table the car carries is not known. Two versions of the
413b family give the same list apart from one record; the 413c and a90b
families were not parsed. The `link` field, and so the CAN message behind each
getter, is not decoded.

## What that gateway accepts as writes, by area

| Area | Service | Members |
|---|---|---|
| Locking | `body.centrallockingsystem.CentralLockingSystemGW` 0x5539 | `requestCentralLockingSystem` |
| Horn / lights | `body.ControlHMI` 0x5538 | `RemoteServices` |
| Alarm | `body.AntiTheft` 0x153C | `dWAAlarm`, `statusDwa`, `configurationDwaCkm`, `statusDwaCkm` |
| Alarm horn | `body.doorsandwindows.WindowsRoofMaster` 0x5502 | `controlHornDWA` |
| Roof | `infrastructure.ControlRoofsystem` 0x1543 | `controlRoofSystem` |
| Roof settings | `body.doorsandwindows.SunProtectionRoofWindows` 0x5501 | 4 members |
| Ride height | `chassis.LevelControl` 0x7537 | `controlLevelChange` |
| Parking brake | `chassis.VehicleStabilizationManagement` 0x7534 | `RequestStandStillFunction` |
| Vehicle state | `infrastructure.VehicleCondition` 0x1531 | `RequestConditionVehicle`, `WakeUpRegistrationFZM`, `StatusInteraction`, `requestBusSubnetwork` |
| Key | `body.Key` 0x5535 | `RequestKeySearch` |
| Doors | `body.DoorsWindowsRoofMirrors` 0x5530 | `iCvcFunctionalInterfaceRequest` |
| Remote services | `infotainment.remoteservices.RemoteServicesLegacy` 0xB537 | 4 members |
| Climate, seats, cluster, driver assistance | 0xB511, 0xB512, 0xB51B, 0xB50E, 0xB510 | not listed here |

Not in the gateway's list, although the catalog defines them (so not served by
this BDC family): `body.caraccess.CenterLockingService`,
`body.drivinglight.LightswitchOperation`, `body.windowmaster.*`,
`body.interiorillumination.*`, `body.seat.SeatTargetAdjustment`,
`body.doorsandwindows.SunBlinds`, the `SmartAccess` services,
`MultiConsumerTrunkLidAction`, `ExteriorMirrorDynamicControl`. Those belong to
newer vehicle generations.

## Safety

Several of these services act on the car physically: locks, roof, parking
brake, ride height, alarm, vehicle state. The traces describe what the files
define. Whether the body computer acts on a request from an app depends on
conditions that are only partly decoded, and none of it has been tried. Try
any of them only on your own car, stationary, with someone at the controls,
and one request at a time. The vehicle-state request is the most consequential
on the list: treat it as read-only knowledge until its checks are decoded.

## Sources

| Tag | Source |
|---|---|
| `[catalog]` | the interface catalog read from the car's head unit (689 interfaces) |
| `[hu-fw]`, `[firmware]` | the head unit's firmware: the first set, version 018_030_018 ("21-11"), and the second set of packages, versions 018_027_001 ("21-07") and 016_020_004 |
| `[hu-gw]` | the head unit's CAN gateway table, decoded (version V020) |
| `[hu-cfg]` | the head unit's SOME/IP configuration |
| `[bdc-gw]` | the body computer's gateway table, family 413b, versions 012_039_003 and 012_036_005 |
| `[bdc-body]` | the body computer's body program, version 142_011_020, read in Ghidra |
| `[ic-fw]` | the instrument cluster's firmware, `IC_HIGH`, version 090_005_001 |
| `[ista]` | BMW's diagnostic database and the control units' diagnostic descriptions |
| `[car]` | photos of the Road Sight app's pages on the car, and the owner's reports from driving with it |

The firmware read here may be older or newer than what the car runs: which
versions the car's units carry is not known. Function names such as
`FUN_01264b90` are Ghidra's names for addresses in the body program. Names
such as `t98-hu-frames` and `scal2.log` are sets of Ghidra exports, and "BDC
lighting notes" is an earlier analysis of the same program.

## Not published

- BMW's files: firmware, diagnostic database files, the interface catalog,
  configuration taken from the head unit.
- Tables and pages generated from them that repeat their content at length:
  the per-interface byte layouts, the list of all CAN-to-SOME/IP pairs, the
  full member list of the gateway table, the Ghidra exports.
- Working notes on other subjects (the head unit's SOME/IP set-up, the body
  computer's lighting code).

## Using these notes

They are free to use, like the code in this repository: see
[Use this code](../../README.md#use-this-code). Please credit Raslin777 if you
build on them. If you can confirm or correct something on a car, an issue or
pull request is welcome.
