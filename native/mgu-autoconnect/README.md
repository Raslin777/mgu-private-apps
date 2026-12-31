# MGU AutoConnect 0.1.0 — experimental ID7 tool

Standalone native service for an already-rooted BMW MGU with MGU Store's Internet Uplink. It does not require Signal Watch or an open app. Keep mgu-uplink installed; use its latest version (0.7.14 or later). Save the hotspot in Store and leave Wi-Fi enabled.

* After a 15-second boot/wake grace period, automatically request a connection to a saved network if not associated. If several networks are saved, attempt them in the manager's order, cycling on subsequent retries. Retry at most once per 60 seconds; there is no password prompt or credential storage.
* Request a scan every five seconds by default when idle, scanning, associated, or online, including when the manager reports a CarPlay/Android Auto automatic-scan pause. A scan never requires dropping the connected network. Wait while the manager reports an in-progress join or a failed/unavailable radio; respect Wi-Fi off. A manual scan can trigger the manager's own saved-network join.
* Uses only /run/mgu-uplink/status.json and the existing root-only /run/mgu-uplink/ctl.sock (wifi-scan, wifi-connect). No adapter takeover, routes, firewall or BMW coding changes.
* Requests may be accepted but combined, throttled, or answered with cached scan results by the radio. Five seconds is request cadence, not a guarantee of a fresh survey. Full-band scanning can interrupt CarPlay even if a single manual join did not. Test while parked. No Signal Watch display changes, no network history or uploading.
* The NXP sleep marker is respected; a detected suspension adds 15 seconds of grace. On actual ID7 hardware, test repeated sleep/wake and power-down before using routinely.

## Parked installation

The included MGU Store tool artifact is not published in the shared Store catalog. Use the existing MGU Store deployment tool on the head unit via your authorized root SSH connection. Copy the unmodified .tgz to /tmp; check the tool version using Store first. In the SSH shell:

```sh
/var/opt/mgu-deploy/mgu-deploy.sh check --artifact /tmp/mgu-autoconnect@0.1.0.tgz
/var/opt/mgu-deploy/mgu-deploy.sh install --artifact /tmp/mgu-autoconnect@0.1.0.tgz --yes
```

Follow the deployment tool's restart prompt while parked; a new recovery-manager entry may require a head-unit reboot. Do not modify the stock Wi-Fi service. Verify after restart:

```sh
systemctl status mgu-autoconnect
journalctl -u mgu-autoconnect -b --no-pager
cat /run/mgu-uplink/status.json
```

A line of "connect accepted" or "scan accepted" means the service acknowledged a request, not that association or a fresh hardware scan completed. Check Store's link, SSID and IP; test real internet in a supported app and turn on/off a second test hotspot to verify fresh results. Check audio, maps, and several ignition/sleep cycles. If the head unit or CarPlay misbehaves, stop immediately:

```sh
systemctl stop mgu-autoconnect
systemctl disable mgu-autoconnect
/var/opt/mgu-deploy/mgu-deploy.sh uninstall mgu-autoconnect --yes
```

The service has no in-car UI yet. Its launch flags are --scan-seconds 5–3600, --retry-seconds 60–3600, --no-scan, and --no-connect. If five seconds causes interference, stop it and use a root-managed systemd drop-in to set a longer scan interval (e.g. 30 seconds), or disable scans entirely. Turning off Wi-Fi in Store stops both kinds of request.

## Local build

```sh
sh build.sh
g++ -std=c++17 -O2 -Wall -Wextra -Wno-unused-function test.cpp -o build/test
build/test
python3 integration.py
node /path/to/mgu-store/deploy/hu artifact . --out dist
```

Local policy tests pass. Unix-socket integration test requires an environment that permits local sockets. Hardware behavior and installation are unverified. The executable targets Linux x86-64, statically linked.
