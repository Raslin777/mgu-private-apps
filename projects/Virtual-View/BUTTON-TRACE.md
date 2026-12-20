# Virtual View camera access

## Version 0.5.5

The camera service can be ready while no view is active. This version accepts OFF or Drive Recorder standby in mosaic mode with a valid perspective, with an inactive or ready service. [SZS Blindspot](https://github.com/SzymonStach19/szs-blindspot/blob/fd35123bf5261092a7dfdf23d2a52ffcb2388c74/apps/szs_blindspot/camera.js) also treats standby as available. [AMN Sideview](https://github.com/M850i-amn/idrive7-apps/blob/0dfa583151e0c59ba8d2a8d9272a1d8685b66d2a/apps/amn_sideview/cam/camera.js) describes a standby mosaic at perspective 7. The previous generic warning alone cannot identify which values the vehicle reported.

The app still requests only the selected 3D view. It waits through standby during initial activation, never displays a standby image and releases its client if standby returns during playback. Drive Recorder active and crash modes block entry. No recorder command is sent.

## Version 0.5.2

The [speed check trace](RENDERER.md#speed-checks-in-the-firmware) distinguishes the parking menu from the independent ICAM2 request. Valid speed changes in Drive no longer cancel a 3D view.

## Version 0.5.1

The [camera ECU trace](RENDERER.md) identifies the virtual camera, projection, stitching, vehicle model and video output stages. The app now keeps the picture blank during a camera flight, requires two matching 3D angle reports and validates recognized frame-mode tags.

## Base request sequence introduced in 0.5.0

The app talks to the local ICAM2 camera proxy on the head unit. The following path is based on the unit's interface catalog, the ICAM2 proxy program and the media transport library in the firmware. It has been checked offline.

1. Read speed and selector position. Require a fresh speed reading, Drive or stationary P/N, an inactive camera and an OFF camera application.
2. Attach as an indirect client using `ICAM2Proxy` instance 1. This interface inherits client attachment, detachment and camera status from `CameraProxy`. Use the returned cookie to request `TOPREARVIEW` with `FREE_CAMERA` and perspective 0 through 7. The screen labels these 1 through 8. Directions are unverified.
3. Wait for the request to complete, the camera to report ready and the active state to match. The local receiver then subscribes to the camera H.264 stream through the head unit's AVB media bridge. Virtual View displays decoded frames on its own canvas. An angle change clears the image and waits for new confirmation and a short settling interval.
4. Close the receiver and detach the app's cookie on exit or interruption. The app never requests a direct client or sends a global OFF command.

The proxy still uses BMW's shared XView3D camera pipeline internally. Its log strings indicate that a direct client takes priority and another indirect attachment can replace an earlier one. The exposed state does not identify the owner. An idle report cannot rule out every conflict. The app has no calls to the parking menu, graphical context switcher, XView3D or DasVideo.

The catalog establishes the request format. It cannot prove the camera grants this mode to an indirect client, the receiver can subscribe on a specific vehicle, or the returned stream includes every layer of the factory 3D composition.

## Historical parking button path through version 0.4.0

This static trace draws on BMW service documents, ECU fault definitions, the head-unit interface catalog and the iDrive 7 application. It cannot establish the exact order and timing of messages on a particular car.

## Physical button and parking controller

- BMW ISTA function description `FUB-FUB-FB-GZ-S69-G11` places the parking assistance switch in the center console. The console sends button signals over LIN to the Body Domain Controller. The Side View switch is separate.
- ISTA fault definitions for SAS_G11, SAS_G05 and VIP_G05 identify BDC-ZGM as the source of the parking-button message 99.0.4. The definitions for the latter two variants also identify ACSM as a source of parking-system status 267.0.4. These are expected links for specific variants. The equipment and active path depend on the car.
- The head unit's `DriverActivityData` reports PARKINGBUTTON as an observed event. XView3D's FeedbackSA2 can report BUTTON_ACTIVATION. Neither interface exposes a button-press method.

## Head unit and camera

In the HmiMain3D parking subsystem from SWFK 00005cca version 018_027_001, CDevParking processes `FASuS.statusParkingSystemState2`. This includes the requested display menu, priority and active parking functions. The firmware checks camera readiness and handles a recently closed menu. The reverse path `parkingSystemActivation3` contains shared parking-function, maneuver, disclaimer and menu feedback fields. Virtual View never writes it.

CSevParking coordinates menu layout, camera state and video. Its video activation path calls the camera service's video start and handles DAS video activation. CDevOnboardVideo uses DasVideo, which distinguishes idle, no data and active playback and exposes watchdog state. A camera perspective and a displayed picture are separate conditions.

## Superseded Virtual View 0.4.0 behavior

Selecting a tile makes a bounded request through the app interfaces. It does not reproduce the physical button's vehicle-wide effects.

1. Request `UserInteractionParkmenu.assistSelectCameraMode` with FREE_CAMERA when available and off. No location trigger is claimed. Give the native menu time to respond.
2. If the parking screen is absent, ask `HMIControl.requestGraphicalContext` on HMI_CID as A4A for context 20251. Require the display's current context to match. That ID appears in the firmware free-camera entry and was independently observed by [Parking Camera Assist](https://github.com/ShoddySignal/bmw-mgu-apps/tree/main/apps/parking_camera_assist) on a G05. That project also reported a blank screen when opening the context alone.
3. Check a new `XView3D.CurrentState` and, when needed, call `changePerspective` for TOPREARVIEW / FREE_CAMERA. The firmware tile accepts 0 through 7 as numbered perspectives. Virtual View labels these 1 through 8. The physical directions remain unverified.
4. Allow at least 800 ms for native video startup after an angle match. Only if the parking screen and angle still match and new DasVideo, VideoDisplayStatus and watchdog samples all report idle, call `DasVideo.startVideo` once with WD_ACTIVE. The delay is an app choice. The app never disables or pulses the watchdog. Missing, conflicting or busy playback data prevents that call.
5. Confirm the screen, camera state and video reports. BMW retains camera ownership and shutoff. No camera frame is captured. An unavailable screen, a missing angle or unconfirmed video ends the request.

A live test is still needed to establish whether the vehicle permits a third-party app to start the native picture with the parking controller initially idle. No firmware, vehicle logs or SDK files are included.
