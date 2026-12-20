# Virtual View 0.5.6 for iDrive 7

Choose one of eight 3D perspectives inside Virtual View. The app requests a view through the car's ICAM2 camera service. It never opens BMW Parking View, requests a parking maneuver, presses the parking button or starts the factory video player.

![Virtual View angle picker](https://github.com/Raslin777/mgu-private-apps/releases/download/virtual-view-v0.5.6/Virtual-View-0.5.6.png)

## Install and use

1. Refresh **Raslin777/mgu-private-apps** in MGU Store. Update **Virtual View** and check that its dependency **Virtual View camera receiver** also shows **0.5.6**. The app now waits through intermediate camera reports while opening a 3D view.
2. When the app says **Choose a 3D angle**, the camera is idle or the recorder is on standby. You can check the display while stationary in Park. Choose **View 1** through **View 8** with touch or iDrive. Choose the angle before setting off and keep your attention on the road. Virtual View has no speed cutoff in Drive. Park and Neutral require a stop, and Reverse is reserved for the factory camera.
3. The selected 3D view stays open without a countdown. Pick another angle to switch within the same session. Select the highlighted angle again, choose **Close view** or exit the app to end the session. A selector change, loss of focus, stale vehicle data or interrupted video also closes the feed. Automatic forward shifts within Drive keep the view open.

**Vehicle verification pending.** Requires compatible iDrive 7 Surround View hardware. The camera service can decline a request. Live stitched 3D playback in motion has not been verified on this car. The [speed checks](RENDERER.md#speed-checks-in-the-firmware) differ across camera functions. Images can lag. Check surroundings directly.

## How it works

The app handles the controls, angle selection, decoding and display. BMW still supplies the shared cameras and image processing. The [firmware trace](RENDERER.md) locates the renderer in the Bosch camera ECU. Virtual View waits for two matching reports of the requested 3D angle and checks the video mode when the camera supplies recognized frame metadata. Older streams rely on camera state alone. The firmware exposes one indirect client slot. Avoid running other camera or recorder apps at the same time. A dormant client may be displaced even when the camera reports idle. Reverse, active views, recording, startup and vehicle inhibition block new requests. The upper right shows camera status. If a mode blocks entry, the ICAM2 numbers give the application, mode and perspective in order. The line below the tiles explains the restriction. If a selection fails, **Last camera report** gives the last non-idle response before release. The top right shows the current status, which may already be idle. The app sends no command to turn off other camera users.

The receiver runs locally on demand and sends pixels over a Unix socket to the installed app. There is no photo mode, recording or upload. If video fails, Virtual View closes the request and reports the problem. It has no fallback into the parking menu.

See [camera access and the historical parking button trace](BUTTON-TRACE.md) for the firmware evidence and limits.

## Build and checks

Run `node tests/check.cjs` and `python3 tools/build.py --app-only` for the controller and packaged app checks. For a full Linux build, follow the [workflow](../../.github/workflows/virtual-view.yml) to compile the receiver, test H.264 decoding with synthetic input, run `python3 tools/build.py` and validate both packages against MGU Store. The build uses the pinned [iDrive 7 App Kit](https://github.com/cauliflowermossgrape/idrive7-apps/tree/ae2776251708a2aa32d6a78d62c9c619931f39ba). MGU Store supplies the SDK on the head unit.
