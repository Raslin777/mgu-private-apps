# Traces

> Part of the [firmware findings](README.md) in this repository. Working notes, published as written
> apart from references to material that is not published.

Each trace lists the steps in order and marks where the evidence ends. Sources
are tagged: **[catalog]** owner's interface catalog, **[hu-gw]** head unit's
decoded gateway table (V020), **[bdc-gw]** BDC gateway table 413b 012_039_003,
**[bdc-body]** BDC body image 142_011_020 (Ghidra exports named), **[ista]**
ISTA database, **[hu-fw]** head-unit firmware image. Nothing was tried on a car.

BDC gateway bus names: "HU bus" = channel 2 (head unit, climate, telematics),
"K-CAN2" = channel 0, "body core" = channel 4 (gateway to body application),
"lamp bus" = channel 5, "ch1" = a channel that receives a copy of most frames
(not identified).

How an app calls any of these: declare the interface and member in the app
manifest with write access (`"member": "w"`), then
`signals.set(proxy, 'member', { ...values... })`. Enum members take the value
name or number shown.

---

## 1. Central locking request (native BDC service)

`de.bmw.body.centrallockingsystem.CentralLockingSystemGW`, service `0x5539`,
instance 1, field `requestCentralLockingSystem`, setter `0x0001`. [catalog]

| member | values |
|---|---|
| `idFunctionCentralLockingSystemRequest` | 1 RCP, 2 **HU**, 13 not available, 14 error, 15 not filled |
| `centralLockingSystemRequest` | 0 no action, 1 unlock (ENTRIEGELN), 2 lock (VERRIEGELN), 4 secure (SICHERN) |
| `requestCentralLockingSystemID` | UInt32 request id |

1. The service is offered by another unit, not the head unit: it is not in the
   head unit's CAN gateway table, so the call leaves the head unit on Ethernet.
   [hu-gw]
2. The BDC gateway table lists it as an accepted write: kind 0x27, service
   0x5539, member 0x0001, UDP port 30501. [bdc-gw]
3. The requester id has a value for the head unit (2), so the interface is
   meant to be called from it. [catalog]
4. **Not traced further**: how the gateway passes it to the body application and
   what the body application checks (key present, vehicle state, speed).

## 2. Door lock / unlock / open by "remote service" frame (head-unit CAN)

`de.bmw.infotainment.vehicle.Vehicle2`, service `0xB519`, field
`remoteControlDoor`, setter `0x006D` (109). [catalog]

| member | CAN bits | values |
|---|---|---|
| `requestZVRemoteServiceDoor` | 0-2 | 0 whole car incl. tailgate, 1 driver's door, 2 tailgate, 7 invalid |
| `requestZVRemoteServiceControl` | 3-5 | 0 none, 1 unlock, 2 lock, 3 secure, 4 check availability, 5 open, 7 invalid |

1. The head unit's gateway packs the setter into CAN `0x3A3`. [hu-gw]
2. BDC gateway: received on the HU bus, sent to the body core (and back onto
   the HU bus). [bdc-gw]
3. BDC body: IPDU 0 (`0x3A3`) carries RTE signals `0x10E3`..`0x10E5`.
   `FUN_01264b90` reads them: `0x10E3` accepted 0..5 (the control value),
   `0x10E4` accepted 0..2 (the door), `0x10E5` a third value (0..4 accepted),
   anything else becomes "invalid". [bdc-body, `t98-hu-frames`]
4. The values are only taken while an **enable flag** in the same object is set
   and a counter is below its limit (reset value 500); otherwise they are held at
   0. Results go to `DAT_40012ae8..ea`. `FUN_01264b64` then accepts only two
   combinations (its argument order was not recovered cleanly). [bdc-body,
   `t99-rcdoor`]
5. `FUN_012649ac` runs this together with 13 sibling handlers: a "remote
   services" input stage.
6. **Not traced further**: what sets the enable flag, and the consumer of
   `DAT_40012ae8..ea` (the locking logic). ISTA has no label for `0x3A3`.

The enable-flag gate means a bare write is probably ignored unless something
(likely the telematics remote-service session) has opened the window first.
That is an inference from the structure, not from a decoded source.

## 3. Horn and welcome-light request (native BDC service)

`de.bmw.body.ControlHMI`, service `0x5538`, field `RemoteServices`, setter
`0x0001`. [catalog]

| member | values |
|---|---|
| `requestRemoteServiceFunction` | 0 horn (HUPE), 1 welcome light, 15 invalid |
| `requestRemoteServicePause`, `...Repetition`, `...Duration` | UInt8 each |

1. Accepted write in the BDC gateway table (kind 0x27, port 30501). [bdc-gw]
2. BDC body: message type `0x60` into the lighting component,
   `FUN_013a8c0c`: function = low nibble of byte 1, then pause, repetition,
   duration. Values are cleared after 25 cycles without a new request. [bdc-body,
   BDC lighting notes section 17]
