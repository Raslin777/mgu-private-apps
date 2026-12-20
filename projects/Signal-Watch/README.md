# Signal Watch for BMW iDrive 7

Signal Watch shows the Wi-Fi results available to MGU Store. Follow a network by name, or use Raslin777 Wi-Fi Uplink for BSSIDs and a persistent OUI watchlist. Check the setup while parked.

![Dashboard with simulated Wi-Fi readings](dashboard.png)

## Install

Use MGU Store with **mgu-uplink 0.7.4 or newer** recommended for iDrive 7. In the Store, use automatic uplink mode and turn on Wi-Fi in Settings. Check that the Store can list nearby networks. You do not have to join one for Signal Watch to display that list.

In MGU Store, add `Raslin777/mgu-private-apps` as a GitHub source, choose **Releases**, and select **Check now**. Install **Raslin777 Wi-Fi Uplink** and **Signal Watch**. Keep the built-in internet uplink installed. Without companion data, Signal Watch continues to provide network names and signal history.

For five-second scan requests while connected, install **Signal Watch 0.5.0** and **Raslin777 Wi-Fi Uplink 0.4.0** or later together. Check both versions before installing. The [shared catalog](https://github.com/Raslin777/mgu-private-apps/releases/tag/catalog) may list older releases until the new packages are published.

## Scan while connected

Join your phone's hotspot and open Signal Watch. The dashboard requests a scan immediately after detecting the connection and every five seconds while it stays open. MGU Store can stay closed. This works with any joined Wi-Fi network and needs no phone name or password in Signal Watch. The built-in internet uplink service must remain running.

**Settings → Request scans while connected** defaults to **Every 5 seconds**. Choose **Read cache only** to stop requests while keeping the dashboard active. The separate **Read Wi-Fi status every** setting controls how often the app reads results. Leave it at five seconds for normal use. Pausing, opening an editor or Settings, leaving the dashboard, losing the connection or a radio suspension stops new requests. A scan already underway can finish.

**Scan requests 5 s** means the Wi-Fi manager accepted a request. It can combine requests while the radio is busy. **Update uplink** means the scan socket is missing. Check the companion's version and service. **Scan denied** means the companion could not verify the installed app identity. **Scan unavailable** means the request failed or timed out. The app keeps reading cached results and retries on the next tick.

## Hide or restore networks

Select a row and open **Hide / show**. Select **BSSID** to hide that one access point, including an unnamed one. Select **SSID** to hide every access point with the same case-sensitive name. Each option appears only when the corresponding value is available. An address filter cannot match a name-only result.

Hidden rows are excluded from the dashboard and alerts. The app leaves saved OUI rules and the Store's Wi-Fi connections alone. Open **Hide / show** again and choose **Restore** next to a saved filter to remove it, even if no networks are visible. If two filters match, remove both to see the row again.

![Hide and restore controls with example data](filters.png)

To keep rows and alerts visible while concealing identifiers, choose **Settings → Network privacy**. Mask SSIDs, BSSIDs, or both. Masking BSSIDs also masks the OUI prefix in alerts and saved rules.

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
- **Pause / resume** freezes the dashboard and stops status reads and scan requests. Resume to read immediately.
- **Settings** sets the read interval to 3, 5, 10, 15 or 30 seconds, adjusts the threshold, mutes alerts or masks names. The defaults are 5 seconds and -65 dBm. A less negative value means a stronger signal.

## Reading the display

The app reads the [Store uplink status](https://github.com/Raslin777/mgu-store/blob/main/native/mgu-uplink/README.md#statusjson) while visible. The Store summary may include only 20 names. The [companion](../../native/raslin777-mgu-uplink) reads the radio cache separately, including hidden networks and names missing from that summary. There is no fixed row limit. The radio, its cache and read timeouts still determine which readings reach the app.

**Read every** is how often Signal Watch checks existing results. **Same list for** tracks the set of addresses and name-only entries, regardless of signal changes or ordering. **Scan reported** means the Store reports scan activity. It cannot confirm a completed scan. **Recent readings** means the radio reports at least one observation under 15 seconds old. **List unchanged** appears after a minute with the same set of entries. A stationary car can see an unchanged list even after a scan.

To test while parked, stay connected to your phone, close the Store and open Signal Watch. Check for **Scan requests 5 s**. Turn on a second known hotspot nearby and check for its name over the next few refreshes. Verify that the original connection stays up. If the button says **Resume**, select it. Wireless CarPlay or Android Auto can share the radio and affect availability.

When the radio supplies the age of a reading, the app marks it **Old reading** after 60 seconds and suppresses alerts for it. If only one joined or saved network remains, other rows are kept in memory as **Last seen** for up to five minutes without triggering alerts. A BSSID without signal strength shows **No reading** and only matches **When listed**. The history line holds up to 32 readings. The app logs status transitions, counts and timing for troubleshooting without including network names or addresses in those messages.

Name watches use the exact network name. Prefix watches compare the first three bytes of a Wi-Fi BSSID. Local or randomized addresses can also match a prefix and cannot reliably identify a vendor. A match cannot identify an owner, vehicle, distance or direction. Bluetooth is outside this feed.

The app asks the companion for a scan through the existing Wi-Fi manager. It does not join networks, control vehicle functions, upload data or save a network log. The current selection and readings stay in memory. Prefix rules and the exact identifiers you choose to hide are saved locally in the app data directory. Privacy settings control display only. Manual OUI entry shows the digits being edited. The app kit stores preferences and may cache the latest rendered screen.

## Build and test

With Git, Python 3.11+ and current Node.js installed, run the following in this directory.

```sh
node tests/watch.cjs
python tools/build.py
```

The builder fetches a pinned [iDrive 7 kit](https://github.com/cauliflowermossgrape/idrive7-apps), stages it in a temporary folder and runs the app, controller and rendering tests. To use a local checkout pass `--kit PATH`. The Store supplies its own SDK. Use the companion's `catalog.py` to package the two entries for a schema 2 catalog.

The dashboard image uses example data. Local tests do not verify the car's app permissions, radio, renderer or firmware. For a parked test, compare with the Store Wi-Fi page, select a known hotspot, check the threshold indicator, then pause and resume. If the app reports an unreadable status file, confirm uplink support and permissions before relying on the display.
