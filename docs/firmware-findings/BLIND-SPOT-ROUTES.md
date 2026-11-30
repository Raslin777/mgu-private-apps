# Blind spot without D347: every route checked

> Part of the [firmware findings](README.md) in this repository. Working notes, published as written
> apart from references to material that is not published.

Written 2026-11-28 for the 2020 750i (G11/G12). From files only, plus one car
result reported by the owner (the SOME/IP provider showed "unavailable").
Sources: **[catalog]** owner's interface catalog (689 interfaces, from the
car's head unit), **[hu-gw]** head unit's CAN gateway table, **[hu-cfg]** head
unit SOME/IP configuration, **[hu-fw]** head-unit firmware image 018_030_018,
**[bdc-gw]** BDC gateway table 413b (012_036_005 and 012_039_003 agree),
**[bdc-body]** BDC body image 142_011_020 (Ghidra exports `body142/t100-lcw`
.. `t108-hc2out`), **[ista]** ISTA database and diagnostic descriptions.

## Verdict

| # | Route | Result |
|---|---|---|
| 1 | SOME/IP blind-spot services from the assistance computer (`0xD005`, `0x3043`) | Defined, not offered to the head unit on this car. Nothing on the head unit blocks them. |
| 2 | Any other SOME/IP member in the catalog | None carries the live warning. |
| 3 | BDC-published SOME/IP services that are not in the catalog | Content unknown. Cannot be used from a Store app. |
| 4 | Head unit's CAN-to-SOME/IP gateway | Not possible: no frame with the warning reaches the head unit's bus. |
| 5 | Another diagnostic identifier instead of D347 | None returns the live left / right state. |
| 6 | A CAN device that feeds the head unit through a frame it already converts | **Feasible on paper, no diagnostics.** Needs hardware. |
| 7 | Changing the BDC routing and the head unit's gateway table | Possible in principle, not recommended. |

So from the head unit alone, D347 is the only source. The one route without
diagnostics is hardware (6).

## How the warning travels inside the car (new)

Traced in the BDC body code:

1. The request to light a mirror lamp reaches the BDC body application as its
   internal message `0x19E` (signals `0x1227`..`0x122E`: brightness `0x1228`,
   left `0x122D`, right `0x122E`). The gateway builds this message itself; it
   is not received from any CAN bus, so the request comes from another network
   (FlexRay or Ethernet, from the assistance computer). [bdc-body, bdc-gw]
2. The mirror component (`0x40072478`, HC2 part at `+0x234`, cyclic
   `FUN_01314058`) passes the request to the mirrors. It runs only if two
   coding bits are set (`DAT_40011a20` bits 0 and 1). [bdc-body]
3. The mirrors report their lamp state back: two signals `0x0D0F` and `0x0D12`.
   Their ids are below the lowest CAN signal id (`0x10E3`), so they are not CAN
   signals; they come from the mirrors' own bus (LIN, inferred). [bdc-body]
4. **D347 returns exactly those two values** (`FUN_01395ba4` calls the HC2
   object, which reads `0x0D0F` / `0x0D12`). [bdc-body]
5. The BDC body also **sends the same two values out as CAN `0x386`** (signals
   `0x1470`, `0x1471`, PDU handle `0x12`), whenever they change. [bdc-body]
6. The gateway receives `0x386` from the body side and forwards it to **no CAN
   bus**. [bdc-gw]

`0x1FC` ("target display, vibration, lane change warning", from the rear
radars) is a separate input: received on gateway channel 6 and passed only to
the body side, where a different module reads one signal from it (`0x15E7`).

## Route 1: the assistance computer's SOME/IP services

- `LateralCollisionAvoidance` (`0xD005`) and
  `AssistedDrivingViewLateralCollisionAvoidance` (`0x3043`) are in the owner's
  catalog. [catalog]
- Car result: provider unavailable, never changed. That means no unit offered
  the service to the head unit.
- Checked whether the head unit itself blocks it:
  - **Access rules:** apps may be granted any service except `0xF90F`.
    [hu-cfg]
  - **Firewall:** the head unit's rule files (`/etc/nftables`, 20 variants in
    the image) all accept SOME/IP discovery and service ports from **any** unit
    on the car network interface (`vlan73`). No rule filters by sending unit.
    [hu-fw]
  - **Addresses:** the firewall program knows the assistance computer
    (`160.48.199.34`) and the front camera (`160.48.199.93`) as possible peers.
    [hu-fw]
- No program in the head-unit image uses either service. [hu-fw]
- Conclusion: the head unit would accept these services if they were offered on
  its network. On this car they are not. The cluster shows the assisted driving
  view, so the data exists, but it does not arrive on the head unit's network
  (`vlan73`). Which network it uses instead is not in any file read here.
- Independent report: the mlurker HUD tool, tested on a G05, states the
  blind-spot services "are not delivered to the head unit's apps at all".
- Cannot be fixed from the head unit.

## Route 2: other SOME/IP members in the catalog

Searched all 689 interfaces by the names of their fields **and** of everything
inside their data types (lane change, blind spot, side collision, mirror
display, steering-wheel vibration, cross traffic, safe exit). 19 members match:

