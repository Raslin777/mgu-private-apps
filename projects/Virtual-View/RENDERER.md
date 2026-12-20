# Where the live 3D view is made

**The Bosch ICAM2 Surround View camera ECU runs the renderer.** Its Linux application `/opt/icam2/xView3D` combines camera images, loads the vehicle model, moves a virtual camera and feeds the video encoder. The center display's parking menu coordinates a request and displays video. Virtual View can request this same renderer independently of that menu. It still depends on ICAM2.

## Evidence from the camera ECU

The local S15A KIS hardware and software catalog maps the Surround View variant `ICAM2SVS-BO01-ICAM` to diagnostic address 6. The rear-only variant also uses address 6, so address alone cannot identify the system. I inspected the Surround View software packages `00002C16 012_002_001` and `00008C19 008_003_003` from ISTA. Both unpacked root filesystem images matched their respective package checksums. Both contain the renderer, the G12 mask assets, top-view stitching shader and camera blending shaders. These are candidate firmware builds. This analysis did not read the installed vehicle's software inventory.

ISTA's Surround View description (English document 2000034872679804) describes the front, rear and two mirror cameras and the combined perspective. The executable provides more precise evidence about where this happens. The addresses below identify functions in the **008_003_003 ARM build only** and are included for independent static review.

| Stage | Evidence in the camera ECU |
| --- | --- |
| Accept a viewpoint | `XView3DImplementation::changePerspective` at `0x2e1a8c` dispatches application, mode and camera position to the state machine. Application 1 and mode 2 select the free camera. The mosaic has a separate mode and position mapping. |
| Pick a virtual camera | `TV3D_FreeCamera_ButterflyCameraPosition` at `0x251e24` compares the requested camera position with the current virtual-camera index. `CameraButterflyManipulator::gotoNewCamPos` at `0x1c1814` handles the move. The configuration has eight look and projection parameter sets indexed 0–7. Position 99 is a separate gesture path. |
| Project and blend | `VirtualView::setViewMatrixAsLookAt` and `setProjectionMatrixAsPerspective` at `0x1f5a90` and `0x1f5b2c` set the virtual view. `BowlShaperManager` processes the projection surface. `StitchingLinesManager::setStitchingParameters` at `0x1d73f8` and the floor, wall and top-view GPU shaders provide the blending path. |
| Draw the car | `VehicleModelLoader::loadBMWModelSync` at `0x32dad4` loads the model into the scene graph. The camera image is distinct from the surrounding iDrive menu and controls. The exact overlay mix for a particular car remains unverified. |
| Report the angle | The camera flight code sets perspective 254 while moving. `StateMachine::notifyCurrentStateChanged` at `0x268988` reads the renderer state. `generateXView3DPerspective` resolves the numbered view from the camera manipulator in free mode. |
| Encode and send | `FpgaStream` contains a renderer output callback, VPU encoding callbacks and AV transport output. The renderer queues metadata indexed by timestamp. The encoder's input callback retrieves it and sets the H.264 SEI header. The MGU's camera proxy and video display code reference the same AVB camera stream. |

## How Virtual View decides to show video

The only requested picture is `TOPREARVIEW / FREE_CAMERA` for the selected angle. Virtual View waits for the camera to be ready and for two matching state reports at least 300 ms apart. It blanks the canvas during a camera flight and discards the outstanding frame on a change. A different active camera mode ends the session.

In the 008_003_003 camera build, `SEIData::setCurrentData` at `0x1f4178` reads the rendered application, mode and **mosaic** perspective. `SEIData::toHexString` serializes a version byte ahead of them. Virtual View checks the version, application and mode in recognized H.264 user data. The mosaic byte cannot confirm a free-camera angle. The angle comes from the camera state. Conflicting tags, unsupported versions and missing tags after detection stop playback. The receiver does not read out or log location information.

The earlier 012_002_001 executable lacks this SEI implementation. On an untagged stream the check relies on repeated ICAM2 state reports. There is no independent way in this interface to prove which pixels arrived in an untagged frame. No single camera, Drive Recorder mosaic, photo or parking-screen fallback is offered.

