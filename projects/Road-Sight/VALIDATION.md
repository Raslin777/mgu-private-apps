# Validation

Version 0.9.8, 2026-12-04.

## Checked offline

| Check | Result |
|---|---|
| `node --test tests/*.test.cjs` | 157 of 157 pass |
| `node tools/check-node8.cjs` (Node 8.16.2, the head unit's version) | all modules compile; 27 services, 70 subscriptions, 32 pages drawn, details view and drive view drawn, the drive view also with the rounded models (0.9.6: the new ones, 14210 shapes where 0.9.5 had 8190), with the map's road, with a downloaded map and with the road worked out from it; the Map data page drawn both ways; the position reader's forms read; the map's lanes laid out as the road, and a road without paint drawn from the map (0.9.3); the map only: every lane the map's and 3.5 m wide, the small print, the note where the map has no road; the distance marks drawn, and not drawn when switched off (0.9.4) |
| `python tools/build.py` | `dist/road_sight@0.9.8.tgz` built (970635 bytes; 0.9.7 was 1091769), SDK-free, with the Store's flag for the internet uplink |
| Car parks (0.9.8) (`tests/parking.test.cjs`, 11 tests; invented answers, every question to the server answered by the test) | the question names a square's box and what is asked for, nothing within the square; an answer made slim: outlines and aisles as whole numbers to about a metre with kind, for whom, spaces and fee where said, the outer part of one mapped in parts, and **left out:** names, operators, parking along a street, an outline that does not close, driveways, entrances, an outline of more than 400 corners; what is no answer is refused. **Kept** as a file of its own beside the square's roads, counted with them, removed with them, and a file left half written is taken away at the next start. **Laid out:** an outline cut into triangles that cover all of it and no more, whichever way round it was drawn; the car park the car is in (the smallest, where one lies in another), or the aisle it is on; everything in metres ahead of and beside the car, with no place in it; nothing laid out while the direction is not known. **Fetched:** by "Get map" for the car's square and the eight round it, each once its roads are there and each once; never with another question out (answers that take two seconds, so that two could overlap); by itself only with fetching by itself switched on, for the car's square and a neighbour within 400 m; not with their setting off, not without "Allow map downloads", and dropped when that is switched off meanwhile; a square the server will not give is tried twice; **a full room** stops them without a failure, and they are not asked for again until "Get map". **For the picture:** why there is none (five reasons, each in words), and the car's place carried on at its speed for two seconds at most. **Drawn:** only four-cornered shapes with finite numbers; nothing for a car park wholly behind or far ahead; the line of words; the row in the small print |
| The map's room (0.9.8) (`tests/room.test.cjs`, 7 tests) | the package's figure is the one the map reckons with, and no choice in the settings is larger than it leaves; the figure is read from the installed package and is the package's own where that cannot be read; the room is the owner's choice and never more than the limit less the reserve (20 MB allowed: 4 MB; 10 MB: none); **a square that does not fit** drives out the furthest square and never a nearer one, car parks go with their square, a square further off than all that is there is refused with nothing removed and nothing half written left, and nothing is removed while the car's square is not known; **the room made smaller:** within a minute the furthest go until the rest fits, and the page says how many; a download that meets the end of the room is "stopped" with no failure counted, one the head unit refuses to write is "failed"; **the map for 100 miles in a small room:** as much as fits, the car's square among it, the page says so, nothing is asked for again in the next quarter of an hour, a press tries once more, and with more room it goes on to the end |
| The package (0.9.8) (`tests/package.test.cjs`) | asks the head unit for 104857600 bytes; holds none of the app kit's translation tables, an English `kit/locale.json` with no strings, and no code that asks for a table |
| Car parks against the real server (2026-12-04, from the build PC, the same block of nine squares) | one question in the app's own words: 14360 things in 38 s, 1.18 MB on the wire, 7.4 MB unpacked: 3956 outlines, 5264 aisles, 3847 driveways, 1078 single spaces, 215 entrances. As the app asks and keeps: 3591 outlines and 5264 aisles, 138 KB packed for the nine squares (15 KB a square; 21 KB at a tenth of a metre), made slim in 13 ms. **Every one of the 3267 outlines with its middle inside it** was drawn with the car in that middle, in four directions, on a canvas that refuses anything but finite numbers: 13068 pictures, no failure, 203 shapes typically, 423 for one in ten, 896 at most; laying out all nine squares 16 ms, a look round the car 0.07 ms. Two outlines (74 and 78 corners) are filled only in part. **Not done:** fetching car parks through the app's download on a head unit |
| Car parks and the room under Node 8.16.2 (`tools/check-node8.cjs`) | an invented car park made slim, kept, laid out and drawn (91 shapes; the drive view in it 212), the Map data page with the room and the car parks, and a nearer square taking the place of the furthest |
| The distances measured against the car's speed (0.9.7) (`tests/gauge.test.cjs`, 7 tests; invented drives past parked road users) | a camera that sends metres measures as 1, one that sends twice the metres as 2, one that sends feet as 3.28, each within a few in a hundred with the noise of a camera on its numbers, and whatever point the number counts from; **sure** only with 12 samples from 5 road users that agree: three road users are too few, samples from three different scales are not a measurement, and an old reading gives way to a new one after 60 samples; **left out:** moving road users and those of no stated movement, the camera's own guesses, crossing ones, those far to the side, a car that stands, crawls or goes faster than 70 m/s, a picture without a new message from the camera, a stretch over a jump of the number, samples below 0.3 or above 5.5; standing drops what was being measured and keeps the samples; **the scale used:** a setting wins; else this drive's sure measurement (within 0.15 of 1: 1; outside 0.4 to 4: not applied, and said); else an earlier drive's; else 1; what is kept for the next drive; **the picture:** with a scale of 1 or none, every road user where 0.9.6 has it; halved, the car sent as 27.5 stands 12.25 m ahead where it stood 21.15 m, sideways nothing moves, the number as sent is kept, nothing is drawn into the own car's nose; the small print's rows; a broken scale is no scale; the memory between pictures measures from the numbers as sent and keeps its samples over a pause; without BMW's scene there is no speed and nothing is measured; the setting and its four choices. **All of it with invented data. Whether the camera calls parked cars parked, keeps their names, and what its number counts in, only the car can say** |
| The map for 100 miles (0.9.7) (`tests/wide.test.cjs`, 11 tests; invented answers) | blocks of three by three squares on a fixed grid, also west of Greenwich and south of the equator; the box round some squares; the squares within a distance, the nearest first: about 3400 in about 400 blocks for 100 miles at 40 degrees north; an answer for a box shared out to its squares: a road whole in every square it touches, also one it crosses without a point in it, an empty square where there is none, each square what asking for it alone would give (with invented roads); the question for a block goes to the one server, names the box and nothing else, and is waited for longer; too large an answer is told apart from a refusal and from a question the server could not finish; **the download:** one question for nine squares, never two at once, the answer written one square at each tick and counted when the last is written, a longer pause after a block; a block too large, or failed three times, is asked for square by square; a full head unit stops it and it is not started again by itself; told to stop while writing, what is written stays; **the job:** nothing until switched on and allowed; then the block the car's square is in, and on outwards, every block once, no square by itself, until every square of the list is there (tried with a reach of 20 km in place of 100 miles); the list made afresh when the car has moved on; Stop holds it and Get map lets it go on; ten minutes' wait after the downloader has given up; no more than its share in a day, and on the next day; removing the map holds it; a square that fails twice by itself is passed over; nothing without the car's place; the Map data page's row, first line and footnotes, with no square's name and no coordinate in the page or in what it is made from |
| A block against the real server (2026-12-04, from the build PC, the middle of a large city in Ohio, far from the test car) | three tries with the app's own request code: two refused at once (502, the server at capacity), one answered after 36 s: 13350 roads, lights and signs for nine squares, 1.57 MB on the wire, 10.1 MB unpacked, 427 KB as kept (26 to 77 KB a square). On the PC: reading the answer 43 ms, sharing it out and slimming it 61 ms, packing the nine squares 38 ms. **Not done:** comparing a real block's share for one square with the server's answer for that square alone (the server refused that question); any of this from the head unit |
| Remembered road users (0.9.5), with an invented camera (`tests/keep.test.cjs`, 6 tests; also under Node 8.16.2) | **a car being passed** in the next lane, reported down to 5 m ahead and then left out of the camera's list: still drawn two seconds later, beside the car, falling back at the speed it had, less sure by the second, under a key that is no longer the camera's number, and gone once it is 14 m behind; the view angle learnt from it (about 28 degrees where 23 were assumed). **In plain view and not reported:** fading after 0.7 s as before; a lorry behind a car is not hidden by it; one followed for under a second and one crossing are not remembered. **The car in front of the one ahead:** kept while hidden (6 s, then given up; given up within a second once the one in front moves aside), and the same car, with the same tag, when reported again under another number 2.5 m further on: no fading in, a slide without a jump. **The tag:** a van of nearly the same size is taken for it; a lorry, a motorbike, a pedestrian, a car coming the other way, a car in the next lane and one 25 m off are not; the camera's number given to another road user elsewhere starts a new one; a road user reported where the remembered one would be replaces it. **The road and the own speed:** a remembered car follows a bend, and falls back 3 m in a second when the own car speeds up by 3 m/s. **The camera's "predicted" mark** is read as a name and as the number 2. The small print rows. |
| The models (0.9.6) (`tests/mesh.test.cjs`, 9 tests) | every vehicle model in its three levels of detail is well formed (every triangle in a part, every edge naming its triangles), the same on its left as on its right, with two lamps at each end, and has more triangles the finer it is asked for; a car's wheel arches are cut out of its body; the parts are painted in their order (wheels before the body, lamps last; a lorry's cab before or after its box, whichever is farther); every outline has a see-through rim 0.8 to 1.3 px wide in the colours of its edge, and a far model only along its outline; drawn onto pixels, the own car's boot lid is light, its tail less so and darker towards the road, its panes dark and the roof beside the roof pane paint; the governor steps down above 22 ms, up again below 8 ms only after its hold, waits twice as long after a step up that failed, and the drive view then draws fewer triangles (about 13700, 8300 and 7600 in the test's scene). **Measured on the PC** (Node 8.16.2, the drive view drawn into the kit's recorder, 200 pictures each): 4.1 ms a picture, 2.4 ms one step simpler, 2.1 ms two steps; 0.9.5 the same way: 1.9 ms. The instructions for one picture are 1.7 times as long as in 0.9.5. **By eye:** `preview/models.png` and the drive-view pictures. A hairline down the middle of a van's rear window was found that way and mended; no test would have found it. No test says a model looks good. |
| The light (0.9.5) (`tests/light.test.cjs`, 3 tests) | a model drawn see-through has every corner at the opacity asked for (from 0.9.6: or clear, along its outline) and no lit lamp; a glow, a ring and a shade are strongest inside and fully see-through at their rim; nothing is drawn where a part would be behind the viewpoint; in the drive view a reported car has shade and glowing brake lamps and a remembered one has a ring and neither; without the renderer no triangle is drawn, the remembered one has no shadow, and a road user is drawn in the shade its tag gives. **By eye:** the preview pictures, drawn on the PC with invented values. No test says a picture looks good. |
| The map only (0.9.4, a setting), with invented roads and an invented camera | a map with two lanes each way, a camera whose own lane is 3.9 m wide with the car 0.3 m right of its middle: four lanes of 3.5 m, all the map's, laid out from the car's lane, which keeps the camera's middle; the lines by rule and not the camera's (its yellow line is not drawn): solid edges, dashed between two lanes the same way, solid between the directions; with the unit mph: a double yellow line between the directions, a yellow left edge on a one-way road, a yellow line each side of a lane between the directions; no count on the map: one lane each way, the two edges and no line, also where the camera sees a second lane (named in the small print, not drawn); no line seen: the car in the middle of its lane; the camera sure of three lanes where the map has two, for 120 pictures: the map's two throughout; no hard shoulder, no divider from the navigation's map; **no road of the map for the place: no lane and no line drawn** though the camera sees its own lane and one beside, and the road users are still there; the setting switched on while driving: the camera's lanes go; the map's course from the car itself where the camera's lines bend the other way, kept for 5 s, where the map first gives the course up; the car's angle in its lane still the camera's. On the page: the setting brings the map's road also with drawing from the map, the map first and the road's course switched off; the small-print rows; the note on the drive view where the map has no road; the Map data page's line; the two settings as switches, the map only off and the marks on. **All of it with invented data. That the camera's road users and the map's lanes fit one another on a real road is not checked by any of it** |
| The distance marks (0.9.4) | every 50 ft where the unit is mph and every 20 m otherwise, each number at the place on the road that distance from the car's nose, right of the car's lane; a road user labelled 70 ft stands between the marks for 50 and 100; none with the setting off, without a lane of the car's own, or beyond the fog; no two numbers touch. And the cause of the owner's report in numbers: a gap of four car lengths is drawn under two car lengths long |
| The look (0.9.4) | by eye, on the 22 preview pictures drawn on the PC with invented values. No test says a picture looks good; the tests that counted shapes were changed where a plate is now two shapes (itself and its rim) |
| The map first (0.9.3), with invented roads and an invented camera | a road's lanes read off its tags: your way, against, between, and "the usual" where no count is mapped; **no line and no lane from the car, a road on the map:** one lane each way drawn, the car in the middle of its own, the road's two edges and no line between where the map counts no lanes, lines where it does; without the map, or with the setting off, nothing of the road is drawn, as up to 0.9.2; the camera's own lane and the neighbours it reports drawn where it measures them, the map's others beside; fewer lanes seen than the map has, without the road's end on both sides, changes nothing, however long; three lanes seen with a certainty of 0.95 where the map has two: the map's two for 1.5 s (the small print says the camera disagrees), then the camera's three, and the map's two again 1 s after the two agree; the same with a certainty of 0.65: the map's two throughout; the road's end on both sides of one lane where the map has three, and a lane against on a one-way road: the camera's after 1.5 s; no count on the map: what the car reports beyond the usual is drawn at once; the car's lane by the navigation's row, by the road's end, by its neighbours, kept from before and moved by a lane change, else taken as the lane furthest from the traffic against; a middle lane drawn between the directions; a hard shoulder the car reports kept; a row's arrows on the map's lanes where it has as many, none where it has more; a divider beyond the map's last lane; the course of the road drawn from the first picture, from the car itself without lines, given up after 1.2 s of 60 m of line turning otherwise and never on 18 m of line. **All of it with invented data: the certainty values and the times are this app's choices** |
| How the position services write a position (0.9.2), read in the head unit's software | Packages of firmware 21-11 on the build PC, disassembled; nothing read from a car. **`Positioning` (0xFB0C)**, offered by the navigation's own program: that program checks its position against -90..90 and -180..180, sets `coordinatesValid` and copies latitude and longitude unchanged, as 64-bit floating-point degrees; without a position the flag stays false and both stay 0; the heading is brought into 0 up to 360 and not scaled; `rawPositionData` carries the same coordinate and the kind of fix (0 none, 1, 2, 3 dimensions). BMW's own app code in a preinstalled app reads the same members the same way. **`GPSData` (0xB535)**: BMW's CarPlay program reads degrees as (value - 2147483648) / 3600000, with the limits 1823483648..2471483648 and 1499483648..2795483648, the direction as 360 - value x 1.40625 (255 none), the speed as (value - 32768) / 100 m/s (65535 none). **`PositioningCAN` (0xB527)**, offered by the head unit's satellite receiver program: the same layout, written with the reverse of those sums, and all bits set where there is no fix. **`adasng.Positioning` (0xB086) and `GnssPositioning` (0xE021)**: no program of the head unit offers or reads either, in any of the ten firmware versions on the build PC (858 package files searched: for the first there is a library of generated code that no program uses for this interface, the second is named in the interface catalog only), and no permission file lets anything offer them; their scales are not established. Access: BMW's own apps declare the first three services in their manifests under the same instance names (with a getter besides, which this app does not declare), and the head unit's permission lists for apps cover all five ids |
| What is not established by that reading | which way round `Positioning`'s heading counts (everything read fits north 0, turning right; the part that makes it was not opened); what another unit sends on `GPSData` when it has no position (the catalog's default, 2147483647 twice, is taken as "not set"); the scales of the last two services |
| The position reader (0.9.2), with invented positions (10 degrees north, 20 east) | each form decoded, with its "no position" cases; the first source that holds a position is used and the next takes over when it stops; a kept value is good while its service is there, a message for 5 s; a source 2 km off three times running is set aside; a kept value left 150 m behind is taken as stuck; a fix wandering 9 m in a minute while standing gives no direction, nor does the step from one source to another; a direction known to be a compass direction is used at once and dropped while it does not fit the movement; one not known to be is used after three agreements with the movement, either way round, and never while driving due north; a source of unknown form is used only after one reading of it has lain within 50 m of a known source five times running, the count starting again after a miss; what the page is told holds no coordinate |
| The road ahead worked out from the map (0.9.2), with an invented town | the car's road found by position and direction, never a one-way against it; followed straight on over junctions, the same class before a smaller road; ends at a roundabout, at a turn of more than about 50 degrees, at the map's edge; dropped and found anew when the car leaves it; the navigation's course takes over when it comes |
| The app's entry point with a position fed in as the car's network carries it (0.9.2) | the Map data page says the place is known and from which source; the place is on no page, in no line of the log and in nothing the pages are made from; nothing is fetched; with the setting off the app takes no value and says so |
| The Map data page's fullest case (0.9.2) | seven sources each with something to say, a direction waiting for the car, a note: every row whole, all rows above the footnotes |
| The way to the settings (0.9.1) | the screen lists the button the app kit opens the settings from, last, as the kit's own apps do; the kit's own display code says of this screen that it has settings, and of the screen of 0.9.0 that it has none; the app takes no press of that button itself; the built package holds the button, the settings screen and all nine settings, and the packed kit opens the settings from that button. **Not drawn offline and not seen on a car:** the kit draws the tab and the settings itself, through the head unit's renderer |
| The downloaded map (0.9.0), with an invented town | a square's name, edges and neighbours; the server's answer made slim (roads, lanes, arrows, lights, signs; no names) and opened again; squares written packed to the app's folder, found again, a broken one not used, only the app's own files removed; the path laid onto the roads: the right road in the right direction, never the other carriageway 8 m beside it; lanes by direction, arrows, a side road, a crossing with lights, a stop sign for the direction driven and not the one for the other; the lanes here as a lane row and the next row with arrows; nothing fetched until allowed and asked for, then 12 squares at a time, one after another; stopped when switched off; no place and no square's name on the page |
| The downloaded map against the real server (2026-12-01, from the build PC, a suburban square in Kansas, far from the test car) | Node 8.16.2 with its own certificates makes the TLS 1.2 connection to `overpass-api.de`; the app's own request code fetched the square: 1277 roads and 98 lights and signs, 179 KB on the wire, 1.2 MB unpacked, 48 KB as kept; 27 to 38 s for the server's answer, and once no answer to the plain "are you there" question within 15 s; slimming 10 to 20 ms, laying out 20 to 30 ms, laying a path onto it 1 to 3 ms. Of 424 main roads 282 had a lane count and 84 arrows; of 1277 roads in all, 341 and 84. Paths made along real roads of the square were followed, with side roads at right angles and lights at junctions. **Not done: any of this from the head unit** |
| The map's road ahead (0.8.0), with answers invented from the interface catalog | the app asks one question for the three links of the invented path, all nine numbers, and reads the answers: the unit of the lengths as cm off the shape points, the car 74 m into the first link (counted since the link began), traffic both ways, a divided stretch with a traffic light 631 m ahead. The drive view then draws the road's line to 240 m; the Map page lists the nine values as sent. **No value of a real answer has been seen**: on the car 0.7.0 showed that numbers 1 to 7 and 9 come back, not what they hold |
| The numbers an app can ask the map service for | read from the program: `mapdataservice` (21-07) takes the number an app sends, subtracts one, and looks it up in a table of nine entries (anything else becomes 0, "invalid"); the table and its reverse, which turns the program's own numbers back into the app's, agree in every entry |
| Ghost cars (0.8.2), with invented data | a car that pulls away from 20 m to 79 m while BMW's list has it at 20 m to 47 m stays one car in every frame; so does one BMW has at a third of the camera's distance, within 10 m of the car (the case 0.8.0 still drew twice), and one in the next lane at half the camera's distance; one BMW keeps between the own car and the car the camera reports is not drawn; a van beside the car and a car behind it that only BMW has are drawn; a car ahead in the next lane that only BMW has is not; after the camera loses the car ahead, BMW's is drawn only after two seconds, where BMW has it; with the camera's list silent BMW's is drawn whole |
| Distances (0.8.2), with invented data | a road user sent as 27.5 with a length of 4.5 is drawn 3.5 m nearer and labelled 21 m, or 69 ft where the signs count in mph; one whose tail is named as the reference point 23.4 m; sideways on, half its width counts; the time gap is made of the gap |
| The navigation's lane row (0.8.0), with an invented row | four lanes the car's way, the car in the second from the left, the right two to take: the drive view draws the fourth lane, which the invented car does not report, and an arrow in each lane; the details view names the row as sent. **No value of the row has been seen on a car** |
| Drive view drawn through the app kit's command recorder and played back | the same picture as drawing it directly: 546 of 3.3 million colour values differ, each by 1 step of 255 (details view, 0.5.1: 710) |
| The rounded models (0.6.1) recorded with the app kit's recorder | the kit's recorder takes the triangle command (its number is the kit's own, 10) and plays it back without error. Played back in JavaScript every triangle is one flat colour with a seam round it: this is why the app uses the rounded models only where the renderer draws. Recording a frame with them takes about 1 ms on the build PC, 0.2 ms with the light models |
| Time to draw one frame on the build PC, software drawing | drive view 6 to 7 ms, details view 11 to 14 ms, reading the values and the memory 0.06 ms. A comparison only: the head unit is slower and draws differently |
| Scene drawn with the one lane line read off the test car (offset 1.45, angle 0.4478, curvature -0.0006, 20.87 m) and a matching right line (0.4.2; not repeated since) | a straight lane 21 m long, both lines drawn |

The 0.3.0 note called the recorder result "identical, pixel for pixel". That
check allowed a small tolerance and so said more than it showed. The line
above is the exact count.

What the tests cover:

- The manifest declares exactly the generated services, each optional, with
  notifications only: no writable field, and one method in the whole app (the
  question to the map service). It includes every event the scene reads.
- The memory between frames: a road user is shown after three sightings and
  fades in; noise of 1.2 m in the data moves it by a fraction of that; it
  moves on between messages and is carried on, then fades, when lost; a jump
  is not followed and never slides through the road in between; a class holds
  until the new one has held a second; sizes are held to what the class
  allows; the first moment and a return after a pause show everything at once.
- Pairing: the camera's road user and BMW's become one, with the camera's
  brake lights and BMW's highlight; a squeezed distance does not split the
  pair; one only BMW has is drawn as its own; BMW's takes over when the
  camera loses its one.
- What cannot be: two road users in one place, one inside the own car, a lane
  too narrow, too wide or lying on another.
- Lanes: followed by where they are, smoothed, fading in and out; a lane
  change slides without a jump; one camera line alone still gives the own
  lane; a line takes the camera's look after five frames; BMW's warning turns
  the right line red, also for another lane; the bend is averaged, carried on
  straight beyond the lines and eased out when they are gone.
- A vehicle in a lane stays inside it and points along it, unless it is
  indicating; traffic outside the known lanes gets road under it, without
  lines, and is not pulled into it.
- The road type: a pedestrian and a traffic light on a motorway need a
  second; "oncoming" needs 1.5 s on a carriageway without oncoming traffic.
- The road user ahead changes only after a third of a second, and its
  distance does not flicker.
- The rounded models: every kind has a well-formed model, finer when it is
  large in the picture; seen from behind a car shows tail lamps and no head
  lamps, turned round the other way; an indicator takes its side's lamp; the
  triangle command is written as the renderer reads it; on a pixel canvas the
  corner colours are blended; the drive view with them has the same texts as
  without, and the own car's roof is light and its rear window dark.
- Who draws: four quick calls of the loop in a row switch to the rounded
  models and to 30 pictures a second, three slow ones switch back.
- The nine numbers an app can ask the map for, with no lane count among them.
- The map's answers: read whether the map of numbers arrives as an object,
  a list of pairs or a Map; marks, numbers, directions of travel and road
  types as names or as numbers; shape points marked not valid left out.
- The kind of road: one way or both, with a divider or not, from the kind of
  street and the direction of travel; a later answer added to an earlier one;
  a link that brought nothing known as tried, not as answered.
- The unit of the lengths from the shape and from the path's total; the
  links' lines joined whatever order their points are stored in; a line
  that ends where a link has no points or does not join; links of one kind
  taken as one stretch; all nine numbers of the current stretch listed as
  sent.
- The place on the path: counted from each link change; an offset like the
  test car's (163.894) not used; unknown without a speed and when the count
  overruns the link; a speed in km/h noticed after a few links; a count that
  comes to 0.93 of the map's lengths set right after three links.
- Lanes from the car: a lane its way and a lane against beyond it; two lanes
  on each side; nothing beyond a hard shoulder; the lane beyond starting at a
  measured line; BMW's lanes with the lane detection's added; a solid line
  where the two directions meet.
- The divider: drawn on a divided road at a yellow line, or where the car is
  sure no lane lies beyond; not without the map, not on a two-way road, not
  where nothing says where the road ends, not where the car reports a lane
  against.
- The navigation's lane row: read whether directions come as names, numbers,
  one or a list; an "ellipsis" entry not counted as a lane; a place outside
  the row taken as "not known"; no row while the navigation shows none. In the
  picture: the lanes the car does not report added on each side by the car's
  place in the row; nothing where the row has fewer lanes than the car sees
  or more than the road has room for; the car placed by the road's end where
  the navigation does not say; a divider after the row's last lane; an arrow
  for each lane; switched off, the picture as before.
- Ghost cars: a car pulling away whose twin in BMW's list is squeezed ever
  nearer stays one car, and the squeezing is read off the pair; BMW's own is
  then drawn at about the camera's distance; one BMW carries on in front of
  the camera's car in the own lane is not drawn; the same on a bend; a van
  beside the car and cars in the next lane that only BMW has are drawn; a
  road user the car places in the next lane is not drawn into the own lane;
  one BMW names the next lane for is read from that lane.
- The road beyond the camera: follows the map's line after 600 ms of
  agreement and grows into the distance; not used where the line bends and
  the camera sees a straight road, without a place on the path, or with
  too little line left; ends where the road turns away.
- The map question: the nine numbers and no other, each link once in the
  direction driven, four links to a question, the links found by name or by
  order, a link that brought nothing left alone for half a minute, answers
  with nothing in them named as that.
- The Map page: its states in words, the kind of road and the stretches, the
  nine values as sent, nothing cut off, and no coordinate or link number on
  it.
- The drive view: its texts, more than 200 shapes, nothing under the strip
  the display covers, the whole own car in the picture; the details view
  still shows the panel and the numbers.
- The navigation: road type as a name or a number, wrapped or bare; road
  name; next junction with its distance; a link marked not valid says nothing.
- The map question: nothing is asked without a path, with the service away
  or with the setting off; first every attribute of one link, then the
  road's attributes of six; never two at once; not more often than every five
  seconds; a rest after three unanswered and the end after three rests; no
  other method is ever called; map links and coordinates never reach the log.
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
  jump in position or direction; the angle is taken as degrees; the far piece
  ends where its length says, counted from the start of the line.
- The car's "invalid" flags: a second piece flagged as not given counts for
  nothing even when it holds numbers, and one that is given is used; no offset
  means no line; no angle leaves the line out; no curvature draws it straight;
  an existence probability that is not given is not held against the line; a
  lane width that is not given is not shown.
- Line states: a line of the own lane turns amber within 0.3 m of the car's
  side and red on it; a predicted line is not coloured; a line without an angle
  is drawn straight.
- A lane change the car reports draws an arrow and is named; one the car is not
  sure of is not shown. A lane beside the own one is drawn where the car says
  one exists, also without a far line, and not where it denies one.
- BMW's scene: only available lanes are taken, measured from the car; names
  and numbers are both understood; its warnings turn the lines red and replace
  the app's own rule; a manoeuvre draws the arrow; the road user it follows or
  warns about gets a mark; its cruise control line replaces the older signal;
  its lanes bend with the camera's lines; a scene older than 2 s, an empty one
  and a broken one are not used and do not break the drawing.
- BMW's road users: one the camera has too is not added again, also when
  BMW's distance is up to a third short, and takes BMW's highlight; one the
  camera lacks becomes a vehicle with BMW's class, size and speed, in its own
  colour; two of BMW's do not take the same camera road user; a speed against
  the car's direction turns it round; an unknown class is drawn as a plain
  road user; one beside the car is drawn after the car; without the camera
  the one in the own lane is the lead; the added ones follow the lane's bend.
- Speeds: the label over a moving road user carries its speed, in km/h or in
  mph once a sign was seen; against the own speed the card says closing,
  pulling away or same speed and gives the gap in seconds; no gap while the
  car hardly moves; nothing is compared without the own speed; a road user
  without a camera speed takes BMW's.
- The car's size: length and width from the service's field are used however
  old, set the drawn car and the distance to a line; values no car has are
  not used but shown as sent.
- Line warnings: a warning for another lane goes to the camera line at that
  lane's edge; without a camera line there the edge is drawn in red; the own
  lane, or no lane named, uses the camera's left or right line; a lane BMW
  names but does not list is named on the card and nothing is drawn.
- Hands-off: each of the three states, as a name or a number, draws the wheel
  in its colour with its word; anything else draws no plate.
- The four lines keep the car's order, and the numbers of the own lane's two
  lines and of the road model's own lane are shown as sent.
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
- Weather: kind, range of sight and strength are read as names and as numbers;
  the plate names them; rain draws a streak per drop and moves with time, snow
  draws flakes, fog and a short range of sight draw haze, glare brightens the
  horizon; unknown, old and broken values draw nothing.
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
- The map only and the distance marks (0.9.4): the rows of the table above.
- The map first (0.9.3): the rows of the table above; that the drive view
  with a downloaded map and no camera lines draws the road and writes nothing
  about it but the distance marks; that the details view's small print names where the road is from
  in rows short enough to be read whole; that the Map data page says which of
  the two is drawn first; and that the setting is there, a switch, and on.
- The car's own position (0.9.2): the rows of the table above; and that every
  member the position reader reads is subscribed and every one subscribed is
  read, that the five services are marked so that no value of theirs is kept,
  and that no setter, method or getter of theirs is declared.

Drawing cost on a desktop PC: about 13 ms for the scene and 5 ms to encode
it, against 2 ms for a list page. The head unit is slower by an unknown
factor.

## Seen on a car

**Nothing of 0.9.8, 0.9.7, 0.9.6, 0.9.5, 0.9.4, 0.9.3 or 0.9.2** is known to have
run on the car: no photo and no small print of any of them has come back.

**The owner's report of 2026-12-04, after 0.9.6 was published** (in words):
"the distances are still double even based on your graph". Taken as: road
users stand about half as far away as the picture and its distance marks
have them. Which version it was seen with, and at what distances, is not
said. It is the third report of its kind (see the two below). 0.9.7 does
not take it as a number to divide by: it measures (see the README,
"Distances measured against the car's speed").

**The owner's report of 2026-12-02, after 0.9.3 was published** (in words):
"the object distance is way off it says 70ft and it's like 20ft". Whether
that was seen on the car or in the published pictures is not said. The
published pictures show a car labelled `70 ft`, drawn a car length and a
half ahead: 0.9.4 is built on the reading that the report is about them.
**If it was on the car, the zero point of the distances is wrong and 0.9.4
does not correct it.**

**0.9.1 on 2026-12-01** (one photo of its Map data page, the car standing):
the Settings tab is there and the switch set in it was kept ("map downloads
are allowed in the settings"); the uplink was ready; the map server was
reached, and its one answer in the photo was a 502 of its own; the app can
write to its data folder; the navigation's map had sent no course of the
road, so the car's place was not known and nothing was fetched. The owner
read the page's "line" and its button "More lines" as lane paint.

**Nothing new for 0.9.0.** The downloaded map has not been on the car.

**The owner's report of 2026-12-01, after 0.9.0 was published** (in words):
"I don't see settings". Which version was open is not said. The cause is in
the app, in every version: it listed no Settings button, and the app kit
opens the settings screen from that button only. 0.9.1 lists it.

**The owner's reports of 2026-12-01, after 0.8.1 was published** (in words;
with 0.8.0 or 0.8.1, not said):

- "When you flag a car like 10 m away it's actually feet."
- Ghost cars still occur. The ghost "looks to come from my own car, spawns
  from other cars and seems to be travelling at a slower speed", or "mine
  will be going at a faster speed and split into 2".

**Three earlier photos read again for the distance on 2026-12-01.** Each has
the app's number and the vehicle itself, through the windscreen, in one
picture. The vehicle's distance is judged from its width in the picture,
taking the phone's lens as about 70 degrees wide and the phone as 2.7 m
behind the car's nose. Good to about a metre and a half.

| Photo | App's number | In the photo | Gap judged |
|---|---|---|---|
| 2026-11-28, 9:23 pm, 0.4.0, standing behind an SUV at a junction | 11 (the panel also has `Older signal: value 37`) | the SUV's tail is 400 of the picture's 2000 pixels wide | about 4 m |
| 2026-12-01, 8:55 am, 0.8.0, standing behind a high van | 14 | the van's tail is 325 of 1849 pixels wide | about 5 to 6 m |
| 2026-11-28, 8:57 pm, 0.4.0, a car crossing ahead, the own car standing | 30 (`Car, moving, 35 mph`) | the crossing car is about 150 of 2000 pixels long, blurred by its speed | 30 m or more |

- Feet are ruled out by the third photo: at 30 ft the crossing car would be a
  third of the picture wide.
- The number is not the gap either: 11 and 14 with 4 and 5 to 6 m between
  the bumpers.
- Metres from the middle of the rear axle to the middle of the road user fit
  all three: 4.1 m to the nose, plus 2.7 m for half an SUV, makes 11 of a 4 m
  gap; plus 3 to 3.5 m for half a van, 14 of a 6.5 m gap.
- Not settled: whether the zero is exactly the rear axle, and what length the
  camera gives a vehicle it sees from behind. The older signal's 37 beside
  the camera's 11 is not explained (37 tenths of a metre would be the gap;
  37 steps of 0.3 m would be the camera's own 11 m).

0.8.2 shows the gap made this way and prints the number as sent beside it in
the details view.

**Version 0.8.0 ran on the same car on 2026-12-01.** One photo, standing in a
queue behind a van, of the drive view and of the instrument cluster beside
it; the status bar showed the destination flag. Read off the photo at full
size:

- The cluster's map showed the navigation's lane row in two rows: the lower
  one with two lanes, both straight on, a dashed line between them; the upper
  one with three, two straight on and a right-turn arrow in grey.
- Road Sight's drive view had an arrow painted in two lanes: the car's own
  (bright) and the one to its left (faint). So `Guidance.currentLaneGuiding`
  reaches an app, its first row is the nearer one, and the row fitted the
  lanes the car reported. The left arrow being faint while the cluster showed
  both white means the lane's "highlighted" mark is not "this lane is the
  route's": 0.8.1 goes by the route's direction alone.
- The second row was not on Road Sight's screen at all (0.8.0 read the first
  row only).