3. Welcome light = lamp function 0x0B: starts when the function changes to 1,
   **coding 3075 byte 0x0A mask 0x80 is set**, repetitions non-zero (capped at
   20), phase times clamped to 50..250, and the vehicle state is 1/2, 3 or 5
   (parked, stationary functions, Wohnen). Output: `controlFunctionRemoteLight`
   in CAN `0x2EB` to the headlight modules.
4. Horn: forwarded to `FUN_012fd758`. Not traced further.
5. Not traced: the link from the gateway record to message type 0x60 (matched by
   structure), which lamps light, time units.

This is the one traced, supported way to make exterior lights flash from the
head unit, and it is limited to parked or stationary states.

## 4. Alarm and alarm horn (native BDC services)

- `de.bmw.body.AntiTheft` `0x153C`, field `dWAAlarm`, setter `0x0002`:
  `controlDWAAlarm` UInt8, `controlDWAReceipt` 0 none, 1 arm, 2 disarm,
  3 steady light.
- `de.bmw.body.doorsandwindows.WindowsRoofMaster` `0x5502`, field
  `controlHornDWA`, setter `0x0001`: `controlHooterDwaEmergencyMode` 0 off, 1 on.

Both are accepted writes in the BDC gateway table. [bdc-gw] Related BDC body
logic already decoded: the alarm-flash lamp function arms only if coding 3075
byte 1 mask 0x02 (`DWA_BLINKEN_ENABLE`) is set (BDC lighting notes 9.5).
**Not traced**: the handlers of these two setters in the body image.

## 5. Roof (native BDC service)

`de.bmw.infrastructure.ControlRoofsystem` `0x1543`, instances 1 and 2, field
`controlRoofSystem`, setter `0x0001`. [catalog]

| member | values |
|---|---|
| `controlSHD1` / `controlSHD2` | position UInt8 / 0 idle, 1 position, 2 tilt, 3 comfort position, 4 anti-buffeting, 5 stop |
| `controlFrontESH1` / `2` | UInt8 / 0 idle, 1 position, 2 comfort, 3 forced gap, 4 panorama open, 5 stop |
| `controlAED1` / `2` | UInt8 / 0 idle, 1 position, 2 comfort, 3 forced gap, 4 stop |
| `controlPDLC` | glass dimming 0, special 1..3, 4 = 100 %, 12 idle |
| `controlIDvirtualTrigger` | who asks: 0 vehicle infrastructure .. 3 customer local, 4 customer remote, 5 macros, 9 comfort |

Accepted write in the BDC gateway table. [bdc-gw] **Not traced further.**
Which of SHD / ESH / AED / PDLC exist depends on the roof fitted.

## 6. Ride height (native service via BDC gateway)

`de.bmw.chassis.LevelControl` `0x7537`, field `controlLevelChange`, setter
`0x0001`: `targetLevelLevelChange` 0 no change, 1 to normal level, 2..5 to
levels N1..N4. Getter `conditionLevelChange` (`0x0002`) is in the gateway table
with a signal link (145). [catalog, bdc-gw] **Traced in full in
[RIDE-HEIGHT.md](RIDE-HEIGHT.md)**: the 7 Series suspension unit (VDP) does not
list the resulting message among its inputs, so this write most likely does
nothing on this car; a diagnostic write to the VDP is the supported route.

## 7. Parking brake request (native service via BDC gateway)

`de.bmw.chassis.VehicleStabilizationManagement` `0x7534`, field
`RequestStandStillFunction`, setter `0x0001`:
`requestParkingBrake2` 0 none, 1 **apply** parking brake;
`idFunctionRequestParkingBrake` 0 unknown, 1 remote engine start, 2 remote
parking start, 3 first engine start, 4 gearbox-P fallback, **5 MGU**.
[catalog] Accepted write in the BDC gateway table. [bdc-gw] There is an "apply"
value only, no release. **Not traced further** (the brake unit is not among the
analysed images).

## 8. Vehicle state request (native BDC service)

`de.bmw.infrastructure.VehicleCondition` `0x1531`, field
`RequestConditionVehicle`, setter `0x0001`. [catalog]

| member | values |
|---|---|
| `requestDestinationConditionVehicle` | 1 / 2 parked, 3 stationary functions, 5 Wohnen, 7 test / diagnosis, 8 establish drive readiness, 10 driving, 12 end drive readiness |
| `functionRequestDestinationCondition` | 1 remote parking, 2 deactivate Wohnen (HMI), 3 energy diagnosis, 4 Telex application, 5 remote software update, 6 wake-up diagnosis, 7 autonomous driving in plant |
| `qualifierFunction...` | 150 valid, 111 / 239 / 255 not valid |

1. Accepted write in the BDC gateway table, with three sibling setters
   (`WakeUpRegistrationFZM`, `StatusInteraction`, `requestBusSubnetwork`).
   [bdc-gw]
2. Head-unit users found: the remote-software-update agent
   (`/usr/lib/rsu/librsu-agent-vehicle.so`) and the node state machine
   (`libNodeStateMachine.so`). [hu-fw]
3. The state itself is the value the BDC body logic gates almost everything on
   (`DAT_40013320`, states 1/2, 3, 5, 7, 8, 0xA, 0xC; BDC lighting notes 9.2).
