# Raslin777 Wi-Fi Uplink for Signal Watch

A read-only companion derived from the MGU Store uplink 0.7.31 for iDrive 7. The Store keeps ownership of its built-in mgu-uplink. This component uses its own tool ID, runtime directory, service and Unix socket. It does not install a second Wi-Fi manager, change routes, send scan commands, or modify the Store's status file.

## Using the Store

The Store source for this component is a schema 2 catalog. The tool requires mgu-uplink 0.7.0 or later. For an iDrive 7 head unit using the car's own supplicant, use a version that supports that backend. With Wi-Fi enabled, select **Raslin777 Wi-Fi Uplink** and **Signal Watch** in the Store. Both components support installation and removal in either order. Use the same app source for later Signal Watch updates. The updater can block another source offering the same installed ID.

## Data contract

The tool accepts a local connection from the head unit's app group on `/run/raslin777-mgu-uplink/status.sock`. No commands are accepted. It sends one line of JSON and closes the connection. No client means no radio reads. Every member of the head unit's app group with socket access can request this data.

```json
{"schema":1,"available":true,"points":[{"ssid":"Example","bssid":"00:11:22:33:44:55","signal":-64,"age":7}]}
```

The tool reads cached Wi-Fi data when the Store reports a usable radio. It uses the system bus for car-supplicant on wlan0 and the existing mgu-wpa interface on wlan1. It keeps the strongest negative dBm reading for each valid BSSID with no minimum strength or fixed row count. The feed includes named networks outside the Store summary. A hidden network has an empty ssid field. The tool never attempts to recover a hidden name. A paused or missing backend gives an unavailable response. The output is cached in memory for two seconds. Radio results can be stale or incomplete, particularly when the backend limits its response or times out.

The optional `age` is the radio's BSS age in seconds. Zero indicates a new observation. An absent field means the age is unknown. The time of a complete scan cannot be inferred from the age of one access point. An unnamed BSSID with no valid signal reading can appear without `signal`.

## Build and validation

Build Signal Watch first. From the root of this repository run the commands below with `STORE` pointing to a local MGU Store source checkout. For a release, pass the previous release's `mgu-store.json` using `--previous` to retain the other app listings. The output directory is `dist/signal-watch`.

```sh
node "$STORE/deploy/hu" artifact native/raslin777-mgu-uplink --out dist/signal-watch
python native/raslin777-mgu-uplink/catalog.py projects/Signal-Watch/dist/signal_watch@0.4.1.tgz --store "$STORE" --previous previous/mgu-store.json --url https://github.com/Raslin777/mgu-private-apps/releases/download/signal-watch-v0.4.1
```

The GPLv3 source includes the upstream D-Bus client and network name decoder. Go 1.22 or newer and Node.js are required. The component's build.cjs cross-compiles a static Linux amd64 executable. The MGU Store deploy packager creates the tool artifact from component.json. The catalog generator checks both archives and runs the updater's catalog parser. The distribution includes source for the modified tool.

Local checks cover parsing, access point selection, multiple BSSIDs, radio unavailability, response encoding and Signal Watch's fallback. Hardware verification is pending. On a parked unit check that the Store still lists Wi-Fi, can join a known network and can check for updates. Confirm that a previously saved OUI appears after reopening Signal Watch, the alert changes with the threshold, and turning off Wi-Fi clears alerts. Verify that removing the companion leaves the original Store and name-based dashboard working.