- The car was drawn with a lane on its left holding a car, a strip beyond
  each side, the car ahead at 14 m (a van in reality, drawn as a car), and
  one more car far to the left standing on bare ground: stopped vehicles got
  no road under them.
- Not on the photo: the details view, so none of the row's values, and
  nothing about ghost cars, which a still picture cannot show.

**Version 0.7.0 ran on the same car on 2026-11-30.** One photo of its Map
page while standing in traffic, and the owner's report. Read off the photo at
full resolution:

- `asked 712, answered 712, failed 0, 80 stretches kept`: the map service is
  there, an app may call it, and every question was answered.
- `52 stretches, 3.2 km (lengths read as cm, judged by the path's total)`: the
  path arrives; its lengths fit centimetres.
- `75 m into a stretch of 164 m, counted since this stretch began | offset as
  sent: 163.894 | counted against the map: 0.93`: the count from BMW's speed
  works and comes to 0.93 of the map's lengths, so that speed is metres a
  second; the navigation's offset is neither a share of the link nor the
  car's place on it.
- `numbers the first question brought back: 1 2 3 4 5 6 7 9`, and "nothing"
  for the six numbers the page listed (12, 15, 16, 17, 28, 31): the app had
  asked for numbers the service does not hand to an app. The values behind
  1 to 9 were not on the page.

