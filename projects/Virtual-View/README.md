# Virtual View for iDrive 7

**Version 2 (0.2.0) adds a camera page to Virtual View.** It can display an H.264 picture decoded on the head unit. A separate receiver listens for video when you select a camera test and the car reports 3D View. This is an experimental build for a G12 with Surround View.

**Computer tested only.** The decoder and display passed a real photograph through the app. The 750i must still confirm whether BMW permits a second reader, what video it supplies and whether that picture includes the car and the stitched surroundings. Virtual View cannot construct a 3D view from a single raw feed. Keep the car stopped in Park throughout. Never use the preview for driving or maneuvering. It may lag, show another angle or freeze.

## Install

Refresh the **Raslin777/mgu-private-apps** Releases source in MGU Store. Install both **Virtual View** and **Virtual View camera receiver** at **0.2.0**. For USB, extract the [USB ZIP](https://github.com/Raslin777/mgu-private-apps/releases/download/virtual-view-v0.2.0/Virtual-View-0.2.0-USB.zip) to the drive root. Select the USB source containing `mgu-repo/virtual_view/catalog.json`. Follow any head-unit restart prompt and check that both components are installed before testing. To remove, uninstall the app first and then the receiver through the Store.

## Two tests in Park

1. Wait for **Park / 0 km/h**. Open **Camera → Test photo**. Expect a black 7 Series in a garage, labeled **TEST PHOTO**. This checks the receiver, local socket, decoder and iDrive display. It does not open the cameras. [View the actual app canvas from the computer test](https://github.com/Raslin777/mgu-private-apps/releases/download/virtual-view-v0.2.0/Virtual-View-0.2.0-photo-test.png).
2. Select **Manual**. Within 60 seconds, press the physical BMW parking button, choose **3D View** and rotate the view so you see the rear of the car and the area ahead. Hold that angle for several seconds. Close BMW's parking screen and immediately return to Virtual View. **Manual** listens without sending camera control commands. BMW's own screen may cover the app while the stream is running.
3. Look for **LAST FRAME** and its age. Compare the view with BMW's picture. A front image, a split image or an unrelated camera direction means this stream does not confirm the requested perspective. If the receiver gets no picture, the app reports a status. It never substitutes the garage photo.
4. Press **Clear** to discard the picture or **Back** to leave the preview. The test photo and last frame expire 30 seconds after reception. Leaving Park, losing current vehicle data or pressing Stop all cancels the preview. A stream stall ends reception and marks any remaining picture as a still.

**Camera → Open** combines the selected preset request with the same receiver test. Try Manual first so that a rejected menu request does not obscure the result.

## Reading the result

| What appears | What to check |
|---|---|
| Waiting for Park data or zero speed | Current selector and speed reports are required. Leave the camera test closed until they are available. |
| Receiver unavailable, closed or timeout | Check receiver version, pending restart and socket startup. |
| App identity could not be verified | The receiver could not match the app process to its local registration. |
| Capture window ended | Check that BMW entered free 3D mode during the test. |
| BMW media library unavailable or BMW stream unavailable | The IAS library or the requested receiver was unavailable. |
| No camera packets | The stream opened without delivering data in time. |
| No decodable picture | Data arrived but no supported H.264 frame was decoded. |
| Last frame | Check age, angle and whether BMW's stitched scene is present. |

For troubleshooting, record the exact message and whether the BMW screen appeared. The app log in `data/virtual_view.log` records status and decoded dimensions. No VIN or video is needed.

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

## Receiver and privacy

The app checks fresh speed, selector and XView3D data. Only an explicit request and TOPREARVIEW / FREE_CAMERA start the camera path. The receiver joins `media_transport.avb_streaming.1` through the local IAS bridge, without requesting Drive Recorder mode or control of BMW's player. BMW controls activation, warnings and shutoff. There is no in-motion mode.

The systemd socket starts a non-root process as hmi_5000. It checks the local peer UID against Virtual View's registration with read-only access to the OAP tree. The tool has no Internet listener. It accepts just the built-in photo request or a bounded camera session with one picture requested at a time. Video is decoded with OpenH264 and scaled to fit 960 × 512. There is no recording or export feature. The display system can cache rendered images. Session limits and access to the IAS library still need validation on the vehicle.

## Build and verify

Use Linux x86-64, Node, Python 3, git, make and Zig 0.13.0. In this project directory, run the following commands. The [release workflow](../../.github/workflows/virtual-view-0.2.0.yml) pins the app kit, codec, compiler version and Store validator.

```sh
git clone https://github.com/cisco/openh264.git .cache/openh264
git -C .cache/openh264 checkout --detach 1bca62311e447fd9c39fc93de2c4b96cd5ce971c
CODEC="$PWD/.cache/openh264" sh native/compile.sh
node tests/check.cjs
python3 tools/build.py
(cd dist && sha256sum -c SHA256SUMS.txt)
```

The packet test compares the real photo decoded from Annex B and RTP and rejects an incomplete fragment sequence. The image test uses an inherited local connection in a separate test-only build of the receiver. It verifies the packaged app's software drawing and recorded-image replay, timeouts, movement clear and missing media library behavior. The production executable requires a registered app and a systemd socket. The kit supplies the canvas, while iDrive adds its own controls. Hardware rendering, head-unit permissions and vehicle video remain untested.

See [photo credit and CC BY-SA 4.0 terms](native/PHOTO.md), [OpenH264 license](native/LICENSE-OpenH264) and [project notices](NOTICE.md). The photo was resized and encoded as one H.264 frame. The same credit and license apply to the photo in the release screenshot. The frame can be regenerated with FFmpeg using `sh native/sample.sh` into `.cache/sample.h264`. The build takes the pinned frame from `native/sample.h264`.

Related work includes [Camera Cluster](../Camera-Cluster/README.md), [Waze on cluster](https://github.com/robertnisipeanu/idrive-apps/tree/main/native/waze-on-cluster), [Parking Camera Assist](https://github.com/ShoddySignal/bmw-mgu-apps/tree/main/apps/parking_camera_assist) and the [iDrive 7 app kit](https://github.com/cauliflowermossgrape/idrive7-apps).
