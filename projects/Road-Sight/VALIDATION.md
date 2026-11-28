# Validation

Version 0.3.0, 2026-11-28.

## Checked offline

| Check | Result |
|---|---|
| `node --test tests/*.test.cjs` | 19 of 19 pass |
| `node tools/check-node8.cjs` (Node 8.16.2, the head unit's version) | all modules compile; 15 services, 44 subscriptions, 17 pages drawn, scene drawn |
| `python tools/build.py` | `dist/road_sight@0.3.0.tgz` built, SDK-free |
| Scene drawn through the app kit's command recorder and played back | identical, pixel for pixel, to drawing it directly |

What the tests cover:

- The manifest declares exactly the generated services, each optional, with
  notifications only (no writable field, no method), and includes every event
  the scene reads.
- Every member is subscribed; events are counted, the latest value kept, the
  rate computed and dropped to zero when events stop; the first value is logged
  once; nothing is counted after stop and every proxy is closed.
- A refused service or an unknown event does not stop the others, and each case
  shows the right status.
- Values of any shape are listed by name; lists are summarised; bytes print as
  hex; very large and self-referencing values do not break it.
- Paging with the scene first, the live-only filter, the clamp for an
  out-of-range page and the split of a long page into parts.
- No text on any page starts above the strip the display covers, and a long
  value keeps its end.
- Scene model: lanes, road users, signs, traffic-light codes and weather are
  read from the events; only filled list entries are used; the lead is the
  nearest road user in the own lane; a road user is placed by the corner or
  edge its position refers to; numbers in place of enum names are understood;
  values older than the limits are dropped and the last sign is kept for a
  while.
- Lane geometry: a line follows its two curve pieces and they join without a
  jump in position or direction.
- Drawing: every shape gets finite coordinates and a valid colour, also when
  every value is of the wrong kind (null, text, NaN, infinite, wrong nesting)
  or extreme; further away is higher on the screen and left is left; an
  indicator lamp is there in one blink phase and gone in the other.
- The entry point: collection without a screen, all seven buttons, the scene
  redrawn at most every 100 ms and a list at most every 480 ms, shutdown.
- The built archive: current source, licences, no SDK, schema or key; the only
  manifest entries beyond the app's own are the app kit's head-unit platform
  interfaces.

Drawing cost on a desktop PC: about 12 ms for the scene and 5 ms to encode
it, against 2 ms for a list page. The head unit is slower by an unknown
factor.

## Seen on a car

Version 0.1.0 ran on a 2020 G12 750i on 2026-11-28 (photos of the overview and
of several service pages):

- Which services send data and how often (table in the README).
- For the events photographed, the head unit delivers named members and enum
  names as text: `LaneBoundaries`, `ObjectMovement`, `SignRecognitionFrontCamera`,
  the legacy traffic light, `GapVehicleAhead`, `Weather`. One sign's reported
  shape, side and position matched the sign visible through the windscreen.
- The display covers about the top 30 px of the drawing area.

## Not verified

- **The scene page has not run on a car or a head unit.**
- The member names of `ObjectPosition`, `ObjectRecognition` and
  `ObjectSensorSpecificFrontCamera` come from the interface catalog; their
  pages were not among the photos.
- Units and axes of the float values (assumed metres, metres per second,
  radians, x ahead, y left), the car's zero point, and that the road-user lists
  of the separate events line up entry by entry.
- What the traffic-light codes mean. The picture shows them as numbers.
- The frame rate on the head unit and the load of drawing the scene there.
- The 30 px strip is read off one photo; the exact height may differ.