The owner's report: not all lanes are drawn; and cars that are not there show
in the own lane, one coming out of the own car and moving slowly ahead,
another splitting off from the car in front and dropping back. No photo of
the drive view or the details view. 0.8.0 answers both; see README, "Lanes"
and "Ghost cars".

**Version 0.5.1 ran on the same car on 2026-11-29.** The owner's report, in
words, without photos: the road users from BMW's scene and the hands-off
plate showed, so `SichtAbsicht` reaches an app; object types, weather and
distances were right; the lines looked much better; the picture "constantly
readjusted" to what it saw. No value of BMW's scene has been photographed,
so its units and zero point are confirmed only as far as "the picture looked
right".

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

Version 0.4.1 ran on the same car after its release. The owner reported on
2026-11-29 that the lane lines were still wrong and that most of the time none
was shown. No photo.

**What was wrong, found on 2026-11-29.** The photo of the `LaneBoundaries` page
from the 0.1.0 drive was read again at full resolution. The first line's angle
is 0.4478. It had been copied down as 0.0478, which looked like a plausible
angle in radians. 0.4478 on a straight road, for a line the camera calls
measured and certain, would be 26 degrees across the lane as radians, so it is
taken as degrees. Reading it as radians explains both
reports: lines thrown across the picture in 0.4.0, and lines left out by
0.4.1's limit of 0.2. The whole line as sent:

