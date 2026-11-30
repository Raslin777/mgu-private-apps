# Ride height (air suspension): full trace for the 2020 750i (G11/G12)

> Part of the [firmware findings](README.md) in this repository. Working notes, published as written
> apart from references to material that is not published.

Written 2026-11-22 from files only. Nothing was sent to the car. Sources:
**[catalog]** owner's interface catalog, **[bdc-gw]** BDC gateway table 413b
012_039_003, **[ista]** ISTA database and the suspension units' diagnostic
descriptions (those of the units `vdp_g11` and `chc01`), **[hu-fw]**
head-unit firmware image, **[bdc-body]** BDC body message map.

## Verdict

| Route | Works on this car? |
|---|---|
| A. SOME/IP write `LevelControl.controlLevelChange` | **Probably not.** The BDC gateway accepts it, but the 7 Series suspension unit does not list the resulting message among its inputs. |
| B. The level button's CAN signal | Not reachable from the head unit; no SOME/IP member carries it. |
| C. Diagnostic write to the suspension unit (`2E DC11`) | **The one route the files support**, as a workshop function. Expect it to work only stationary, and it has not been tried. |
| Reading height and level state | Supported over SOME/IP and by diagnostics. |

## The parts

- The suspension unit on G11/G12 is the **VDP** (Vertical Dynamics Platform),
  ISTA variant `vdp_g11`, diagnostic address **0x76**. [ista]
- X5 / X7 use a different unit, the **CHC** (`chc01`, address 0x38). [ista]
- Levels the VDP knows: low (`0x0002`), standard (`0x0008`), high (`0x0010`).
  Its reasons for a level change: none, readjustment, manual, by speed,
  emergency mode. [ista]

## Route A: the SOME/IP write

1. `de.bmw.chassis.LevelControl`, service `0x7537`, instance 1, field
   `controlLevelChange`, setter `0x0001`. Value `targetLevelLevelChange`:
   0 no change, 1 to normal, 2..5 to levels N1..N4. [catalog]
2. Not in the head unit's CAN gateway table; the call goes out on Ethernet.
   No head-unit program uses the service (only the generated interface library
   and the generic data collector mention it), so the factory menus on this
   software never call it. [hu-fw]
3. The BDC gateway table lists it as an accepted write (kind 0x27, port 30501).
   [bdc-gw]
4. ISTA names the CAN message the gateway sends for it: "control of level
   change", ids `0x305` and `0x3A5`, transmitter BDC-ZGM, receiver EHC. In the
   gateway table `0x305` is received from no bus and transmitted onto channel 1
   only, i.e. the gateway creates it. The link from the SOME/IP setter to this
   frame is by name; the table record that ties them together was not decoded.
   [ista, bdc-gw]
5. **Where it stops:** the CHC's description lists both inputs,
   `CTR_LVCH` ("Steuerung_Niveauwechsel") and `OP_PUBU_LVCH` (the button). The
   7 Series VDP's description lists **only `OP_PUBU_LVCH`**. Four selectable
   levels plus normal also match the X5 / X7, not the 7 Series. [ista]

So the service exists for the SUVs' unit. On the 750i the frame is most likely
sent and ignored. A diagnostic description lists only the inputs a unit
monitors for faults, so this is strong evidence, not proof.

## Route B: the button signal

- The VDP acts on `OP_PUBU_LVCH`, "operation of level-change push button".
  ISTA: "button of ride height selection, `0x25C`, transmitter BDC-ZGM".
  [ista]
- In the gateway table `0x25C` is, like `0x305`, received from no bus and sent
  onto channel 1: the BDC creates it from its own button input. [bdc-gw]
- It is not in the BDC body application's message map, and no SOME/IP member
  in the catalog carries a level button. [bdc-body, catalog]
- A separate device sending `0x25C` would compete with the BDC's own copy of
  the same frame on the same bus. Not a sound approach.

