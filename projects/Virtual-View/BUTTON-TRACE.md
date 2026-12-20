# How the BMW parking button reaches the screen

This static trace draws on BMW service documents, ECU fault definitions, the head-unit interface catalog and the iDrive 7 application. It cannot establish the exact order and timing of messages on a particular car.

## Physical button and parking controller

- BMW ISTA function description `FUB-FUB-FB-GZ-S69-G11` places the parking assistance switch in the center console. The console sends button signals over LIN to the Body Domain Controller. The Side View switch is separate.
- ISTA fault definitions for SAS_G11, SAS_G05 and VIP_G05 identify BDC-ZGM as the source of the parking-button message 99.0.4. The definitions for the latter two variants also identify ACSM as a source of parking-system status 267.0.4. These are expected links for specific variants. The equipment and active path depend on the car.
- The head unit's `DriverActivityData` reports PARKINGBUTTON as an observed event. XView3D's FeedbackSA2 can report BUTTON_ACTIVATION. Neither interface exposes a button-press method.

## Head unit and camera

In the HmiMain3D parking subsystem from SWFK 00005cca version 018_027_001, CDevParking processes `FASuS.statusParkingSystemState2`. This includes the requested display menu, priority and active parking functions. The firmware checks camera readiness and handles a recently closed menu. The reverse path `parkingSystemActivation3` contains shared parking-function, maneuver, disclaimer and menu feedback fields. Virtual View never writes it.

CSevParking coordinates menu layout, camera state and video. Its video activation path calls the camera service's video start and handles DAS video activation. CDevOnboardVideo uses DasVideo, which distinguishes idle, no data and active playback and exposes watchdog state. A camera perspective and a displayed picture are separate conditions.

## Virtual View 0.4.0

Selecting a tile makes a bounded request through the app interfaces. It does not reproduce the physical button's vehicle-wide effects.

1. Request `UserInteractionParkmenu.assistSelectCameraMode` with FREE_CAMERA when available and off. No location trigger is claimed. Give the native menu time to respond.
2. If the parking screen is absent, ask `HMIControl.requestGraphicalContext` on HMI_CID as A4A for context 20251. Require the display's current context to match. That ID appears in the firmware free-camera entry and was independently observed by [Parking Camera Assist](https://github.com/ShoddySignal/bmw-mgu-apps/tree/main/apps/parking_camera_assist) on a G05. That project also reported a blank screen when opening the context alone.
3. Check a new `XView3D.CurrentState` and, when needed, call `changePerspective` for TOPREARVIEW / FREE_CAMERA. The firmware tile accepts 0 through 7 as numbered perspectives. Virtual View labels these 1 through 8. The physical directions remain unverified.
4. Allow at least 800 ms for native video startup after an angle match. Only if the parking screen and angle still match and new DasVideo, VideoDisplayStatus and watchdog samples all report idle, call `DasVideo.startVideo` once with WD_ACTIVE. The delay is an app choice. The app never disables or pulses the watchdog. Missing, conflicting or busy playback data prevents that call.
5. Confirm the screen, camera state and video reports. BMW retains camera ownership and shutoff. No camera frame is captured. An unavailable screen, a missing angle or unconfirmed video ends the request.

A live test is still needed to establish whether the vehicle permits a third-party app to start the native picture with the parking controller initially idle. No firmware, vehicle logs or SDK files are included.