| Member | Value |
|---|---|
| `laneBoundaryInvalidFlags` | 254 |
| `statusMeasurement`, `existenceProbability`, `modelQualifier` | `ELEMENT_MEASURED`, 1, `LANE_BOUNDARY_MODEL_AVAILABLE` |
| `verticalCurvatureSegment1`, `verticalCurvatureChangeSegment1` | 0, 0 |
| `pointSegment1`: flags, x, y | 252, 0, 1.45 |
| `baseSegment1`: flags, angle, curvature | 252, 0.4478, -0.0006 |
| `parametersSegment1`: flags, curvatureChange, validLength | 252, 0, 20.87 |
| `parametersSegment2`: flags, curvatureChange, validLength | 255, 0, 0 |
| `id`, `accuracyLevel` | 6, 255 |

The lane width's flags were 254 with a width of 2.8.

**Read from the head unit's firmware (21-11), not from the car:**

- The only program that reads `LaneBoundaries` is the positioning service
  (`LaneBoundariesImpl` in `/usr/lib/navsens/libnavsens_mgu.so`). From each line
  it takes the existence probability, the colour, the type and the sideways
  offset, and nothing of the curve.
- It stores entry 0 as the left line, entry 1 as the right line, entry 2 as the
  second left and entry 3 as the second right.