## Route C: diagnostics to the VDP

From the `vdp_g11` description:

| Job | Request | Meaning |
|---|---|---|
| `STEUERN_EHC_VEHICLE_HEIGHT` | `2E DC 11` + level (2 bytes) | "Steuern: Fahrzeughöhe": `00 02` low, `00 08` standard, `00 10` high |
| `STATUS_EHC_VEHICLE_HEIGHT` | `22 D8 EC` | current level, same table |
| `STATUS_HOEHENSTAENDE_LESEN` | `22 DC 05` | the four height sensors in mm |
| `STEUERN_STATUS_EHC_REF` | `22` / `2E DC 0F` | wheel-relief function |

From the head unit this would be `InternalTasu.sendTasuRequest` to target
`0x76`, the head unit's diagnostic tunnel. What stands in the way:

- The head unit's tunnel only allows the default diagnostic session. Whether
  the VDP accepts `2E DC11` in the default session is not known.
- The BDC gateway's diagnostic firewall refused `2E` writes in the owner's lighting
  work unless the car was stopped and not locked. Expect the same here.
- The VDP will apply its own limits (speed, doors, jack detection, energy
  state). Not decoded.

The reads (`22 D8 EC`, `22 DC 05`) have none of the write restrictions and are
the safe first test.

## Reading state over SOME/IP (no diagnostics)

| Member | Gives |
|---|---|
| `LevelControl.conditionLevelChange` (getter `0x0002`, notifier `0x8002`) | `conditionLevelChange` and `reasonPreventionLevelChange` (why a change is refused). In the BDC gateway list. Value meanings not defined in the catalog. |
| `chassis.VehicleModel.HeightLevelVehicle1` (notifier `0x8006`) | height at each corner (FL, FR, RL, RR) |
| `VehicleModel.StatusLevelControlSystemVehicle2_3` (notifier `0x800E`) | system qualifiers, the level-button LED, the level pop-up |

`VehicleModel` (`0x7530`) is in the BDC gateway's notifier list.

## Exact bytes

All values hexadecimal. Multi-byte numbers are big-endian. `CC CC` = client id
and `SS SS` = session id, both filled in by the head unit's SOME/IP router.
Interface version is 1 (catalog: `LevelControl` and `VehicleModel` are 1.0).
All members are marked unreliable in the catalog, so the transport is UDP; the
BDC gateway table gives port 30501. The BDC's IP address is not in any file
read here.

SOME/IP header, 16 bytes: service (2), method (2), length (4, counts everything
after itself), client (2), session (2), protocol version `01`, interface version
`01`, message type (`00` request, `80` response, `02` notification), return code.

Payload layout assumption: struct members are written one after another with no
length prefix or padding. That is how every field decoded from the head unit's
own gateway table is laid out; it is assumed, not confirmed, for BDC services.

### Write: `controlLevelChange` (setter `0x0001`)

| | bytes |
|---|---|
| request | `75 37 00 01  00 00 00 09  CC CC SS SS  01 01 00 00  VV` |
| response | `75 37 00 01  00 00 00 09  CC CC SS SS  01 01 80 00  VV` |

`VV` (1 byte, enum width 1): `00` no change, `01` to normal, `02` N1, `03` N2,
`04` N3, `05` N4, `0D` not available, `0E` error, `0F` not filled (default).
A field setter answers with the value now held. A non-zero last header byte is
an error code.

### Read: `conditionLevelChange` (getter `0x0002`, notifier `0x8002`, eventgroup 1)

| | bytes |
|---|---|
| getter request | `75 37 00 02  00 00 00 08  CC CC SS SS  01 01 00 00` |
| getter response | `75 37 00 02  00 00 00 0B  CC CC SS SS  01 01 80 00  AA  RR RR` |
| notification | `75 37 80 02  00 00 00 0B  00 00 SS SS  01 01 02 00  AA  RR RR` |

