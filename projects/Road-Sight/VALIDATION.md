# Validation

Version 0.4.0, 2026-11-28.

## Checked offline

| Check | Result |
|---|---|
| `node --test tests/*.test.cjs` | 22 of 22 pass |
| `node tools/check-node8.cjs` (Node 8.16.2, the head unit's version) | all modules compile; 15 services, 44 subscriptions, 17 pages drawn, scene drawn |
| `python tools/build.py` | `dist/road_sight@0.4.0.tgz` built, SDK-free |
| Scene drawn through the app kit's command recorder and played back | the same picture as drawing it directly: 690 of 3.3 million colour values differ, each by 1 step of 255 |

The 0.3.0 note called the recorder result "identical, pixel for pixel". That
check allowed a small tolerance and so said more than it showed. The line
above is the exact count.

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
- Parking sensors: the 16 sectors are read in left-to-right order; 250 and
  above count as no reading; a value is used however old it is (the car only
  sends on change); the drawing appears only while a sector reports something.
- Traffic light: the catalog's default values count as no light; the record of
  colour codes keeps how long each lasted, notes a gap when the event stops,
  leaves out the time before the first and after the last light and stays
  short; the same dark lamps are drawn whatever the code.
- The older sign signal's speed-limit class is shown as a raw code and left
  out at its default value.
- Drawing: every shape gets finite coordinates and a valid colour, also when
  every value is of the wrong kind (null, text, NaN, infinite, wrong nesting)
  or extreme; further away is higher on the screen and left is left; an
  indicator lamp is there in one blink phase and gone in the other.
- The entry point: collection without a screen, traffic-light codes followed
  before the screen is opened, all seven buttons, the scene redrawn at most
  every 100 ms and a list at most every 480 ms, shutdown.
- The built archive: current source, licences, no SDK, schema or key; the only
  manifest entries beyond the app's own are the app kit's head-unit platform
  interfaces.

Drawing cost on a desktop PC: about 13 ms for the scene and 5 ms to encode
it, against 2 ms for a list page. The head unit is slower by an unknown
factor.

## Seen on a car

Version 0.1.0 ran on a 2020 G12 750i on 2026-11-28 (photos of the overview and
of several service pages):

- Which services send data and how often (table in the README).
- For the events photographed, the head unit delivers named members and enum
  names as text: `LaneBoundaries`, `ObjectMovement`, `SignRecognitionFrontCamera`,
  the legacy traffic light, `GapVehicleAhead`, `Weather`,
  `ParkDistanceInformation`. One sign's reported shape, side and position
  matched the sign visible through the windscreen.
- A traffic light as the car sends it: number 3, position 252 / 124 / 86,
  status 0, arrow 0, direction 0, colour 2, quality 10. The light itself is not
  in that photo.
- The traffic-light service had about half as many messages as the lane
  service over the same drive (24,727 against 45,418 at the same rate).
- Parking sensors while driving: all 8 front sectors 253; at the rear two
  left sectors 121 and 163, the other six 253.
- The display covers about the top 30 px of the drawing area.

## Not verified

- **The scene page has not run on a car or a head unit**, in any version.
- What the traffic-light colour codes mean, what the position codes are, and
  that the service is silent exactly when no light is followed.
- Parking sensors: that the numbers are centimetres, that 253 means nothing in
  range, and which sector is the outermost.
- What the speed-limit class codes mean.
- The member names of `ObjectPosition`, `ObjectRecognition` and
  `ObjectSensorSpecificFrontCamera` come from the interface catalog; their
  pages were not among the photos.
- Units and axes of the float values (assumed metres, metres per second,
  radians, x ahead, y left), the car's zero point, and that the road-user lists
  of the separate events line up entry by entry.
- The frame rate on the head unit and the load of drawing the scene there.
- The 30 px strip is read off one photo; the exact height may differ.
