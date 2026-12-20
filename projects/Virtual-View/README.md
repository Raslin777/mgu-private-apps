# Virtual View 0.4.0 for iDrive 7

Pick a numbered angle to request BMW's own 3D Parking View on the center display. You need Surround View with the factory 3D option. Choose a view at zero speed in Drive, Neutral or Park. Reverse stays with the factory rear camera.

![The eight choices in Virtual View](https://github.com/Raslin777/mgu-private-apps/releases/download/virtual-view-v0.4.0/Virtual-View-0.4.0.png)

## Install and use

1. In MGU Store, refresh **Raslin777/mgu-private-apps** under **Releases**. Install or update **Virtual View** to **0.4.0**. After updating, you can remove the old **Virtual View camera receiver**. This version runs on its own.
2. Stop the vehicle and keep it stationary. Open **Virtual View** and select **View 1** through **View 8** using iDrive or a touch tile. This single selection requests the parking screen, camera angle and playback. There is no button-press step.
3. Use the native BMW controls to rotate or close the view. **Cancel** cancels pending requests and leaves any active BMW view under factory control.

**Vehicle verification is still needed.** A specific head unit may decline activation or show a blank screen. Status reports cannot prove that a live image appeared. If the view is unavailable, the request ends without retrying. Always check your surroundings directly.

## How activation works

Virtual View requests the parking screen, checks the camera state and requests the chosen perspective. It waits for BMW to start the picture. If both video reports and the watchdog are still idle after the angle matches, it makes one video-start request with the watchdog enabled.

The app requires fresh zero speed and a consistent selector position throughout the request. It cancels on motion, a gear change, loss of required data, competing camera use, a closed screen, Stop all or shutdown.

See [the button and camera trace](BUTTON-TRACE.md) for the hardware path, firmware evidence and remaining uncertainty.

## Build

Run `node tests/check.cjs` then `python3 tools/build.py` with Git, Node.js and Python 3. The build uses the pinned [iDrive 7 App Kit](https://github.com/cauliflowermossgrape/idrive7-apps/tree/ae2776251708a2aa32d6a78d62c9c619931f39ba). It preserves both language and graphical context permissions in the generated manifest. MGU Store supplies the SDK on the head unit. On Linux, run `node tests/store.cjs /path/to/mgu-store dist` to validate the release package without installing it. See the [build workflow](../../.github/workflows/virtual-view.yml).