`AA` = `conditionLevelChange` (UInt8, default `FF`), `RR RR` =
`reasonPreventionLevelChange` (UInt16, default `03FF`). Value meanings are not
in the catalog.

### Read: corner heights, `VehicleModel.HeightLevelVehicle1` (service `0x7530`, notifier `0x8006`, eventgroup 2)

`75 30 80 06  00 00 00 11  00 00 SS SS  01 01 02 00  AL  FL FL  FR FR  RL RL  RR RR`

`AL` alive counter (default `0F`); four UInt16 heights, front left, front right,
rear left, rear right (default `0FFF` = not valid). Unit and scaling are not in
the catalog.

### Read: level system status, `VehicleModel.StatusLevelControlSystemVehicle2_3` (notifier `0x800E`, eventgroup 8)

`75 30 80 0E  00 00 00 0F  00 00 SS SS  01 01 02 00  Q1 Q1  Q2 Q2  LD LD  PU`

Qualifier of the level system, qualifier of the CHC part, level-button LED
control, pop-up (`00` pop-up 1, `01` pop-up 2, `02` off, `0F` not filled).

### Diagnostics through the head unit (`InternalTasu`, service `0xF8A6`, method `0x0001`)

Call, as the HUD Blindspot app in this repository makes it (first UDS byte goes in
`serviceID`, the rest in `udsData`):

| Purpose | `sendTasuRequest` arguments | UDS bytes on the wire |
|---|---|---|
| read level | source `F2`, target `76`, serviceID `22`, subroutineID `00`, length `0002`, data `D8 EC`, deadlockTime 0 | `22 D8 EC` |
| read heights | same, data `DC 05` | `22 DC 05` |
| set level | source `F2`, target `76`, serviceID `2E`, subroutineID `00`, length `0004`, data `DC 11 00 LL` | `2E DC 11 00 LL` |

`LL`: `02` low, `08` standard, `10` high.

Replies arrive in the `sendTasuResponse` event (`0x8001`): a 9-byte header whose
byte 6 is the answering unit (`76` here), then the UDS reply.

| UDS reply | layout |
|---|---|
| `62 D8 EC  NN NN` | level: `0002` low, `0008` standard, `0010` high |
| `62 DC 05` + 16 bytes | four IEEE 754 single floats, big-endian: front left, front right, rear left, rear right. Multiply by 1000 for mm |
| `6E DC 11` | level write accepted |
| `7F 2E xx` / `7F 22 xx` | refused; `xx` is the reason (`7F` not in this session, `22` conditions not correct, `31` out of range, `33` security) |

Source: argument and result tables in the `vdp_g11` description. The byte order of the
level argument is marked "-" in the table (the reads say "high"); big-endian is
assumed. The 9-byte reply header layout is taken from the HUD Blindspot app's
code, which notes it has not been seen on the car.

### Not available as bytes

- **CAN `0x305` / `0x3A5` (control of level change) and `0x25C` (button):**
  ISTA gives the names and senders only. No file read here has their bit
  layout, cycle time or checksum rule.
- **The SOME/IP subscribe exchange:** done by the head unit's router, not by
  the app, so it is not listed.

## What would settle it

1. Read the car's control unit list: address `0x76` (VDP) confirms the above;
   an `0x38` unit (CHC) would mean route A may work after all.
2. Subscribe to `conditionLevelChange` and `HeightLevelVehicle1` and press the
   factory level button: shows which values change and what "prevented" looks
   like.
3. Only then, stationary: one `controlLevelChange` write, watching those two
   readings. If nothing moves and no reason is reported, route A is dead on
   this car.

## Not established

- The record in the gateway table that maps the SOME/IP setter to `0x305`.
- Which bus "channel 1" is.
- Whether `0x305` and `0x3A5` are alternatives for different car lines.
- The session and conditions for `2E DC11`.
- The value tables behind `conditionLevelChange` and
  `reasonPreventionLevelChange`.
