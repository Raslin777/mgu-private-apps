# Cluster 3D Panel Test 0.1.0

This optional iDrive 7 tool is for a stationary comparison with M-Track. It uses a modified build of the shared Cluster renderer 0.10.0. Installing the tool changes the renderer executable used by all its clients on the next service start. The actual test is off by default. No vehicle test has been completed.

## Install and remove

1. Park the car and close other cluster apps. Update Cluster 3D to 0.13.10. Check that Cluster renderer is **0.10.0**. The Store dependency is a minimum. The launcher checks the exact version at startup. Skip this experiment on other versions.
2. In the Raslin777/mgu-private-apps source install **Cluster 3D Panel Test** separately. Let the head unit shut down normally and start a new session. Installing or removing the tool does not restart a running renderer.
3. In standard Comfort, with the selector in **P** and speed zero, show your theme. Enable **M-Track diagnostics**, set **Show in drive modes** to **All modes** and leave **Panel Contend** on. Select **Panel takeover test → On once**. Return to Cockpit and select the M-Track view while still parked.
4. Stop immediately if the display flickers, a warning appears or the gauges are obscured. Return to standard Comfort and switch **Show on the cluster** off. Confirm that the factory display is working before driving.
5. To cancel an armed request select **Off**. To restore the original renderer, uninstall **Cluster 3D Panel Test** and let the head unit start a new session. Keep the standard Cluster renderer installed.

## What to watch for

The switch arms a single request for up to 30 seconds. The app requires live Park and zero speed from the connected providers. A drive mode filter, output off, loss of Park, demo data, a warning reported by the app, a renderer lock or a disconnect prevents or cancels the test. It never resumes after app restart. Repeating a test requires a new selection after the 30-second cooldown.

The renderer must report **parked / stock**. Here parked means the custom scene is loaded behind BMW content. **waiting / stock** alone is insufficient. If the panel never reaches that state, the test expires without a request. **One request sent** confirms a request, not display ownership. Record whether the theme stays visible and whether the reported loss count increases. A count of zero does not exclude visible flicker. When BMW retakes the panel, the existing Contend behavior still applies. Switch Contend off to yield.

## Scope

The standard socket has no command to set panel_take_over_stock. This extension calls its existing takeover path for one eligible request without changing the global configuration or enabling continuous retries. The installer adds a removable systemd drop-in. It leaves the stock installation, settings, process user, socket and service restart policy intact. It selects the add-on only for a standard ID7 installation on renderer 0.10.0 with both add-on binaries present. Avoid combining it with custom service overrides or a local configuration that already enables panel_take_over_stock.

The extension checks the declared client name, active contending backdrop, panel slot, stock holder, locks, cooldown and other panel clients. The app checks the vehicle state. As in the original protocol, the client name is self-reported. Only use with trusted apps. No test is sent to an unmodified renderer. The add-on does not change the map, HUD, Check Control cutout or loss guard settings.

## Source and license

Modified for Cluster 3D by Raslin777. Based on [cluster-render 0.10.0](https://github.com/robertnisipeanu/idrive-apps/tree/ecc91f4326adc0d878f681dbcd49ec6de4e7fcbc/native/cluster-render), copyright 2026 Robert Nisipeanu, IterioDev and contributors. Distributed under GPL-3.0-or-later with the original third-party notices. The release includes the complete patched native source, build workflow, installer files, licenses and tests in the source ZIP. The changes add one request and response to the server, eligibility checks in the slot manager and regression tests for both.

To rebuild, use the pinned checkout above and apply renderer.patch from its root with git apply. The source ZIP already has the patch applied. Follow cluster-panel-build.yml on Linux with Docker to compile the launcher and ID7 service and run the host tests. In the Cluster 3D project, after building the app, run python tools/catalog.py --panel-test PATH_TO_BINARIES --upstream PATH_TO_PATCHED_CHECKOUT. Packaging checks the tracked native source diff against renderer.patch.
