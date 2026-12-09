# Adaptive Check 0.1.0 validation — December 9, 2026

First version. Built and tested offline; **nothing was run on the car.**

## What was checked

- 40 tests, 40 pass. Node 8.16.2 check passes (all seven app modules compile
  under the head unit's Node version, and the whole app runs once against a
  made-up car). `dist/adaptive_check@0.1.0.tgz` builds SDK-free.
- **The rules** (19 tests): the tables; 20 rules on and 5 off; cruising changes
  nothing; kick-down goes to Sport and 10 calm seconds bring Comfort back; no
  second kick-down vote within 10 s; a side-force peak, and the hold while
  cornering; hard braking; into and out of the low-speed zone, with Comfort
  votes going to the soft column inside it; motorway and unknown street types;
  pedal after moving to S, inside and outside the 7 s window; following for
  7 s; overtaking; over the limit; coasting; left-right steering; strong pedal
  followed by a hard pull; a parked car; no inputs at all.
- **The diagnostic reads** (9 tests): every read is a service 22 request to
  one of five units; each reply layout decodes, and a reply that is too short
  or out of range is not guessed at; the pedal is asked twice a second; a
  stand-in is asked only while the car's own value is missing; a silent unit
  and a refused read are left alone for a while and tried again later; a unit
  that answers some reads and not others keeps being asked for the ones it
  answers; the settings "gearbox and suspension only" and "off"; a failing
  link is reported without a flood of requests.
- **The app kit's own read-only link** (1 test), as packaged, was run against
  these reads: it passes all fourteen, sends them as `sendTasuRequest` with service
  22 to the right unit, and refuses services 10, 11, 14, 23, 27, 28, 2E, 2F,
  31, 34, 3D, 3E and 85 and any request to all units.
- **The whole app** (6 tests): the manifest names every service the app
  listens to and asks for no setter; a kick-down in Adaptive shows Sport, the
  rule that voted, and agreement with the suspension unit; a suspension unit
  that differs is shown as the one that is right; with reads off the link is
  never opened; a car that offers nothing still gives four pages without an
  empty or broken value; shutdown clears every timer, closes every
  subscription and asks nothing afterwards.
- **The package** (5 tests): every source file is in it byte for byte; the
  licences are; no SDK, key, schema or car file is; the built screen has the
  six buttons and three settings; the app's own code holds no call to the
  diagnostic transport, a process, a socket or a file.

## What is not known until it runs on a car

1. **Whether any of the five control units answers.** Only the body unit has
   ever answered a diagnostic request from an app on the test car. The gearbox
   (pedal) and the suspension unit (chassis setting) are the two that matter.
2. **What the chassis value means.** 3 Sport / 4 Comfort / 5 Comfort Plus is
   taken from the diagnostic description. Switching modes by hand while
   parked confirms it (README, "First check on the car").
3. **Whether the rules match the car.** They were worked out by analysis. The
   app exists to compare them with the car; the agreement count on the first
   page is the measure. Until then every threshold is unconfirmed.
4. **Which listened values arrive.** Acceleration, yaw rate, steering angle,
   gearbox program, gear, indicator, cruise control and street type have not
   been seen arriving on the test car. Where one is missing, the brake unit and
   steering reads stand in, if those units answer.
5. **Scales and units**: the yaw rate and steering angle services, the
   distance to the vehicle ahead (an earlier app showed distances about
   double), the speed limit class, the camera read's speeds, the byte order of
   the steering read.
6. **Timing.** Values reach the app far slower than the car's 20 ms cycle.
7. **Sharing the diagnostic channel** with other apps that poll the car.

Two rules have no source at all (bends ahead on the map), and the built-up
area flag has none: these parts cannot be checked by this app.
