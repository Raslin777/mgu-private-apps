# Button Tester (`button_tester`, v0.1.0)

Standalone **read-only** iDrive 7 (MGU) diagnostic app for testing which steering wheel buttons, turn-signal/BC stalk bits, dash preset buttons 1–8, center stack keys, iDrive controller buttons, and KOMBI/FES switches arrive over SOME/IP on your BMW.

- **Package:** `dist/button_tester@0.1.0.tgz` (SDK-free, Node 8 checked)
- **Zero writes:** every subscription in `apps/button_tester/app.json` is strictly read-only (`s` / `rs`)

## What It Tests Live
1. **Page 1 — Wheel & Stalk:**
   - **Steering Wheel (`de.bmw.infotainment.controlelements.SteeringWheelPushButton`, `0xB505`):** Special 1, Special 2, Right Thumbwheel Press & Steps, Voice (PTT), Phone, Skip/List, Volume +/-, FAV, FC.
   - **Left Stalk / BC Test (`de.bmw.body.Light`, `0x5532`):** Live 8-bit visual inspector for `operationColumnStalks` (`b7..b0`, latching any bit that toggles in orange so even a quick BC tap stays visible!), Auto High-Beam (FLA) button, Turn Indicators, Light Switch, KOMBI View (`statusDisplayKombi`), Auto Start/Stop (`statusPushButtonMSA2`), DSC, and Drive Mode.
2. **Page 2 — Dash & iDrive:**
   - **Dash Preset Buttons 1–8 (`CenterStack`, `0xB504`):** Live capacitive touch (amber) vs press (green) counters for `FBM1`–`FBM8`.
   - **Center Stack Keys:** Mode, Audio, Skip, Eject, AM/FM, Volume knob.
   - **iDrive Controller (`FrontCCU`, `0xB508`):** Buttons 1–8, Press, Tilt (N/E/S/W), Rotary encoder + KOMBI BC mask & Gearbox program.
3. **Page 3 — Event Feed:** Rolling chronological log of every edge change (`HH:MM:SS.d`, group, button, decoded state, raw value).
4. **Page 4 — Services:** Live availability (`LIVE` / `WAITING` / `ERROR`), packet counts, and per-field counters across all 9 SOME/IP interfaces.

## Build & Verify

```powershell
node tools/check-node8.cjs
python tools/build.py
node tools/preview.cjs
node tests/app.test.cjs
```