- No program in that firmware reads `DAADataServer`, and none draws lanes.

**Read from the head unit's second firmware set (the swfk packages,
018_027_001), found on 2026-11-29 after the owner pointed out that the cluster
does show an Assisted Driving View:**

- `/usr/bin/SAbController` ("Sicht/Absicht MiddleWare") reads `DAADataServer`
  (road model, object lists, lane information, the FAS view block),
  "post-processes and filters it and emits a scene description" as the service
  `de.bmw.infotainment.navigation.sichtabsicht.SichtAbsicht`. The words in
  quotes are from its package description.
- `/usr/bin/HmiDisplayClusterScenes` names the Assisted Driving View and BMW's
  RAMSES renderer: it builds the scenes the cluster shows.
- An earlier version of this note said neither firmware had a view of the
  surrounding traffic. That was wrong: only the first firmware set had been
  searched.

**Read from the instrument cluster's firmware (IC_HIGH, 090_005_001 from the
21-07 data), by the names left in its main program, without disassembly:**

- Its SOME/IP services are for rendering content the head unit provides, for
  display data, trip data and control. `LaneBoundaries`, `DAADataServer`,
  `RoadModel`, "clothoid" and "curvature" do not occur in it.
- Its lane picture is a fixed model of two rails (`rail_A`, `rail_B`) with the
  inputs shown / opacity / green / red per rail and a shift for a lane change.
  The steering and lane assistant gives it a colour per marking and a flag for
  its length.
