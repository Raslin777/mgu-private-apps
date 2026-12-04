# Road Sight

An iDrive 7 (MGU) app that draws what the car's front camera and parking
sensors report (lane lines, other road users, signs, the traffic light it
follows, obstacles at the bumpers) and lists every value behind the picture.
It only reads: it listens to the car, and asks the head unit's own map service
one question about the road ahead, which can be switched off. From 0.9.2 it
also listens to where the car is, for the downloaded map; that stays in the
app and can be switched off too.

**Status:** versions 0.1.0, 0.4.0 and 0.4.1 ran on one car (a 2020 G12 750i).
The scene page drew road users, brake lights, signs, the traffic light and the
parking sensors there. Its lane lines were wrong in 0.4.0 and 0.4.1 (the angle
was read as radians; the car sends degrees), corrected in 0.4.2. **0.5.1 ran
on that car on 2026-11-29** (the owner's report, without photos): BMW's own
scene for the Assisted Driving View arrives, the road users taken from it and
the hands-off plate showed, object types, weather and distances were right,
and the lines looked much better. The picture was restless: it "constantly
readjusted". **0.7.0 ran on that car on 2026-11-30** (one photo of its Map
page, and the owner's report). The map service is there and answered all 712
questions, with nothing in any answer: the app had asked for numbers the
service does not hand to an app. Not all lanes were drawn. And "ghost" cars
appeared in the car's own lane: one coming out of the own car and moving
slowly ahead, another splitting off from the car in front and dropping back.
0.8.0 was built on that report. **0.8.0 ran on that car on 2026-12-01** (one
photo, standing in a queue): the navigation's lane row reaches the app, and
its arrows were on the road in the two lanes the instrument cluster showed.
The cluster also showed a second row for the lanes further on, which the app
did not; one of the two arrows was too faint; and a stopped car beside the
lanes stood on bare ground. 0.8.1 answers those three. **The owner then
reported, on 2026-12-01** (with 0.8.0 or 0.8.1, not said): a road user the
app shows as 10 m away is about that many feet away; and ghost cars are still
there, coming out of the own car or splitting off another car, moving more
slowly, and more so the faster the car goes. 0.8.2 answers both (see
[Distances](#distances-from-082) and [Ghost cars](#ghost-cars-from-080)).
Whether it ran on the car is not known.

**0.9.0 adds a downloaded map** (OpenStreetMap), for what neither the car nor
BMW's map service gives an app without a route: how many lanes a road has,
the arrows in them, where side roads join, and where traffic lights and stop
signs stand. It is off until you allow it. See
[The downloaded map](#the-downloaded-map-openstreetmap-from-090).

**0.9.1 adds the way to the settings.** The owner looked for them on
2026-12-01 and saw none. Up to 0.9.0 the app had its settings, and a settings
screen in its package, and no button that opens it: every sentence of this
guide that said "Settings" pointed at a screen that could not be reached, and
every setting stayed at its default. 0.9.1 lists the button (see
[Buttons](#buttons)).

**0.9.1 ran on that car on 2026-12-01** (one photo of its Map data page, the
car standing). The Settings tab is there, beside the app's name, and the
switch set in it was kept. The head unit reached the internet ("uplink
ready") and the map server was reached; its one answer in the photo was an
error of its own (502: the public server was overloaded at that moment). The
app can write to its data folder. And the navigation's map sent no course of
the road, so the app did not know where the car was, and nothing was fetched.
The page called that course a "line", and the button that fetches the map
was "More lines": the owner took both for lane paint, on a back road that has
none.

**0.9.2 answers that photo**, in three ways. The app reads the car's position
itself, from the head unit's position services, so the map can be fetched
with the car standing and without the navigation's map (see
[Where the car is](#where-the-car-is-from-092)). Where the navigation sends
no course of the road, the app works the road ahead out from the downloaded
map. And the Map data page says "course of the road" and "road ahead", with
buttons named "Get map" and "Remove map" while it shows. **None of 0.9.2 has
run on a car.**

**0.9.3 puts the downloaded map first.** The owner asked for it on
2026-12-02. Up to 0.9.2 the camera's lanes were the road, and the map added
to them where it fitted; on a road without paint nothing was drawn. From
0.9.3 the downloaded map's lanes are the road that is drawn, and the camera
overrides them only where it is sure that it sees something else (see
[The map first](#the-map-first-from-093)). **None of 0.9.3 has run on a car
either.**

**0.9.4 answers three things the owner asked for on 2026-12-02.** A setting,
"the map only": every lane, line and bend of the road is the downloaded
map's, and the camera only says which lane the car is in and where the road
users are (see [The map only](#the-map-only-from-094)). Distance marks on the
road ahead, because a car labelled `70 ft` looked about 20 ft away: in the
pictures of this guide the label is right and the picture gave no way to
tell. Whether the report was about those pictures or about the car is not
known (see [Distance marks](#distance-marks-from-094)). And a tidier picture (see
[The look](#the-look-from-094)). **None of 0.9.4 has run on a car.**

**0.9.5 answers two more, also of 2026-12-02.** A road user no longer leaves
the picture the moment the camera stops reporting it: one that has been
followed for a while is remembered, moved on along its lane, drawn
see-through where it probably is, and is the same road user again when the
camera reports one there (see
[Remembered road users](#remembered-road-users-from-095)). The owner asked
whether the car sends anything to tag a road user by, like a colour or a
shape: it sends neither, and what it does send is listed there. And the
drive view is lit: lamps glow, the road shows their light, vehicles stand in
soft shade, the road's far end stands in a glow (see
[Light](#light-from-095)). **None of 0.9.5 has run on a car.**

**0.9.6 answers one more, also of 2026-12-02:** the vehicles did not look
like vehicles. Every vehicle model is built anew, as a body with a cabin of
glass standing on it, wheels in wheel arches, lamps that go round the
corners, mirrors, and an outline that is no longer stepped (see
[The models](#the-models-from-096)). They cost about twice the work per
picture; the app watches the time a picture takes and builds them simpler
when it is too long. **None of 0.9.6 has run on a car.**

**0.9.7 answers two things of 2026-12-04.** The owner reported, for the third
time and now with the distance marks on the road to judge by, that road users
are about half as far away as the picture has them. Nothing in the app's sums
doubles a distance, so the app now **measures the camera's distances against
the car's own speed** and corrects them by itself; a setting sets them by
hand (see
[Distances measured against the car's speed](#distances-measured-against-the-cars-speed-from-097)).
And the downloaded map can be fetched **for 100 miles round the car**, a
setting, off by default: a long download, and what it costs is in
[Getting the map](#getting-the-map). **None of 0.9.7 has run on a car.**

**0.9.8 answers two more of 2026-12-04.** The owner asked for parking lots
from the map, and that the app be mindful of the head unit's space when it
downloads. **Car parks** of the squares near the car are fetched as a small
layer of their own and drawn where the car is in one: the outline as ground,
the aisles as road (see [Car parks](#car-parks-from-098)). **The map now keeps
to a room on the head unit** that the package asks for and the owner can make
smaller; when it is used up, the squares furthest from the car go first (see
[The map's room](#the-maps-room-on-the-head-unit-from-098)). That section also
says what was wrong with 0.9.7 here: its package asked the head unit for 20 MB
while its map was allowed 512 MB. **None of 0.9.8 has run on a car.**

## The scene page

The scene has two views. "Scene" opens it; pressed there, it changes between
them, and the app remembers which one you left it in.

### The drive view

![Drive view](preview/scene.png)

Drawn by `tools/preview.cjs` with the app's own drawing code and **invented
values**. This is not a capture from a car. The lane against beyond the yellow
line is there because the (invented) car says a lane lies beyond its left
neighbour. The fourth lane your way and the arrows on the road come from an
invented lane row of the navigation: see
[The navigation's lane row](#the-navigations-lane-row-from-080). The road
beyond the camera's reach comes from invented answers of the navigation's
map: see [What the map gives](#what-the-map-gives-from-080).

The app opens on this view: a calm picture of the road, seen from behind and
above your own car. The lanes are a plain surface that fades into the distance,
with the lines between them; road users are shaped models in one colour; the
dashes of a dashed line move towards you as you drive. On top stands only what
matters right now:

- the speed limit last seen and the traffic light, top left;
- hands-off driving (while available or active) and the weather, top right;
- how far the road user ahead is, on a plate above it, and "braking" while its
  brake lights are on;
- distance marks in your own lane, every 50 ft or 20 m, from 0.9.4: see
  [Distance marks](#distance-marks-from-094);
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
  the two have fitted twice running and kept until they have clearly not
  fitted for a while. 0.5.1 matched them afresh in every frame; when the match
  flipped, a car changed colour or showed twice. What "fitting" means changed
  in 0.8.0: see [Ghost cars](#ghost-cars-from-080).
- **Lanes share one bend.** Where BMW's scene is there, its lanes are the
  road: each is followed by where it is, smoothed, and appears or goes over a
  moment, so a lane change slides. The bend comes from the camera's lines of
  your lane, averaged and smoothed. Without BMW's scene the lanes come from the
  camera's lines; one line alone still gives your lane, as wide as it was.
  From 0.8.0 the car's own word on the lanes beside adds up to two on each
  side: see [Lanes](#lanes-from-080).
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
  it is indicating or moving sideways. From 0.8.0 one that the car itself
  places in another lane is not drawn into your own lane, however close to the
  line it is.
- **The probable road.** A vehicle that moves outside every lane the car
  reports, or has stopped there (a queue at a light; from 0.8.1), is on a road
  too. One lane's width of surface is put under it, darker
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
rounded, smoothly lit models. Each is made of small triangles with a colour
at every corner (`mesh.js`); blending between the corners is what makes it
look smooth. The shapes are generic and this app's own. The models of 0.6.1
were one skin of some hundred triangles each; from 0.9.6 they are built in
parts, of up to 3800 (see [The models](#the-models-from-096)).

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

### The look, from 0.9.4

The owner asked for a more polished picture. What changed in the drive view:

- **Lanes against are darker road**, no longer wine-red. Red now means a
  warning and nothing else. Your own lane is the lightest surface.
- **The ground follows the haze.** Far things fade into the haze's colour;
  the ground beside the road now has that same colour at the same distance.
  Up to 0.9.3 a side road far off stood out as two light lines on dark
  ground.
- **A verge beside the road:** a band a little lighter than the ground along
  each edge, so the road no longer ends in nothing.
- **Plates and discs have a thin light rim** (the speed limit, the traffic
  light, the lane row, the weather, hands-off driving, the road's name, the
  distance over the car ahead), and are a little less see-through.
- **A far side road loses its edge lines** where it is only a few pixels
  thick.
- The distance marks, below.

The vehicle models stayed the ones of 0.6.1 (new ones came with 0.9.6).
Nothing here changes what is drawn where: only colours, rims and the marks.

### Light, from 0.9.5

The owner asked for graphics that look far better than polished. The head
unit's renderer blends colours that are partly see-through, so light can be
drawn as light: a patch without an edge that lies over the picture. With the
renderer the drive view now has:

- **Lit models.** A surface is lit by three things instead of one: the light
  from above (a little warm), the sky all round (cool, less of it towards
  the ground) and what it mirrors. Paint and glass mirror the bright band of
  the horizon, light up along their outline and carry a sharp glint. Glass is
  dark. (The shapes stayed the ones of 0.6.1 until 0.9.6.)
- **Lamps that glow.** Tail lamps faintly, brake lamps strongly and wider the
  harder the braking, turn signals while lit, head lamps of a vehicle coming
  the other way. Brake lamps redden the road behind the vehicle, head lamps
  light it in front.
- **Shade under every vehicle:** a wide soft one and a darker one close
  under it, which is what makes a vehicle stand on the road.
- **A ring of light round the vehicle the cruise control follows,** green,
  where 0.9.4 had a green rectangle. A road user BMW warns about stands in a
  red ring that beats.
- **Your own lane is lit ahead of the car,** strongest in front of it and
  gone at the lane's lines: faintly white; green as far as the vehicle ahead
  while the cruise control follows it; blue while the car steers itself
  (hands-off driving active). The road round your own car is lit in the same
  colour. The colour repeats what the ring and the hands-off disc already
  say.
- **Your own car** has a thin band of red light across its rear, which sets
  it apart from every other car in the picture. (From 0.9.6 the band is part
  of the model: the strip between its tail lamps is lit.)
- **The road's far end stands in a glow** that follows the road's bend, and
  the picture is darker towards its left, right and lower edge.
- **Plates** (speed limit, traffic light, lane row, road name, the distance
  over the vehicle ahead) are like dark glass, lighter at their upper edge.

Without the renderer the head unit draws by itself at 8 pictures a second,
and none of the light is drawn: only the colours changed there (the night is
bluer), road users have their shade (below), and a remembered one is
fainter.

The light adds no knowledge: no lamp is lit that the camera did not report,
and the own car's band is always on because the app does not read your own
brake lamps. The invented scene of this guide was 8190 shapes with the
rounded models and the light in 0.9.5, where 0.9.4 had 6372 (0.9.6: 14210,
see below). **Whether the car's renderer still draws 30 pictures a second
with that many, and whether the light looks on the car as it does in these
pictures, has not been seen.**

### The models, from 0.9.6

The owner said the cars still looked bad and asked for real 3D graphics. The
models of 0.6.1 were one rounded skin each, with windows and lamps as colours
of that skin. Each vehicle is now built in parts, the way a car body is:

![The models close up](preview/models.png)

Above: a car from behind with your own car's band of light, the same car
from the side, and from the front. Below: a van, a lorry and a bus. The
picture shows them several times larger than the drive view ever does; they
are drawn by the same code.

- **A body.** Seen from above it is a rectangle with rounded ends. Its side
  bulges a little and turns in towards the sill, its shoulder line rises to
  the rear, and its ends lean: a tail is longest at the height of the bumper.
  The wheel arches are cut out of it.
- **A cabin standing on the body,** narrower than it, with its sides leaning
  in: windscreen, side windows between pillars, rear window, and on a car a
  pane in the roof. A van's cabin is the body's own rear, a bus's is the
  whole body, a lorry has a cab, a box and a frame under both.
- **Wheels** with tyre, rim and spokes, standing in dark arches.
- **Lamps that go round the corner** of the body, a strip between the tail
  lamps, a grille and an intake at the front, a dark diffuser at the rear,
  dark sills, door mirrors.
- **An outline that is not stepped.** The renderer does not soften the edges
  of triangles. The app now draws a rim about a pixel wide along every
  outline and along the border of every pane and lamp, in the colour of the
  edge, fading to nothing. This is what makes a small car in the distance
  look drawn rather than cut out.
- **Lit by what they mirror.** Every corner is lit for the direction it is
  seen from: paint and glass mirror a bright band over the horizon, dark sky
  above it and dark road below. That is what draws the light line along a
  car's shoulder and the darker flank under it.

**Nothing is copied from a maker's model.** The proportions are this app's
own, and all cars are the same saloon: the camera sends a kind of road user
and a size, and no make, no shape and no colour. Pedestrians and
two-wheelers are the simple figures of before.

**Three levels of detail.** A vehicle is built of about 750 triangles while
it is under 38 pixels wide in the picture, about 1600 up to 100 pixels, and
3000 to 3800 when it is larger (your own car always). The middle one has no
spokes; the simplest also has no mirrors and no sills, and softens only its
outline, not the borders of its panes and lamps. Nobody can see those at
that size.

**The parts are painted in a fixed order,** since the renderer has no way to
tell which surface is in front: arch walls, wheels, body, lid, cabin, then
the lamps and trim, each part from far to near; a lorry's frame, then box
and cab, whichever is farther first. Where a ghost car is see-through
(a [remembered road user](#remembered-road-users-from-095)), parts that lie
behind one another show through one another.

**What it costs, and what the app does about it.** The invented scene of
this guide is 14210 shapes where 0.9.5 had 8190, and every corner is now
worked out by the app before the renderer gets it. On a PC, with the Node
8.16.2 the head unit runs, one picture takes 4.1 ms to make where 0.9.5 took
1.9 ms. The head unit is slower than a PC by a factor nobody has measured,
and it has 31 ms between two pictures. So the app measures (it always did:
the small print's "... ms to make") and acts on it, every three seconds:

| a picture takes | the models |
|---|---|
| more than 22 ms | are built one step simpler (two steps at most) |
| less than 8 ms, a minute after the last change | go one step finer again |
| in between | stay as they are |

One step simpler costs 2.4 ms on the same PC, two steps 2.1 ms, about what
0.9.5 took. If going finer proves too much, the next try waits twice as long
(up to 16 minutes), so the picture does not keep changing. The small print
of the details view says when it has happened: "..., models 1 step simpler".
**The 22 ms and 8 ms are first choices. Whether the car needs the steps at
all, and how the rims look when the car's renderer blends them, has not been
seen.**

Without the renderer nothing of this is drawn: the flat-sided models of
0.6.0, as before.

### Remembered road users, from 0.9.5

Up to 0.9.4 a road user was gone from the picture within a second of
leaving the camera's list. The owner found that odd, and it is: a car that
you pass does not stop existing when it leaves the camera's view, and
neither does the car in front of the one ahead when that one hides it.

**What is remembered.** A road user of the camera's list that was shown, was
followed for at least a second and six of the camera's lists, was not
crossing the road, and that the camera was at least 50% sure of where it
sends a certainty. It is remembered once two of the camera's lists in a row
have come without it.

**Where it is taken to be.** It moves on along its lane at the speed it had
against your car when it was lost. Where BMW's scene gives your own speed, a
change of that counts: if you speed up by 3 m/s, a remembered car falls back
3 m a second faster. It keeps its place across the road and follows the
road's bend. Its place is taken to be unsure by 0.8 m at first, and by 1 m
more every second plus 12% of its speed against yours.

**For how long,** which depends on why the camera may not see it:

| Why | When | Kept |
|---|---|---|
| behind another | a nearer road user that the camera reports stands between it and the camera, wide enough to cover it and tall enough to hide it | up to 6 s |
| out of view | it is outside the angle the camera sees | up to 12 s, or until it is 14 m behind the car's zero point |
| not seen | it is in plain view of the camera and not in its list | 0.7 s from when it was last seen, as before 0.9.5 |
| far | it is more than 105 m ahead | given up at once |

A pedestrian or a cyclist is kept for 3.5 s at most. Any remembered road
user is given up when its place is unsure by more than 10 m, and when a
road user that is reported stands where it would be.

**How far the camera sees to each side is not known.** The app learns it:
the largest angle at which the camera has reported a road user, counted
from a point 1.6 m behind the car's zero point. Until it has learnt more it
assumes 23 degrees each side, and never more than 72.

**How it is drawn.** See-through, bluish, without lamps (nobody knows what
they show) and without a shadow, in a faint ring on the road. The less sure
its place is, the more see-through it is and the longer the ring is along
the road. Without the renderer it is fainter and has no ring.

![Two remembered road users: one in front of the car ahead, one beside your own car](preview/scene-remembered.png)

Simulated, with invented values. The camera reported two more cars for a
second and a half and then left them out: one in front of the car ahead
(hidden by it) and one beside your own car on the right (out of the
camera's view).

**Found again.** When the camera reports a road user under a number it was
not following, the app looks for a remembered one that it could be: the
same kind of thing (a vehicle for a vehicle, a motorbike only for a
motorbike, a pedestrian only for a pedestrian), going the same way, no more
than 0.6 m wider or narrower and 0.8 m taller or lower, and standing within
3 m plus twice the doubt along the road and 1.5 m plus 0.3 of the doubt (at
most 3.2 m) across it. If one fits, it is that road user: it does not fade
in, it slides in a quarter of a second from where it was remembered to
where it is seen, and it keeps its shade. If several fit, the nearest one
of the same kind is taken.

**What the car sends about a road user: the owner's question.** No colour
and no shape. For each of up to 20 road users the camera's interface
(`ObjectRecognitionFrontCamera2`) carries:

- a number from 0 to 255, which the camera reuses for another road user;
- what kind of thing it is, with a probability for each kind (pedestrian,
  cyclist, motorbike, car, truck, other, unknown), and how sure the camera
  is that it exists at all;
- a box: length, width and height, each with its uncertainty;
- where it is, how fast it moves and accelerates along and across, its
  heading and how fast that turns, each with its uncertainty;
- which lane it is in, how much of it is in your lane and the lanes beside,
  and whether it is cutting in or out;
- its brake lamps and its turn signals;
- whether this reading was measured or predicted by the camera itself.

So the tag the app uses is: kind, direction, width, height, and where the
road user must be by now. The app also gives every road user a number of
its own that it keeps through being lost and found again, and shows it as
one of seven plain body shades between white and graphite. **The shade is
not the vehicle's colour.** It tells two vehicles apart, and it shows that
a vehicle found again is still the same one.

The camera's own "predicted" mark is read from 0.9.5 and kept with the road
user. It is not used or shown yet: its values have not been seen on a car.
BMW's assistance computer also sends a merged list of road users with
16-bit numbers; it is subscribed, not used for the picture, and never
checked on a car.

**In the small print of the details view,** once a road user has been
remembered: `remembered: 2 (1 behind another, 1 out of view, 0 not seen)`
and `found again: 3 of 4, camera view 31 deg each side`. A photo of those
two rows after a drive says whether this works on the car. The details view
itself draws what the car says at that moment, so a remembered road user is
not in it.

**It is a guess.** A remembered car may have braked, turned off or changed
lane; the picture shows it going straight on at its old speed. That is why
it is see-through. See [Limits](#limits).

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

### Lanes, from 0.8.0

**The navigation's map service gives an app no lane count** (see
[What the map gives](#what-the-map-gives-from-080)). The lanes in the picture
come from the car itself and, while route guidance shows its lane row, from
that row (below). **From 0.9.3, where a downloaded map has the road, its lanes
come first** and what follows here places them or overrides them: see
[The map first](#the-map-first-from-093). What the car sends:

| Source | What it knows | Reach |
|---|---|---|
| The camera's lines (`LaneBoundaries`) | four lines: the two of your lane and the next one on each side | your lane and its two neighbours |
| BMW's scene (`SichtAbsicht`) | the lanes it shows, each with a centre and a width | three at most, as far as known |
| The car's lane detection (`Lanes`, event `LanesDetection`) | whether a lane exists to the left, beyond that one, to the right, beyond that one, with how sure the car is and the kind of each: your way, against, hard shoulder, car-pool | two lanes on each side |
| Vehicles | where traffic drives outside every known lane | a strip of road under each, a guess |

Up to 0.7.0 only the nearer lane on each side was taken from the lane
detection. From 0.8.0 the one beyond it is drawn too: next to the nearer one,
at the usual width (no line of it is measured), tinted when it carries traffic
against. A neighbour that BMW's scene leaves out but the lane detection is
sure of is added the same way. Nothing is put beyond a hard shoulder.

That makes five lanes at most from the car: yours and two on each side. **The
car says nothing about a third lane on one side**, and nothing about the lanes
further along the road than its sensors reach, except in the same message's
"foresight" values, whose reach is not known: the details view shows them as
sent (`further ahead: ...`) and nothing is drawn from them yet. More lanes
than that come from the navigation's lane row, while there is one.

The lane detection was sent 33 times a second on the test car. No value of it
has been photographed: that 0.5 is the right threshold for "exists" is this
app's choice. The details view's small print shows the four values as sent:
`lanes beside: 2nd left ... | left ... | right ... | 2nd right ...`.

### The navigation's lane row, from 0.8.0

The owner pointed this out from the head-up display: before a turn or an exit
the navigation shows a row of lanes with arrows, and marks the lane the car is
in. That row is a field of the route guidance service
(`Guidance.currentLaneGuiding`), which an app may listen to. Road Sight has
listened to it since 0.6.0 and only listed it. It holds:

| In the row | What Road Sight does with it |
|---|---|
| The lanes, each with the direction of the route in it, the other arrows painted on it, and whether it is a lane to take | **the number of lanes your way**, and an arrow on the road in each: white in a lane to take, faint in the others |
| Which lane the car is in | how many of those lanes lie to your left and to your right |
| The line between each two lanes: solid or dashed | shown as sent |
| A mark on a lane: bus, car-pool, toll, blocked; or "more lanes than shown" | named in the small print; a "more lanes" mark on a side means the count there is open |
| The lane recommended for the car | shown as sent |

So while the row is shown, the picture has every lane your way, however many:
the ones the car reports, and beyond them the ones only the row has. A lane
from the row is drawn a shade darker and at the usual width (nothing of it is
measured), and no vehicle is pulled into it. From 0.9.3 this holds only where
no downloaded map has the road. Where one has, the map's lanes are the road,
and the row gives them its arrows where it has as many lanes (see
[The map first](#the-map-first-from-093)).

- **Which lane the car is in** comes from the navigation. Where it does not
  say, the car's own data places it: by the side on which its part of the road
  is seen to end (a yellow or double line or the road's edge, a lane against
  or a hard shoulder, or the car being sure no lane lies beyond).
- **The row is used only while it fits what the car reports:** not fewer lanes
  on a side than the car sees there, and no more where the car sees the road
  end. Otherwise nothing is drawn from it. The row may describe the road
  further ahead, where lanes have been added or dropped.
- **On a divided road** the row's last lane towards the traffic against is
  where the divider is drawn.

**The limits.** The row is there only while route guidance runs and the
navigation shows it: before a turn or an exit, not on every road. It gives a
count and arrows, not the shape of the lanes. The junction picture that the
head-up display shows right before an exit is a finished drawing, not lane
data, and is not used.

**Seen on the test car on 2026-12-01, with 0.8.0** (one photo of the drive
view and of the instrument cluster, standing in a queue, the status bar
showing the destination flag): the row reaches an app. The cluster showed two
rows: the nearer one with two lanes straight on, and above it three lanes,
two straight on and a right-turn lane in grey. Road Sight had an arrow in each
of the two lanes of the nearer row, in the car's own lane and the one to its
left, which fits the car standing in the right-hand one of them. So the
nearer row comes first, and listing the lanes from the left fits. Not seen:
the values themselves (no photo of the details view), and whether the car's
lane came from the navigation or from where the car sees the road end.

**The plate, from 0.8.1.** That photo also showed what the app lacked. The
lane row is now drawn as a plate at the top left of the drive view, the way
the cluster shows it: a box for each lane with its arrows, white for the
route's direction and grey for the others, a lighter box for a recommended
lane, a mark under the car's lane, a solid or dashed line between lanes. The
row for the road you are on is at the bottom; the rows for further along the
route are stacked above it, smaller. The plate shows the row as the
navigation sends it, also when the lanes are not drawn from it because it
does not fit what the car sees.

The arrows on the road are white for the route's direction in every lane.
0.8.0 also wanted the lane marked as recommended, which left one of two
straight-on lanes faint while the cluster showed both white.

Still assumed: that the car's lane is given as a place in the list, counted
from 0. If the list ran from the right, the row would usually not fit what
the car sees and so the lanes would not be drawn from it. The details view shows the row as sent,
in letters: `navigation lanes: S | [S] | sR+S* | sR* (car 1, best 2 as sent)`
(S straight on, L and R left and right, s slight, h hard, U a U-turn; a star
on a recommended lane, brackets round the car's lane), below it each further
row (`then: -/S | -/S | R* (length ..., ... to go; ...)`, the route's
direction before the stroke and the other arrows after it, with the stretch
the row holds for as sent), and what was drawn from the row or why not. **A photo of the details view while the head-up display
shows its lane row settles it.**

Two older signals about the same thing are subscribed and shown as sent, for
the same photo: the short form of the row that the head unit sends to the
instrument cluster (`LaneGuiding`), and a message with which a unit in the car
tells the navigation how many lanes there are and which one the car is in
(`FeedbackLaneGuiding`). Whether this car gives either to an app is not known.
If the second one arrives without route guidance, it would give the lane count
on every road.

To switch it off: Settings, "Draw the lanes and arrows of the navigation's
lane row".

![The same moment without the lane row](preview/scene-no-row.png)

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

The scene reaches an app (0.5.1 on the test car, the owner's report). No value
of it has been photographed: its units and its zero point are assumptions.
When the scene does not arrive, the picture is drawn from the camera as before.
The small print shows what the scene sends, so one photo of the details view
tells what it looks like: `BMW scene: ...` and `BMW lines: ...` above the
road, `BMW lanes ...` and `BMW users ...` in the bottom right corner.

**Road users, from 0.5.1.** BMW's list and the camera's list are merged. A
road user both have stays the camera's box, which knows brake lights and
indicators, and takes BMW's highlight. One only BMW has is drawn as a vehicle
of its own, in violet in the details view: a car, van, truck, bus or motorbike
in the size BMW gives. That is how a vehicle beside your car, which the front
camera cannot see, gets into the picture. Assumed for this:

- BMW's position is the middle of the road user, in metres.
- BMW's road is drawn straight, so the bend of your lane is added back.

### Distances, from 0.8.2

Up to 0.8.1 the number over the road user ahead was the camera's number as
sent, labelled metres. The owner's report from the car (2026-12-01): a car
shown as 10 m away is about that many feet away.

**What the photos show.** Three earlier photos have the app's number and the
vehicle itself, through the windscreen, in one picture:

| Photo | App's number | The vehicle in the photo |
|---|---|---|
| 2026-11-28, standing behind an SUV at a junction | 11 | its tail takes a fifth of the picture's width: about 4 m between the bumpers |
| 2026-12-01, standing behind a van | 14 | about 5 to 6 m between the bumpers |
| 2026-11-28, a car crossing ahead at a junction | 30 | small in the picture: 30 m away or more |

So the number is not feet: the crossing car would have been 9 m away and a
third of the picture wide. And it is not the gap. It fits **metres counted
from the middle of the car's rear axle to the middle of the road user**: on
the test car 4.1 m from the axle to the nose (a wheelbase of 3.21 m and about
0.9 m of front overhang), plus half the other vehicle's length. The gaps are
judged from the photos by the size of the vehicles and an assumed lens, good
to about a metre and a half. No number of the camera's list itself has been
photographed. The interface catalog fits: the form of the list this car sends
has no member that names the point of the road user its position refers to.

**What 0.8.2 does.**

- **The number shown is the gap:** from the car's nose to the nearest part of
  the road user. That is the number sent, less the 4.1 m, less half the road
  user's extent along the road.
- **The picture uses the same zero.** Every road user from the camera's list
  stands 3.5 m nearer the own car than before.
- **Feet where the car counts in miles.** Where the car's sign recognition
  gives its unit as mph, distances over road users are in feet (`70 ft`);
  otherwise in metres.
  Above 60 ft the number over the car ahead moves in steps of 5.
- The time gap (`gap 1.6 s`) is made of the gap, no longer of the number sent.
- The details view's small print has the number as sent beside the gap, with
  the cruise control's own distance and the older "vehicle ahead" signal:
  `ahead as sent: 27.5, long 4.5 | gap 21.14 m | cruise control 21.2 | older
  signal 28`. **One photo of the details view while standing behind a car at a
  distance you know settles the zero point.**

Not changed: BMW's own scene. Where its distances count from is not known,
and its road users are now drawn only beside and behind the car (see below).
The scale marks at the left edge of the details view stay in metres.

### Distance marks, from 0.9.4

The owner's report (2026-12-02): the picture says 70 ft and it looks like
20 ft.

**The label and the picture agree; the picture is hard to read.** The drive
view is to scale, but it is seen from 21 m behind the car and 5.4 m above
it, so the road ahead is strongly foreshortened. Your own car, 5.3 m long,
is 104 pixels long in the picture. A gap of 70 ft (21 m, four car lengths)
is 168 pixels: it looks like a car length and a half. Nothing in the
picture gave the scale, so the eye read it as 20 to 25 ft.

Moving the viewpoint does not cure it. With the horizon in the picture and
your car at the bottom, how the road is spread over the picture's height
depends only on how far behind the car the viewpoint is. Nearer, the far
road is squeezed into a few lines; farther, the cars hide one another. The
display is 1600 by 520: there is little height to spread a road over.

**So the road carries its own scale.** In your own lane there is a tick at
each side every 50 ft, with the number right of the lane, and a shorter tick
halfway between. Where the car counts in kilometres the marks are every
20 m. They are in the same unit and count from the same point (the car's
nose) as the number over the road user ahead: a car labelled `70 ft` stands
between the marks for 50 and 100. They end where they would run into one
another, or into fog.

To switch them off: Settings, "Distance marks on the road ahead, in the
car's lane".

![The drive view without distance marks](preview/scene-no-marks.png)

**If the 70 ft was on the car and not in these pictures,** the zero point
above is wrong for that case, and marks do not cure that. The details view's
small print has the number as the camera sent it beside the gap shown; one
photo of it, standing behind a car at a distance you know, settles it.

### Distances measured against the car's speed, from 0.9.7

The owner's report (2026-12-04): the distances are still double, also judged
by the distance marks. That is the third report that road users are nearer
than shown: "10 m is about that many feet" (0.8.1), "70 ft and it is like
20 ft" (0.9.3), and now about half.

**What was checked.** The app's sums from the camera's number to the number
on the picture: the number sent, less 4.1 m, less half the road user's
length, times 3.28 for feet. Nothing in it doubles anything. The marks and
the road users are drawn with the same sums, so they agree with one another
whatever the camera's number means. The memory between pictures lags a road
user by about a fifth of a second, which is a metre or two when closing
fast, not a factor of two. The interface catalog gives the number as a plain
decimal with no scale.

**So what is left is what the camera's number counts in,** and that has only
ever been judged from the three photos above. Two of them are of vehicles
4 to 6 m away, where "metres from the rear axle", "half the number" and
"feet" all come to within a metre of one another. They differ at range,
which is where the reports are from. The third photo, of the crossing car,
speaks for metres; it is one photo, of a car whose distance was guessed from
its size.

**The app measures it.** The car carries one ruler: its own speed. A road
user that stands still comes towards the car exactly as fast as the car
drives. For every road user the camera itself calls parked or stopped, the
app compares how far the camera's number fell with how far the car drove in
the same time:

    scale = fall of the camera's number / metres driven

1 means the camera counts in metres. 2 means its number is twice the metres.
3.28 would be feet. Each 10 m driven towards one such road user is one
sample. The scale is the middle one of the last 60 samples, and the app is
sure of it once there are 12 samples from 5 different road users that agree
(the middle half of them within a quarter of the value). A drive past a row
of parked cars is enough.

| What is used | When |
|---|---|
| the car's speed | BMW's own scene's, between 4 and 70 m/s (9 to 157 mph) |
| the road user | called parked or stopped by the camera, measured and not guessed by it, not crossing, its number between 7 and 120, within 9 to the side |
| a sample | 10 m driven and 0.7 s; thrown away below 0.3 or above 5.5 |
| a jump of the number that driving does not explain | the stretch starts again: it is another road user under the same name |

**What the picture does with it.**

- **Until the app is sure, nothing changes:** the picture is that of 0.9.6.
- **A scale within 0.15 of 1 is 1:** the camera counts in metres, and the
  reading of 0.8.2 stays.
- **Another scale, between 0.4 and 4, is applied:** every road user from the
  camera's list is drawn, and labelled, at

      gap = 4.75 m + (number sent - 12.5) / scale

  The two near photos fix the zero: a road user sent as 12.5 stands 4.75 m
  from the car's nose, whatever the scale. With a scale of 2 that is half
  the number less 1.5 m: sent as 11, 4 m; as 14, 5.5 m; as 40, 18.5 m, where
  0.9.6 shows 33.7 m for a car 4.5 m long.
- **The scale is kept for the next drive,** and replaced when a later drive
  is sure of another.
- Only the distance ahead is changed. How far to the side a road user
  stands is drawn as sent.

![The drive view with the camera's number halved](preview/scene-halved.png)

The same moment as the first picture of this guide, with a scale of 2: the
car ahead is labelled 40 ft and stands short of the mark for 50, where it
was 70 ft before.

**The small print says what it found.** In the details view:
`distances: measured on this drive, the camera's number divided by 2.04` and
`the camera's number falls 2.04 for each metre driven towards a parked or
stopped road user (31 samples, 9 road users)`; before that, `not measured
yet: as the camera sends them`, and the count so far with `not sure yet`.
The row `ahead as sent` shows the number sent beside the gap, with
`(number / 2.04)` where a scale is applied. **A photo of the details view
after a drive past parked cars answers the question for good.**

**By hand.** Settings, "Distances to road users":

| Choice | Does |
|---|---|
| Measured by the app (against the car's speed) | the above. The default |
| As the camera sends them | the picture of 0.9.6, whatever was measured |
| Half of what the camera sends | a scale of 2, at once |
| A third of it (as if the camera counted in feet) | a scale of 3.28, at once |

The measuring goes on under every choice, and the small print shows it.

**What this rests on, and what has not been seen.** None of it has run on a
car. The thresholds are first choices. It needs BMW's scene to send the
car's speed, in metres a second (one earlier reading on the car has that
speed 7 in 100 low against the map's lengths, which would make a measured
scale 7 in 100 high). It needs the camera to call parked and stopped road
users that, and to keep one name for one road user while it nears. A bend
shortens the distance ahead faster than the car drives; such samples are
outvoted, not recognised. And it finds a scale, not a zero: if the camera's
number is off by a fixed amount instead, the scale comes out as 1, nothing
changes, and the photo of the details view is still the way to find it.

### Ghost cars, from 0.8.0

On the test car 0.7.0 showed cars that were not there, in the car's own lane:
one came out of the own car and moved slowly ahead, another split off from the
car in front and dropped back towards the own car.

**The likely cause, read from BMW's program, not seen in a recording:** BMW's
scene is a picture for its own view, not a measurement. The program that makes
it (`SAbController`) has settings that squeeze distances so that far road
users fit the view (`xCompressionEnabled`, `xCompressionLogFactor`,
`viewingDistanceCompressionCurve`), that carry a lost road user on by
prediction (`predictLostObjects`), and that pull the one followed into the own
lane. Put beside the camera's list as it is, the same vehicle stands twice:
where the camera sees it, and nearer in the same lane, moving at another
pace. Up to 0.7.0 the two were taken as one only while they were within a
third (to keep a pair: half) of the distance of each other, so a far car's
squeezed twin broke away as a second car.

What 0.8.0 does, in both views:

- **A road user of BMW's is the camera's one** when it is in the same lane
  (within 1.6 m sideways, both measured from the road's line, so a bend does
  not pull them apart) and stands where squeezing could have put it: no more
  than 6 m beyond the camera's, and nearer by no more than 6 m plus, beyond
  the first 10 m, what squeezing down to three tenths of the distance would
  make. Where several fit, the best fit is paired first.
- **In your own lane nothing of BMW's is put in front of a road user the
  camera reports there**, beyond the 10 m right in front of the car that the
  camera cannot see: the camera would have seen it. Only in your own lane:
  beside it the camera can miss a vehicle, and hiding real traffic would be
  the worse mistake.
- **A road user only BMW has is drawn where the camera would measure it.**
  Every pair shows how BMW's distance compares with the camera's; the app
  keeps one factor for each 10 m of BMW's distance and applies it. Without a
  pair yet, BMW's distance is used as sent.
- **BMW's own word on the lane decides sideways.** BMW names the lane each of
  its road users is in. Where its sideways number puts one well outside that
  lane and fits as a distance from that lane's middle, it is read that way,
  so that one BMW has in the next lane is not drawn in yours.

**0.8.0 did not cure it.** The owner's report from the car on 2026-12-01: the
ghost car comes out of the own car, or splits off another car, and moves more
slowly than the real one; and the faster the own car goes, the more a car
splits in two. That is what one vehicle in two lists looks like when the two
do not agree on its distance, by more than the rules above allowed, and most
of all where 0.8.0 still drew BMW's road users: within 10 m of the car. (The
camera's own numbers also count from another point than this app had assumed;
see [Distances](#distances-from-082).) How BMW's distances relate to the
camera's on this car has still not been photographed, so no rule about how
far the two may disagree is trusted any more.

**What 0.8.2 does instead: ahead of the car, only the camera's list is
drawn.** The two lists are no longer mixed where both can see. This replaces
the second and third rule above.

- **Beside and behind the car, where the camera cannot see, BMW's list is
  drawn:** a road user only BMW has, up to 5 m ahead in BMW's own count, and
  not in your own lane in front of the car's middle.
- **In your own lane ahead, BMW's is drawn only once the camera has had no
  road user there for two seconds.** With nothing of the camera's in the lane
  there is nothing to draw twice, and the car the cruise control follows by
  radar is still shown when the camera loses it.
- **While the camera's list is silent altogether** (three seconds without
  it), BMW's list is drawn whole.
- A pair of the two lists now only hands BMW's highlight and BMW's speed to
  the camera's road user. The factors for BMW's distances are gone.

The details view's small print counts how BMW's list was used: `BMW road
users: 2 the camera has too, 1 drawn from BMW alone, 1 ahead not drawn`.

What it can cost: a vehicle ahead that only BMW's list has is not drawn. That
is one the radar sees and the camera does not, in another lane, or in your
lane in front of the one the camera reports.

**Speeds, from 0.5.1.** The label over a moving road user gives its speed after
its distance (`69 ft, 28 mph`), in the units of the signs once a sign was seen.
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
- Where the camera's list counts from: the middle of the rear axle, to the
  middle of the road user. Judged from three photos, good to about a metre
  and a half (see "Distances, from 0.8.2"). Whether its number is metres at
  all is what 0.9.7 measures on the road. For the lane lines and for BMW's
  scene the zero point is not known; they are drawn as before.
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

From 0.6.0 the app also reads what the navigation knows about the road. Each
service is optional. On the test car (0.7.0, 2026-11-30) `MapData` and
`CurrentLinkInfo` reached the app; with 0.8.0 (2026-12-01) so did the lane row
of `Guidance`, whose arrows were on the road in one photo. The values of
`Guidance` and the road pieces have not been photographed.

| Service | What is read | What it is used for |
|---|---|---|
| `CurrentLinkInfo` (`0xFB23`) | the type of the road you are on: one-way or two-way, divided or not, urban, motorway, slip road | the rules of the drive view (above) |
| `Guidance` (`0xFB1A`), five fields | the road's name, the next junction and its distance, whether you are on a mapped road, whether route guidance runs, the lane arrows before a turn | name and junction on the drive view; the rest on its list page |
| `MapData` (`0xFB16`), field `mpp` | the most probable path: the road you are expected to take, as a chain of map links | asked about, and drawn from (below) |
| `RoadOutputAssistedDrivingView` (`0x31AE`) | the road as connected lane pieces, which the assistance computer of newer cars sends | counted and shown as sent; nothing is drawn from it before it has been seen |

**The one question the app asks.** Everything else it only listens to. The
head unit runs a program, `mapdataservice`, whose package describes it as an
API for apps "to access MPP Structure and attributes". The path arrives by
itself; what the map holds for a link has to be asked for
(`getDataAttributesForLinks`). A link is one stretch of road between two
junctions. The app asks about the first eight links of the path, four in one
question, at most one question in three seconds, each link in the direction
you drive it. Each link is asked about once and the answer is kept, so a car
that drives on only asks about the links that have newly come into the path.
A link that brought nothing is asked about again after half a minute. After
nine unanswered questions the app gives up.

That call reads from the navigation's map. It changes nothing, and it goes to
the head unit's own program, not to the car. The service's other method,
`configureMpp`, would change how the service works for everything that uses it
and is never called. To switch the question off: Settings, "Ask the map service
for the road ahead".

The answers are listed on the `MapData` page like any other value, and the
details view's small print says how the asking went.

### What the map gives, from 0.8.0

**Nine things, and a lane count is not one of them.**

| Number | What | Used for |
|---|---|---|
| 1 | the kind of street: one-way or two-way, divided or not, urban, motorway, slip road | no oncoming traffic on this stretch; a divider |
| 2 | the road class | shown as sent |
| 3 | the direction of travel: one way or both | no oncoming traffic on this stretch |
| 4, 5 | the average speed, by the map and with traffic | shown as sent |
| 6 | the speed limit | shown as sent (its unit is not known) |
| 7 | the shape points | the road's course beyond the camera's reach |
| 8 | a dangerous curve | named on the Map page |
| 9 | a traffic light | named on the Map page |

How that is known:

- **From the program.** `mapdataservice` (firmware 21-07) puts the number an
  app sends through a table of nine entries before it looks anything up, and
  takes every other number as "invalid". Its own, longer list of some 35
  attributes, which includes the number of lanes, lane types and lane
  connections, is what it gets from the navigation inside the head unit; the
  interface for apps passes on nine of them.
- **From the test car, 2026-11-30.** 0.7.0 asked the link the car was on for
  the numbers 1 to 35 and got 1 2 3 4 5 6 7 9. For the numbers it then asked
  about on every link (12 to 31, taken from the longer list) it got nothing:
  712 questions, 712 answers, no value. The path itself arrived: 52 links,
  3.2 km.

So versions 0.6.0 to 0.7.0 asked the wrong numbers, and what 0.7.0 promised
from the map (the lanes against, missing lanes your way) cannot be had from
this service. The lanes come from the car: see [Lanes](#lanes-from-080).

What is drawn from the map:

- **The road beyond the camera's reach.** From where the camera's lines end,
  the road follows the map's line, up to 240 m ahead, so a bend shows before
  the camera sees it. Up to 0.9.2 the map's line was drawn only after it had
  turned as the camera's lines do for more than half a second. From 0.9.3 it
  is drawn at once, and from the car itself where the camera sees no line;
  the camera overrides it where it sees at least 25 m of line that turn
  otherwise for 1.2 seconds, and the road then ends where the camera's does.
- **A divider**, where the map says the two directions are kept apart and the
  car's own data shows where your side of the road ends towards the traffic
  against: a yellow or double line at the edge of its last lane there, or the
  car being sure (under 0.2) that no lane lies beyond it. Without such a sign
  nothing is drawn: there may be more lanes than the car reports.

What the app has to work out, and how it checks itself:

- **The unit of the lengths.** The interface gives whole numbers without a
  unit. The app reads the unit off the shape points (a link's length against
  the length of its line), else off the path's total, which the service keeps
  at 3 km or more. On the test car the path's total fitted centimetres.
- **Where on the path the car is.** The path names links, not a place on
  them. The app counts the distance driven since the path's first link last
  changed, at the speed BMW's scene reports. On the test car that count came
  to 0.93 of the map's lengths; after three links the app sets its count
  right by that much. A speed sent in km/h would show the same way and is
  allowed for. Until the first link change the place is not known, and the
  map's line is not drawn. When the count runs 40 m past the link's end, or
  no speed arrives, the place counts as unknown again.
- **The navigation's "offset" is not that place.** On the test car it stood
  at 163.894 while the car was 75 m into a stretch of 164 m. It looks like
  the point where the link was entered, in metres. It is shown as sent and
  not used.
- **Which side the traffic against is on.** The left, until the car reports a
  lane against on the right.

**No value of an answer has been seen yet**: 0.7.0 showed only that numbers
1 to 7 and 9 came back, not what they held. How each value is written is read
from the interface catalog. The Map page shows all nine as sent.

To switch the drawing off: Settings, "Draw the road's course ahead and a
divider from the map" (it said "line" up to 0.9.1). The asking and the Map
page go on.

![The same moment without the map](preview/scene-no-map.png)

### The Map page

![Map page](preview/map.png)

"Next" from the scene. It says in words whether the map service answers, how
long the path is and where on it the car is taken to be, the kind of road you
are on, and the stretches ahead. Below that is everything the map sent about
this stretch, number by number, with its marks. **One photo of this page from
a car shows how the nine values are written**, which is the evidence still
missing. The page shows no coordinates and no link numbers.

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

## The downloaded map (OpenStreetMap), from 0.9.0

**Why.** The car reports its own lane and two on each side. The navigation's
lane row is there only while route guidance shows it. BMW's map service gives
an app nine things about a road, and the lane count is not one of them. The
lane counts are in OpenStreetMap, for any road and without a route, where
someone has mapped them.

**What it adds to the picture.**

- **Lanes.** From 0.9.3 the map's lanes for the road you are on are the road
  that is drawn: the lanes your way, the lanes against, a middle lane. The
  camera places them and overrides them only when it is sure of something
  else (see [The map first](#the-map-first-from-093)). Up to 0.9.2 the map's
  lanes your way were added to the camera's, as a lane row, where the count
  fitted what the car saw.
- **Arrows.** Where the map has the arrows of the lanes, they are on the road
  and on the plate at the top left, as with the navigation's row; the rows of
  the next stretches with arrows are stacked above. Lanes without any arrow
  are no plate.
- **Side roads.** Where a road joins, a piece of road surface leaves the
  road's edge in the direction the map has it leave in.
- **Traffic lights and signs.** A signal head, a stop sign or a give-way sign
  on a post at the road's right edge, at the distance the map has it. The
  colour of the light the camera follows is shown on the nearest light ahead.
  A sign is drawn only if it stands on your road and is for your direction.
- While route guidance shows its own lane row, that row is used and the map's
  is not.

![The drive view with a downloaded map: a lane row without a route, a side road, a traffic light and a stop sign](preview/scene-map-data.png)

The picture uses an invented town. The three lanes your way are where the
(invented) camera measures them. Of the three against, the nearest is the one
the car reports; the two beyond it are the map's.

**How it works.** The app needs the course of the road ahead: a row of
places, from the car onwards. There are two ways to it.

1. **The navigation's.** The map service's path with its shape points (see
   "The navigation and the map"). The downloaded map's roads are laid onto
   it: a road of the map is the path's where it runs beside it (within 14 m)
   in its direction, and best where it is the road the path was on a moment
   ago. A one-way road is never taken against its direction, so the other
   carriageway is not mistaken for yours. The car's place on the path gives
   "here" and the distances ahead.
2. **The app's own, from 0.9.2**, where the navigation sends no course (as on
   the test car, standing, on 2026-12-01). The car's position and the
   direction it drives in (see
   [Where the car is](#where-the-car-is-from-092)) say which road of the
   downloaded map the car is on: the nearest within 30 m that runs the car's
   way, within about 35 degrees, and is not a one-way against it. The app
   follows that road ahead for up to 2.6 km. Where a road ends in others it
   goes on along the one that leaves straightest, and takes a road of the
   same class before a smaller one. It stops where every way on is a turn of
   more than about 50 degrees, at a roundabout, or where the map on the head
   unit ends. The road is worked out once a second; between two positions the
   car's place is carried on at the car's speed.

**The app's own course is a guess at every fork.** It is right for as long as
the car stays on the road it is on. It is not a route: the app cannot know
where you will turn. When the car does turn off, its position leaves the
course (more than 25 m beside it, or pointing more than about 70 degrees away
from it) and the road is worked out anew from where the car now is. What is
drawn far ahead (a traffic light, a side road, a lane row) is on the road the
car would be on if it went straight on.

The navigation's course is used whenever it is there, and the app's own only
where it is not.

**What it needs from the car.** For the first way: the path's shape points in
the assumed form (not seen on a car yet; on 2026-12-01 none arrived with the
car standing), and the car's place on the path, which the app knows only once
the next stretch of the path has begun. For the second: a position from one
of the position services, and, for the direction, a car that has moved some
metres. The Map data page says whether each is there.

![The drive view with the road worked out from the map](preview/scene-own-road.png)

### The map first, from 0.9.3

Up to 0.9.2 the lanes in the picture were the camera's. The downloaded map
added to them only where its count fitted what the camera saw, and on a road
without painted lines, where the camera reports no lane, nothing of the road
was drawn. The owner asked for the reverse on 2026-12-02: the map is the
default, and the camera overrides it only when it is sure that it sees
something else.

**The map is the road that is drawn.** For the stretch the car is on, the
downloaded map gives the lanes your way, the lanes against, and any lane
between the two directions (a middle lane for turning). Those are the lanes of
the picture. A one-way road has none against.

**The camera keeps what no map has:**

- **where the lanes are.** The map has a count, not a shape. Your own lane
  and each lane the car reports beside it are drawn where the camera measures
  them, with the lines it sees. The map's other lanes lie beside those at the
  usual width.
- **which of the lanes the car is in** (below).
- the look of every line it sees, every road user, and the colour of the
  light.

**A road without paint.** The camera reports no line and no lane; the map has
the road. The road is drawn from the map with the car in the middle of its
lane, and the road users the camera sees stand on it.

![A road without paint, drawn from the map](preview/scene-no-paint.png)

The same moment with the map first switched off, which is the picture up to
0.9.2:

![The same moment with the map first switched off](preview/scene-no-paint-off.png)

Both pictures use invented values and an invented road.

**Where the map gives no lane count** (most small roads: see "What it can and
cannot know"), the usual stands in: one lane each way, two on a motorway, one
on any other one-way road. Such a road is drawn with its two edges and no line
between the lanes, because nothing says a line is painted there. A line the
camera does see is drawn. And since the map then says nothing that could be
contradicted, every further lane the car reports is drawn at once.

**When the camera overrides the map.** Three things count as seeing something
else, and only where the map states a count:

1. more lanes your way than the map has;
2. the road's end on both sides of fewer lanes than the map has. An end is a
   yellow or double line, the road's edge, a lane against or a hard shoulder;
3. a lane against on a road the map has as one-way.

The camera has to be sure: every lane the car reports beside its own must
carry a certainty of 0.7 or more (the car sends one for each, from 0 to 1).
And it has to stay so for a second and a half. Then the camera's lanes are
drawn, as up to 0.9.2. The map's lanes return once the two have agreed again
for a second.

**Seeing fewer lanes is not seeing something else.** The camera's lines reach
one lane to each side, and a lorry or a worn line hides more. Where the map
has three lanes and the camera makes out one, three are drawn. The same holds
where the car is merely sure that no lane lies beside it: that is not the
road's end.

**Which lane the car is in.** The map cannot say. The app takes, in this
order: the navigation's lane row, where it has as many lanes as the map; the
side on which the camera sees your side of the road end; the lanes the car
reports beside its own, where they leave one place only; the side on which
the car is sure no lane lies; the lane the car was last placed in, moved by
one when the camera's own lane jumps sideways by a lane's width (a lane
change); and with none of these, the lane furthest from the traffic against.
The last is a guess, and the small print calls it "taken to be".

**The course of the road.** The map's course is drawn from the first moment,
from where the camera's lines end; up to 0.9.2 it had to agree with the camera
for half a second first. Where the camera sees no line, the course is the
map's from the car itself, so a bend on a road without paint is drawn. The
camera overrides the course when it sees at least 25 m of line and those
lines turn otherwise than the map's course for 1.2 seconds; the road then
ends where the camera's does. This holds for the navigation's course and for
the app's own alike.

**A lane row adds no lane any more.** Where the map's lanes are the road, a
lane row (the navigation's, or the map's own) only gives them its arrows, and
only where it has as many lanes as the map has here. A row with another count
is taken to describe the road further on: it stays on the plate, and no arrow
of it is on the road.

**What the details view says.** Its small print names where the road is from:

![The details view, the road from the map](preview/details-map-road.png)

- `road from the map: 3 lanes your way, 3 against`, then `car in lane 2 of 3
  from the left, by the road's end on the left`;
- `no lines seen: the car is taken to be in the middle of its lane`;
- `the map stays for now: the camera sees 3 lanes your way, the map has 2`
  while the camera has not been sure for long enough, and `the map stays
  (camera not sure): ...` while the car's certainty is too low;
- `road from the camera: the camera sees 3 lanes your way, the map has 2`
  once it has overridden the map, as here with an invented map that has two
  lanes where the invented camera is sure of three:

![The details view, the camera has overridden the map](preview/details-camera-sure.png)

**To switch it off:** Settings, "Draw the road from the downloaded map first
(the camera overrides it only when it is sure)". The camera's lanes are then
the road and the map adds to them, as up to 0.9.2. The Map data page's row
"On it" says which of the two is in force.

**What this rests on, and none of it seen on a car.** That the map has the
right road for where the car is: on the wrong one (a service road close
beside yours) the wrong lanes are drawn until the camera is sure of something
else, which on a road without paint it never is. That the map's count is
current. That the car sends a certainty with each lane beside its own in the
form assumed. The 0.7, the second and a half, the second, the 25 m and the
1.2 seconds are this app's first choices and have not been tuned on a road.
Without lines the car's place across its lane is not known: the road users
are where the camera has them, the road's edges are where a lane of the usual
width puts them.

### The map only, from 0.9.4

The owner asked for it on 2026-12-02: a setting to take all road data from
the downloaded map, and to use the camera only for which lane the car is in
and where the objects and cars are.

**Settings, "Road from the downloaded map only (the camera only finds the
car's lane and the road users)".** Off unless you switch it on.

![The drive view with the map only](preview/scene-map-only.png)

Invented values and an invented road, as in every picture here.

**From the map, and from nothing else:**

- **every lane:** how many your way, how many against, a lane between the
  directions. All are 3.5 m wide. None is the camera's, also not your own.
- **the road's course:** its bends are the map's from the car itself. What
  the camera's lines say about the bend is not used.
- side roads, traffic lights and signs along it, and the lane row with its
  arrows.

**Lines by rule.** The map does not record paint, so the lines are the ones
such a road usually has: solid at the road's two edges, dashed between two
lanes the same way, solid between the directions. Where the car counts in
miles and traffic drives on the right, the line between the directions is a
double yellow one, a lane between the directions has a yellow line on each
side, and a one-way road's left edge is yellow. Where the map gives no lane
count, the road has its two edges and no line between, as in 0.9.3. **A line
drawn this way is not a line the camera saw.**

**From the camera:**

- **which of the map's lanes the car is in,** found as with the map first:
  the navigation's lane row, the side where your side of the road ends, the
  lanes the car reports beside its own, the lane it was in before, and with
  none of these the lane furthest from the traffic against;
- **where in that lane the car stands,** and at what angle;
- **every road user,** where the camera has it; the colour of the traffic
  light; line warnings.

**Nothing overrides the map.** With the map first, a camera that is sure of
more lanes takes over after a second and a half. With the map only it never
does. What it sees is named in the details view's small print and not drawn:

![The details view with the map only](preview/details-map-only.png)

- `map only (a setting): 2 lanes your way, 2 against`;
- `not used (map only): the camera sees 3 lanes your way, the map has 2`.

Also not drawn with the map only: a hard shoulder the car reports, a divider
the navigation's map reports, and road under a vehicle that stands outside
every lane.

**Where the map has no road for the place, no road is drawn.** That is the
case before a map is fetched, outside the fetched squares, and while the
car's position is not known. The road users are still drawn, and the picture
says why the road is missing:

![The map only, where the map has no road](preview/scene-map-only-none.png)

**The setting takes three others with it.** "Draw the road from the
downloaded map first", "Draw lanes, side roads, lights and signs from the
downloaded map" and the drawing of the road's course ahead count as on while
it is on, whatever they are set to. The road ahead is then worked out from
the downloaded map, and the navigation's course is used only where the
downloaded map has none.

**What it costs, none of it seen on a car:**

- **The road is as right as the map.** A wrong count, a road rebuilt since,
  or the app taking the car to be on the road beside yours: the wrong road
  is drawn and nothing corrects it.
- **Road users can stand beside their lane.** They are where the camera sees
  them; the lanes are where the map and a width of 3.5 m put them. On a road
  with wider or narrower lanes the two drift apart towards the outer lanes,
  and in a bend the map's course and the real one differ by as much as the
  map and the car's heading are off.
- **The lines are a rule.** A passing zone, a turn lane's solid line, a road
  with no centre line: the picture shows the usual instead.
- The yellow lines are drawn where the car counts in miles and traffic
  against is on the left, which is meant to be the United States. Elsewhere
  every line is white, also where a country paints some yellow.

### Getting the map

The map is fetched from OpenStreetMap's public query server
(`overpass-api.de`) in squares of 0.05 degrees, about 5.5 by 4 km, one request
a square. No key and no account.

1. The head unit needs the Store's internet uplink (a phone's hotspot will
   do). Other apps of this repository use the same.
2. **Settings > Allow map downloads from OpenStreetMap.** Off by default.
   Without it the app never opens a connection. Settings is a tab at the top
   of the screen, beside the app's name (see [Buttons](#buttons)); it needs
   0.9.1.
3. Open the **Map data** page (Next, twice, from the scene) and press **Get
   map**. That is the button called "More rows" on every other page; it
   carries this name while the Map data page shows, and is "Stop" while a
   download runs. The 12 nearest squares that are not on the head unit yet
   are fetched, the car's own first. Press again for the next 12, up to about
   50 km across. From 0.9.2 this works with the car standing: the app needs
   to know where the car is, which it has from a position service or from
   the navigation's course of the road, whichever is there. The page says
   which, and says so when neither is.
4. **Settings > Also fetch new map squares while driving** (off by default)
   fetches the squares the road leads into as you go.
5. **Settings > Fetch the map for 100 miles round the car** (from 0.9.7, off
   by default): see below.
6. **Settings > Car parks from the map, for the squares near the car** (from
   0.9.8, on by default; like everything here it fetches nothing without
   "Allow map downloads"): see [Car parks](#car-parks-from-098).
7. **Settings > Room the map may take on the head unit** (from 0.9.8: 16, 32,
   64 or 80 MB; 64 unless you choose): see
   [The map's room](#the-maps-room-on-the-head-unit-from-098).

A square is about 180 KB on the way in and about 50 KB on the head unit (a
suburban square, measured). The public server is shared: a square has taken
between a few seconds and 40 seconds, and it sometimes answers with an error
when it is overloaded (the app then tries that square again later). On the
Map data page **Remove map** (the button called "Live only" elsewhere),
pressed twice, removes the downloaded map.

**The map for 100 miles round the car, from 0.9.7.** The owner asked for it
on 2026-12-04. It is a setting, off by default, and needs "Allow map
downloads" as every download does. Switched on, it runs by itself whenever
the app runs and knows where the car is: every square whose middle lies
within 100 miles (161 km) of the car's square, the nearest first. It goes on
where it stopped, on the next drive too: a square that is on the head unit
is not fetched again.

| | |
|---|---|
| Squares | about 3400 at the latitude of Madrid or Denver (fewer near the equator, more further north) |
| Questions to the server | about 400: nine squares (a block of three by three, on a fixed grid) are asked for in one, where up to 0.9.6 every square was a question of its own |
| One block, measured | the middle of a large city in Ohio, far from the test car (2026-12-04, from the build PC): 13350 roads, lights and signs, 1.6 MB on the way in, 10 MB unpacked, 427 KB kept (26 to 77 KB a square); the server took 36 s. Of three tries that day two were refused: the server was at capacity |
| Time | 36 s a block and a pause after each would be about five hours of the app running if every block were a city's and the server always answered. It does not always: the app waits and tries again, so reckon with more, over several drives |
| Mobile data | at a city's 1.6 MB a block, about 650 MB; open country and water are a small part of that. Somewhere between 150 and 650 MB; not measured |
| On the head unit | at a city's 47 KB a square, about 160 MB; less in open country. From 0.9.8 the map keeps to the room it may take, 64 MB unless you choose otherwise and 80 at most: where the whole area does not fit, the nearest squares are kept (see [The map's room](#the-maps-room-on-the-head-unit-from-098)). 0.9.7 let the map grow to 512 MB while its package asked the head unit for 20 MB |
| In one day | no more than 300 MB from the server; it goes on the next day. The server is free and shared, and asks its users to stay well under 1 GB a day |

On the Map data page **Stop** holds it and **Get map** lets it go on.
**Remove map** holds it too, so that the head unit is not filled again at
once. When the car has moved more than two squares from where the list of
squares was made, the list is made afresh round it. When the server refuses
or cannot be reached five times running, the app waits ten minutes and tries
again. A block the server cannot answer in one, or whose answer is larger
than the app takes (8 MB packed, 32 MB unpacked), is asked for square by
square; a square that fails twice by itself is passed over until the app is
started again.

**While it runs the picture should not stutter, and that is not measured.**
An answer for nine squares is ten million letters. Reading it took 43 ms on
the build PC, and the head unit is slower, by how much is not known: the
picture may stand still for a moment when an answer arrives, every minute
or so. The rest of the work is spread out: the answer is shared out to its
squares and written one square each second.

**What the server sees** is what it saw before: which squares are asked for,
now in blocks of nine and in the order from the car outwards, which says
where the car is to within a few kilometres, as "Get map" always did. The
car's position itself is never part of a question.

Up to 0.9.1 the two buttons kept their usual names on this page, "More lines"
and "Live only". The renaming uses a function of the app kit that its own
apps use; it has not been seen on a car with this app. If the names do not
change on your car, the buttons still do these two things on this page.

**What is sent.** The request names a square of the map and the kinds of road
asked for (from 0.9.8 a second kind of request names a square and asks for its
car parks). Nothing else: not the car's place in the square, no identifier, no
value from the car. That is unchanged in 0.9.2: the car's position is used
inside the app to choose the squares and to find the road, and is never part
of a request. The server sees the head unit's internet address, as any
server does, and which squares are asked for, which says roughly where the
car is or is going. The app writes no place to its log and shows none on any
page.

**What is kept.** Drivable roads only, with their line, class, one-way,
lane counts, arrows and level; and traffic lights, stop and give-way signs.
No names, no buildings, nothing else. From 0.9.8 also the car parks of the
squares near the car: their outlines and aisles, without names. All of it
within the map's room (below); up to 0.9.7 at most 512 MB, up to 0.9.6 96 MB.

### The map's room on the head unit, from 0.9.8

The owner asked on 2026-12-04 that the app be mindful of the head unit's
space when it downloads. Looking into it showed that 0.9.7 was not.

**What is known about the room an app has.** Little, and none of it from a
car. The app kit's guide says that every app gets CPU, memory and disk limits
from the `oapAppSettings` of its `package.json`. The kit writes
`maxDiskUsage` there: 20 MB (20971520) unless the app asks for another
figure. Every app runs as a user of its own, and the head unit's software
carries the usual Linux tool for limits per user. Whether the limit is
enforced, what happens at it (most likely a write fails), and whether a
larger figure is accepted, has not been seen. One of the kit's own apps asks
for 100 MB (104857600), so that figure has been shipped before.

**What 0.9.7 did.** Its package asked for the kit's usual 20 MB, and the app
let the map grow to 512 MB. If the head unit holds an app to what its package
asks for, the 100-mile download of 0.9.7 stops at about 20 MB with "writing
failed" on the Map data page. That is harmless (the app stops the download
and keeps what is written), but the download cannot finish. If the head unit
does not hold apps to that figure, 0.9.7 would take up to 512 MB of the head
unit's storage, which is not mindful either.

**What 0.9.8 does.**

| | |
|---|---|
| The package asks for | 100 MB (`maxDiskUsage` in `app.json`): the one figure above 20 MB known to have been shipped |
| Left alone of it | 16 MB. The installed app is 2.5 MB, its log is kept to about half a MB, its settings are a few KB; the rest is margin |
| The map may take | what you choose in **Settings > Room the map may take on the head unit**: 16, 32, 64 or 80 MB; 64 unless you choose. Never more than the package's figure less the 16 MB, whatever that figure is on the car: the app reads it from its installed package |
| When a square does not fit | squares further from the car than it are removed, the furthest first, each with its car parks. When none is further, it is not written and the download ends there: "the room for the map is used up" on the Map data page, which is not an error |
| So | the map on the head unit is always the squares nearest the car that fit |
| The room made smaller | within a minute the furthest squares are removed until the rest fits |
| Left-overs | a file left half written by an app that was stopped is removed at the next start |

**For the map for 100 miles this means:** in open country all of it fits. In
a built-up region it does not. At a city's 47 KB a square throughout, 64 MB
is about 1400 squares, the nearest 64 miles or so; 80 MB is about 1700, 71
miles. A real region is not city throughout, so the map reaches further than
that; how far is not measured. A question to the server is for a box of nine
squares, so a few squares beyond the 100 miles come with it and count too.
When the room is used up the download stops and the page says "as much as
fits is here, the nearest squares". It goes on when the car has moved on
(far squares behind go, near ones ahead come), when the room is made larger,
or when "Get map" is pressed.

**What the app cannot do** is ask the head unit how much room is free: the
head unit's Node (8.16) has no call for it. So the app counts its own files
and keeps to its own figure. When the head unit refuses a write all the same,
the download stops and the page says "writing failed", as before.

**Not verified:** whether the head unit enforces the figure at all, whether
it accepts 100 MB, whether updating from 0.9.7 changes the limit of an app
that is installed already, and whether the limit counts the app's code as
well as its data. The app cannot tell what the head unit holds it to. If the
car still holds it to the old 20 MB after an update, a download stops at
about 20 MB with "writing failed" on the Map data page; removing the app and
installing it again would then be the thing to try.

### Car parks, from 0.9.8

The owner asked on 2026-12-04 whether the map can give parking lots. It can:
OpenStreetMap has the outline of a car park and the aisles driven in it, and
for some of them what kind it is, for whom, how many spaces and whether it
costs.

**Measured** (the block of nine squares in the middle of a large city used
above, 2026-12-04, from the build PC): 3956 outlines and 5264 aisles; 1.2 MB
on the way in, 7.4 MB unpacked, 38 s. Of the outlines 2513 say for whom they
are, 480 whether they cost, 238 how many spaces, 125 have a name. Also there,
and not fetched: 3847 driveways, 1078 single parking spaces, 215 garage
entrances. The app keeps 3591 outlines and 5264 aisles of it in 138 KB: 15 KB
a square, a third of what the square's roads take.

**What is fetched, and when.** A layer of its own: its own question to the
server, its own file beside the square's roads. Only for squares near the
car, never for the 100-mile area, to which it would add a third.

- **Get map** also fetches the car parks of the car's own square and the
  eight round it (about 16 by 12 km), each once its roads are on the head
  unit.
- With **Also fetch new map squares while driving** or the map for 100 miles
  switched on, the car parks of the square the car is in come by themselves,
  and those of a neighbouring square when the car is within 400 m of it.
- The two downloads take turns: there is never more than one question out.
- A square whose car parks the server will not give is tried twice and then
  left until "Get map" is pressed.
- **Settings > Car parks from the map** switches it off.

**What is kept.** The outline of each car park to about a metre, and where
the map says so its kind (surface, multi-storey, underground, on a roof,
carports, garages), for whom it is (customers, private, permit, residents,
staff, deliveries), the number of spaces and whether it costs; and the line
of each aisle with its one-way direction. No names, no operators. Not kept:
parking along a street, single spaces, driveways, and an outline of more than
400 corners.

**In the picture.** When the car's own position lies inside an outline, or
within 5 m of an aisle, the drive view draws the car park under everything
else: its ground a little lighter than the surroundings with a pale edge, its
aisles as road 6 m wide (the map gives no width), to about 80 m ahead. A line
of words at the top says what the map says of it: "Car park, 240 spaces, for
customers (from the map)". The road users are the camera's, as everywhere.

![In a car park of the downloaded map](preview/scene-car-park.png)

(Invented values: an L-shaped car park with five aisles, and cars standing on
both sides of the aisle the car is on.)

**What this is, and is not.**

- **A sketch placed by the car's position,** which is good to a few metres at
  best, and by the direction the car drives in. An aisle is six metres wide.
  So the picture shows that you are in this car park and roughly how its
  aisles run; it does not show where the car stands in it to a space. Under a
  roof or in a multi-storey car park the position is worse or gone, and
  nothing says which level the car is on.
- **Not which spaces are free,** and not the spaces at all. The camera does
  not report them to the app, and the map has single spaces only here and
  there.
- **Nothing is drawn until the direction is known,** which it is once the car
  moves; until then only the line of words shows. Where the direction comes
  from the car's movement it is wrong while reversing: the picture is then
  turned round.
- **Coverage varies.** A shop's car park in a city is usually there with its
  aisles; a small or a new one often is not. The small print of the details
  view says how many outlines and aisles lie round the car, or that the car
  is in none.
- **The outline is the map's.** One mapped wrongly is drawn wrongly. An
  outline of more than 120 corners is drawn as its edge only, and one that
  crosses itself is filled in part (2 of the 3267 tried).
- Every real car park of the measured block that has its middle inside it was
  drawn with the car in that middle, in four directions (13068 pictures): no
  failure; 203 shapes typically, 423 for one in ten, 896 at most. Whether the
  head unit's picture stays smooth with them is not known.

Nothing of this has run on a car.

### The Map data page

The first row of the page says in one sentence where things stand: no map
yet, a map but not for where the car is, waiting to learn where the car is,
or the map is in use.

| Row | Says |
|---|---|
| Internet | whether downloads are allowed, whether the uplink is there, whether the server answers |
| On the head unit | how many squares and their size; from 0.9.8 also the room the map may take, for how many squares the car parks are there, and how many far squares were removed to make room; whether the app can write to its data folder |
| Where the car is (from 0.9.2) | whether the car's position is known, from which source, how old it is, and where the direction of travel is from. Never the place itself |
| Its sources (from 0.9.2) | a word on each position source: in use, stands by, set aside, left behind, sends no position (and why), or what a source of unknown form is doing. Those that are silent or not offered are named together |
| Road ahead | whose it is: the navigation's course (with its points, its squares and whether the car's place on it is known), or the app's own from this map (how far it reaches and why it ends); or why there is none |
| Along the road | how much of the road ahead lies on roads of the map, for how much of it lanes are mapped, how many stretches have arrows |
| On it | how many side roads, traffic lights and signs the map has along the road |
| Download | what it is doing (from 0.9.7 also: asking for several squares in one question, writing an answer a square at a time), how many squares were fetched or failed, the last error; from 0.9.8 also the car parks' own download, while it runs or after it stopped |
| While driving | whether squares are fetched as you go |
| 100 miles round (from 0.9.7, in place of the row above while that setting is on) | how many of its squares are on the head unit, of how many; whether it is being fetched, is held, waits (and for what), has as much as fits (0.9.8), or is complete; how much was received today |

A photo of this page tells whether the whole chain works, standing or
driving. Up to 0.9.1 the page said "line" for the course of the road and
"This path" for the road ahead; no row of it is about lane paint.

![Map data page](preview/mapdata.png)

The same page where the navigation sends no course of the road, and the road
ahead is worked out from the map:

![Map data page, the road ahead worked out from the map](preview/mapdata-own.png)

While the map for 100 miles round the car is being fetched (0.9.7; the
numbers are invented):

![Map data page, the map for 100 miles round the car being fetched](preview/mapdata-wide.png)

With the room the map may take used up (0.9.8; the numbers are invented): the
nearest squares are on the head unit, and far ones were removed for them.

![Map data page, the map's room used up](preview/mapdata-room.png)

### What it can and cannot know

- **Lane counts are mapped on main roads mostly.** In the one real square
  looked at (a suburb), 67 of 100 main roads had a lane count, 20 of 100 had
  arrows, and side streets mostly had none. Where no count is mapped, 0.9.3
  draws the usual, one lane each way, without a line between them; a wider
  road of that kind is drawn too narrow until the car reports its other
  lanes.
- **A count, not a shape.** The map says how many lanes, not where their
  edges are. Lanes from the map are drawn at the usual width beside the ones
  the car sees, and at the usual width around the car where it sees none.
- **A count can be out of date or wrong.** From 0.9.3 it is drawn all the
  same, until the camera is sure of something else.
- **Only a total for both directions** is mapped on many two-way roads. The
  app then takes half; with an odd total it takes one lane as a middle lane
  for turning. The small print says so (`half of 4`).
- **Stop signs are patchy**, and traffic lights are mapped at the junction,
  not where the signal head stands. The post is drawn at the road's right
  edge.
- **The two maps differ by a few metres.** On a road with a service road
  close beside it, or under a bridge, the wrong road can be taken for a
  moment. The same holds for the car's own position, which is good to a few
  metres at best.
- **The app's own road ahead is a guess at every fork** (above), and it does
  not show a road that leaves straight on where yours bends away as a side
  road.
- The colour on the nearest light is the camera's, for the light the camera
  follows. That this is the nearest one the map has is assumed.

Map data (c) OpenStreetMap contributors, under the Open Database Licence.

## Where the car is, from 0.9.2

To fetch the map and to find the car's road on it, the app has to know where
the car is. Up to 0.9.1 it knew that from one thing only, the navigation's
course of the road, which the test car did not send while standing. From
0.9.2 the app listens to the head unit's position services. It only listens,
and the position does not leave the app.

**The sources, in the order they are used.** The first that holds a usable
position is the car's position. The others stand by, each is compared with
it, and the next takes over when the one in use stops.

| | Name on the page | Service and member | Id | What it is | Its form |
|---|---|---|---|---|---|
| 1 | navigation | `Positioning`, `currentLocation` | `0xFB0C` | the navigation's own position, on the road it has matched the car to | read in the head unit's software |
| 2 | satellite fix | `Positioning`, `rawPositionData` | `0xFB0C` | the satellite fix as the navigation passes it on | read in the head unit's software |
| 3 | receiver | `PositioningCAN`, `statusGpsPosition` and `statusGpsPositionExtension` | `0xB527` | the head unit's own satellite receiver, where it has one | read in the head unit's software |
| 4 | car network | `GPSData`, `GPSPositionCAN` and `GPSPositionExtendedCAN` | `0xB535` | the position another unit of the car puts on its network | read in the head unit's software |
| 5 | assistance (reckoned) | `AssistPositioning`, `deadReckoningPosition` | `0xB086` | the position feed for the driver assistance: its reckoned position | not established |
| 6 | assistance (satellite) | `AssistPositioning`, `gPSPosition` | `0xB086` | the same feed's satellite fix | not established |
| 7 | satellite unit | `GnssPositioning`, `positioning` | `0xE021` | a satellite unit's own message | not established |

Seven sources from five services. `AssistPositioning` is the app's name for
the catalog's `navigation.externalize.adasng.Positioning`. The owner asked
for four services; the fifth, `PositioningCAN`, was found while reading how
the others are written, and is the likeliest of all to be there.

**How each writes a position.** This was read in the head unit's own
software: the packages of one firmware version (21-11), on the build PC.
Nothing was read from a car, and nothing of BMW's is in this repository.

- **1 and 2** carry degrees as they are, as floating-point numbers, with a
  flag that says whether they are valid. Before the navigation has a
  position the flag is false and both numbers are 0. The navigation's own
  program fills them that way, and BMW's own app code on the head unit reads
  them that way. The satellite fix also says what kind of fix it is; it is
  used only with a fix in two dimensions or three.
- **3 and 4** carry whole numbers: thousandths of an arc second, counted from
  2^31. So 10 degrees north is 2147483648 + 36000000. A value outside the
  range that stands for 90 degrees of latitude or 180 of longitude is "no
  fix". Three places agree on this: BMW's CarPlay program, which reads the
  car network's position; the receiver's program, which writes the
  receiver's; and BMW's own app code. Their direction is one byte in steps of
  360/256 degrees that counts **turning left**, so the app turns it round
  (360 minus the value times 1.40625); 255 is "none". Their speed is in
  centimetres a second, counted from 32768.
- **5, 6 and 7** have no program in the head unit that writes or reads them,
  in any firmware version on the build PC. So nothing says how their numbers
  are scaled, and the app does not guess. It tries stated readings of them
  (for 5 and 6: the map's own measure, 360 degrees over 2^32, and
  ten-millionths of a degree; for 7: its text as NMEA sentences with a
  matching checksum, then three scales for its two numbers). A reading is
  taken as the source's form only after it has lain within 50 m of a source
  of known form **five times running, on the car itself**. Until then the
  source is counted and not used, and the page says which: "sends; fits as
  the map's measure (checked 4 of 5 times)", or "sends; not used: fits no
  form tried". With no source of known form beside it, it is never used.

**The direction the car drives in.** The road worked out from the map needs
it. For 3 and 4 the software shows which way round the direction counts, and
it is used as sent, at once, also with the car standing. For the others it
shows the unit (degrees) and not which way round. So the app holds what is
sent against how the car's position moves, and uses it once the movement has
agreed with it three times, read the usual way round or the other; the page
says "as that source sends it", with "counted the other way round" where
that is what the car showed. Until then, and from a source that sends no
direction, the direction is read off the movement itself, which needs the
car to have moved 8 m. Driving due north or south shows nothing about which
way round, as both readings agree there.

**When a source is not used.**

- Sources 1 to 4 keep their value and send it when it changes: such a value
  is good for as long as its service is there. Sources 5 to 7 send every so
  often: a message older than 5 seconds is no longer where the car is.
- A source that lies more than 500 m from the one before it, three times
  running, is set aside until it agrees again.
- A kept value that a fresher source has left 150 m behind is taken as stuck
  ("left behind"), and the fresher one is used.
- The step from one source to the next is not read as the car moving.

**Reading only.** Each of these is subscribed like every other service of
the app: notifications only. In the car's catalog `GPSData`'s fields can be
set, and `Positioning` has methods (one sets the position). The app's
manifest declares no setter and no method for them, so the interface files
the head unit makes for the app hold none to call. No getter is called
either. A test fails the build if that changes.

**Where the position goes.** Nowhere. It is used in two modules, to choose
the map squares and to find the car's road. It is on no page: the pages of
these services show counts and no values ("not shown: they say where the car
is"), and the Map data page names the source and not the place. It is in no
line of the log, and the app keeps no value of these services to show or
log. It is in no request: a download names squares of the map, each about
5 km across, as before.

**Switching it off.** Settings, "Read the car's position for the downloaded
map (stays in the app)", on by default. Off, the app takes no value of these
services, the Map data page says so, and the downloaded map works from the
navigation's course of the road only, as in 0.9.1.

**Not known until it runs on a car.**

- Whether the head unit lets this app listen to each of them. BMW's own apps
  on the head unit declare the services of 1 to 4 under the same instance
  names, and the head unit's permission lists cover them for apps: read, not
  tried.
- Which of them a 2020 750i has. The receiver (3) exists only in head units
  with their own satellite receiver, and 4 comes from another unit of the
  car. 5 to 7 are not offered by anything in the head unit.
- Whether a standing car's kept value arrives when the app subscribes. It
  should, as that is how such values work; the app does not ask for it.
- Which way round the navigation's direction counts. The app finds that out
  by itself, as above.
- Everything about 5, 6 and 7.

The Map data page's two rows "Where the car is" and "Its sources" answer
each of these in one photo.

## The list pages

- **Map:** the page after the scene: the road ahead as the navigation's map
  has it (above).
- **Map data:** the page after that: the downloaded map (above).
- **Overview:** one row per service with status, how many of its events have
  arrived, total count, rate, time since the last one, and what the test car
  did with it.
- **One page per service:** every event with its count, rate and age, then every
  value of the latest event as `name = value`. Lists show how many entries are
  filled and the first four. Long events split into parts.
- **Log:** the first value of each event is written to the app log once, and
  "Log all" writes the latest value of everything on demand. The navigation's
  values and the position services' are left out of both: they say where the
  car is.
- **The five position services (from 0.9.2)** have pages too, with counts,
  rates and ages only. Where the values would be, the page says "not shown:
  they say where the car is". The app keeps none of their values to show.
- **An answer the app asked for** (the map service's) is listed like an
  event, marked "asked for".

![Overview](preview/overview.png)

![A service page](preview/signs.png)

Also drawn with invented values.

## Buttons

| Button | Does |
|---|---|
| Scene | back to the picture; pressed there, changes between the drive view and the details view |
| Previous / Next | move through the pages: the scene, the Map page, the Map data page, the overview, one page per service |
| Overview | the list of services |
| Live only | hide services that have sent nothing. On the Map data page it is named **Remove map**: pressed twice, removes the downloaded map |
| More rows ("More lines" up to 0.9.1) | next part of a long service page. On the Map data page it is named **Get map**: fetches the map round the car; **Stop** while that runs. With the map for 100 miles switched on (0.9.7), Stop holds that download and Get map lets it go on. From 0.9.8 Get map also fetches the car parks of the squares round the car |
| Log all | write every latest value to the log |
| Settings (from 0.9.1) | opens the settings: a list of switches, each saved when changed; from 0.9.7 one of them, "Distances to road users", is a choice of four; from 0.9.8 "Room the map may take on the head unit" is another |

**Where Settings is.** The app kit puts it in one of two places. Where the
head unit's graphics renderer draws the page (the slim bar at the bottom, as
on the test car), Settings is not in the bar: it is a **tab at the top of the
screen, beside the app's name**. Touch it; or turn the controller left to the
first place, which is that tab, and press. The settings then lie over the
page, with Done at the top right. Without the renderer, Settings is the last
button of the head unit's own bar, and opens the head unit's own list screen.
This is read from the app kit's code and from its own apps, which all list
the button the same way. It has not been seen on a car with this app.

Up to 0.9.0 the button was missing and the settings could not be opened.

It does not start by itself; open it from the app menu.

## Services

27 services, 70 subscriptions and one question. "On the test car" is what a 2020 G12 750i did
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
| Navigation | CurrentLinkInfo | `0xFB23` | arrives (0.7.0 on 2026-11-30: its offset showed on the Map page) |
| Navigation | Guidance | `0xFB1A` | the lane row arrives (2026-12-01, by its arrows on the drive view); no value photographed: road name, next junction, the lane row (5 of its fields) |
| Navigation | MapData | `0xFB16` | arrives, and answers the one question (0.7.0 on 2026-11-30: a path of 52 links, 712 answers) |
| Navigation | LaneGuiding | `0xB075` | not tried yet: the lane row in the short form the head unit sends to the cluster |
| Navigation | FeedbackLaneGuiding | `0xB01B` | not tried yet: a unit's word to the navigation on the number of lanes and the car's lane |
| Position | Positioning | `0xFB0C` | not tried yet (0.9.2): the navigation's own position and the satellite fix it passes on (2 of its fields) |
| Position | PositioningCAN | `0xB527` | not tried yet (0.9.2): the head unit's own satellite receiver (2 of its fields) |
| Position | GPSData | `0xB535` | not tried yet (0.9.2): the position on the car's network (2 of its fields) |
| Position | AssistPositioning | `0xB086` | not tried yet (0.9.2): nothing in the head unit offers it |
| Position | GnssPositioning | `0xE021` | not tried yet (0.9.2): nothing in the head unit offers it |

The five of the Position group are described under
[Where the car is](#where-the-car-is-from-092). Their values are on no page.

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

**The internet, from 0.9.0.** Up to 0.8.2 the app had no way to reach the
internet. Now one module can (`mapnet.js`), for the map download only, to one
server (`overpass-api.de`), and only while "Allow map downloads from
OpenStreetMap" is on, which it is not until you turn it on. The package
carries the Store's flag for an app that may use the uplink. A test fails the
build if any other module asks for a network module, if another server's name
appears, or if a module other than the map's store writes a file.

**The car's position, from 0.9.2.** The app listens to five position
services and can set nothing in them: no setter, no method and no getter of
theirs is declared or called. The position is used inside the app only. It
is not shown, not logged and not sent, and a setting switches the reading
off. Tests fail the build if a value of these services is kept, shown or
logged, or if the manifest gains a setter or a method for them.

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
- **Five lanes from the car:** yours and two on each side, which is all it
  reports. More come from the navigation's lane row, which is there only
  while route guidance shows it. The navigation's map service gives an app no
  lane count.
- The lane row's values have not been photographed. One photo fits its lanes
  being listed from the left; how the car's lane is given is assumed. The
  lanes are drawn from it only where it fits what the car reports.
- The road's course and the divider from the map rest on values whose form
  has not been seen on a car. Where a reading is wrong the far road is drawn
  wrongly or not at all: the drawing can be switched off in the settings.
- **The downloaded map** has not been used on a car. The app reached the
  internet from the head unit on 2026-12-01; no square has been fetched
  there yet. With the navigation's course it rests on the form of the path's
  shape points, which no photo has shown; without it, from 0.9.2, on a
  position service the head unit lets the app listen to, which has not been
  tried. What it draws is as good as what is mapped: see "What it can and
  cannot know".
- **The app's own road ahead (0.9.2) follows the road, not your route.** Past
  a fork it shows the way straight on.
- **The map first (0.9.3) has not run on a car.** The road drawn is as right
  as the map and as the app's idea of which road the car is on. On a road
  without paint the camera cannot correct either. When the camera counts as
  sure, and for how long, are first choices, not tuned. It can be switched
  off in the settings.
- **The map only (0.9.4) has not run on a car.** Nothing the camera sees
  corrects the road: it is as right as the map and as the app's idea of which
  road the car is on. Every lane is 3.5 m wide and every line is drawn by
  rule, not seen. Road users stand where the camera has them, so they can
  stand beside a lane the map has put elsewhere. Without a downloaded map for
  the place there is no road in the picture.
- **The distance marks (0.9.4)** count from the same zero as the number over
  the road user ahead and share its uncertainty.
- **A remembered road user (0.9.5) is a guess that looks like a car.** It is
  drawn where it would be if it had gone straight on in its lane at its old
  speed, for up to 12 s beside the car and 6 s behind another vehicle. It
  may have braked, turned off or changed lane. It is see-through for that
  reason: never take it as proof that a space is taken, and never take its
  absence as proof that a space is free. The times, the distances for
  finding it again and the camera's view angle are first choices or learnt,
  not measured. Two similar cars close together can be taken for one
  another. None of it has run on a car.
- **A road user's shade (0.9.5) is not its colour.** The camera sends none.
- **The light (0.9.5)** has not been drawn by the car's renderer. It needs
  about a quarter more triangles than 0.9.4; whether the picture stays at 30
  a second is not known.
- **The models (0.9.6)** have not been drawn by the car's renderer. They
  need about 1.7 times the triangles of 0.9.5 and twice the app's own work
  per picture; whether the head unit keeps 30 pictures a second with them is
  not known, which is why the app steps them down by itself. The soft
  outlines rest on the renderer blending see-through colours as read in its
  source. All cars are one generic saloon, in whatever size the camera
  reports: a hatchback, an SUV and a pickup all look like it. A see-through
  ghost car shows its inner parts through one another.
- **The car's own position (0.9.2) has not been read on a car.** How four of
  its seven sources write a position was read in the head unit's software;
  whether the head unit hands them to this app is not known. The other three
  are used only once the car itself has confirmed a reading of them.
- **Distances** over road users rest on three photos, not on a measurement:
  the gap shown can be off by a metre or two, most for long vehicles, whose
  length the camera has to guess from behind. The owner has reported them as
  about double, three times. From 0.9.7 the app measures the camera's scale
  against the car's speed and applies it once sure; until then, and where
  that measurement says metres, the picture is as before. The measuring has
  not run on a car.
- **The map for 100 miles (0.9.7)** has not been fetched by a head unit. It
  is hours of running and some hundreds of MB of mobile data; whether the
  picture stays smooth while answers arrive is not known. The public server
  refuses when it is busy; the app waits and tries again. From 0.9.8 it
  keeps to the map's room, so in a built-up region it is the nearest squares
  that fit and not the whole 100 miles.
- **The map's room (0.9.8)** rests on what the app kit's guide says of the
  limit an app has, not on a car: whether the head unit enforces the figure
  the package asks for, and whether it accepts 100 MB, is not known.
- **Car parks (0.9.8)** have not been drawn on a car. They are a sketch
  placed by the car's position: a few metres off at best, worse under a
  roof, turned round while reversing where the direction is taken from the
  car's movement. Spaces, free or taken, are not shown.
- **Ahead of the car only the camera's list is drawn.** A vehicle ahead that
  only BMW's list has (seen by the radar, not by the camera) is missing from
  the picture, except in your own lane once the camera has had nothing there
  for two seconds. Whether this cures the ghost cars has not been seen on a
  car.
- The drive view smooths, delays and leaves out. It shows what is probably
  there, a moment late, and can leave out something real that the car
  reported only briefly. The details view shows everything at once.
- A stray piece of the title shows in the head unit's own header bar next to
  the app name. It is outside the app's drawing area and is not fixed.

## Versions

- **0.9.8** Two more of 2026-12-04. **Car parks:** the owner asked whether
  the map can give parking lots. It can; they are fetched as a layer of
  their own for the squares near the car (15 KB a square, measured), and
  where the car is in one the drive view draws its ground and its aisles and
  says what the map says of it. **The map's room:** the owner asked that the
  app be mindful of the head unit's space. The package of 0.9.7 asked the
  head unit for 20 MB while the map was allowed 512 MB; now the package asks
  for 100 MB, the map takes 64 MB of it unless the owner chooses 16, 32 or
  80, and when a square does not fit the squares furthest from the car go
  first. The 100-mile download therefore keeps the nearest squares that fit
  where the whole area does not. Also: the package no longer carries the app
  kit's translation tables for all its apps, which this English app never
  read (120 KB less). Nothing of it has run on a car.
- **0.9.7** Two things of 2026-12-04. **Distances:** the owner reported road
  users at about half the distance shown, for the third time and now judged
  by the distance marks. No sum of the app doubles a distance. The app now
  measures what the camera's number counts in, against the car's own speed
  (a parked or stopped road user nears as fast as the car drives), applies
  the scale it finds once it is sure, keeps it for the next drive, and says
  so in the small print; a setting chooses by hand between measured, as
  sent, half and a third. **The map for 100 miles round the car,** a
  setting, off by default: about 3400 squares in about 400 questions (nine
  squares in one), the nearest first, over as many drives as it takes;
  hours of running and some hundreds of MB of mobile data. The app keeps up
  to 512 MB of map. Also mended: the Map data page counted one square too
  many "to go" while a question was out. One block was fetched from the
  real server from the build PC. Nothing of it has run on a car.
- **0.9.6** The owner said on 2026-12-02 that the cars still looked bad and
  asked for real 3D graphics. **New vehicle models** (`body.js`): a body
  with cut-out wheel arches, a cabin of glass standing on it, wheels with
  rims and spokes, lamps round the corners, grille, sills, mirrors; a van, a
  bus and a lorry of their own; three levels of detail by size in the
  picture. **Soft outlines:** a see-through rim a pixel wide along every
  outline. **Lighting per corner** by what the surface mirrors. The own
  car's band of light is the strip between its tail lamps. **A governor:**
  the models are built simpler when a picture takes longer than 22 ms to
  make. 14210 shapes in the guide's scene (0.9.5: 8190). Nothing of it has
  run on a car.
- **0.9.5** Two things the owner asked for on 2026-12-02. **Remembered road
  users:** one that the camera stops reporting after it has been followed
  for a second is kept, moved on along its lane at the speed it had, for as
  long as there is a reason why the camera may not see it (behind another
  vehicle: 6 s; out of the camera's view: 12 s; in plain view: 0.7 s as
  before), drawn see-through, and found again by kind, direction, size and
  place when the camera reports it under a new number. The camera sends no
  colour and no shape; every road user gets a shade of its own instead, kept
  for as long as it is followed. New small print: `remembered: ...` and
  `found again: ...`. **Light:** with the head unit's renderer, lit models,
  glowing lamps and their light on the road, soft shade, a ring of light
  round the vehicle followed, the own lane lit ahead of the car, a glow at
  the road's far end, darker picture edges, glass plates. Nothing of it has
  run on a car.
- **0.9.4** Three things the owner asked for on 2026-12-02. **The map only,**
  a setting, off by default: every lane (3.5 m wide), the road's course, and
  the lines (by rule: solid edges, dashed between lanes, solid or double
  yellow between the directions) are the downloaded map's; the camera only
  says which lane the car is in, where in it the car stands, and where the
  road users are, and overrides nothing. Where the map has no road, none is
  drawn and the picture says so. **Distance marks** in the car's lane, every
  50 ft or 20 m, a setting, on by default: a car labelled 70 ft looked 20 ft
  away because the picture is strongly foreshortened and showed no scale; the
  label itself is unchanged. **The look:** lanes against are darker road
  instead of red, the ground follows the haze, a verge beside the road, a
  thin rim on plates and discs. Not run on a car.
- **0.9.3** The downloaded map first, as the owner asked on 2026-12-02. The
  map's lanes for the stretch the car is on (your way, against, between) are
  the road that is drawn; the camera places them, says which one the car is
  in, and overrides them only where it is sure of more lanes, of the road's
  end on both sides of fewer, or of a lane against on a one-way road, for a
  second and a half. A road without paint is drawn from the map, where up to
  0.9.2 nothing was. The map's course of the road is drawn at once, and from
  the car itself where the camera sees no line. A lane row gives the map's
  lanes its arrows and adds no lane. A setting turns all of it back to
  0.9.2. Not run on a car.
- **0.9.2** After the owner's photo of 2026-12-01 (0.9.1, the car standing:
  the internet was reached, the navigation sent no course of the road, so
  nothing was fetched). The app reads the car's position itself: seven
  sources from five position services, used in a fixed order, each in the
  form read in the head unit's software, or, where no software shows it,
  only once confirmed on the car. Where the navigation sends no course of
  the road, the road ahead is worked out from the downloaded map. The Map
  data page says "course of the road" and "road ahead" where it said "line"
  and "path", says where the car's position is from, and names its two
  buttons "Get map" and "Remove map". A setting switches the reading of the
  position off. 27 services, 70 subscriptions, 32 pages. Not run on a car.
- **0.9.1** The Settings entry, which was missing: up to 0.9.0 the settings
  could not be opened, so nothing could be switched on or off, and the map
  download of 0.9.0 could not be allowed. Nothing else changed.
- **0.9.0** A downloaded map (OpenStreetMap), off until allowed: the lanes
  and arrows of the road you are on without a route, side roads, traffic
  lights and stop signs ahead. A Map data page with the download and a check
  of every step. The app can now reach the internet, for this only. 22
  services, 27 pages.
- **0.8.2** After the owner's reports of 2026-12-01. The distance over a road
  user is the gap to it, not the camera's number as sent: three photos show
  that number counts from the rear axle to the middle of the road user. The
  picture uses the same zero. Feet where the car counts in miles. Against
  ghost cars, which 0.8.0 did not cure: ahead of the car only the camera's
  list of road users is drawn; BMW's list is drawn beside and behind the car.
- **0.8.1** After the first photo of 0.8.0 on the car. The navigation's lane
  row is shown as a plate, the way the instrument cluster shows it, with every
  row: the lanes of the road you are on and, above them, the lanes further
  along the route. The arrows on the road are white for the route's direction
  in every lane. A stopped vehicle outside the known lanes has road under it.
- **0.8.0** After the first run of 0.7.0 on the car. The map question asks
  for the nine things an app can have (0.6.0 to 0.7.0 asked for numbers the
  service does not hand out and got nothing); a lane count is not among them,
  so the map's lanes are gone and the map gives the kind of road, a divider
  and the road's line. Lanes: the car's lane detection is used for two lanes
  on each side, with their direction. Ghost cars: a road user of BMW's scene
  is matched to the camera's by lane and by where BMW's squeezing of
  distances could have put it, nothing of BMW's is drawn in your lane in
  front of a car the camera reports, and one only BMW has is drawn at the
  distance the camera would measure. The Map page lists all nine values as
  sent. The setting for reading a lane count is gone. **The navigation's lane
  row** (the row of arrows of the head-up display, while route guidance
  runs): the lanes your way that the car does not report are drawn from it,
  with its arrows on the road. Two older lane signals are listed as sent.
  22 services.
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
