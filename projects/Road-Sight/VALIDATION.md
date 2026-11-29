# Validation

Version 0.4.1, 2026-11-28.

## Checked offline

| Check | Result |
|---|---|
| `node --test tests/*.test.cjs` | 23 of 23 pass |
| `node tools/check-node8.cjs` (Node 8.16.2, the head unit's version) | all modules compile; 15 services, 44 subscriptions, 17 pages drawn, scene drawn |
| `python tools/build.py` | `dist/road_sight@0.4.1.tgz` built, SDK-free |
| Scene drawn through the app kit's command recorder and played back | the same picture as drawing it directly: 662 of 3.3 million colour values differ, each by 1 step of 255 |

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
  jump in position or direction; the far piece ends where its length says,
  counted from the start of the line.
- Lane rules: a line too far off the car's direction, too uncertain, too
  curved, too far aside or too short is left out and named on the Road card;
  a line just inside the limits is still drawn; an empty place in the list is
  not counted as a line; a far piece with a wild bend is dropped while the
  near piece stays; a predicted line is drawn in a see-through colour.
- Parking sensors: the 16 sectors are read in left-to-right order; 250 and
  above count as no reading; a value is used however old it is (the car only
  sends on change); the drawing appears only while a sector reports something.
- Traffic light: the catalog's default values count as no light; the record of
  colour codes keeps how long each lasted, notes a gap when the event stops,
  leaves out the time before the first and after the last light and stays
  short; code 0 lights the red lamp and code 2 the green one, in the picture
  and on the card, and codes 1 and 3 light nothing and stay numbers.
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

Version 0.4.0 ran on the same car on the evening of 2026-11-28 (two photos of
the scene page, both with the car standing at a junction):

- The scene page draws on the head unit: road users as boxes with their
  distance, a braking car ahead with lit brake lamps and "Car, braking", a
  crossing car drawn sideways with its speed, the last sign, the parking
  sensors' quiet line, and data 53 to 88 ms old.
- Traffic light, first photo: light 60, colour code 0, status 0, arrow 1,
  quality 6, position 109 / 122 / 48, record `2 for 10 s > none 4 s >
  2 for 6 s > 0 for 22 s`. Second photo: light 4, colour code 0, status 0,
  arrow 0, quality 6, position 82 / 125 / 61, record `none 30 s > 0 for 3 s >
  3 for 3 s > 0 for 41 s`, with two red lights in view.
- **The owner matched two colour codes** by watching light and panel together:
  0 is red, 2 is green.
- **Lane lines were wrong.** In the first photo, standing 11 m behind a car,
  two white lines run across the picture about 20 and 30 degrees off the car's
  direction. In the second, one double yellow line runs about 4 degrees off,
  which may be right. The owner reports lines "all over the place" in general.
- The older sign signal read speed-limit class 9 while the instrument cluster
  showed a 45 limit, and class 8 in the other photo.
- The stray piece of title in the head unit's header is still there.

## Not verified

- **Version 0.4.1 has not run on a car.** Its lane-line rules come from the
  two photos above, not from recorded values.
- What traffic-light colour codes 1 and 3 mean, what the status, arrow and
  position codes are, and that the service is silent exactly when no light is
  followed.
- Parking sensors: that the numbers are centimetres, that 253 means nothing in
  range, and which sector is the outermost.
- What the speed-limit class codes mean. Class 9 beside a 45 limit is one
  observation, not a table.
- The member names of `ObjectPosition`, `ObjectRecognition` and
  `ObjectSensorSpecificFrontCamera` come from the interface catalog; their
  pages were not among the photos.
- Units and axes of the float values (assumed metres, metres per second,
  radians, x ahead, y left), the car's zero point, and that the road-user lists
  of the separate events line up entry by entry.
- The frame rate on the head unit and the load of drawing the scene there.
- The 30 px strip is read off one photo; the exact height may differ.