- It renders content the head unit provides in slots of its own; one of them (`DCSM_SA`) takes the Assisted Driving View.

## Not verified

- **Version 0.9.8:** none of it has run on a car. Not seen:
  - **the limit the head unit gives the app.** That it comes from the
    package's `maxDiskUsage` is what the app kit's guide says; whether
    the head unit enforces it, accepts 100 MB, applies a changed figure
    when an installed app is updated, and counts the app's code in it,
    is not known. The app keeps to its own figure whatever the answer;
    if the head unit allows less, a write fails and the download stops
    with "writing failed";
  - **whether 0.9.7's map download met that limit.** Its package asked
    for 20 MB. Nobody has reported a download that stopped;
  - **the car's position in a car park:** how far off it is between
    buildings, whether it is there at all under a roof, and whether the
    direction the app works out from the car's movement holds at walking
    pace. While reversing it is turned round;
  - whether the picture stays smooth with a car park in it (up to 896
    more shapes in the worst real case tried), and how it looks on the
    car's screen: the ground is only a little lighter than its
    surroundings;
  - whether the public server gives a square's car parks as readily as
    its roads. One question was asked from the PC, and answered;
  - how far the map for 100 miles reaches in a real region within 64 MB.
    The 64 miles in the README are reckoned for city throughout;
  - the two new settings on the car's screen (a switch and a choice).
