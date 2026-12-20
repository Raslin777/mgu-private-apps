# Virtual View for iDrive 7

This experimental first version (0.1.0) lets you choose one of eight native BMW 3D parking views or remember your favorite angle. It targets a G12 750i with factory Surround View. **Tested offline only.** The driver must check the actual view on the car. Some software versions may expose the camera status but decline app requests.

## Save the angle behind the car

1. Park safely, select P, keep the car stationary and close the BMW parking screen. Open **Virtual View**. Wait for **Park / 0 km/h**.
2. Select **Learn**. Within 90 seconds, press the car's parking button and choose **3D View** in BMW's menu.
3. With the iDrive controller, rotate the view until you see the back of your car and the area ahead. Leave that angle still for two seconds. Close BMW Parking View with the physical button.
4. Return to Virtual View. When it says **captured**, select **Save**. The favorite stays in the app's local data. No camera image is saved.
5. Choose **Favorite** and **Open**. Check the angle on the BMW display. If the screen stays closed, choose **Use button** and press the physical parking button within 20 seconds. This waits for BMW to activate its cameras before asking for the saved angle.

Use **Previous** and **Next** to cycle through the eight numbers. On renderers with touch routing you can also tap a number. Choose **Save** to remember it or **Open** to request it. When BMW's screen is visible, its own controller and camera menus handle rotation. The preset numbers have no documented compass directions. A view learned without a reported menu number appears as **Learned angle**.

## Limits and troubleshooting

- Use the app only while stopped in P. The app checks current speed and selector data, cancels pending requests when moving, and never reopens a closed camera session automatically. BMW decides how long its view remains available and may change the perspective or close it as the vehicle moves. Always check the surroundings directly.
- **Learn** listens without sending any camera commands. **Open** makes one experimental parking menu request. This request belongs to the instrument cluster interface. It may be unavailable or have no effect on the center display. **Use button** skips that request. **Cancel** cancels pending work. The car retains control of an already open view.
- The indicators at the bottom show service availability. A matched state means that the car reported the requested view. Even an active player cannot prove which picture appeared. Verify the picture yourself. If there is no image, close the parking screen and use the factory controls.
- For an unsuccessful trial note the app message, whether BMW opened its screen, and whether the angle changed. The local app log in `data/virtual_view.log` records the requested method, observed parking mode and stable angle. No VIN or video is needed. If live Park data is missing the app keeps requests disabled.
- No coding changes, camera takeover, Drive Recorder, camera decoder or additional root service. Virtual View leaves the factory parking alerts, guidelines and speed and distance limits in BMW's control.

## Install

In MGU Store, add **Raslin777/mgu-private-apps** as a **Releases** source, check for updates and select **Virtual View**. Alternatively, extract the release's USB ZIP onto a USB drive so the file is at `mgu-repo/virtual_view/catalog.json`. Use MGU Store's USB source. The Store supplies the local SDK. Remove Virtual View through the Store to uninstall.

## Implementation and checks

The app subscribes to the parking menu and XView3D. It waits for TOPREARVIEW before requesting a change. BMW uses different FREE_CAMERA values in the two interfaces. The app checks the actual 3D state before selecting a numbered preset. If a learned view has no usable menu selection, it requests the observed XView3D perspective byte with the original 3D mode. It never translates a menu index into an assumed angle. It requests no player, camera proxy, display override or speed-lock access.

From this folder run `node tests/check.cjs` and `python3 tools/build.py`. The builder fetches the pinned iDrive 7 app kit in a temporary checkout. Use `--kit /path/to/local/kit` for a local Git source. Tests repeat on the packaged JavaScript. Output in `dist/` includes the app TGZ, USB ZIP, icon, release metadata, catalog and checksums. Run `sha256sum -c SHA256SUMS.txt` there. The USB catalog resolves the app locally.

For related work see [Parking Camera Assist](https://github.com/ShoddySignal/bmw-mgu-apps/tree/main/apps/parking_camera_assist) and the [iDrive 7 app kit](https://github.com/cauliflowermossgrape/idrive7-apps).