| Member | What it is |
|---|---|
| `0xD005`, `0x3043` | the two above |
| `FASuS.statusIDriveFAS` (BDC-published) | whether each function is switched on (`statusChangeOfLaneWarning`: off / on / not activatable), not a live warning |
| `FASuS.statusCrossTrafficAlert` (BDC-published) | cross-traffic graphic and sound when reversing |
| `FASuS.requestWarnBrakeCoordinatorDisplay` (BDC-published) | forward warning symbols, cross traffic left / right |
| `SettingsDriverAssistanceFunctions` (`0x3055`) | settings |
| `SafeExit.requestSafeExit` (`0x354A`) | door-exit warning incl. a mirror display request; newer cars, not in the BDC list |
| `DoorsWindowsRoofMirrors.ExteriorMirrors` (BDC-published) | fold and adjust state only |

None carries the live left / right lamp.

## Route 3: BDC services missing from the catalog

The BDC gateway publishes 19 services that the head unit's catalog does not
define (`0x3500`, `0x3501`, `0x3503`, `0x3531` with 10 events, `0x3538`,
`0x3544`..`0x3549`, `0x353C`, `0xD503`, `0xD530`..`0xD532`, `0xD535`, `0xF13C`,
`0xF13D`). They are meant for other units. No catalog read here and no public
code names them. One could carry the lane-change warning; nothing shows it.

A Store app cannot subscribe: the installer builds an app's definitions and
access rights from the head unit's catalog, and these are not in it. A native
tool could ask for a raw service id, if the head unit's policy allowed it.
The gateway table's event-to-signal links were only partly decoded
(event record = count + start index into a 892-entry list at `0x8F1E`; the
table that list points into was not identified), so the content of these
services could not be read from the table either.

## Route 4: the head unit's CAN gateway

| Frame | Content | BDC gateway routing | In head-unit table |
|---|---|---|---|
| `0x386` | mirror lamp status left / right (from BDC body) | from body side, to no CAN bus | no |
| `0x19E` (body side) | lamp request | built by the gateway, to body side only | no |
| `0x1FC` | radar's requested display / vibration | from channel 6, to body side only | no |
| `0x176` | acoustic signal, vibration, mirror display | from channel 6, to nowhere | no |

Of the 316 frames the BDC puts on the head unit's bus, 111 are in the head
unit's table. None of the 316 is the lane-change warning (`0x19F`, which ISTA
names for it on newer cars, is the yaw rate on this platform and is mapped as
such). [bdc-gw, hu-gw, ista]

## Route 5: other diagnostic identifiers

| Unit | Identifier | What it is |
|---|---|---|
| BDC | `D347` AUSSENSPIEGEL_HC2 | the live lamp state (read) |
| Assistance computer | `DB25` LCA_AUSLOESUNG | triggers a warning (not a read) |
| Assistance computer | `4601` | statistics |
| Rear radar | `A101` STEUERN_AUSSENSPIEGEL_LED | drives the lamp (actuator) |
| BDC | other mirror identifiers (`D320`..`D33C`) | dimming, heating, folding, position |

Only D347 gives the live state. (mlurker's earlier version read `6601` from the
assistance unit and replaced it: it was a short event, not the lamp.)

## Route 6: hardware, no diagnostics

The head unit already converts one spare frame into SOME/IP that an app can
read: CAN `0x293` becomes `SafetyCar.statusSafetyCarMenuControl`, eight free
bytes. The BDC gateway forwards `0x293` from K-CAN2 to the head unit's bus.
Nothing on a standard car sends it.

So a small CAN device on K-CAN2 (the same place and board planned for the
track safety car) could send `0x293` with, say, byte 1 = left state and byte 2
= right state, and a normal Store app would receive them by subscribing to
`statusSafetyCarMenuControl`. No diagnostics, no firmware change.

The device needs the blind-spot state from somewhere:

| Input | Notes |
|---|---|
| A tap on each mirror's lamp wire (through an optocoupler) | simplest and unambiguous: it is the lamp itself. Needs the wiring diagram for the mirror connector. |
| The radar bus, frame `0x1FC` | no wire to the mirrors, but the bus (gateway channel 6) is not identified and the frame's bit layout is unknown; it is the radar's request, before the assistance computer decides |

Depends on, all unverified on the car: the head unit loading gateway table V020
(the mapping is not in V051); the car's BDC gateway table matching the 413b
family; K-CAN2 access as planned in the owner's notes for that board (not published).
The same board could do both jobs.

## Route 7: changing the units

Forwarding `0x386` to the head unit's bus needs a changed BDC gateway table,
and the head unit needs a changed `GWTables.bin` to convert it. Both are
writes to controller data; the BDC one is a flash of a safety-relevant unit.
Not recommended for an indicator.

## Not established

- Which gateway table the car carries, and which head-unit table is active.
- Which bus gateway channel 6 is.
- The network the assisted-view data uses to reach the cluster.
- The head-unit image analysed (21-11) may be older than the car's software.
- Whether D347 is answered on the car through the head unit (0.1.5 will show).
