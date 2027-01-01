# Virtual View 0.6.0 for iDrive 7

Choose one of eight 3D perspectives inside Virtual View. The app requests a view through the car's ICAM2 camera service. It never opens BMW Parking View, requests a parking maneuver, presses the parking button or starts the factory video player.

![Virtual View angle picker](https://github.com/Raslin777/mgu-private-apps/releases/download/virtual-view-v0.6.0/Virtual-View-0.6.0.png)

## Install and use

1. Refresh **Raslin777/mgu-private-apps** in MGU Store. Update **Virtual View** and check that its dependency **Virtual View camera receiver** also shows **0.6.0**. The receiver tries Intel hardware first and switches to OpenH264 automatically if needed. If the Store marks a restart pending, let the head unit restart while parked before opening a view.
2. When the app says **Receiver ready. Choose a 3D angle.**, the camera is idle or the recorder is on standby. You can check the display while stationary in Park. Choose **View 1** through **View 8** with touch or iDrive. Choose the angle before setting off and keep your attention on the road. Virtual View has no speed cutoff in Drive. Park and Neutral require a stop, and Reverse is reserved for the factory camera.
3. The selected 3D view stays open without a countdown. Pick another angle to switch within the same session. Select the highlighted angle again, choose **Close view** or exit the app to end the session. A selector change, loss of focus, stale vehicle data or interrupted video also closes the feed. Automatic forward shifts within Drive keep the view open.

**Live 3D video confirmed on all eight angles in one vehicle running 0.5.14.** Version 0.6.0 is about a faster picture. Requires compatible iDrive 7 Surround View hardware. The camera service can decline a request. Live stitched 3D playback in motion has not been verified on this car. The [speed checks](RENDERER.md#speed-checks-in-the-firmware) differ across camera functions. Images can lag. Check surroundings directly.

## Which decoder is running?

The live view identifies the decoder next to the angle. **Intel hardware** means the Intel Media SDK decoded the picture and its video processor scaled the image. **OpenH264** means the software decoder supplied it. Closing and reopening a view starts a new session and tries Intel again. Switching angles in the same session keeps the current decoder. The same line shows the pictures per second that reach the screen. With OpenH264 a small line below the controls names the step at which Intel decoding stopped and the SDK's status number, for example **Intel: decode 17**.

The [Intel path](native/intel.h) opens `/dev/dri/renderD128`, initializes VA-API and requests Media SDK 1.24 hardware AVC decoding. Camera access and 3D metadata checks run before a picture reaches either decoder. A missing device or library, failed initialization, repeated missing output, corruption, stale output or a device error starts a new Intel session with the same picture. After three failures in a row the software path takes over. OpenH264 retries the current validated input and may need to wait for an independent picture. The selected camera mode stays the same.

All 16 required Media SDK and VA-API functions are exported by the libraries in the reviewed 000056e5 018_030_018 firmware image. The Linux tests exercise a simulated Intel driver and real OpenH264, including a device failure during playback. The in-car test confirmed live 3D output.

Virtual View uses three MIT-licensed Intel Media SDK headers from [SzymonStach19’s Blind Spot project](https://github.com/SzymonStach19/szs-blindspot/tree/fd35123bf5261092a7dfdf23d2a52ffcb2388c74/native/szs-sidecam/vendor/waze-on-cluster/mfx). See the [third-party notices](NOTICE.md) and [Intel license](native/LICENSE-Intel).

## What 0.6.0 changes

* **Picture rate.** Up to 0.5.14 the app waited 125 ms after each picture and the receiver added a limit of 90 ms, so about seven pictures a second was the most it could show. The app now asks for the next picture at once and the receiver answers with the newest one.
* **Intel decoding.** The receiver treated harmless SDK notices as failures. A repeated parameter set, a busy device or missing references reported on an I picture, which uses none, moved the whole session to OpenH264. These cases now stay on Intel.
* **Software decoding.** OpenH264 is built with its assembler routines. When it is slower than the camera it skips to the newest complete picture. Before, the packet queue overflowed and each gap restarted the decoder.
* The [3D mode check](native/view_mode.h) still covers every picture, including skipped ones.

A test on a PC with a synthetic 1280 × 480 stream at 30 fps gave 30 pictures a second with a simulated Intel driver and with OpenH264. Version 0.5.14 gave about seven, and about six when each picture took 40 ms longer to decode.

## Receiver startup

The published 0.5.13 service asked systemd for supplementary group 12201. This is the app manager's numeric ID, absent from the group lists in six reviewed firmware builds. [systemd 237 looks up even numeric groups](https://github.com/systemd/systemd/blob/v237/src/basic/user-util.c#L240-L254). In the [boot test](tests/boot/check.sh) that lookup failed with `216/GROUP` before the receiver ran. The client reported a handshake timeout. Once the service hit its start limit, systemd removed the socket and the client reported a missing socket in an existing folder. The test shortens the old service's limit from 20 attempts to two. This reproduces the symptoms in a VM. Vehicle logs are unavailable.

The new [service](native/units/virtual-view-feed.service) gives the unprivileged receiver just Virtual View's registration as read-only standard input. The listener stays on descriptor 3. The receiver checks file ownership, reads the current registration on every handshake and video request, and compares it with the connecting process's UID. Replacing the file during an update invalidates the old handle. The next activation opens the new registration. The test uses systemd 237, Node 8.16.2 and synthetic app identities. No vehicle firmware is included.

Like [Blind Spot's receiver](https://github.com/SzymonStach19/szs-blindspot/blob/fd35123bf5261092a7dfdf23d2a52ffcb2388c74/native/szs-sidecam/package/component.json), Virtual View now requires mgu-deploy 0.7.11 or newer and registers the receiver for service and crash handling. The Store installs the service and enables its socket at boot. Virtual View registers for the same platform autostart mode as Blind Spot. Its [background hook](apps/virtual_view/main.js) runs even without a screen and [connects](apps/virtual_view/feed.js) as soon as iDrive starts the app. The selector waits for an authenticated reply before it enables the angles.

* The primary socket is `/dev/shm/virtual-view-feed/ctl.sock`. The app checks the ownership of this shared path. It also checks the previous `/run/virtual-view-feed/ctl.sock` when the new socket is missing during an upgrade.
* Each app instance maintains a local connection even while its selector is hidden. The receiver answers up to eight idle clients while one video worker handles the selected view. A second video request is declined until the first view closes. It retries every three seconds after connection failures. A connection gets 1.2 seconds to open and the receiver gets 4.5 seconds to answer. An idle link checks in every ten seconds. After 30 seconds without a command the receiver frees an abandoned connection.
* Standby uses no camera client, AVB subscription or decoder. Opening an angle starts video on the ready connection after ICAM2 confirms the requested view. Closing or hiding the view releases the camera and returns to standby. Failed sessions never reopen video automatically. Stop all and shutdown close the connection and stop retries.
* The Linux tests compare the released 0.5.12 receiver with this build while another app connection stays open. They check simultaneous handshakes, a single video session, and handoff after the view closes. A separate integration test waits through a heartbeat on a real socket, checks that the simulated media library has received no subscription, requests a picture, closes the session and verifies a new standby connection.

A **Receiver connect timeout** means the connection did not complete. **Receiver handshake timeout** means the first reply was missing. **Receiver heartbeat timeout** means a previously responsive connection stopped answering. If the old receiver is still running it may close the connection without replying. If a restart has already completed, check **Installed → Virtual View camera receiver** for the matching version and any pending status. A missing receiver folder means that the app cannot see the socket directory. A missing socket in an existing folder means the directory is visible and the listener file is absent. Neither message indicates that a video decoder ran.

## Tracking the receiver

For View 02, **ICAM2 1 / 2 / 1 Ready** confirms the camera reported the requested 3D angle. The app still needs its local receiver to deliver video. Version 0.5.7 introduced these diagnostics. The app shows the receiver stage and preserves the socket error code on failure. A missing socket (ENOENT) can mean a pending restart or missing receiver. Check the Store's installed receiver version and restart indicator. A refusal (ECONNREFUSED) means there was no listener. A registration error comes from the receiver's check of the calling app. A packet or decoding error means the receiver started and got past that check.

The original 0.5.6 receiver specified `/lib64/ld-linux-x86-64.so.2`. The reviewed iDrive 7 firmware and the [Store target check](https://github.com/robertnisipeanu/mgu-store/blob/ecccf90f64ab3db57012f15344784c36e5c25d64/native/mgu-render/tools/check_target.sh) use `/lib/ld-linux-x86-64.so.2`. The build now checks this before packaging. The Linux integration test launches the packaged binary with a listening Unix socket, a synthetic registration and a test media library. The packaged app's socket client reads a decoded H.264 frame. The test runs in a disposable container with networking disabled. It does not run the vehicle's systemd, AVB service or firmware.

## How it works

The app handles the controls, angle selection, decoding and display. BMW still supplies the shared cameras and image processing. The [firmware trace](RENDERER.md) locates the renderer in the Bosch camera ECU. Virtual View waits for two matching reports of the requested 3D angle and checks the video mode when the camera supplies recognized frame metadata. Older streams rely on camera state alone. The firmware exposes one indirect client slot. Avoid running other camera or recorder apps at the same time. A dormant client may be displaced even when the camera reports idle. Reverse, active views, recording, startup and vehicle inhibition block new requests. The upper right shows camera status. If a mode blocks entry, the ICAM2 numbers give the application, mode and perspective in order. The line below the tiles explains the restriction. If a selection fails, **Last camera report** gives the last non-idle response before release. The top right shows the current status, which may already be idle. The app sends no command to turn off other camera users.

The receiver runs locally and sends pixels over a Unix socket to the installed app. There is no photo mode, recording or upload. If video fails, Virtual View closes the request and reports the problem. It has no fallback into the parking menu.

See [camera access and the historical parking button trace](BUTTON-TRACE.md) for the firmware evidence and limits.

### Comparing the blind-spot receiver

Both apps subscribe to `media_transport.avb_streaming.1` through the [BMW AVB bridge](https://github.com/SzymonStach19/szs-blindspot/blob/fd35123bf5261092a7dfdf23d2a52ffcb2388c74/native/szs-sidecam/vendor/waze-on-cluster/avb_source.cpp). The [blind-spot project](https://github.com/SzymonStach19/szs-blindspot/blob/fd35123bf5261092a7dfdf23d2a52ffcb2388c74/README.md#what-a-g05-sends) reports a G05 side camera sending 1280 × 480 at 30 fps, with SPS and PPS headers and an independent I picture each time. There were no IDR pictures. That recording describes a side view. The in-car test confirmed all eight 3D views. The free-camera stream’s resolution, frame rate and frame types remain unmeasured.

| Stage | Blind-spot app | Virtual View 0.6.0 |
| --- | --- | --- |
| Selection | Requests side views and checks side metadata | Requests only TOPREARVIEW / FREE_CAMERA. Confirms the requested angle twice and checks recognized 3D metadata. |
| Receiver | Keeps the stream open and can retry in the background | Maintains a background connection and requests video only for a confirmed angle. |
| RTP | [Handles missing markers, duplicates and split pictures](https://github.com/SzymonStach19/szs-blindspot/blob/fd35123bf5261092a7dfdf23d2a52ffcb2388c74/native/szs-sidecam/vendor/waze-on-cluster/rtp_h264.cpp) | Supports single NAL, STAP-A, FU-A and complete Annex B pictures. Uses timestamp boundaries when markers are absent, ignores consecutive duplicates and clears decoder references after loss. |
| Decode and display | Intel Media SDK hardware decoding for the cluster | Intel Media SDK hardware decoding with automatic OpenH264 fallback for the center screen. The app requests the next picture as soon as one arrives. |

With error concealment disabled, the [pinned OpenH264 decoder](https://github.com/cisco/openh264/blob/1bca62311e447fd9c39fc93de2c4b96cd5ce971c/codec/decoder/core/src/decoder_core.cpp#L1474-L1509) rejects the synthetic non-IDR start. The [build patch](native/openh264-intra.patch) admits a new sequence containing only parsed I slices with valid parameter sets. The receiver drains a buffered picture right away. The build checks the original failure and compares every decoded YUV byte to FFmpeg. The packaged socket test also runs a synthetic fragmented RTP stream through the mock AVB callback. These checks do not measure the vehicle's actual stream or decoding performance.

## Build and checks

Run `node tests/check.cjs` and `python3 tools/build.py --app-only` for the controller and packaged app checks. For a full Linux build, follow the [workflow](../../.github/workflows/virtual-view.yml) to compile the receiver, test H.264 decoding with synthetic input, run `python3 tools/build.py` and validate both packages against MGU Store. The build uses the pinned [iDrive 7 App Kit](https://github.com/cauliflowermossgrape/idrive7-apps/tree/ae2776251708a2aa32d6a78d62c9c619931f39ba). MGU Store supplies the SDK on the head unit.