- **Version 0.9.7:** none of it has run on a car. Not seen:
  - **what the camera's number counts in.** That is what the version is
    for. Until a drive has measured it, the picture is that of 0.9.6;
  - whether the measuring works on a road: whether the camera calls
    parked and stopped road users that (the names are the interface
    description's), keeps one name for one road user while the car
    nears, and whether BMW's scene sends the car's speed all the time.
    If any of these fails the small print stays at "not measured yet"
    or "not sure yet", and nothing changes;
  - whether 10 m, 12 samples, 5 road users and a quarter's spread are the
    right marks. Too strict, and it is never sure; too loose, and a wrong
    scale is applied and kept. A wrong one can be overridden in the
    settings and is replaced by the next sure measurement;
  - the zero point for a scale other than 1. It is set by two photos of
    vehicles 4 to 6 m away;
  - whether the sideways number needs the same scale. It is drawn as sent;
  - the choice in the settings (the first setting of this app that is not
    a switch): the app kit draws it, and its own apps use the same kind;
  - **the map for 100 miles on a head unit:** how long it takes, how much
    mobile data it uses, how much room the head unit gives the app,
    whether the picture stands still for a moment when an answer for
    nine squares arrives (reading it takes 43 ms on a PC), and whether
    the head unit has the memory for such an answer (10 MB of text). The
    figures in the README are reckoned from one block of a city;
  - how often the public server refuses. On the day of the one try, two
    questions of three.
- **Version 0.9.6:** none of it has run on a car. Not seen:
  - how long a picture takes to make on the head unit with the new models
    (on a PC twice as long as with 0.9.5), and so whether the app steps the
    models down, how often, and whether 22 ms and 8 ms are the right marks;
  - whether the car's renderer keeps 30 pictures a second with about 14200
    shapes (0.9.5: about 8200) and instructions 1.7 times as long;
  - the soft outlines on the car's renderer. They rest on how it blends
    see-through corner colours, read in its source. If it blends otherwise,
    outlines would show a light or dark fringe;
  - whether the vehicles look right at the sizes the car reports: the model
    is stretched to the length, width and height the camera gives.
- **Version 0.9.5:** none of it has run on a car. Not seen:
  - whether the camera drops a road user from its list the way the tests
    assume (two lists without it), and what its "measured or predicted" mark
    carries: the values come from the interface description, not from a car;
  - how far the camera sees to each side. The app learns it from the largest
    angle at which a road user was reported; 23 degrees is assumed until
    then;
  - whether BMW's scene gives the own speed in metres a second, as the
    correction of a remembered road user's place assumes;
  - whether 6 s, 12 s and the distances for finding a road user again suit
    real traffic. They are first choices. Too long or too wide, and a car
    that has gone is shown, or two cars are taken for one; too short or too
    narrow, and little is gained over 0.9.4;
  - the light on the car's renderer, and its frame rate with about 8200
    shapes where 0.9.4 drew about 6400;
  - what a road user's shade looks like across a drive: whether seven shades
    are enough to tell neighbours apart.
- **Version 0.9.4:** none of it has run on a car. Not seen:
  - the map only on a road: it needs a fetched map and the car's place on
    it, as the map first does, and neither has been seen on the car;
  - whether road users stand in the lanes drawn: the lanes are the map's at
    3.5 m each and follow the map's course, the road users are where the
    camera has them. How far the two drift apart on a wide road or in a
    bend has not been seen;
  - whether the lines drawn by rule are the lines on the road. Nothing
    checks them: the map used does not record paint;
  - that the car's sign recognition gives its unit as mph on the test car's
    roads at all times, on which the yellow lines and the marks in feet
    rest;
  - whether the distance marks can be read on the head unit's display at
    arm's length: the far numbers are 11 pixels tall;
  - whether the new colours read well on the car's display in daylight;
  - whether the owner's 70 ft was on the car (above).
- **Version 0.9.3:** none of it has run on a car. Not seen:
  - a road drawn from the map at all: it needs a fetched map and the car's
    place on it, neither of which has been seen on the car (0.9.1 reached the
    server and fetched nothing; 0.9.2 has not run);
  - what the car sends on a road without paint: the tests assume no line, no
    lane of BMW's scene and no lane beside. If the car goes on reporting a
    lane there, that lane is drawn where the car has it;
  - the certainty the car sends for the lanes beside its own, on which "the
    camera is sure" rests: its range of 0 to 1 is from the interface catalog,
    and no value of it has been photographed;
  - whether 0.7, 1.5 s, 1 s, 25 m and 1.2 s are good choices: whether the map
    is overridden when it should be, and left alone when the camera errs;
  - how often the wrong road of the map is taken for the car's, and what the
    picture then shows;
  - how the picture changes where the map's count changes from one stretch to
    the next.
- **Version 0.9.2:** none of it has run on a car. Not seen:
  - whether the head unit lets the app subscribe to each of the five position
    services (read from its permission files and from BMW's own apps'
    manifests, not tried), and under the instance names used (`Main_Instance`
    for `Positioning`, `1` for the others);
  - which of them this car has: the head unit's own receiver only in some
    variants, `GPSData` from another unit of the car;
  - whether a standing car's kept value arrives on subscription (no getter is
    called);
  - the values themselves: the forms were read in software of 21-11, and the
    car's head unit may run another version;
  - which way round the navigation's heading counts (the app waits for the
    car's movement to show it);
  - anything of `adasng.Positioning` and `GnssPositioning`;
  - how well the road worked out from the map follows the road the car is on,
    and how often it has to be found anew;
  - that the two buttons take their names on the Map data page (the app
    kit's own function for it, not seen with this app).
- **Version 0.9.1:** seen on 2026-12-01: the Settings tab and a kept switch
  (above). Not seen: the settings screen itself.
- **Version 0.9.0:** whether it ran on the car is not known. Its map download
  could not be switched on there: no way to the settings. For the downloaded
  map, not seen:
  - whether an app gets internet through the Store's uplink on this head unit
    (other apps of this repository do; this one never has), and whether the
    uplink's name servers answer for the map server;
  - how much the app may keep in its data folder;
  - the form of the path's shape points, on which everything is laid out: no
    value of a map answer has been photographed;
  - how often the car's place on the path is known (only after the next
    stretch has begun);
  - how well the path and OpenStreetMap's roads agree where the test car
    drives, and how much is mapped there;
  - how long the head unit takes to open a square and lay it out (20 to 50 ms
    on the build PC).
  The Map data page shows each of these as far as the app can tell.