## Startup reports in 0.5.6

The 008_003_003 build keeps separate requested and current camera indices. `CameraButterflyManipulator::setNewCamIndex` (0x1c179c) writes a destination, and `updateCamIndex` (0x1c1790) copies it to the current index. `generateXView3DPerspective` reads the current index when the internal mode is 2 and the internal perspective is 12. `setWaitingForAnimation` (0x2449a0) and the free-camera waiting state (0x2481c4) set perspective 253. The flight code uses 254. This explains why the first reported angle may differ from the requested one. It does not establish which values a particular car publishes.

Within the existing 10-second selection deadline, the app can wait through an unfilled report, intermediate Surround View modes and other preset indices. A mismatch resets angle confirmation. There is no second command or fallback image. Only two matching free-camera reports at least 300 ms apart with the service ready can authorize playback. After confirmation, losing the selected angle still ends the session immediately. A failed selection retains the last non-idle camera report in memory until a new selection or app restart.

## Live cameras while driving

- [SZS Blindspot's vehicle report](https://github.com/SzymonStach19/szs-blindspot/blob/fd35123bf5261092a7dfdf23d2a52ffcb2388c74/README.md#status) describes side images on a moving G05. Its [camera code](https://github.com/SzymonStach19/szs-blindspot/blob/fd35123bf5261092a7dfdf23d2a52ffcb2388c74/apps/szs_blindspot/camera.js) selects Drive Recorder camera perspectives.
- [AMN Sideview](https://github.com/M850i-amn/idrive7-apps/blob/0dfa583151e0c59ba8d2a8d9272a1d8685b66d2a/apps/amn_sideview/cam/camera.js) checks for its requested recorder view and distinguishes the standby mosaic.
- [Bimmer Link](https://github.com/8g6487/bimmer-link/blob/6a6bf6d7b58ca45ed8b86c43c527af20bad419e9/tools/bimmer-link/cam360.js) assembles a four-panel snapshot from two pairs. The panels have no shared virtual viewpoint.

These projects establish ways to receive camera video. None of the reviewed examples verified a moving, stitched free-camera perspective on this car. No vehicle firmware, camera assets or proprietary executables are included in this repository change.

## Speed checks in the firmware

The previous zero-speed rule in Drive came from Virtual View. Version 0.5.2 removes that rule. The app continues to read vehicle speed and gear. It sends no speed, lock or coding commands.

- **Camera ECU.** In both Surround View builds listed above, the perspective request and the main TV3D free-camera handler have no direct call to the vehicle speed getter. The 008_003_003 build reads speed in shared streaming logic, projection surface processing, the Side View state machine and Remote 360 preconditions. There are comparisons against zero in shared processing. I could not trace a comparison to an instruction that ends an indirect free-camera view simply because the car moves.
- **Head unit.** In HmiMain3D from SWFK 00005CCA 018_027_001, the parking interface has a speed lock for camera selection. A CSevParking message describes forcing the parking menu closed at 35 km/h. That message concerns the menu. It does not establish a cutoff for an independent camera proxy client. The [7 Series Surround View guide](https://www.bmw7g11.com/with_parking_assistant_plus_surround_view-4257.html) describes speed or distance shutoff for the factory presentation.
- **Virtual View.** In Drive, speed alone cannot close the session. An invalid speed reading, a reading older than 700 ms, a selector change or a lost view still ends it. The camera must report the requested 3D mode and perspective. The app never takes over another view or forces a retry.

These results come from software inspection and simulated vehicle states. They do not establish an operating speed range for the installed car or exclude other vehicle conditions.

## Session duration in 0.5.3

The app and local receiver have no fixed session duration. Switching angles keeps the current camera client and receiver connected while the old picture clears and the new perspective is confirmed. A stalled request, a client that stops requesting frames, or an interrupted stream still times out. The app does not keep showing a frozen picture.

The controller test simulates one hour with an angle change at 30 minutes and checks that the session closes once. A separate receiver test simulates an hour of active requests and checks that idle clients and missing frames still time out. These checks do not measure continuous performance on the vehicle.
