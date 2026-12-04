# HUD Blindspot 0.1.9 validation — December 4, 2026

0.1.9 changes nothing in the app (README, "The package"): its package leaves
out the app kit's translation tables. Built and tested offline; **nothing was
run on the car, and no package without the tables has run on one.**

- 53 tests, 51 pass, 2 skipped (the two that need local BMW files). Node
  8.16.2 check passes. `dist/hud_blindspot@0.1.9.tgz` builds SDK-free, 829,438
  bytes (0.1.8: 961,258).
- New test: the package holds no translation table, its `kit/locale.json` is
  the English one with no strings, and no packed script names the tables.
- The package was compared with the published 0.1.8 one file by file: the
  four tables are gone, four files differ in the version number alone, and
  the other 89 are the same.

# HUD Blindspot 0.1.8 validation — December 1, 2026

0.1.8 adds the Settings button and nothing else (README, "Settings"). The
owner's report of 2026-12-01, in words: "I don't see settings". The cause is
in the app, in every version: it listed no Settings button, and the app kit
opens the settings screen from that button only. Built and tested offline;
**nothing was run on the car.**

- 52 tests, 50 pass, 2 skipped (the two that need local BMW files). Node
  8.16.2 check passes. `dist/hud_blindspot@0.1.8.tgz` builds SDK-free.
- New test: the main screen lists the button last, as the kit's own apps do;
  the kit's own display code says of this screen that it has settings, and of
  the screen of 0.1.7 that it has none; the app takes no press of that button
  itself.
- The package test now also checks that the built package holds the button,
  the settings screen and every setting that is shown, and that the packed
  kit opens the settings from that button.

Not drawn offline and not seen on the car: the tab at the top beside the
app's name, the settings over the page, and that a switch changed there is
kept. The kit draws these itself, through the head unit's renderer.

# HUD Blindspot 0.1.7 validation — December 1, 2026