- **Version 0.8.2:** whether it ran on the car is not known. Whether the gap it shows is right,
  and whether drawing only the camera's list ahead cures the ghost cars, has
  not been seen. The gap rests on three photos; the cause of the ghost cars
  on the owner's description of them, not on a recording.
- **Version 0.8.1:** whether it ran on the car is not known. Its plate for
  the lane row is drawn from the row as 0.8.0 read it, plus the rows after
  the first, which no photo has shown yet.
- **What the map's answers hold.** The car showed that numbers 1 to 7 and 9
  come back. Not seen: how any of the nine values is written (the kind of
  street, the direction of travel, the shape points and the rest are read as
  the interface catalog names them); the unit of the speed limit and of the
  average speeds; the unit of the ranges on a link; the order of a link's
  shape points (the app does not depend on it where two links join); how
  exact the map's line is. That the table of nine numbers read from the
  21-07 program is the one in the car's own software rests on the car's
  answer fitting it.
- **The cause of the ghost cars.** That BMW's scene squeezes distances and
  carries lost road users on is read from the names of its program's
  settings; whether those settings are switched on in this car, and by how
  much, is not known. No recording or photo of a ghost exists. If the cause
  is another one (for example in the camera's own list), 0.8.0 will not cure
  it. The rule for the own lane can leave out a real vehicle that only BMW's
  list has.
- **The navigation's lane row** (`Guidance.currentLaneGuiding`): an app gets
  it, and one photo fits its lanes being listed from the left (2026-12-01).
  Its values have not been photographed. Assumed: that the car's lane is a
  place in that list counted from 0, and what is sent when it is not known;
  that the rows after the first are in order along the route, and what their
  length and distance fields count in; whether an "ellipsis" entry
  is counted in that place; whether the row describes the road at the car or
  at the turn ahead (the app draws from it only where it fits what the car
  reports); that this car's navigation fills in the car's lane at all.
  Whether `LaneGuiding` and `FeedbackLaneGuiding` reach an app is not known
  either.
- **The car's lane detection** (`Lanes`, `LanesDetection`): sent 33 times a
  second on the car, never photographed. That an existence value of 0.5 and
  above means "there is a lane", that the lane beyond a neighbour is as wide
  as the usual lane, and what the "foresight" values refer to are assumed.
- **The divider** is drawn on this app's own rule (a yellow or double line,
  or the car sure that no lane lies beyond). It fits roads marked the
  American way.
- Every time and distance of the map's line (600 ms of agreement, 0.2 rad of
  tolerance, 240 m of road, 40 m of overrun) and of the ghost rules (1.6 m
  sideways, 6 m along, three tenths, 10 m in front of the car) is an
  estimate.
- **The rounded models (0.6.1) have not been seen on a head unit.** That its
  renderer blends the corner colours of a triangle is read from the
  renderer's source. Whether the test car has the renderer installed is not
  known; without it nothing changes against 0.6.0. Triangle edges are not
  softened by the renderer, so outlines may look slightly stepped. What some
  5,000 triangles a frame cost on the head unit is not measured.
- That the loop's pace tells who draws rests on the kit's code (the renderer
  calls the loop every 16 ms, the app's own drawing about 8 times a second).
- **Version 0.6.0 has not run on a car.** Whether its drive view is calm on a
  real road is not known. Every smoothing time, delay and distance in
  `steady.js` is an estimate: there is no recording from the car to tune them
  against, and a value that is too slow would show as lag.
- BMW's scene (`SichtAbsicht`) arrives, by the owner's report. How often it
  is sent, its exact units and zero point and whether its lists hold empty
  entries are still assumed: no value of it has been photographed.
- **The navigation services:** `MapData` and `CurrentLinkInfo` reach an app
  (seen on 2026-11-30); `Guidance` has not been photographed. The form of
  their values is still as the catalog names it. The programs that provide
  them are in the head unit's 21-07 packages; the car's own software version
  is not known.
- `RoadOutputAssistedDrivingView`: whether this car sends it. The head unit
  has no program for it, and it probably belongs to newer cars.
- The camera's certainty per road user (`ObjectProbability`): taken as per
  cent; its scale has not been seen.
- The frame rate on the head unit, and what the drive view costs there.
- That BMW's own speed is metres per second is now supported by the car: the
  distance counted from it came to 0.93 of the map's lengths.
- The lane-change event and the lanes-beside event have not been seen on the
  car either; their "invalid" flags are read by the rule found for lane lines.
- BMW's road users: that a position is the road user's middle in metres, that
  its road is drawn straight, in which frame its sideways number is given,
  and how far its distances are squeezed. A photo of the details view shows
  all of these (`BMW users ...`, `BMW road users: ...`).
- BMW's speeds: that they are metres per second over the ground. Closing
  speed and gap depend on it.
- The car's length and width field: never seen, and whether the width counts
  the mirrors.
- That the lane id beside each of BMW's two lines means "the left edge of this
  lane" and "the right edge of this lane". Read from the names only.
- The hands-off state: never seen, and whether this car has the function.
- The colours for BMW's two line warnings (both red) are this app's choice.
- Weather other than "clear" has not been seen on a car, and the scale of its
  strength number is not known.
- **That a lane line's angle is in degrees.** It rests on one message and on
  the two reports above. No code was found that uses the angle.
- What the "invalid" flags mean: read off the same one message (a set bit for
  each number that is not given, unused bits set).
- That the car's head unit and cluster run the firmware versions that were
  read.
- The units and axes of the road model's values. They are shown as sent and
  not drawn.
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
