# Virtual View 0.3.0 for iDrive 7

Pick a numbered angle to request BMW's own 3D Parking View on the center display. You need Surround View with the factory 3D option. The app runs while stopped in Park.

![The eight choices in Virtual View](https://github.com/Raslin777/mgu-private-apps/releases/download/virtual-view-v0.3.0/Virtual-View-0.3.0.png)

## Install and use

1. In MGU Store, refresh **Raslin777/mgu-private-apps** under **Releases**. Install or update **Virtual View** to **0.3.0**. After updating, you can remove the old **Virtual View camera receiver**. This version runs on its own.
2. Stop in Park and open **Virtual View**. Choose **View 1** through **View 8** with the controller, or tap a numbered tile where touch routing is available. Each choice immediately requests that angle.
3. If prompted, press the physical parking button during the countdown. BMW handles the picture, warnings, rotation and closing the view. Return to Virtual View to choose another angle. **Cancel** stops pending app work and leaves any open BMW view under factory control.

If BMW declines, the picture is missing, or the view differs from the request, use the factory controls. Check your surroundings directly. A video status cannot establish what appeared on the display. **Verified with software simulations only.** Opening a live camera session from a closed parking screen and the physical direction of each number still need confirmation in the vehicle.

## What changed

The old instrument-cluster request, Learn, photo test, capture session and separate decoder are gone. Virtual View never records or displays a saved camera frame. The car may require its physical button to activate a camera session. The app does not override camera ownership, initiate parking maneuvers, acknowledge warnings or keep a camera running.

### Evidence and implementation

- In the iDrive 7 HmiMain3D parking code from SWFK 00005cca, version 018_027_001, the free-camera entry references state 20251. The camera tile handles perspectives 0 through 7 in free mode and accepts 99 as a separate value. The app maps its own numbers 1 through 8 to 0 through 7. These are independent of the menu's FREE_CAMERA_1 through FREE_CAMERA_8 enum values.
- The head-unit interface catalog defines the optional UserInteractionParkmenu.assistSelectCameraMode request. With the camera off, Virtual View asks for FREE_CAMERA with activationPointReached false if that provider is available. If the screen stays closed, HMIControl.requestGraphicalContext requests 20251 on HMI_CID as A4A with neutral focus and list indexes. [Parking Camera Assist](https://github.com/ShoddySignal/bmw-mgu-apps/tree/main/apps/parking_camera_assist) reported this context on a G05 with a blank picture when requesting only the screen.
- Virtual View waits for HMIContext.currentGraphicalContext and a fresh XView3D.CurrentState. It requests TOPREARVIEW / FREE_CAMERA with the chosen perspective using XView3D.changePerspective. A view already open can switch directly. The app requires matching camera state and active video feedback before reporting confirmation. It leaves the video player and watchdog to BMW.
- Each request lasts at most ten seconds, including up to 4.5 seconds after the parking screen takes over. Stale data, movement, leaving Park, a conflicting camera mode, closing the view, Stop all or app shutdown cancels pending work. No automatic retry loop runs in the background.

## Build

Run `node tests/check.cjs` then `python3 tools/build.py` with Git, Node.js and Python 3. The build uses the pinned [iDrive 7 App Kit](https://github.com/cauliflowermossgrape/idrive7-apps/tree/ae2776251708a2aa32d6a78d62c9c619931f39ba). It preserves both language and graphical context permissions in the generated manifest. MGU Store supplies the SDK on the head unit. On Linux, run `node tests/store.cjs /path/to/mgu-store dist` to validate the release package without installing it. See the [build workflow](../../.github/workflows/virtual-view.yml).