0.1.7 adds the traffic light beside the left indicator (README, "The traffic
light"). The blind-spot sources, the D347 reader and the two indicators are
unchanged. Built and tested offline; **nothing was run on the car.**

- 51 tests, 49 pass, 2 skipped (the two that need local BMW files; with the
  owner's interface catalog given, the manifest test passes too). Node 8.16.2
  check passes. `dist/hud_blindspot@0.1.7.tgz` builds SDK-free.
- New tests, the reader: codes 0 and 2 are red and green and no other code is
  a colour; the interface's defaults (light 63, colour 15), missing numbers
  and text are never a colour; a colour shows only after 0.3 s without a
  break, a flicker shows nothing, a break in the messages or the service
  going takes it away, and a clock that jumps back never shows an old colour.
- New tests, the HUD: no third layer without a red or green light, and none
  as an outline; with one, a layer of the indicator's size and height right
  beside the left indicator, without exclusivity or contention; nothing is
  sent again while nothing changes; the setting removes the layer and leaves
  the indicators; it moves with the left indicator; a refused traffic light
  layer does not take the indicators away; Disable removes everything.
- The manifest declares the traffic light's interface as an optional
  notification with no method and no field, and one new setting, on by
  default.

Seen on the car, in Road Sight, not in this app: the event arrives, and codes
0 and 2 are red and green (the owner's match, 2026-11-28). Not seen: this
app's subscription to the event, the icon on the glass, and whether the
renderer takes a third layer on the HUD.

# HUD Blindspot 0.1.6 validation — November 28, 2026

0.1.6 changes only how the D347 mirror status reader copes with a shared
diagnostic channel (README, "0.1.6"). The request bytes are unchanged. Built
and tested offline; **nothing was run on the car**, so whether the BDC answers
D347 through the head unit on this car is still not verified.

- 45 tests, 43 pass, 2 skipped (the two that need local BMW files). Node 8.16.2
  check passes. `dist/hud_blindspot@0.1.6.tgz` builds SDK-free.
- New or changed tests: a reply with bytes after the two status bytes is used;
  one refusal does not stop the reads, three in a row pause them for 30 s, a
  good answer resets the count, and a D347 answer seen during a pause ends it;
  busy and conditions-not-correct replies never pause the reads; Disable/Enable
  clears a pause; a transport reject or error event during a read does not end
  it and the answer that follows is used; with no answer the read times out and
  the trace names the reject; a good value survives one refused or lost read and
  is invalid when 3 s old.
- A D347 value now counts for 3 s (it was 2 s). The SOME/IP event source still
  expires after 2 s.

On the car, the main page's counter line (sent / answered / no answer / refused
/ late, last reply time) and the last raw reply show what the reader got.

# HUD Blindspot 0.1.4 validation — November 22, 2026

0.1.4 changes only the D347 reader's waiting and reply matching (README,
"0.1.4"). Built and tested offline; nothing was run on the car, so whether it
cures the missing reply is **not verified**.

- 36 tests, 34 pass, 2 skipped (the two that need local BMW files). New or
  changed: a reply arriving 2.6 s after the request is used; the waits are at
  least 4 s / 10 s / 8 s; other BDC traffic neither answers nor cancels a
  read; an answer after a given-up read is used and counted; counters and the
  head unit's verdict are recorded.
- Node 8.16.2 check passes. `dist/hud_blindspot@0.1.4.tgz` builds SDK-free.
- `dist/catalog.json` was **not** regenerated: it still lists 0.1.3, because
  the catalog tool needs the release address and nothing was published.

Also in 0.1.4: Auto is SOME/IP only (no diagnostic fallback), D347 runs only
in its explicit test mode, the primary field value is held while its provider
is available, and the page counts notifications. Covered by tests: Auto never
calls the diagnostic method, a held warning is still valid a minute later, a
fault qualifier still clears it, the Assisted View event still expires, and
D347 is polled only in test mode.

Not verified, and decisive: whether the car offers service `0xD005` to the
head unit. Nothing in the firmware image uses it.

The 0.1.3 notes below still apply except where they mention the 1.5 s deadline,
yielding to other BDC traffic, the 2 s expiry of the primary source, and D347
as an automatic fallback.

# HUD Blindspot 0.1.3 validation — November 20, 2026

Built and tested offline. No HU connection, live UDS request, vehicle coding or firmware modification was performed.

## 0.1.5 (November 28, 2026)

Car result for 0.1.4, reported by the owner: the page showed the SOME/IP
provider as unavailable and nothing changed. No log was captured.

0.1.5 offline checks: 40 tests (38 pass, 2 skipped because they need local BMW
files), Node 8.16.2 runtime check, SDK-free package built
(`dist/hud_blindspot@0.1.5.tgz`). New tests cover: Auto prefers SOME/IP and
falls back to the mirror status read only when SOME/IP has no valid state;
*SOME/IP only* never falls back; the diagnostic read is not polled while
SOME/IP is valid; each check reports the stage it reached; the conclusion
distinguishes the cases; a warning source records why it failed.

Not verified: 0.1.5 has not run on the car. Whether the D347 read is answered on
the car is still unconfirmed. Released November 28, 2026 (`hud-blindspot-v0.1.5`).

## Source correction and evidence

0.1.3 was checked directly against the owner-supplied `someip-interfaces (1).json`:
689 interfaces, 674 instance definitions, 7,411 datatypes; SHA-256
`645b929b273197df927dd45d958e82c823a3f1f843f71587baaba03c205c74e4`.
The primary LCA and TASU contracts match the older 018_030_018 reference.
The additional Assisted View adapter follows the new file's nested
`statusLaneChangeWarning` qualifier and side enums, ignoring lane departure,
side collision and object IDs. Both SOME/IP feeds are optional and independently
subscribed/aged. Auto prefers primary LCA, then Assisted View, then D347.
Definitions are verified; provider availability and actual mirror agreement
remain car checks. The earlier file lacking LCA was from a similar car.

0.1.2 adds an independent read-only path: **22 D3 47** to BDC 40 from F2. ISTA's bdc_g11.prg, bdc_g05.prg, bdc.prg and bcp_sp21.prg define AUSSENSPIEGEL_HC2 / D347. Their result tables give one left byte, then one right byte: 00 off, 01 steady, 02/03/04 blinking levels, 0D display fault, FF invalid. Diag.sqlite corroborates the BDC STATUS_LESEN mirror job and argument.

The optional PRG test checks the actual function, result-table order/types and enum table against the decoder. None of these proprietary inputs are distributed. The outgoing request has fixed target/source/SID/DID; no session change, security access, actuator control or alternate tester identity is implemented. These are active diagnostic reads, not passive CAN monitoring.

## Offline verification

**34 tests passed, none skipped**, with the new owner-supplied schema and bdc_g11.prg supplied:

- Correct D347 request fields and left/right decoding, including value 04. Wrong DID, malformed length, faults and invalid values never fill icons.
- Single-flight reads, 250 ms minimum delay after a reply, a 1.5 s deadline, error backoff and no reads while disabled or in SOME/IP-only mode.
- Unsupported/range/access/session refusals latch until Disable/Enable or a source-change cycle. The adapter never attempts to unlock the ECU.
- Different ECU/tester replies are ignored. Observed other BDC traffic yields the shared link. ECU negative replies and outer TASU errors remain distinct with raw bytes retained.
- Response-pending replies stay within the original deadline. Stalled method calls cannot overlap another read; late rejections are handled.
- Provider loss, stale samples, clock reversal, shutdown and Disable remove active data. Unavailable is never inferred to mean the lane is clear.
- Primary and Assisted View enums, event/field access and instance IDs match the new JSON. Only nested lane-change warnings can drive the secondary source. Fresh primary clear, standby and errors take priority over conflicting secondary data.
- Auto prefers fresh SOME/IP, pauses diagnostic reads while the primary is fresh, switches to Assisted View after primary expiry and D347 after both expire and resumes the primary when notifications return. Fresh explicit primary errors remain unavailable; selected D347 errors are also preserved. The real background adapter runs against a simulated HU without LCA.
- Source selection, both SOME/IP providers/qualifier/side values/age, last TX, UDS RX and raw TASU RX appear on the center-screen page. The HUD still draws only two indicators.
- Existing enable/disable, independent/group positioning, bounds, reset, saved-setting hooks, transparency, fill/blink and renderer disconnect/guard handling pass.
- Archive sources match the app; ID7/autostart/dependency metadata and licences are present. No BMW SDK, ISTA data, schema, executable or key is bundled.

Node v8.16.2 compiles every shipped module and executes the actual D347 reader with a mocked TASU call, decoder, source selection, positioning and artwork. The SDK-free build passed. Synthetic app and HUD previews were rendered and visually inspected.

## Build and third-party details

MGU App Kit pin: 2c6cfdfaa6902f1b469c3784508fadae12b577eb (MIT). Background processing works without a visible RHMI screen. The package has mguAppStartType autostart, enablement defaults to false, and all three data interfaces are optional. Existing atomic settings storage preserves positions/opacity/size.

The unmodified Cluster renderer client is MPL-2.0, with full licence and source distributed. Cluster renderer 0.6.7+ remains a separate dependency. The app does not reset its guard or force stock popups out of the way.

## Required on-car verification

Definitions and mocks do not prove that this installed BDC accepts D347 from TASU, returns the described payload, refreshes it live or permits reads while moving. Start with SOME/IP-only mode while parked and inspect provider/notification state; test D347-only separately for actual replies. Physical mirror parity, blink timing, latency, HUD placement/brightness and background operation across sleep/profile changes still need verification.

Avoid concurrent diagnostic applications: TASU is a shared response broadcast, and some negative replies cannot uniquely identify clients using the same tester/SID. SOME/IP availability and notification cadence also remain unverified; its notifier may be change-only.

All warning sources expire after 2 seconds without a fresh valid sample. Faint outlines remain as position markers while enabled, including without data; they are not a readiness/all-clear indication. This app supplements the factory warning system. ID8 is not claimed or packaged.