4. **Not traced**: which requester / target combinations the BDC accepts.

This is the most consequential write on the list: it asks the car to change its
operating state. Treat it as read-only knowledge until its checks are decoded.

## 9. Driver profile / key selection (head-unit CAN)

`Vehicle2.ignitionKeyControl`, setter `0x0068` (104): key number 0..6 (10
guest, 14 default) in bits 0-3, mode 1 temporary / 2 permanent user change in
bits 4-5. Head unit packs it into CAN `0x2A4`; BDC gateway passes HU bus to body
core; body signals `0x10ED` (mode) and `0x10EE` (key number). [hu-gw, bdc-gw]
BDC body readers: `FUN_012fb2b0` passes the key number and "mode == 2" to
`FUN_012fb1dc`; also read in `FUN_012fcb80` and `FUN_014103d4`. [bdc-body,
`t98-hu-frames`] Not traced further. ISTA's labels for `0x2A4` belong to a
different message on hybrid cars.

## 10. Steering-wheel special-function button (head-unit CAN)

`Vehicle2.controlActionSpecialFunctionButtonMFL`, setter `0x0078` (120):
`iDSpecialFunction` UInt16. CAN `0x228`; BDC gateway sends it to K-CAN2, ch1 and
the body core; body signals `0x13E3`..`0x13E6`. [hu-gw, bdc-gw] ISTA: "operation,
special function, 0x228, receiver SZL" (steering column switch cluster).
BDC body: `FUN_0140c664` treats `0x13E3` values 1..3, together with three other
signals, as "a function is active" for `FUN_0140c444`. [bdc-body] The id values
are not defined in the catalog. Not traced further.

## 11. Drive mode (head-unit CAN)

`de.bmw.infotainment.drivingexcitement.FES` `0xB50D`, field
`fesVehicleDynamicSwitchHMI`, setter `0x0125` (293): target mode in bits 0-5
(1 Sport, 2 Sport expert, 3 Sport Individual, 4 Comfort, 5 Comfort Plus,
6 Comfort Individual, 7 Eco Pro, 8 Eco Pro Plus, 9 Eco Pro Individual,
10 Adaptive, ...), start-up mode flag in bits 6-7, plus an update counter.
CAN `0x335`; BDC gateway HU bus to body core; body signals `0x137F`, `0x1380`,
read in small accessors at `0x0114e58c` / `0x0114e550`. [hu-gw, bdc-gw,
bdc-body `scal2.log`] The matching status field
(`statusFESVehicleDynamicSwitchHMI`) is the one the public ambient apps read.
Consumers of the two accessors not traced.

## 12. Exterior-light settings (head-unit CAN)

`Vehicle2.configLM` (CAN `0x3DC`, body signals `0x112B`..`0x1132`, reader
`FUN_0134da70`) and `Vehicle2.configLM2` (CAN `0x3F0`, `0x1133`..`0x1136`,
reader `FUN_0134dc10`). ISTA: "configuration light extended Car & Key Memory,
0x3F0". [hu-gw, bdc-body, ista] These are the iDrive light settings (welcome
light, follow-me-home, daytime running lights and the like). Exported in
`t98-hu-frames`; the individual settings were not mapped to signal ids.

## 13. Already traced elsewhere

| Service | Where |
|---|---|
| `misc.SafetyCar` (`0xB502`), CAN `0x293` / `0x294`, and the BDC high-beam flash request `0x282` | the owner's notes on a board for a track safety car (not published) |
| `body.Light` (`0x5532`): indicators, exterior lamps | the BDC lighting notes (not published) |
| `ComfortFunctionIuK.ambientLightInteriorColour` (`0xB512`) | accepted write in the BDC gateway table; used by the public ambient apps |
| Blind-spot sources (`0xD005`, `0x3043`) | [BLIND-SPOT-ROUTES.md](BLIND-SPOT-ROUTES.md). **Neither service is in the BDC gateway list**, so if they reach the head unit it is from the driver-assistance unit directly |
| Camera view request (`ICAM2Proxy`) | the [Camera Cluster](../../projects/Camera-Cluster/README.md) project in this repository |
| Diagnostic tunnel (`InternalTasu`) | used by the [HUD Blindspot](../../projects/HUD-Blindspot/README.md) and [External Lights](../../projects/external_lights/README.md) projects in this repository |

## What "fully traced" still needs, per service

| # | Service | Missing step |
|---|---|---|
| 1 | Central locking | gateway-to-body transport; body checks |
| 2 | Door remote frame | source of the enable flag; consumer of the stored values |
| 3 | Horn / welcome light | horn path; lamp selection |
| 4 | Alarm | both handlers |
| 5-7 | Roof, ride height, parking brake | receiving units' firmware (not read, apart from the BDC) |
| 8 | Vehicle state | accepted requester / target pairs |
| 9-12 | Key, button, drive mode, light settings | consumers of the read values |

The receiving units for 6 and 7 (air suspension, brake control) are not among
the firmware images analysed, so those two cannot be finished from the files
read here.
