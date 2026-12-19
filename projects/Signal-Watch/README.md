# Signal Watch for BMW iDrive 7

Signal Watch shows the Wi-Fi results available to MGU Store. Follow a network by name, or use Raslin777 Wi-Fi Uplink for BSSIDs and a persistent OUI watchlist. Check the setup while parked.

![Dashboard with simulated Wi-Fi readings](dashboard.png)

## Install

Use MGU Store with **mgu-uplink 0.7.4 or newer** recommended for iDrive 7. In the Store, use automatic uplink mode and turn on Wi-Fi in Settings. Check that the Store can list nearby networks. You do not have to join one for Signal Watch to display that list.

In MGU Store, add `Raslin777/mgu-private-apps` as a GitHub source, choose **Releases**, and select **Check now**. Install **Raslin777 Wi-Fi Uplink** and **Signal Watch**. Keep the built-in internet uplink installed. Without companion data, Signal Watch continues to provide network names and signal history.

For weak signals, update **both** Signal Watch to 0.4.0 and Raslin777 Wi-Fi Uplink to 0.3.0. The [two-package catalog](https://github.com/Raslin777/mgu-private-apps/releases/download/signal-watch-v0.4.0/catalog.json) is also available as an alternative HTTPS source.

## Weak signals

Signal Watch lists every valid negative dBm reading it receives, including readings below −110 dBm. Press **Previous** from the first row to jump to the weakest reading. **Settings → Name and OUI alerts** controls notifications only. Choose **When listed** to alert on matches at any strength. The default remains −65 dBm.

![Simulated dashboard with weak named and hidden networks](weak.png)

## OUI alerts

Select an access point, then choose **Watch OUI** to save the first three bytes of its BSSID. The default is the same for named and hidden networks. Selecting a row alone does not save anything. If a rule already exists, **Remove OUI** asks for confirmation. Removing a prefix affects every address with that prefix.

The dashboard shows **Hidden network** and the BSSID if the radio reports an address without a name. Each BSSID gets its own row, including access points sharing the same name. The radio can omit results or return cached readings. Signal Watch does not discover hidden network names.

Open **OUI list**. Select **Enter a custom OUI** to enter six hexadecimal digits, or choose a prefix from the selected network. On the controller, use **Next digit**, **Previous**, **Digit +** and **Save**. Touch users can tap a digit to advance it. Select a saved prefix and confirm **Remove** to delete it. Up to 32 prefixes are saved in the app data directory. The list starts empty.

![Manual prefix entry](editor.png)

An amber alert appears on the open dashboard when a matching access point reaches the threshold in Settings. The banner shows the strongest matching point and the number of additional matches. The gauge and history follow the selected BSSID when available. Pause, radio suspension and mute suppress alerts. There is no audio or background notification.

## Controls

- **Next** and **Previous** move through the list, strongest first. Tap a row on systems with touch routing.
- **Default watch action** in Settings lets you prefer an exact name for named networks. A name-only result uses **Watch name**. Hidden networks always use **Watch OUI**. A name watch is temporary and shows a green **MATCH** at the threshold.
- **Pause / resume** freezes the dashboard and stops status reads. Resume to read immediately.
- **Settings** sets the read interval to 3, 5, 10, 15 or 30 seconds, adjusts the threshold, mutes alerts or masks names. The defaults are 5 seconds and -65 dBm. A less negative value means a stronger signal.

## Reading the display

The app reads the [Store uplink status](https://github.com/Raslin777/mgu-store/blob/main/native/mgu-uplink/README.md#statusjson) while visible. The Store summary may include only 20 names. The [companion](../../native/raslin777-mgu-uplink) reads the radio cache separately, including hidden networks and names missing from that summary. There is no fixed row limit. The radio, its cache and read timeouts still determine which readings reach the app. **Last change** also accounts for changes in BSSIDs.

**Last change** measures time since the app saw a change in names or signal levels. The history line holds up to 32 status readings. Repeated values can come from cached results. The feed has no radio scan timestamp. A 3-second refresh cannot guarantee a new radio scan every 3 seconds. Open Wi-Fi in the Store to request a scan if the list stays empty. On some head units wireless CarPlay shares the radio.

Name watches use the exact network name. Prefix watches compare the first three bytes of a Wi-Fi BSSID. Local or randomized addresses can also match a prefix and cannot reliably identify a vendor. A match cannot identify an owner, vehicle, distance or direction. Bluetooth is outside this feed.

The app does not join networks, initiate scans, control vehicle functions, upload data or save a network log. Name selection and readings are kept in memory. Prefix rules are saved locally. Masking hides names and addresses on the dashboard and saved rules in the list. Manual entry shows the digits being edited. The app kit stores preferences and may cache the latest rendered screen.

## Build and test

With Git, Python 3.11+ and current Node.js installed, run the following in this directory.

```sh
node tests/watch.cjs
python tools/build.py
```

The builder fetches a pinned [iDrive 7 kit](https://github.com/cauliflowermossgrape/idrive7-apps), stages it in a temporary folder and runs the app, controller and rendering tests. To use a local checkout pass `--kit PATH`. The Store supplies its own SDK. Use the companion's `catalog.py` to package the two entries for a schema 2 catalog.

The dashboard image uses example data. Local tests do not verify the car's app permissions, radio, renderer or firmware. For a parked test, compare with the Store Wi-Fi page, select a known hotspot, check the threshold indicator, then pause and resume. If the app reports an unreadable status file, confirm uplink support and permissions before relying on the display.
