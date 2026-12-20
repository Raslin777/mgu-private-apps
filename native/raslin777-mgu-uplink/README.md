# Raslin777 Wi-Fi Uplink for Signal Watch

A companion derived from the MGU Store uplink 0.7.31 for iDrive 7. The Store keeps ownership of its built-in mgu-uplink. This component uses its own tool ID, runtime directory, service and Unix sockets. It reads the radio cache and can ask the existing manager for a scan. It does not manage connections, change routes or modify the Store's status file.

## Using the Store

The Store source for this component is a schema 2 catalog. The tool requires mgu-uplink 0.7.0 or later. For an iDrive 7 head unit using the car's own supplicant, use a version that supports that backend. With Wi-Fi enabled, select **Raslin777 Wi-Fi Uplink** and **Signal Watch** in the Store. Both components support installation and removal in either order. Use the same app source for later Signal Watch updates. The updater can block another source offering the same installed ID.

## Data contract

The tool accepts a local connection from the head unit's app group on `/run/raslin777-mgu-uplink/status.sock`. No commands are accepted. It sends one line of JSON and closes the connection. No client means no radio reads. Every member of the head unit's app group with socket access can request this data.

```json
{"schema":1,"available":true,"points":[{"ssid":"Example","bssid":"00:11:22:33:44:55","signal":-64,"age":7}]}
```

The tool reads cached Wi-Fi data when the Store reports a usable radio. It uses the system bus for car-supplicant on wlan0 and the existing mgu-wpa interface on wlan1. It keeps the strongest negative dBm reading for each valid BSSID with no minimum strength or fixed row count. The feed includes named networks outside the Store summary. A hidden network has an empty ssid field. The tool never attempts to recover a hidden name. A paused or missing backend gives an unavailable response. The output is cached in memory for two seconds. Radio results can be stale or incomplete, particularly when the backend limits its response or times out.

The optional `age` is the radio's BSS age in seconds. Zero indicates a new observation. An absent field means the age is unknown. The time of a complete scan cannot be inferred from the age of one access point. An unnamed BSSID with no valid signal reading can appear without `signal`.

## Foreground refresh

Signal Watch 0.5.1 and companion 0.4.1 use a separate socket at `/run/raslin777-mgu-uplink/scan.sock`. The dashboard connects on the first usable Wi-Fi status and then every five seconds while visible and active. It needs neither a joined network nor an open Store window. Each connection requests at most one scan. The companion has no scan timer and accepts no command text or arguments. The status socket stays read-only.

The service checks the peer UID against the current `signal_watch` entry in the OAP manager's `uids.txt` on every connection. Missing or ambiguous identities are denied. It checks that Wi-Fi is enabled on a supported backend with no reported suspension. Idle, connected and online links can request refreshes. An active scan returns waiting. Connecting and unknown links stay on hold. A 4.5-second minimum spacing prevents duplicate requests on rapid reopens while allowing timer jitter. The only operation sent to the built-in uplink is `{"op":"wifi-scan"}`. Keep its control socket permissions unchanged.

The single-line response is `requested`, `waiting` (rate limited), `idle` (ineligible link), `denied` or `unavailable`. The manager may accept a request while another scan is in progress. Its eight-second `scanning` indicator is unsuitable for timing five-second requests. Neither that indicator nor acceptance guarantees new readings.

## Build and validation

Build Signal Watch first. From the root of this repository run the commands below with `STORE` pointing to a local MGU Store source checkout. For a release, pass the previous release's `mgu-store.json` using `--previous` to retain the other app listings. The output directory is `dist/signal-watch`.

```sh
node "$STORE/deploy/hu" artifact native/raslin777-mgu-uplink --out dist/signal-watch
python native/raslin777-mgu-uplink/catalog.py projects/Signal-Watch/dist/signal_watch@0.5.1.tgz --store "$STORE" --previous previous/mgu-store.json --url https://github.com/Raslin777/mgu-private-apps/releases/download/signal-watch-v0.5.1
```

The GPLv3 source includes the upstream D-Bus client and network name decoder. Go 1.22 or newer and Node.js are required. The component's build.cjs cross-compiles a static Linux amd64 executable. The MGU Store deploy packager creates the tool artifact from component.json. The catalog generator checks both archives and runs the updater's catalog parser. The distribution includes source for the modified tool.

Run `go test ./...` in this directory for the data feed, UID mapping, idle and connected link checks, timing and control protocol. Hardware verification is pending. While parked, close the Store and check for a new test hotspot from the dashboard both before and after joining a network. Pause and resume, verify that disabling Wi-Fi stops requests and confirm the Store can still check for updates.
