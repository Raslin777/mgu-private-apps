# Road Sight

An iDrive 7 (MGU) app that draws what the car's front camera and parking
sensors report (lane lines, other road users, signs, the traffic light it
follows, obstacles at the bumpers) and lists every value behind the picture.
It only reads: it listens to the car, and asks the head unit's own map service
one question about the road ahead, which can be switched off.

**Status:** versions 0.1.0, 0.4.0 and 0.4.1 ran on one car (a 2020 G12 750i).
The scene page drew road users, brake lights, signs, the traffic light and the
parking sensors there. Its lane lines were wrong in 0.4.0 and 0.4.1 (the angle
was read as radians; the car sends degrees), corrected in 0.4.2. **0.5.1 ran
on that car on 2026-11-29** (the owner's report, without photos): BMW's own
scene for the Assisted Driving View arrives, the road users taken from it and
the hands-off plate showed, object types, weather and distances were right,
and the lines looked much better. The picture was restless: it "constantly
readjusted". **0.6.0, which is built to cure that, 0.6.1 and 0.7.0 have not run
on a car.**

## The scene page

The scene has two views. "Scene" opens it; pressed there, it changes between
them, and the app remembers which one you left it in.

### The drive view

![Drive view](preview/scene.png)

Drawn by `tools/preview.cjs` with the app's own drawing code and **invented
values**. This is not a capture from a car. The two lanes against on the left
and the road beyond the camera's reach come from invented answers of the
navigation's map: see
[Lanes and the road ahead](#lanes-and-the-road-ahead-from-070).

The app opens on this view: a calm picture of the road, seen from behind and
above your own car. The lanes are a plain surface that fades into the distance,
with the lines between them; road users are shaped models in one colour; the
dashes of a dashed line move towards you as you drive. On top stands only what
matters right now:

- the speed limit last seen and the traffic light, top left;
- hands-off driving (while available or active) and the weather, top right;
- how far the road user ahead is, on a plate above it, and "braking" while its
  brake lights are on;
- a green patch under the road user the cruise control follows, a red one
  under one BMW's scene warns about, a line in red for a lane warning;
- arrows on the road towards the lane a lane change goes to;
- the parking sensors while one reports something;
- the road's name and the next junction, bottom right, when the navigation
  gives them.

It is drawn from a **memory between frames** (`steady.js`), not from one
moment's messages. Drawn as it arrives, every bit of sensor noise shows as
movement, and anything close to a threshold flickers; that is what 0.5.1 did on
the car.

- **A road user is followed by its id.** Its position and heading are
  smoothed, and between messages it moves on at the speed it has shown, so it
  glides instead of stepping.
- **Its size settles** in its first second and is nearly fixed after that. Its
  class changes only after the new one has held for a second.
- **It appears and goes with a delay.** It is shown after three sightings (two
  when the camera is at least 90 % sure) and fades in; when it is lost it is
  carried on for 0.7 s and then fades out.
- **The camera's road users and BMW's are paired once.** A pair is made after
  the two have been close twice running and kept until they have been clearly
  apart for a while. 0.5.1 matched them afresh in every frame; when the match
  flipped, a car changed colour or showed twice.
- **Lanes share one bend.** Where BMW's scene is there, its lanes are the
  road: each is followed by where it is, smoothed, and appears or goes over a
  moment, so a lane change slides. The bend comes from the camera's lines of
  your lane, averaged and smoothed. Without BMW's scene the lanes come from the
  camera's lines; one line alone still gives your lane, as wide as it was.
- **A line takes its look from the camera line nearest to it** (solid, dashed,
  double, white or yellow) after the camera has reported that look five times.
  Without one, the outer lines are solid and the inner ones dashed.
- **The road user ahead** changes only after the new one has held for a third
  of a second, and its distance does not flip between two neighbouring numbers.

**What cannot be is left out:**

- two road users in one place (the camera's and the older one stay);
- a road user inside your own car;
- a jump no speed explains: it is not followed, and if the new place holds,
  it is taken as another road user under the same id;
- a lane under 2.2 m or over 5.5 m wide, or one lying on another;
- a size no vehicle of that class has.

**Kept where they probably are:**

- A vehicle in a lane is drawn inside that lane and pointing along it, unless
  it is indicating or moving sideways.
- **The probable road.** A vehicle that moves outside every lane the car
  reports is on a road too. One lane's width of surface is put under it, darker
  and without lines, so that oncoming traffic does not float beside the road.
  That lane is a guess, and nothing is pulled into it.

**With the road type from the navigation** (see "The navigation and the map"):

- on a carriageway without oncoming traffic (one-way, divided, a slip road, a
  motorway) a road user is turned round only after "oncoming" has held for 1.5 s
  instead of 0.5 s;
- on a motorway a pedestrian or cyclist is shown after a second, and a traffic
  light after a second instead of 0.3 s.

Every time and distance above is this app's own choice. None is tuned against
a recording from a car; see [VALIDATION.md](VALIDATION.md).

**Rounded models, from 0.6.1.** The picture above shows the road users as
rounded, smoothly lit models: a body with rounded corners and a sloping
bonnet, a cabin of glass, wheel arches and wheels, a soft shadow underneath.
Each is a skin of some hundred small triangles with a colour at every corner
(`mesh.js`); blending between the corners is what makes it look smooth. The
shapes are generic and this app's own.

Only the head unit's graphics renderer can draw that well: the app kit's
`mgu-renderd`, or `mgu-render` from MGU Store, a separate tool. With it the
scene is also redrawn about 30 times a second. **Without it the app draws
the picture itself, with the light, flat-sided models of 0.6.0:**

![Drive view without the renderer](preview/scene-light.png)

The app does not ask which it is: it reads it off how often its drawing loop
is called (the renderer calls it at the display's rate, about 60 times a
second; without it, 8 times). The details view's small print says who draws:
"picture: ... drawn by the head unit's renderer" or "... by the app".

That the renderer blends the corner colours is read from its source, not
seen on a car. The preview above is drawn on a PC by this app's own code,
filling the triangles the way a graphics chip does.

### The details view

![Details view](preview/details.png)

Each moment as the car sent it, unsmoothed, with every number: the picture of
the versions before 0.6.0. It is the view to photograph when something looks
wrong, because it shows the values behind the picture. The rest of this section
describes it.

It is redrawn from the latest values, seen from behind and above your own car.

| Drawn | Taken from | What is used |
|---|---|---|
| Lane lines and the road between them | `LaneBoundaries` | each line's offset, angle and curve; solid, dashed or double; white or yellow |
| Small print above the road and in the bottom right corner | `LaneBoundaries`, `DAADataServer`, `SichtAbsicht` | the numbers as the car sends them, for checking the picture |
| Other road users as boxes | `ObjectRecognitionFrontCamera2` | position, size, class (car, truck, motorbike, cyclist, pedestrian), heading |
| Road users only BMW's scene has, as violet boxes | `SichtAbsicht` | class, lane, position, size and speed; this is how traffic beside your car gets into the picture |
| A label over each road user | both | how far ahead it is and, while it moves, how fast |
| Their brake lights and indicators | `ObjectRecognitionFrontCamera2` | brake light and flashing status per road user |
| Signs on posts | `SignRecognitionFrontCamera` | place, shape, type, the number on a speed limit |
| A signal head in the top right corner | `TrafficLightRecognitionFrontCameraLegacy` | shown while the camera follows a light; red or green lit, other codes as a number |
| Weather: a small plate on the left, and haze, rain, snow or glare over the road | `Weather` | the kind, the range of sight and a strength number |
| Hands-off driving: a steering wheel on a plate, top left | `SichtAbsicht` | grey for not available, white for available, green for active |
| Your own car | `SichtAbsicht` | its length and width, when the car gives them |
| Parking sensors, bottom left | `ParkDistanceInformation` | 8 sectors at each bumper, shown while one reports something |

The road user ahead in your own lane is drawn in green with its distance. The
panel on the right shows:

- **Ahead in your lane:** distance, class, braking or moving, speed. With your
  own speed from BMW's scene also whether you are closing on it or it is
  pulling away, and the gap in seconds.
- **Signs:** the signs in view, or the last one seen and how long ago. Below
  them the older signal's speed-limit class as a raw code.
- **Traffic light:** the light's number and colour, then its colour code,
  status, arrow, quality and position codes as the car sends them, and how
  long each colour lasted ("So far").
- **Road:** lane width, number of lines drawn, the lines that were left out
  and why (or visibility and weather when none was), how many road users are
  tracked and how old the data is.

Lane and road-user values older than 1.5 s are not drawn. Signs stay for 2.5 s
after the last message (the car only sends them while a sign is in view), and
the panel names the last sign for two minutes.

### Traffic lights

The car sends a traffic light as numbers. Two colour codes have been matched
on the test car, by its owner watching the light and the panel together on
2026-11-28:

| Colour code | Colour |
|---|---|
| 0 | red |
| 2 | green |
| 1, 3 | not matched |

The signal head lights the red or the green lamp for those two. For any other
code all three lamps stay dark and the code is shown as a number. Nothing is
guessed: yellow has not been seen yet. Code 3 was seen once, for 3 s between
two red phases.

The panel keeps a record of how long each colour lasted, for example
`green 6 s > red 22 s` or `red 3 s > code 3 for 3 s > red 41 s`. A photo of the
panel after a light went from green through yellow to red would settle the
yellow code. The record is kept by the app's background part, so it should
carry on while another screen is shown; that has not been checked on a car.

Where the light stands is not drawn: its three position numbers are not
decoded.

### Lane lines

The camera sends four lines, each as a curve: where it starts beside the car,
its angle, its curvature, how fast the curvature changes, and how far it is
valid.

**The angle is in degrees.** Versions 0.4.0 and 0.4.1 read it as radians, 57
times too steep. 0.4.0 therefore threw the lines across the picture, and 0.4.1,
which left out anything steeper than 0.2, left out most of them. The evidence
is one message read off the test car: a certain, measured line on a straight
road with angle 0.4478. As radians that is 26 degrees across the lane; as
degrees it is a car driving along its lane. No program in the head unit uses
the angle, so BMW's own code could not confirm it.

What 0.4.2 takes from the car and its head unit:

| Fact | Source |
|---|---|
| The four lines come in a fixed order: left and right line of your lane, then the next line to the left and to the right | the head unit's positioning service (`LaneBoundariesImpl` in `libnavsens_mgu.so`, firmware 21-11) reads them in that order |
| Each part of a line has "invalid" flags; a set bit means that number is not given | the same message: 252 where both numbers were given, 255 for a second curve piece that was all zeros, 254 for the line itself |
| The camera sent one curve piece, 20.87 m long, and no second one | the same message |

A line is drawn only if it keeps to all of these:

| What | Limit |
|---|---|
| The camera's own existence probability, when given | at least 50 % |
| Direction against the car's | within 12 degrees |
| Bend | no tighter than a 33 m radius, tightening by at most 0.002 per m² |
| Distance to the side, at the car | within 12 m |
| Length the camera vouches for | at least 3 m |

A line that fails one is left out, and the Road card says why (`Left out:
31 deg off`). A line the camera marks as predicted (carried on from memory,
not seen at this moment) is drawn fainter.

Above the road, in small print, the picture shows the numbers of your lane's
two lines as the car sends them (`lines as sent: left 1.45 m, 0.45 deg, 21 m
long | right ...`). A photo of the page then carries the values, so a wrong
picture can be checked against them.

Whether a second curve piece's length is its own or is counted from the start
of the line is not known. It is taken as counted from the start, so a line is
never drawn further than the camera vouches for.

### Line states, lane changes and lanes beside

From 0.5.0 a line of your own lane is coloured by its state, the way the
instrument cluster tints its two lane "rails":

| Shown as | Meaning |
|---|---|
| its own colour | measured, nothing to report |
| fainter | the camera only predicts it |
| red | BMW's scene reports a lane departure or lane change warning on it |
| amber, then red | without BMW's scene: the car's side is within 0.3 m of the line, then on it |

The amber and red rule is this app's own: the distance from the car's side to
the line. The side is half the car's width from its middle: the width BMW's
scene service gives, or 1.9 m without it. The rule is used only when BMW's
scene is not there.

A lane change the car reports is shown as an arrow on the road and named on the
Road card. A lane beside your own is drawn where the car says one exists, tinted
when it carries oncoming traffic.

### BMW's own scene (Sicht/Absicht)

**The Assisted Driving View in the instrument cluster is made by the head
unit.** A program in it, `SAbController` ("Sicht/Absicht"), takes the assistance
computer's raw data (`DAADataServer`), filters it and sends out a finished
scene, which another head-unit program renders into the cluster. That scene is
offered as a service an app can subscribe to
(`de.bmw.infotainment.navigation.sichtabsicht.SichtAbsicht`). It holds:

| In the scene | What Road Sight does with it |
|---|---|
| The lanes: id, available, centre, width | drawn as the road surface, your own lane lighter, bent like the camera's lines of your lane |
| How each of its two lines is shown (not visible, visible, reduced, lane change warning, lane departure warning) and which lane each belongs to | the two warnings turn that line red and are named on the Road card (see below) |
| A lane-change manoeuvre: left, right, or looking for a gap | the arrow on the road, and its name |
| The road users BMW shows: class, lane, position, size, speed, and a highlight (followed, warning) | a flat mark on the road under each (green for the one followed, red for a warning), and a vehicle of its own for each one the camera does not have (see below) |
| Your own speed | set against the speed of the road user ahead: closing, pulling away or same speed, and the gap in seconds |
| Hands-off driving: not available, available, active | the steering-wheel plate |
| Cruise control: state, following state, set and actual distance | one line on the "Ahead" card |
| The car's length and width (the service's `configuration` field) | the size your car is drawn in, and the distance from its side to a line |

**None of this has been seen on a car.** Whether the head unit gives an app
this service, its units and its zero point are assumptions. When the scene does
not arrive, the picture is drawn from the camera as before. The small print
shows what the scene sends, so one photo tells whether it arrives and what it
looks like: `BMW scene: ...` and `BMW lines: ...` above the road, `BMW lanes
...` and `BMW road users ...` in the bottom right corner.

**Road users, from 0.5.1.** BMW's list and the camera's list are merged. A
road user both have stays the camera's box, which knows brake lights and
indicators, and takes BMW's highlight. One only BMW has is drawn as a vehicle
of its own, in violet: a car, van, truck, bus or motorbike in the size BMW
gives. That is how a vehicle beside your car, which the front camera cannot
see, gets into the picture. Assumed for this:

- BMW's position is the middle of the road user, in metres.
- BMW's road is drawn straight, so the bend of your lane is added back.
- BMW's program has a setting that squeezes distances. The two lists are
  therefore matched loosely: within 1.6 m sideways, and within 6 m or a third
  of the distance along the road.

If these are wrong on a car, the same road user shows twice, once blue and once
violet. The row `BMW road users ...` gives the first two as sent, to compare
with the camera's distances.

**Speeds, from 0.5.1.** The label over a moving road user gives its speed after
its distance (`28 m, 28 mph`), in the unit of the signs once a sign was seen.
The speed is left off a road user too small in the picture for the longer
label (a car beyond about 50 m). Closing speed and gap use your own speed from
BMW's scene; both speeds are taken as metres per second.

**Line warnings, from 0.5.1.** BMW's scene names the lane each of its two
lines belongs to. For your own lane, or with no lane named, the warning goes to
the camera's left or right line of your lane. For another lane it goes to the
camera line nearest that lane's edge. Where the camera has no line there, the
edge of BMW's lane is drawn in red instead, and the Road card names the lane
(`Lane change warning, left line of lane 1`).

Not used from the scene: its time stamp, the cruise control's distance steps,
your own lights, and a counter whose meaning is not known. They are on the
service's list page, with its three other fields.

BMW's lanes have no curve in them: a centre and a width each. Bending them with
the camera's lines is this app's addition.

### What BMW's own software does with this data

Read from firmware, not seen on a car:

- **Head unit, positioning:** takes each camera line's distance to the side,
  type, colour and existence probability, in the order left, right, next left,
  next right. Nothing of the curve.
- **Head unit, `SAbController`:** makes the scene above. Its settings are named
  in the program: limits for showing a lane beside the own one with a
  hysteresis, a minimum speed, expiry times for lanes and road users, thresholds
  for existence probability, a threshold for detecting a lane change, how far
  the own car may be shown off-centre, and minimum display times for the two
  warnings. Their values were not read.
- **Instrument cluster (IC_HIGH, 21-07):** renders what the head unit provides,
  in a slot of its own. Beside it, it draws its own status display: distance
  bars, the car ahead and two lane "rails" with only on/off, opacity, a green
  or red tint and a shift for a lane change.

### Weather

The camera reports the weather as one of clear, rain, snow, fog or glare, how
far it can see (in steps: under 50 m, 50 to 100, 100 to 150, 150 to 300, over
300 m) and a strength number. From 0.5.0 a small plate on the left shows a
symbol, the kind, the strength and the range of sight. Over the road, rain is
drawn as streaks and snow as flakes (more of them for a higher strength), glare
as a bright band at the horizon, and everything beyond the range of sight is
hazed over. Fog without a range gets a fixed band of haze.

The test car sent "clear", range unknown and strength 0 on a dry day. Rain,
snow, fog and glare have not been seen on a car, and the scale of the strength
number is not known: it is shown as sent.

### Parking sensors

A small top view of the car with eight sectors fanned around each bumper. A
sector that reports something is green, amber below 120 and red below 60; the
text under the car gives the smallest reading at each bumper and its sector
(`rear 121 at L1`). The drawing appears only while a sector reports something.
Otherwise one line says "parking sensors: nothing near".

On the test car the sensors reported in normal traffic, not only when parking.

### Assumed, not verified on a car

- Distances are metres and speeds metres per second. A road user's heading is
  in radians (oncoming traffic came as 3.14) and a lane line's angle in degrees
  (see "Lane lines").
- x points ahead of the car and y to its left.
- The road-user lists of the separate events line up entry by entry.
- Where the car's own zero point is. The own car is drawn with it near the
  front axle.
- BMW's scene: speeds are metres per second over the ground, a road user's
  position is its middle, and a speed against your direction means oncoming.
  Whether the car's width counts the mirrors is not known.
- Lane lines are drawn 8 m back from where the camera's description starts, so
  the part beside your own car is an extension, not a measurement.
- That a lane line's angle is in degrees, what its "invalid" flags mean, and
  how far a second curve piece reaches (see "Lane lines"). Each rests on one
  message from the car.
- The order of the four lines comes from head-unit firmware 21-11; the car may
  run another version.
- Traffic light: number 63 or colour 15 (the catalog's defaults) mean "no
  light".
- Parking sensors: the numbers are centimetres, 250 and above mean "nothing in
  range" (the test car sent 253), and sector 1 is the outermost on each side.
  If sector 1 is the innermost instead, each half of the fan is mirrored; the
  sector name in the text is right either way.

### Not in the picture

- Where a traffic light stands, and its yellow phase (see above).
- The older services' raw numbers (legacy lanes, legacy signs, own motion).
  They are on the list pages.
- Blind-spot warnings: the car does not send them to the head unit.

## The navigation and the map

From 0.6.0 the app also reads what the navigation knows about the road. **None
of it has been tried on a car**: whether the head unit gives an app these
services is not known, and each is optional.

| Service | What is read | What it is used for |
|---|---|---|
| `CurrentLinkInfo` (`0xFB23`) | the type of the road you are on: one-way or two-way, divided or not, urban, motorway, slip road | the rules of the drive view (above) |
| `Guidance` (`0xFB1A`), five fields | the road's name, the next junction and its distance, whether you are on a mapped road, whether route guidance runs, the lane arrows before a turn | name and junction on the drive view; the rest on its list page |
| `MapData` (`0xFB16`), field `mpp` | the most probable path: the road you are expected to take, as a chain of map links | asked about, and drawn from (below) |
| `RoadOutputAssistedDrivingView` (`0x31AE`) | the road as connected lane pieces, which the assistance computer of newer cars sends | counted and shown as sent; nothing is drawn from it before it has been seen |

**The one question the app asks.** Everything else it only listens to. The
head unit runs a program, `mapdataservice`, whose package describes it as an
API for apps "to access MPP Structure and attributes". The path arrives by
itself; the road's shape and lane counts have to be asked for, link by link
(`getDataAttributesForLinks`). A link is one stretch of road between two
junctions. The app asks one question at a time, at most one in three seconds:

1. once, for every attribute of the link you are on, to learn which number
   brings what;
2. for the road's attributes of the links ahead (shape points, lane count,
   direction of travel, road type, lane types, traffic lights, roundabout,
   ramp), in the direction you drive them;
3. for the lane count of the same links in the other direction: the lanes
   against.

Each link is asked about once and the answers are kept, so a car that drives
on only asks about the link that has newly come into the path. The first
eight links of the path are wanted. A link that brought nothing is asked about
again after half a minute. After nine unanswered questions the app gives up.

That call reads from the navigation's map. It changes nothing, and it goes to
the head unit's own program, not to the car. The service's other method,
`configureMpp`, would change how the service works for everything that uses it
and is never called. To switch the question off: Settings, "Ask the map service
for the road ahead".

The answers are listed on the `MapData` page like any other value, and the
details view's small print says how the asking went. The attribute numbers are
read from the name table inside the program (firmware 21-07); that the
interface uses the same numbers is assumed.

### Lanes and the road ahead, from 0.7.0

The camera sees its own lane and the ones beside it, some 60 m ahead. The map
knows how many lanes the road has in each direction and how it runs on. From
0.7.0 the drive view puts the two together. **None of this has run on a car**,
so each part is used only where it has checked out.

- **Lanes against.** Where the map says the road has lanes in the other
  direction, they are drawn beyond the lanes your way, whether or not a
  vehicle is on them.
- **Lanes your way that the car does not report.** They are added on the side
  where the road is still open. A side counts as closed where the car reports
  a lane against or a hard shoulder there, or where the line at the edge of
  its last lane is yellow or double (towards the traffic against) or a road
  edge (away from it). Without such a sign nothing is added: the app does not
  guess which side the missing lane is on.
- **A divider** where the map says the road has one, in place of lanes
  against.
- **The road beyond the camera's reach.** From where the camera's lines end,
  the road follows the map's line, up to 240 m ahead, so a bend shows before
  the camera sees it.

The car is believed over the map:

- Where the car sees more lanes your way than the map has, or the road closed
  on both sides, no lane your way is added.
- A vehicle that drives your way in a lane the map calls "against" (or the
  other way round) for a second takes the map's lanes away for ten seconds.
- The map's line is drawn only after it has turned as the camera's lines do,
  over the camera's own reach, for more than half a second. Where the two
  disagree, the road ends where the camera's does, as before.
- A lane from the map is drawn a shade darker, ends where the map's count
  changes, and no vehicle is pulled into it.

What the app has to work out, and how it checks itself:

- **What a lane count means.** Every value is marked for the link's positive
  direction, its negative one, or both. A count marked for one direction is
  taken as that. A count marked "both" could mean "this many each way" or
  "this many in all", and those give different pictures. Such a count is
  **not drawn** until a link has answered differently for its two directions,
  which shows that counts are given per direction asked. The app then notes
  that in its settings ("Read a map lane count marked for both directions as
  each way"), where it can also be set by hand. On a one-way road or one with
  a divider the question does not arise: every lane is your way.
- **The unit of the lengths.** The interface gives whole numbers without a
  unit. The app reads the unit off the shape points (a link's length against
  the length of its line), else off the path's total, which the service keeps
  at 3 km or more.
- **Where on the path the car is.** The path names links, not a place on
  them. The app counts the distance driven since the path's first link last
  changed, at the speed BMW's scene reports. Before the first change it takes
  the navigation's "offset" of the current link as a share of that link. When
  the count runs 40 m past the link's end, or no speed arrives, the place
  counts as unknown: lanes are still drawn, the map's line is not. Each link
  driven end to end shows how the count compares with the map's length; a
  speed sent in km/h would show there and is allowed for.
- **Which side the traffic against is on.** The left, until the car reports a
  lane against on the right.

Not used yet: the map's lane types and lane connections (which lane leads
where at a junction). How they are written is not known; the Map page shows
them as sent. For the same reason a change in the number of lanes your way
further ahead is not drawn: the map says that it comes, not on which side.

To switch the drawing off: Settings, "Draw lanes and the road ahead from the
map". The asking and the Map page go on.

![The same moment without the map](preview/scene-no-map.png)

### The Map page

![Map page](preview/map.png)

"Next" from the scene. It says in words whether the map service answers, how
long the path is and where on it the car is taken to be, the lanes each way on
this road, and the stretches ahead. Below that are the values of this stretch
as they were sent, with their marks: the rows to read when a picture looks
wrong, and the ones that show how lane types and connections are written.
**One photo of this page from a car settles most of what is assumed above.**
The page shows no coordinates and no link numbers.

**Location data.** These values say where the car is. The list pages of the
navigation's services show them on screen as sent; the Map page and the
picture show neither coordinates nor link numbers. None of it is ever written
to the log: not as a first value, not by "Log all".

Not available to an app, checked in every version of the head unit's packages
in the ISTA data on the build PC: the newer map feeds the catalog lists
(`foresight.LanePosition`, `foresight.MapApiLinksSD`, `externalize.adasng`),
for which this head unit has no program; and the navigation's curve and slope
preview (`navigation.ADAS`), which the head unit writes out to the car and no
app can listen to.

## The list pages

- **Map:** the page after the scene: the road ahead as the navigation's map
  has it (above).
- **Overview:** one row per service with status, how many of its events have
  arrived, total count, rate, time since the last one, and what the test car
  did with it.
- **One page per service:** every event with its count, rate and age, then every
  value of the latest event as `name = value`. Lists show how many entries are
  filled and the first four. Long events split into parts.
- **Log:** the first value of each event is written to the app log once, and
  "Log all" writes the latest value of everything on demand. The navigation's
  values are left out of both: they say where the car is.
- **An answer the app asked for** (the map service's) is listed like an
  event, marked "asked for".

![Overview](preview/overview.png)

![A service page](preview/signs.png)

Also drawn with invented values.

## Buttons

| Button | Does |
|---|---|
| Scene | back to the picture; pressed there, changes between the drive view and the details view |
| Previous / Next | move through the pages: the scene, the Map page, the overview, one page per service |
| Overview | the list of services |
| Live only | hide services that have sent nothing |
| More lines | next part of a long service page |
| Log all | write every latest value to the log |

It does not start by itself; open it from the app menu.

## Services

20 services, 58 subscriptions and one question. "On the test car" is what a 2020 G12 750i did
while driving on 2026-11-28, read from the app's own overview page.

| Group | Service | Id | On the test car |
|---|---|---|---|
| Lanes | LaneBoundaries | `0xD024` | 17 a second |
| Lanes | LaneBoundariesLegacy | `0xD537` | 145 a second (9 events) |
| Lanes | Lanes | `0xD004` | 33 a second |
| Lanes | Road | `0xD029` | 2 a second |
| Lanes | LanePreciseLocalization | `0xD009` | offered, sent nothing |
| Signs | SignRecognitionFrontCamera | `0xD00A` | only while a sign is in view |
| Signs | SignRecognitionFrontCameraLegacy | `0xD534` | 10 a second, in bursts |
| Signs | TrafficSignRecognition | `0x3540` | 2 a second |
| Lights | TrafficLightRecognitionFrontCameraLegacy | `0xD536` | 17 a second, but not all the time (see below) |
| Objects | ObjectRecognitionFrontCamera2 | `0xF139` | 133 a second (8 events) |
| Objects | DAADataServer | `0xD539` | 75 a second (7 events) |
| Objects | GapVehicleAhead | `0x3539` | 50 a second |
| Objects | ParkDistanceInformation | `0x3532` | when a value changes, up to 4 a second |
| Conditions | Weather | `0xD028` | 5 a second |
| Conditions | EgoMotionLegacy | `0xD027` | 33 a second |
| Driving view | SichtAbsicht | `0xFB09` | arrives (0.5.1 on 2026-11-29, the owner's report; rate not read): the head unit's own finished scene for the Assisted Driving View |
| Driving view | RoadOutputAssistedDrivingView | `0x31AE` | not tried yet: the road as lane pieces, probably of newer cars |
| Navigation | CurrentLinkInfo | `0xFB23` | not tried yet: the type of the road you are on |
| Navigation | Guidance | `0xFB1A` | not tried yet: road name, next junction, lane arrows (5 of its fields) |
| Navigation | MapData | `0xFB16` | not tried yet: the map's path ahead, and the one question (see above) |

The traffic-light service had 24,727 messages near the end of the drive,
against 45,418 for `LaneBoundaries` at the same rate. So it was silent for
nearly half of the drive. It may send only while the camera follows a light;
that is not confirmed. The one photo of its page shows light 3 with colour
code 2 and quality 10.

Version 0.1.0 listed 29 services. The 14 that the test car never offered are
no longer subscribed: `LaneBoundariesLegacy2`, `SemanticLaneDescription`,
`LaneChangeInformation`, `RecogFrontCameraLightDetection`,
`ObjectRecognitionFrontCamera` (the first one), `FusedSensorDetectionData`,
`RecogFrontCameraObjectlist`, `ObjectListSuAAR`, `LateralCollisionAvoidance`,
the three `AssistedDrivingView...` services, `BlockageAndWeatherFrontCameraMain`
and `AutonomousDrivingOffboardRoadApproval`. Another car may offer some of
them; add them back in `tools/gen_services.py` to look.

The exact list is `apps/road_sight/services.js`, generated from your own
interface catalog by `tools/gen_services.py`.

## Reading the overview

| Status | Meaning |
|---|---|
| receiving | events are arriving |
| offered, silent | a unit offers the service but has sent nothing yet |
| not offered | no unit on this car offers it |
| subscribed | the subscription was accepted and nothing has been heard about the service |
| refused | the head unit did not allow the subscription (see the log) |

## Safety

Reading only, by construction: for the car-side services the manifest declares
notifications only, with no writable field and no method. One method is
declared in the whole app, on the head unit's own map service: the question
described under "The navigation and the map", which reads and can be switched
off. A test fails the build if a writable field or any other method appears.

The picture is a viewer for curiosity and for working out what the values
mean. It can be late, incomplete or wrong. Do not use it to judge distance,
traffic, a traffic light or a parking gap, and do not operate the screen while
driving.

## Build

```
python tools/gen_services.py <your catalog.json>   # only after the catalog changes
node --test tests/*.test.cjs
node tools/check-node8.cjs
python tools/build.py
node tools/preview.cjs                             # the pictures above
```

Output: `dist/road_sight@<version>.tgz`. The build uses the pinned MIT app kit
(`cauliflowermossgrape/idrive7-apps` at `2c6cfdf`) and does not include BMW's
SDK. Install the `.tgz` through MGU Store.

## Limits

- The list pages show values as the car sends them. The older services send
  raw numbers without a unit.
- If the head unit refuses a subscription, the overview shows which; the rest
  keep working.
- Where the head unit's own renderer shows the page, the scene is redrawn
  about 30 times a second; elsewhere it asks for 8 frames a second, each drawn
  in JavaScript and sent as an image. The real rate on the head unit has not
  been measured: the details view's small print now shows it ("picture: ...
  ms to make, ... a second, drawn by ...").
- The rounded models need the head unit's graphics renderer. Without it the
  road users are the flat-sided ones.
- Lanes and the road ahead from the map rest on a service that has not been
  seen answering on a car, and on readings of its values that are assumed.
  Where a reading is wrong the picture shows lanes that are not there: the
  drawing can be switched off in the settings.
- The drive view smooths, delays and leaves out. It shows what is probably
  there, a moment late, and can leave out something real that the car
  reported only briefly. The details view shows everything at once.
- A stray piece of the title shows in the head unit's own header bar next to
  the app name. It is outside the app's drawing area and is not fixed.

## Versions

- **0.7.0** Lanes and the road ahead from the navigation's map: the lanes
  against, the lanes your way that the car does not report, a divider, and
  the road's line beyond the camera's reach, each used only where it checks
  out against what the car sees. The map service is asked about each link
  once, in both directions. A Map page says in words what the map answers
  and shows the values as sent.
- **0.6.1** Rounded, smoothly lit models for the road users and your own car,
  with soft shadows, where the head unit's graphics renderer draws the page;
  the scene is redrawn about 30 times a second there. Without the renderer the
  picture is as in 0.6.0.
- **0.6.0** The drive view: a calm picture drawn from a memory between
  frames instead of from one moment, with road users as shaped models; rules
  for what cannot be; road under traffic outside the known lanes. "Scene"
  changes between it and the details view, which is the picture as before.
  The navigation's road type, road name and next junction; the map's path
  ahead and one question to the map service about it (nothing drawn from the
  answer yet); the road pieces of newer cars, to see whether this car sends
  them. The scene is redrawn about 15 times a second where the head unit's
  renderer shows it. 20 services.
- **0.5.1** More from BMW's scene. Its road users that the camera does not
  have are drawn as vehicles (traffic beside the car). Speeds on the labels
  over road users; closing speed and gap in seconds for the one ahead. The
  car's own length and width. A line warning goes to the lane BMW names, and
  is drawn even where the camera has no line. A steering-wheel plate for
  hands-off driving. Two of the small-print rows moved to the bottom right.
- **0.5.0** Weather shown: a plate with the kind, strength and range of sight,
  and haze, rain, snow or glare over the road. Reads BMW's finished scene for the Assisted Driving View
  (`SichtAbsicht`): its lanes, lane-line warnings, lane-change manoeuvre, road
  users and cruise control state. Lines of the own lane are coloured by state.
  A lane change shows an arrow. Lanes beside the own one follow the car's word.
  A line without an angle is drawn straight instead of left out. 16 services.
- **0.4.2** Lane lines: the angle is read as degrees, not radians, which was
  the cause of the wrong lines in 0.4.0 and of the missing lines in 0.4.1. The
  car's "invalid" flags decide which numbers of a line are used. The lines keep
  the car's order (left, right, next left, next right). The lane numbers are
  shown as sent, together with the own lane of the car's road model.
- **0.4.1** After the first run of the scene on the car. Traffic light: code 0
  lights the red lamp and code 2 the green one, as matched on the car. Lane
  lines: a line is drawn only if it could be a lane the car drives along; the
  others are left out and named. A far curve piece is no longer drawn beyond
  its stated length.
- **0.4.0** Parking sensors drawn. Traffic light shown with all its codes, a
  signal head in the picture and a record of how long each colour code lasted.
  Speed-limit class of the older sign signal. "No data" for the traffic light
  now reads "No light tracked", because the car stops sending when it follows
  none.
- **0.3.0** Scene page. Services cut to the 15 the test car offers. Headings
  moved down (the display covers the top strip of the drawing area). Long
  values now keep their start and their end instead of being cut off.
- **0.2.0** Signs, traffic lights and cars only. Not published.
- **0.1.0** 29 services, list pages only.
