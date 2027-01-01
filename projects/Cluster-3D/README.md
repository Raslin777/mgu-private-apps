# Cluster 3D (`cluster_3d` v0.22.1)

Native OpenGL ES **true 3D instrument cluster** for BMW iDrive 7 (MGU), built on `cluster-render`'s `cr.mesh()` pipeline with a separate community-extensible 3D theme repository and a live PC interactive simulator.

## Chicane Pro fix in 0.22.1

In 0.22.0 Chicane Pro 3D did not start on the car. The app said that an effect did not compile and went back to the theme before. Its shaders used the name `u_m` for how far the layout has changed to the M view. The cluster renderer keeps that name for a matrix of its own and refuses a shader that declares it as anything else. The name is changed. No other theme used it.

The stand-in for the display that the tests run against does not compile shaders, so it took them. The tests now check every theme for names the renderer keeps and for values of the wrong size. Set `GLSLANG_VALIDATOR` to a glslang to compile and link every shader as well, which a release needs.

## Chicane Pro in 0.22.0

![Chicane Pro 3D at 64 mph in the simulator](https://raw.githubusercontent.com/Raslin777/Cluster-3D-Themes/main/previews/chicane-pro-3d.png)

[In Sport](previews/chicane_pro_sport.jpg) · [Map](previews/chicane_pro_map.jpg) · [Assisted driving](previews/chicane_pro_drive.jpg)

**Chicane Pro 3D** continues the Chicane theme of My Cluster. Its layout follows the iDrive 8 display in current M cars: speed in an open blue hexagon, gear and revs in a red one. In Sport it changes to a view of its own. Select **Themes → Chicane Pro 3D → Apply** while parked.

- **Scales.** 200 mph or 320 km/h, and 8,000 rpm. A bright edge marks the value, and the figures beside it light up. The steps get coarser above 100 mph, as on the original.
- **Gauges.** Fuel on the left, oil temperature on the right. Fuel turns red at reserve or below 15%, oil from 135 °C (275 °F).
- **M view.** Sport, Sport Plus and Track straighten the red hexagon into a leaning rev bar, with a large gear and the speed beside it. Oil and fuel move to the right. The left side shows the tires, G-force or engine readings, and the BC button changes between them.
- **Shift lights.** Two rows of eight show in the M view. They fill from 4,800 rpm and flash red at 6,000, 2.6 times a second. `materials.shiftStartRpm` and `materials.redlineRpm` move them.
- **Warning band.** Amber and red marks along the revs. They start up to 1,500 rpm lower until the oil reaches 70 °C. The amounts are an estimate, not BMW's.
- **Board computer.** Outside Sport the BC button cycles through Performance, Vitals, Trip, G-Force, Map and Assisted Driving. Each view remembers its own page.
- **Map.** Crystal Deck Nav's live map between the hexagons, with BMW's route in blue, the next turn and the street. It uses the same setting: **Settings → Nav map**. By default it only shows roads already saved on the head unit; choose **Download** once to fill it.
- **Assisted driving.** The lanes and road users the car reports, from BMW's own Assisted Driving scene and the front camera, and the set speed of the cruise control. The lane turns green while the car keeps its distance. Far distances are drawn shorter so that the car ahead stays visible. It is a picture of what the car reports, not a safety system: what the camera misses is missing here too.
- **Tires.** Pressure and temperature of each wheel from BMW's tire monitor, in psi and °F or bar and °C. Amber under 93% or over 115% of the car's own target, red under 85%.
- **Transitions.** The change to the M view takes 0.7 seconds and moves every line to its new place. Pages fade and slide. Map and road fade one after the other.
- **Center.** Turn signals, dipped and main beam, drive mode and the speed limit from the front camera. A limit goes off two minutes after its sign was last read.
- **M mark.** A thin outline at the bottom left, as on the original. `features.mEmblem` set to `false` takes it out.
- **Bottom row.** Clock, range, odometer and outside temperature, only with **Settings → Bottom strip** on **Full 720px height**. Otherwise the car shows its own.
- **Lost readings** turn to dashes and the ribbon goes dark. The demo drive shows **DEMO** in place of the drive mode.

Everything is drawn as geometry on the panel's own pixels, not as a scaled picture. It has three meshes with 24 parts and takes about 3.1 MiB of the 16 MiB renderer budget, plus the roads near the car. Drawings, figures and geometry were made for this theme. It contains no BMW files or fonts. The M mark was redrawn as an outline and is a trademark of BMW AG. The left side of the original's M view is hidden behind the steering wheel in the footage this was made from, so that part is this theme's own design.

**What it reads.** Besides the usual readings: `SichtAbsicht`, `LaneBoundaries` and `ObjectRecognitionFrontCamera2` for the driving view, `TPMS` for the tires, and `DisplayDataServer2` or `DisplayDataServer` for the set speed. All are read-only. The camera's services are opened when the driving view comes up and closed 45 seconds after it has gone. The decoding comes from Road Sight and My Cluster.

It has run in the PC simulator and against the real renderer service with a stand-in for the display. **It has not been verified on a car.** The lettering comes from [make_bracket_font.py](tools/make_bracket_font.py), the vehicles from Road Sight through [make_drive_models.js](tools/make_drive_models.js).

## Settings scrolling in 0.21.1

In the full-screen Settings menu, swipe up or down to scroll. Quick swipes now work even when the touchscreen only sends the start and end positions. **Previous** and **Next** also page through long lists, including the vehicle and paint options for Alpine GT and Pacific GT.

After a swipe, the iDrive knob continues from a visible row. Dragging across a choice leaves it unchanged. The standard BMW fallback menu is unchanged.

The missed swipe was reproduced in the 0.21.0 package. Tests on the new package covered all 28 settings, both vehicle and paint menus, controller input, and the Themes and Repositories pages. All 111 app tests passed locally. This build has not been verified in a physical car.

## BMW paints and Pacific GT vehicles in 0.21.0

Both GT themes default to the **black 750i**. An existing Alpine GT vehicle choice is preserved. While parked, open **Settings** and select **Alpine GT vehicle** or **Pacific GT vehicle**, then use the matching **paint** menu. Each theme remembers its own model. Paint follows each car across both themes. Select **Original finish** to reset just that model.

Both themes include the 750i, M2, M3, M5 Competition, M8 Competition, 540i, X3, X5 and X6. Pacific GT also keeps its original M6 as an option.

![BMW paint previews on the 750i](https://github.com/Raslin777/mgu-private-apps/releases/download/cluster-3d-v0.21.0/gt-paints.png)

[Alpine GT lineup](https://github.com/Raslin777/mgu-private-apps/releases/download/cluster-3d-v0.21.0/gt-alpine.png) · [Pacific GT lineup](https://github.com/Raslin777/mgu-private-apps/releases/download/cluster-3d-v0.21.0/gt-pacific.png) · [Pacific driving view](https://github.com/Raslin777/mgu-private-apps/releases/download/cluster-3d-v0.21.0/gt-road.png) · [M6 colors](https://github.com/Raslin777/mgu-private-apps/releases/download/cluster-3d-v0.21.0/gt-m6.png)

The 12 paint names and codes come from the [BMW M3 and M4 pricing guide](https://s3.amazonaws.com/bmwmedia.iconicweb.com/mediasite/attachments/2021_BMW_M3_and_M4_Retail_Pricing_Guide.pdf#page=1). Display colors approximate the finishes under each scene's lighting. All colors are available on every car regardless of factory options.

Local checks passed for 111 app tests, including 228 theme, vehicle and paint combinations, and a packaged renderer simulation covering 9,876 frames. The previews are simulator captures. This version has not been tested in a physical car.

[Artwork credits and licenses](https://github.com/Raslin777/mgu-private-apps/blob/cluster-3d-v0.21.0/projects/Cluster-3D/NOTICE.md#alpine-gt-vehicle-artwork) · [Source and instructions](https://github.com/Raslin777/mgu-private-apps/tree/cluster-3d-v0.21.0/projects/Cluster-3D)

The vehicle collection is for noncommercial use. The 750Li and X3 adaptations retain CC BY-NC-SA 4.0.

## Alpine GT vehicle selection in 0.20.0

Update Cluster 3D and choose **Settings → Alpine GT vehicle** while parked. Alpine GT starts with the **black 750i**. The other choices are M2, M3, M5 Competition, M8 Competition, 540i, X3, X5 and X6. All nine are included. Select a model once and the app remembers it. Other themes keep their own artwork.

![Alpine GT vehicles in the simulator](https://github.com/Raslin777/mgu-private-apps/releases/download/cluster-3d-v0.20.0/alpine-rear.png)

[Front view](https://github.com/Raslin777/mgu-private-apps/releases/download/cluster-3d-v0.20.0/alpine-front.png) · [Driving view](https://github.com/Raslin777/mgu-private-apps/releases/download/cluster-3d-v0.20.0/alpine-drive.png) · [Side view](https://github.com/Raslin777/mgu-private-apps/releases/download/cluster-3d-v0.20.0/alpine-side.png)

Each car has its own mesh, axle positions and hinges. The cars use the existing steering, wheel motion, suspension, wet-road effects, brake lights, indicators, headlights, ambient lighting and parked camera. Doors, windows, mirrors, sunroof, hood and trunk or tailgate follow the available vehicle signals. The M2 and M8 have two doors and fixed rear quarter glass. Cut lines, interiors and hidden surfaces are approximate. The 750i uses a 2020 750Li xDrive model. The 540i uses the facelift G30 sedan body.

The app expands only the selected model. Alpine GT uses 15 mesh parts. The largest scene in the renderer simulation used 6.86 MiB of 16 MiB. The installed package is 18.68 MiB and requests 100 MiB of storage. The renderer limits are unchanged.

Local checks included 109 app tests, Node 8 startup, 26 navigation tests, 16 theme pack tests, renderer switching and 199 visual response checks. This release has not been tested on a physical car. Check the display while parked.

[Vehicle credits and licenses](https://github.com/Raslin777/mgu-private-apps/blob/cluster-3d-v0.20.0/projects/Cluster-3D/NOTICE.md#alpine-gt-vehicle-artwork) · [Source and instructions](https://github.com/Raslin777/mgu-private-apps/tree/cluster-3d-v0.20.0/projects/Cluster-3D)

The vehicle collection is for noncommercial use. The 750Li and X3 adaptations retain CC BY-NC-SA 4.0. The other vehicle assets retain CC BY 4.0.

## Cluster restarts fixed in 0.19.2

**If you have 0.19.1, please update.** With that version, and not before it, many themes made the instrument cluster restart on a car. The most likely cause is the text shader, which every theme uses and 0.19.1 changed.

The cluster compiles each shader inside its render loop, and a watchdog restarts the cluster and the HUD when one pass takes 1.2 seconds. The text shader looped over 32 letters. 0.19.1 let each pixel leave that loop early. That saves drawing time on a PC, but a compiler that writes loops out in full has to keep track of every way out.

- **Text.** The shader now works out which letter stands before a pixel and which after it, and looks at those two only. It has no loop, and 2 texture reads where there were 32 once written out. All 627 lines of text the 17 themes show in five scenes are the same to the pixel.
- **Starting a theme.** 0.19.1 sent a new scene in one write, which hands its shaders to the display together. A new scene goes out piece by piece again. Updates after that still take one write each, and the needles move as in 0.19.1.
- **Tests.** Every shader of every included theme is now counted with its loops written out. A shader like the one in 0.19.1 fails the test.

Compile time on a PC with loops written out and branches flattened, all fragment shaders of a theme together. Only the ratio carries over to the cluster:

| Theme | 0.13.17 | 0.19.0 | 0.19.1 | 0.19.2 |
|---|---|---|---|---|
| Round and M5 themes | 2.7 s | 2.8 s | 6.1 s | 0.2 s |
| Vision, Hyperion | 2.7 to 2.8 s | 2.8 s | 6.1 to 6.2 s | 0.2 to 0.3 s |
| Alpine GT | 4.3 s | 4.7 s | 8.1 s | 2.1 s |
| Pacific GT | | 3.1 s | 6.5 s | 0.6 s |
| Crystal | | 2.0 s | 4.2 s | 0.2 s |
| Crystal Deck, Crystal Deck Nav, Classic Black | | 2.7 to 2.8 s | 6.1 to 6.2 s | 0.2 to 0.3 s |

For comparison, the first Crystal Deck in 0.15.0, which also restarted the cluster, comes to 15.3 s.

Start in Park and watch the cluster and HUD for a minute after choosing a theme. If either goes dark, turn **Show on the cluster** off. After two restarts within ten minutes the renderer keeps the app off the cluster until the next ignition cycle.

## Smoother needles in 0.19.1

The app always sent about 60 updates a second, but the needles did not move that often. The car sends speed about 10 times a second and engine speed 10 to 20 times. A needle hurried to each reading and then waited for the next one.

- **Even motion.** Speed and engine speed now move at an even pace from one reading to the next, in every theme. In a simulated acceleration with 10 readings a second, 4 percent of the updates hardly moved the speed needle, down from 35. The needles follow the car about 15 ms later than before. While readings keep climbing or falling, a needle aims slightly past the newest one to make up for its age, by at most 0.6 of the last step, and it settles on the reading itself. The shift cues of the photorealistic themes still go by the reading itself.
- **Whole updates.** One update could reach the renderer in several pieces, up to 115 a second in Pacific GT. Each now goes out in one write. The timer keeps a steady 60 a second, and after a stall it does not catch up with a burst.
- **Less drawing, same picture.** Text looks only at the letters around each pixel. Backgrounds that cover everything are no longer blended with what is under them. Vision and Hyperion draw their glass reflection only in the quarter of the panel where it can be seen. Glows use a multiplication in place of `pow()`, which GLSL leaves undefined for negative numbers. All 17 themes were compared with 0.19.0 in five scenes each, and every pixel was the same. In a software renderer Vision, Hyperion and Grand Touring took 12 to 15 percent less time per frame. Classic Black, Alpine GT and Pacific GT gained little or nothing.

These numbers come from a PC. The panel does not report how many frames it shows, so **the effect on a car has not been measured**. No newer cluster-render is needed.

## Downloadable themes and Grand Touring in 0.19.0

![Grand Touring 3D by day](https://raw.githubusercontent.com/Raslin777/Cluster-3D-Themes/main/previews/grand-touring-3d.png)

**Grand Touring 3D** is a download from [Cluster-3D-Themes](https://github.com/Raslin777/Cluster-3D-Themes) and not part of this app. Park, open **Themes → Online**, and tap **INSTALL** on its card. Three round dials in brushed metal and stitched leather show speed, revs, fuel and coolant, with the four BC pages in the right one. Once installed it works offline. **DEL** removes it with its pictures.

**What the app adds.** Until now a downloaded theme could only bring colors and options. It can now bring pictures too, so a photographic theme no longer makes the app bigger. The app still holds the code that draws each style. It runs no code from a repository.

- **List.** Such themes stand in a second list, `packs`, in a repository's `catalog.json`. Apps before 0.19.0 do not read it and so never install one they cannot draw. An app also leaves out a theme that needs a newer version or a style it does not know.
- **Download.** A refresh fetches two previews per theme once, about 0.65 MB for Grand Touring. **INSTALL** fetches the pictures, 0.8 MB. Nothing is installed by itself.
- **Checks.** The catalog holds the SHA-256 of the theme file, which holds the size and SHA-256 of every picture. A picture is saved only if both match and it unpacks to exactly the size its style needs. Unpacking stops as soon as it grows past that. Files are saved under their hash, never under a name from the repository.
- **Room.** The app now asks the head unit for 100 MB instead of 50. It takes 16.7 MB itself and the map of Crystal Deck Nav up to 20, which leaves about 60 MB for downloads. Grand Touring takes 1.4 MB. If the head unit gives less, an install that does not fit says so and changes nothing.
- **If something goes wrong.** A download that fails installs nothing. A picture that storage lost or damaged brings the previous theme back, and **Cockpit** says to install the theme again.

**Lost readings.** BMW's kit repeats its last value after a data provider drops out. Speed, gear, engine speed, oil, coolant and torque then change to dashes, the pointers rest at zero and the shift cue stays off until a new reading arrives. The demo drive shows **DEMO** in amber in place of the drive mode.

**Load.** The cluster compiles each shader inside its render loop, and a watchdog restarts the cluster and the HUD if that loop stalls for 1.2 seconds. Grand Touring's full-panel shader has one texture read, no loops, no trigonometry and about 230 operations. That is inside the limits set after Crystal Deck in 0.17.1: 2 reads, 330 operations. The text shader is the one the other layouts use. The red zone flashes 2.6 times a second, below the photosensitive limit of three.

Grand Touring has run in the PC simulator and against the real Cluster renderer service with a stand-in for the display. Apply it for the first time in Park and watch the cluster and HUD for a minute. If either goes dark, turn **Show on the cluster** off.

## Crystal Deck Nav in 0.18.0

![Crystal Deck Nav on the highway in the simulator](previews/crystal_deck_nav.jpg)

[In town](previews/crystal_deck_nav_town.jpg) · [Before any roads are saved](previews/crystal_deck_nav_empty.jpg)

**Crystal Deck Nav** is Crystal Deck with a live map behind the glass in place of the painted valley. Select **Themes → Crystal Deck Nav → Apply**. Crystal Deck 3D itself is unchanged.

- **Map.** The real roads round the car turn and move with it, seen from above at an angle. The faster you drive, the further it looks ahead. The street you are on is named below the car.
- **Route.** While BMW's own navigation guides, the road ahead is drawn in blue and the sign names the next exit. A route on the phone (CarPlay, Android Auto) is not sent to the car, so there is no blue line for it.
- **Gauges.** Speed, revs, gear, fuel, temperatures, the BC card and the speed limit plate are Crystal Deck's. The large glass cube that turns through the picture at a gear change is left out, because it would cover the car on the map.

**Getting the roads.** The map needs roads from OpenStreetMap. Choose **Settings → Nav map (Crystal Deck Nav, Chicane Pro)**:

| Setting | What it does |
|---|---|
| Saved roads only (default) | Uses roads already on the head unit. Never goes online. |
| Download roads near the car | Fetches the squares round the car and the one ahead, each about 5.5 by 4 km, when they are missing. |
| Off | Does not read the position at all. |

A square is fetched once and kept. The densest one tried, central Chicago, took 1.2 MB to fetch and 87 KB to keep. The map may use 20 MB; after that the squares furthest from the car go first. The public servers are shared and sometimes busy. The cluster then says so and the app tries again by itself.

**Fixed in 0.18.2.** In 0.18.0 and 0.18.1 the theme went back to the one before it about a second after it was applied. The renderer takes new geometry for a part of a mesh once a second at most. The theme sent stand-ins for the roads when it started and renewed them on its first picture, the renderer refused that, and the app took the refusal for a scene that does not work. The roads are now paced. If the renderer still refuses them, they are sent again and the gauges stay on the panel.

**What leaves the car.** Only while downloading is on, and only the edges of the square that is needed, to `overpass-api.de` or, if that fails, `overpass.private.coffee`. The position itself is never sent, shown or logged. The saved squares on the head unit do show which areas the car has been in.

**What it reads.** `Positioning`, `PositioningCAN` and `GPSData` for the position, `Guidance` for the street, exit and whether BMW guides, and `MapData` for the road ahead. All are read-only. The one call the app makes, `getDataAttributesForLinks`, asks the navigation's map for the shape of the road.

**If something goes wrong.** The map is kept apart from the gauges. An error in it takes away only the map, for a minute. New roads are prepared a little at a time, so the needles do not wait for them. Where the head unit gives the app less storage than it asks for, the map shrinks and leaves 1.5 MB for settings and themes. Packed or oversized replies from a server are refused.

**For orientation only.** The roads can be out of date. Follow the road, its signs and BMW's own directions.

The position and the road ahead come from the head unit's own services. If one of them does not come, the map says what is missing or shows no blue line. **Cockpit → Live Map** names the state. The map has roads only: no water, parks, buildings or street names except your own.

**How it is drawn.** `crystal_nav_glass.wad` holds the light of the glass alone and `crystal_nav_clear.wad` how much shows through it. [make_glass.js](tools/crystal_deck_nav/make_glass.js) splits both from Crystal Deck's traced picture. The old valley is taken out as an estimate, so tracing the glass again without it would be more exact. The roads are flat ribbons in a mesh. A short vertex shader gives them their width on the panel, so their edges stay smooth. New roads are sent only when the car nears the edge of what is drawn. The theme uses 42 of 64 layers and 7 to 8 MiB of the renderer's 16. Its shaders are as short as those of Crystal Deck 0.17.1.

## Pacific GT in 0.17.0

![Pacific GT 3D by day at 64 mph](previews/pacific_day.jpg)

[Sunset](previews/pacific_sunset.jpg) · [Night](previews/pacific_night.jpg) · [Rain](previews/pacific_rain.jpg) · [Parked, hood open](previews/pacific_parked.jpg)

**Pacific GT 3D** is a second road theme beside Alpine GT, with its own scene and layout. A blue BMW M6 follows a coast road across the whole panel. The rev counter arcs along the bottom and two smoked glass panels carry the readings.

Alpine GT's own functions drive it, so both themes respond to the car alike: steering and road bend, rolling wheels, suspension, the parked orbit, doors, trunk, hood, windows, mirrors, cabin lighting, headlamps, indicators, brake lights, wipers, rain, spray, fog, seasonal daylight, the four BC pages and the shift cue. The **Alpine GT steering** and **daylight** settings apply to both.

- **Scenery.** The rock face, road, verges, rail and plants were path traced offline from the driver's own direction, and those pictures are laid over shapes that match them. A scenery pixel on the panel is one or two texture lookups, a change of light, haze and a film curve.
- **Light.** One set of pictures serves the whole day. They mark where the sun reaches, so afternoon, sunset, moonlight and rain each light sun and shade separately. The sun and moon share one place in the sky, so the shadows stay true.
- **Car.** On the move the tail wears a path-traced picture of exactly that view, with separate pictures for the brake lights and indicators. When it turns in Park or a panel opens, it fades to the live 3D model.
- **Doors.** The coupe has two. A rear door contact opens the door on the same side and the left panel names the contact that is really open.
- **Paint.** The driving view is always blue, because that color is part of the pictures. `materials.paint` and the optional `materials.paintSport` (linear red, green and blue from 0 to 1) only change the live model in Park.
- **Badges.** BMW's roundel and the M6 lettering were left out, because they are trademarks. The number plate reads PACIFIC.
- **Start.** The LEDs sweep once when the theme appears in Park. The digits always show the measured engine speed.
- **Cost.** One mesh with 16 parts, 86,465 vertices, 16 shader programs and about 11.5 MB of the 16 MB texture and geometry budget. In the same software renderer a daylight frame took as long as Alpine GT's, within 2 percent. Dusk and night took about 8 percent longer and rain about 13 percent. The frame rate has not been measured on a car.
- **Other cluster apps.** All of them share the renderer's 16 MB. A map, a camera or a HUD picture fits beside this scene, but a full map and a full HUD video together do not. If others hold the memory first, the scene uses lighter road, rock and plant textures instead of failing, and **Cockpit** says so. If the scene is up first, the renderer refuses the picture that no longer fits.
- **Storage.** The installed app takes about 16.7 MB. Scenes and fonts are stored packed. Since 0.18.0 the theme previews are packed as PNG does it, which made room for Crystal Deck Nav. In 0.18.1 the previews and 12 of the scene pictures (Crystal 3D, both Crystal Decks and Pacific GT) were simplified where it hardly shows, which took off 3.6 MB: a preview color is off by at most 2 of 255, and a scene picture repeats a 4 by 4 pixel block when a near-identical one came shortly before. Their size and resolution are as before. A head unit gives an app 21 MB by default. The package asks for 100 MB, which leaves room for downloaded themes.

Pacific GT has run in the PC simulator and against the real Cluster renderer service with a stand-in for the display, not yet on a car. Select it while parked. If the panel flickers or the scene does not appear, turn **Show on the cluster** off and check **Cockpit** for the reason. This release needs Cluster renderer 0.9.0 or later, for every theme. From that version on the renderer paces new shaders and takes an app off the cluster after two display restarts in ten minutes. Sources and licenses are in [NOTICE.md](NOTICE.md).

## Classic Black in 0.16.0

![Classic Black by day](previews/classic_black_day.png)

A photorealistic analog cluster with the features of Alpine GT and no road or car. Select **Themes → Classic Black 3D → Apply**. [Night](previews/classic_black_night.png) · [Redline](previews/classic_black_redline.png) · [G-Force](previews/classic_black_gforce.png)

**Dials.** Speedometer and tachometer with inset fuel and oil temperature gauges. The plates follow the units setting: 180 mph and °F or 280 km/h and °C. The red zone is printed from 6,000 rpm. The fuel symbol turns amber at reserve or below 15%. The oil symbol turns red from 135 °C (275 °F).

**Center screen.** Drive mode, speed, gear, outside temperature, clock, range and odometer. Press the BC stalk for Performance, Vitals, Trip & Fuel or G-Force. The accent is orange in Comfort, red in Sport and green in Eco Pro. An open door, hood or trunk replaces the page title. Torque reads lb-ft with MPH and Nm with km/h.

**Shift lights.** Eight lamps in the tachometer fill from 4,800 rpm. PREP appears at 5,300. At 6,000 they flash red with SHIFT, 2.5 times a second. That is below the photosensitive limit of three. `materials.shiftStartRpm` and `materials.redlineRpm` move these cues but not the printed red zone.

**Light.** The room light on the metal and leather follows the clock and the **Alpine, Crystal, Classic Black and Grand Touring daylight** setting. The print stays backlit at night. After dark the leather picks up the reported cabin color. With no reading there is no tint.

**Lamps.** Dipped and main beam symbols and turn signals follow the same BMW readings as Alpine GT. The clock never lights a lamp symbol.

**Lost readings.** If BMW reports no value, or a data provider disconnects, speed, gear, rpm, temperatures and torque change to dashes and the needles rest at zero. They return with the first new reading. The demo drive shows **DEMO** in place of the drive mode. The speed is BMW's vehicle speed signal, which can read slightly lower than the factory dial.

**Limits.** Shift lights start at 4,800 rpm and the red zone at 6,000, below the 6,500 rpm cutoff BMW lists for the N63TU2. The oil symbol and bar turn red at 135 °C and the coolant bar at 115 °C. BMW's N63 cooling manual starts engine protection near 148 °C oil and 117 °C coolant. These cues add to the BMW warnings and never replace them.

**How it is drawn.** The metal, leather and print are path traced once and stored as two ETC2 images per unit system, one for room light and one for the backlight. A shader adds them and draws the needles, their shadows and the shift lights. It uses no meshes, 29 of 64 layers with the car strip and about 2.8 MiB of the 16 MiB renderer budget. Regenerate the images with [make_classic_assets.py](tools/make_classic_assets.py). ETC2 images have been drawn on an iDrive 7 panel by the [renderer's own test](https://github.com/robertnisipeanu/idrive-apps/blob/main/native/cluster-render/TEST-ETC2.md), in the version with alpha.

The dials and screen clear the estimated G12 mask, so **Cluster fit** does not move them.

## Crystal Deck in 0.15.0

![Crystal Deck in the simulator](previews/crystal_deck.png)

Crystal Deck is a new layout made of glass. Select **Themes → Crystal Deck 3D → Apply**. The scene is path traced with Blender Cycles at 1920 x 646 and shipped as three pictures. The app never plays a recording. Every gauge has its own traced light pass, and the shader adds them for the current values.

**How it works.** `crystal_deck_plate.wad` holds the scene with every gauge dark as one ETC2 image, with brightness in the alpha channel and color in the other two. `crystal_deck_lights.wad` holds the light passes, plus where in each slab that light came from, so the hot edge can sit at any rpm. `crystal_deck_tiles.wad` holds the signs, the limit plate and the other marks that never change shape. Each gauge has a short shader over its own area only. The shift cube bends the view once on the way in and once on the way out, and is hidden between shifts. [crystal_deck.js](apps/cluster_3d/crystal_deck.js) holds placement, animation and text for the head unit and the PC tester. `tools/crystal_deck/render.sh` rebuilds the textures from scratch.

**Redrawn in 0.17.1.** On a car the first version appeared for a second and then the display changed. The likely cause is its shift cube. The instrument cluster compiles each shader inside its render loop, and a watchdog restarts the cluster and the HUD when that loop stalls for 1.2 seconds. The cube traced four samples through up to five bounces. Unrolled, that came to 6,383 instructions and 92 texture reads, and it was compiled when the theme started even though the cube was hidden. The new cube has about 340 instructions and 2 texture reads. The full-panel shader went from 831 to 30. A test now rejects loops and long shaders in this theme.

**Signals.** The speed limit plate reads `SignRecognitionFrontCamera` and the exit sign reads `Guidance`, both read-only and optional, with the payload shapes Road Sight uses. Without a reading the sign stays off. A limit is dropped two minutes after the camera last saw it, or at once if the camera names an end-of-limit sign. The numeric code for that sign is not known. The card has a slot for the current track (`media.track`), but no head unit signal for it is known. On the car it shows the BMW trip average until one is found.

**Safeguards.** If the speed, gear or engine provider drops out, or a speed or RPM sample is marked invalid, those readouts show dashes or empty blocks instead of holding the last value. Simulated driving is labeled **DEMO** beside the badge. The redline pulse runs at 2.5 a second, below the photosensitive limit of three. The layout never writes to the car. It shows no turn signal or high beam symbols, so use BMW's own indications for those.

**Limits.** The view is traced from one fixed eye, so the 3D camera override has no effect. The landscape stands still while the road markings and route move. Renderer memory is about 5.8 MiB. In the PC tester with software rendering a frame took 62 ms, against 117 ms for Hyperion and 289 ms for Alpine GT.

## Crystal 3D in 0.14.1

![Crystal 3D in Sport at 64 mph](previews/crystal_drive.jpg)

Two rings of forty cut-crystal stones light up with speed and engine speed. Four more readings and fuel fill bars of the same crystal. Every reflection, refraction and highlight comes from a path-traced model of the cluster, so the metal, glass and lacquer look photographed.

Select **Themes → Crystal 3D → Apply**. The theme is built in and needs no download.

[Redline](previews/crystal_shift.jpg) · [Vitals](previews/crystal_vitals.jpg) · [G-Force](previews/crystal_gforce.jpg) · [Following the drive mode](previews/crystal_eco.jpg)

**Readings.** Speed, RPM with a 6,000 redline, gear and program, drive mode, boost, torque, oil, coolant, fuel, range, clock, outside temperature and odometer are always visible. Dipped and main beam, both turn signals and open doors, trunk or hood appear when BMW reports them. Low fuel turns amber. Oil above 128°C and coolant above 115°C turn red.

**BC views.** The stalk cycles the center between Performance (G meter and trip), Vitals (stability control and peak boost, torque and RPM since the theme started), Trip & Fuel and G-Force.

**Shift cue.** The RPM stones warm from 4,800. The whole ring pulses amber with PREP at 5,300 and red with SHIFT at 6,000, never more than three times a second. Change `materials.shiftStartRpm` and `materials.redlineRpm` in the theme to move them.

**Moving light.** Four studio lights slide across the metal and stones with lateral G. They are neutral by day, warmer at dusk and dimmer at night, following **Settings → Alpine, Crystal, Classic Black and Grand Touring daylight**.

**Start-up sweep.** Both hands sweep once when the cluster appears with the car stationary. There is no sweep while moving or without a valid speed reading, and any movement ends it.

**Safety behavior.**

- If the car stops sending speed or RPM, or marks the value invalid, the number changes to dashes with an amber **NO DATA**. The last reading never stays on screen.
- BMW Check Control pop-ups show through, and BMW can take the panel back at any time.
- Simulated driving is labeled **DEMO** on the cluster.
- The layout stays dark until its picture has arrived, for four seconds at most, so nothing overlaps BMW's dials.

**Settings → Crystal color** defaults to **Ice blue**. **Follow drive mode** uses green in Eco Pro and orange in Sport. **Follow cabin lighting** uses the ambient color BMW reports. To make your own version, change `arcLo`, `arcHi` and `accent` in the theme. The light itself has no color baked in.

**How it stays light.** Crystal has no meshes. Four ETC2 textures hold one light each at the exact panel resolution, and a single full-screen shader mixes them. After mounting, a frame needs only a few short messages and no pixels. The textures and fonts use 7.7 MB of the renderer's 16 MB. The scale runs to 160 mph or 260 km/h and the number in the hub continues above that.

To rebuild the light layers, run [bake_scene.py](tools/crystal/bake_scene.py) with Blender's `bpy` module, then [make_assets.py](tools/crystal/make_assets.py).

In the PC tester with software rendering, a Crystal frame took about 75 ms against 290 ms for Alpine GT and 118 ms for Hyperion. Only the ratio carries over: Crystal does roughly a quarter of Alpine GT's drawing work.

Tested with Node 8.16.2 and the PC tester, and over the socket against cluster-render 0.11.0's own service with a simulated display. That run covered unit and theme changes, a Check Control pop-up, BMW taking the panel, a display restart and the app closing. The renderer refused nothing and stayed at its 5,500 KB/s upload cap. Crystal's largest shader has about a third of the operations of Alpine GT's. ETC2 textures of this kind were confirmed on a G20 cluster by the [renderer's author](https://github.com/robertnisipeanu/idrive-apps/blob/main/native/cluster-render/TEST-ETC2.md).

## Full-width instrument layouts in 0.13.17

**Protected** and **Extra clearance** now use the full 1920-pixel width. The five round themes, three M5 themes and BMW Vision place their main dials beside the center obstruction. Fuel and temperature gauges stay near the edges. The shift lights, emblem, gear and BC readings have separate positions. Hyperion's RPM scale curves down under the center accessory and up above the two side panels. Alpine GT keeps its existing layout.

[View the ten updated dashboards](https://github.com/Raslin777/mgu-private-apps/releases/download/cluster-3d-v0.13.17/cluster-layouts-0.13.17.png) · [Download simulated views with the estimated G12 mask](https://github.com/Raslin777/mgu-private-apps/releases/download/cluster-3d-v0.13.17/cluster-fit-0.13.17.zip)

Refresh the MGU Store source and update Cluster 3D. Existing built-in and downloaded themes pick up the new layout automatically. If you previously selected **Original full size**, select **Settings → Cluster fit → Protected** to use the new layout. Check the fit from your seat while parked.

## Boost pressure and average fuel economy in 0.13.16

MPH shows boost in **PSI** and Trip 1 average fuel economy in **US MPG**. With km/h selected the same readings appear in **bar** and **L/100 km**. In Alpine GT, look under **Performance** for boost and **Trip & Fuel → Average** for the BMW trip average. The **Session** distance is separate.

Cluster 3D recognizes BMW readings in US MPG, UK MPG, L/100 km and km/L. If Trip 1 has just been reset or BMW supplies no usable average, the display shows dashes until a valid reading arrives.

## Alpine GT daylight in 0.13.15

Alpine GT now uses the local date and time to shorten winter days and extend summer evenings. **Settings → Alpine GT daylight** defaults to **Northern seasons**. Choose **Southern seasons** to reverse the calendar or **Fixed 6 AM to 6 PM** for the original schedule. Times are approximate and require no GPS or network access.

![Simulated December light at 7:24 AM, noon, 4:24 PM and 5:32 PM](https://github.com/Raslin777/mgu-private-apps/releases/download/cluster-3d-v0.13.15/alpine-daylight-0.13.15.jpg)

If the cluster clock is unavailable, the scene follows BMW's day/night status, then the low beams if available. With no readings it shows twilight. A valid clock takes over automatically. If the small clock stays blank or shows the wrong hour, choose your region under **Settings → Clock time zone**.

## Alpine GT steering signal in 0.13.14

**Settings → Alpine GT steering signal** defaults to **G12**. This reads the angle with the two bytes exchanged and the center at 32767. It addresses sudden direction changes when the old decoder treated a changing low byte as the sign. The interpretation is inferred from rounded Cockpit readings and tested with reconstructed samples. It still needs confirmation on a car. **Signed (0.13.13)** restores the previous interpretation for vehicles that already reported valid angles. The sensitivity setting stays unchanged.

While parked with cluster output off, select Alpine GT and check **Cockpit → Steering**. Check straight ahead, a small turn to the right, straight ahead again and a small turn to the left. Look for an angle close to zero at center, **R** on the right and **L** on the left. Within 1.25° of center the direction letter disappears and the scene targets straight ahead. The four digits after `0x` are the original steering value in hexadecimal. If direction or scale still looks wrong, record the source, angle and hex value at each position.

## Clock, outside temperature and boost in 0.13.13

**Settings → Clock format** defaults to AM/PM with MPH and 24-hour time with km/h. Choose either format explicitly to keep it when changing units. **Clock time zone → Car's own clock** uses the BMW cluster's time offset. If the clock stays at `--:--`, select a time zone such as **US Eastern**. The named zones adjust for daylight saving. Alpine GT uses the same local hour for lighting regardless of clock format.

The thermometer beside Alpine GT's clock shows outside temperature in °F with MPH or °C with km/h. Boost comes from BMW's sport display. A reported zero reads **0.0 PSI** with MPH or **0.0 bar** with km/h. Dashes indicate that the car has not supplied a usable value.

## Alpine GT steering in 0.13.12

Select Alpine GT and open **Cockpit → Steering** while parked. This row shows the BMW input source, measured wheel angle, interpreted direction and saved sensitivity. **Primary** is `ActualSteeringAngleDriver` and **NoCRC** is `actualSteeringAngleDriverNoCRC`. **No angle** means neither field has supplied a valid reading since startup or the last detected disconnect. A straight road in Park is intentional. You can check the angle with cluster output off.

**Settings → Alpine GT steering sensitivity** applies immediately. At a steady 90° wheel angle, 50%, 100% and 150% request about 19%, 34% and 47% of the maximum visual road bend. The default remains 100%. Only the visualization changes. [Watch the simulated steering comparison](https://github.com/Raslin777/mgu-private-apps/releases/download/cluster-3d-v0.13.17/alpine-steering-0.13.12.mp4). A parked comparison can verify the reported wheel direction and setting, but the response in motion has only been simulated.

## Cluster fit and M-Track handoff in 0.13.11

**Settings → Cluster fit** defaults to **Protected**. It reserves 164 pixels at the top center for the accessory and moves upper corner labels inward. Try **Extra clearance** (192 pixels) for a lower sightline. **Original full size** restores the old positions. These are estimates from a G12 photo. Check visibility from your normal seat position while parked. The fit applies on the head unit to built-in and downloaded themes without reinstalling them. The PC simulator has the same choices and an optional estimated obstruction overlay. Store thumbnails show the underlying designs.

All instrument layouts use [panel_layout.js](apps/cluster_3d/panel_layout.js). Each instrument group has its own placement. Dials, markings and needles move together. The road fades before the BC readings and extends farther on clear center pages. Alpine GT leaves the car, mountains and road at full size and repositions the dial, text and headers together. The BMW footer and Check Control cutout keep their native coordinates. New layouts should use the same mapping and pass the clearance tests in both footer modes.

**Settings → M-Track handoff** works alongside **Show in drive modes**. A handoff can only remove permission to display a theme. It never enables cluster output or changes BMW coding or module behavior.

- **On repeated locks (default)** releases the scene after two losses to a locked panel within ten seconds in one mode. Initial flicker is possible. Cluster 3D waits for a different stable mode before returning. Without a known starting mode, turn output off and back on while parked in standard Comfort. The existing general flicker guard remains active.
- **BMW in Sport and Comfort Plus** is the recommended choice when M-Track activates in both. It yields preemptively in the Sport family and Comfort Plus. Standard Comfort remains eligible.
- **BMW in Comfort Plus** only excludes Comfort Plus in advance. Use this when Sport does not trigger the retrofit. Both preemptive settings wait for valid live drive-mode data. The repeated lock guard still applies.

A Cockpit loss of `waiting / none / slot locked` indicates a display lock. Panel Contend controls retries against a stock holder. The optional takeover test only targets `parked / stock` and cannot resolve a locked slot. Leave the test off for this condition. If flicker persists, disable Cluster 3D while parked and verify the factory instruments before driving.

## Preview before installing

![Three theme cards in the simulated iDrive screen](previews/theme-gallery.png)

While parked, open **Themes → Online**. Tap a thumbnail or **Preview** to enlarge it. **Back to themes** leaves your cluster unchanged. **INSTALL** downloads and applies the selected theme. Under **In car**, preview built-in and installed themes or use **APPLY** to switch. To remove a download, select another theme first, then tap **DEL**.

[Enlarged preview](previews/theme-detail.png) · [Full-resolution gallery of all 17 themes](https://github.com/Raslin777/Cluster-3D-Themes#theme-gallery) · [PC gallery](http://127.0.0.1:8765/?gallery=online)

The app includes compressed previews for the seventeen official themes. It uses separate images when the built-in and online designs differ. Browsing uses three thumbnail slots and one detail slot on the iDrive screen. The instrument panel gains no extra meshes. Newer or unrelated online entries without matching preview data remain installable with a “Preview unavailable” label.

## Install or turn off Cluster 3D

**Panel takeover test in 0.13.10** is off by default. The app by itself leaves the renderer unchanged. The [optional Cluster 3D Panel Test tool](native/panel-test/README.md) runs a modified shared renderer at the next head unit start on **iDrive 7 with Cluster renderer 0.10.0**. The tool is a separate install. Skip it on other versions.

While parked in **P** at zero speed with no warnings, start in standard Comfort with your theme visible. Use **All modes**, enable **M-Track diagnostics**, leave **Panel Contend** on and select **Settings → Panel takeover test → On once**. Switch to the M-Track view while parked. Cockpit shows the outcome. The app allows 30 seconds for the renderer to report **parked / stock**, makes at most one request and switches the test off. The renderer retains its normal Contend behavior. This test does not permanently set `panel_take_over_stock`. If flickering starts, return to standard Comfort and turn output off immediately. Verify the factory display before driving. To restore the original renderer, uninstall the optional tool and allow a normal shutdown and restart.

**M-Track testing in 0.13.9.** While parked, open **Cluster 3D → Settings**. Keep other full-screen cluster apps off. Both settings below are saved and apply without reloading the theme.

- **Panel Contend** defaults to **On** for all themes. **Off (yield to BMW)** stops Cluster 3D asking the renderer to retry against BMW content while it holds the panel. The BMW display may stay visible. Other apps can independently request the same panel. This setting leaves the master switch, drive mode filter and flicker guard intact.
- **M-Track diagnostics** defaults to **Off**. Turn it on and open **Cockpit** to see the BMW drive mode signal, current renderer state, panel loss count and last reported loss. The readout distinguishes Comfort (4) and Comfort Plus (5) when the vehicle sends those values. The signal describes the driving mode and cannot confirm whether a retrofit module has activated its display. Changing Contend or restarting diagnostics clears the count and last loss.
- To compare behavior, use **All modes**, enable diagnostics and try **Panel Contend → Off** in standard Comfort before selecting the M-Track view. If flickering starts, return to standard Comfort or turn **Show on the cluster** off immediately. Read the last loss on the Cockpit tab before changing settings. A zero count means the renderer reported no loss while the app was showing its layout. The screen can still flicker without reporting one. Restore **On** for the original behavior.

[Simulated Cockpit readout after recovery](previews/m-track-diagnostics.png)

**Alpine GT in 0.13.8.** The graphite sedan has a clean trunk with a centered roundel and M plate. Update the app to get the new bodywork and gallery images. Existing Alpine GT downloads keep their settings.

**Drive modes and steering in 0.13.7.** While parked, open **Cluster 3D → Settings**. Both choices are saved on the head unit.

- **Show in drive modes** defaults to **All modes**. Choose Sport, Comfort, Eco Pro, Adaptive or a combination. For example, **Sport + Comfort** also includes Sport Plus and the Individual variants of these modes. The filter applies to every theme. In excluded modes, or while the BMW drive mode is unavailable with a filter selected, the app releases its layers for the factory display. With **Show on the cluster** enabled, the theme returns automatically when a selected mode is detected.
- **Alpine GT steering sensitivity** ranges from **50% to 150%** in 10% steps. Version 0.13.12 also applies it to the displayed wheels and turn rate.

**Hyperion and Alpine GT in 0.13.6.** Hyperion draws the two meters on each side together, keeping boost, fuel, oil and coolant independent. The cockpit uses 14 of 16 parts and the road uses one part in a separate layer. The original four bar quads, labels and 16 illuminated segments per bar remain. Alpine GT now responds more gently to steering, including when you leave Park with the wheels turned.

**Mesh limit in 0.13.5.** The [native renderer](https://github.com/robertnisipeanu/idrive-apps/blob/main/native/cluster-render/src/mesh_layer.h#L43) accepts up to 16 parts per mesh layer. Hyperion now draws its road separately. Vision, M5 and round layouts draw their main dials in a second layer. Alpine GT keeps its original 15-part mesh. Update the app while parked. You can keep your installed themes.

**Rendering and scrolling in 0.13.4.** This update fixes a shader compilation error affecting all ten themes other than Alpine GT. Existing downloads use the corrected shaders automatically. While parked, swipe left or up for the next page of themes or repositories, and right or down to go back. With the iDrive controller, turn to highlight a page button and press to activate it.

**Theme recovery in 0.13.3.** When switching between different 3D layouts, the app releases the previous scene and waits 1.2 seconds before uploading the replacement. If the renderer rejects the new scene, the app tries once to restore the previous theme if all its mesh layers were shown. The Cockpit page displays the renderer message. If recovery fails, select another theme while parked or switch **Show on the cluster** off and back on to retry.

**Blank page fix in 0.13.2.** Cluster 3D now loads the vehicle interface correctly before drawing the Cockpit page. If you see only the title and back arrow on 0.13.1, refresh the MGU Store source and choose **Update**. This release also keeps the panoramic roof installation fix from 0.13.1.

**iDrive 7 only.** Tested with Node 8.16.2, the head unit's version, and a simulated display.

1. In MGU Store add **Raslin777/mgu-private-apps** as a GitHub **Releases** source. Refresh and install [Cluster 3D 0.22.1](https://github.com/Raslin777/mgu-private-apps/releases/tag/cluster-3d-v0.22.1).
2. Use mgu-deploy 0.8.27 or newer and [Cluster renderer](https://github.com/robertnisipeanu/idrive-apps/tree/main/native/cluster-render) 0.9.0 or newer. Online theme checks also need an active mgu-uplink connection.
3. While parked, turn off any other full-screen cluster app such as My Cluster. Open **Cluster 3D → Settings → Show on the cluster → On**. The default is Off.
4. To return to the factory display, press **Show / Hide** while the custom cluster is visible or set **Show on the cluster → Off**. This leaves your installed themes in place.

**Theme catalog.** [Raslin777/Cluster-3D-Themes](https://github.com/Raslin777/Cluster-3D-Themes) is preconfigured. The app checks for themes at startup, waits if the car is moving, and retries twice if the connection is late. Downloads require tapping **INSTALL**. Turn off **Settings → Automatic theme checks** for manual refresh only. The display, monitor and automatic checks have separate controls.

[Illustrated guide](previews/theme-guide/poster.png) · [Install a theme](previews/theme-guide/03-online.png) · [Remove a theme](previews/theme-guide/05-remove.png) · [Complete walkthrough](https://github.com/Raslin777/mgu-private-apps/releases/download/cluster-3d-v0.13.17/Cluster-3D-theme-guide.zip)

## Alpine GT 3D

![Alpine GT at sunset](previews/polish_curve.png)

[Watch the orbit and drive](https://github.com/Raslin777/mgu-private-apps/releases/download/cluster-3d-v0.13.17/alpine_gt_polish.mp4) · [Front](previews/polish_front.png) · [Cabin](previews/polish_cabin.png) · [Rain](previews/polish_rain.png)

Select **Themes → Alpine GT 3D → Apply**. Alpine is bundled with 0.13.10 and opens first in the PC tester. The in-car default remains Hyperion. Use Cluster 3D 0.13.8 or later for Alpine GT 2.4.1.

[Hood](previews/orbit_hood.png) · [Doors](previews/orbit_doors.png) · [On the road](previews/orbit_bend.png)

**Parked view.** With an explicit P and zero speed, the camera circles the selected vehicle once every 24 seconds. Leaving P or detecting movement immediately restores the driving view. The gauges stay fixed. The view shows the cabin, engine bay, trunk lining, mirrors and lights from every angle.

**Body contacts.** Both `CentralLockingSystemAndPanelStatus` variants from `de.bmw.body.DoorsWindowsRoofMirrors` supply six read-only switches. The left-hand-drive model maps DRD and DRDR to the left doors, PSD and PSDR to the right. `statusContactBootLid` and `statusContactBonnet` control the trunk and hood. Contact values report open or closed. Hinge travel, timing and intermediate positions are simulated. Missing fields and invalid values leave the last valid state unchanged. Unavailable panels default to closed at startup or after a provider disconnect. The model does not command any hardware.

**Windows and roof.** Each side window follows its regulator on WindowsRoofMaster or A4A. The sliding front glass and the fixed rear panel share a recessed roof opening. SunProtectionRoofWindows and A4A supply slide and tilt, with PositionSHD as a slide fallback. The renderer learns each raw range from open and closed reports. Before both stops arrive, intermediate positions use an estimated scale. Movement speeds are simulated.

**Folding mirrors.** Each mirror follows its own ExteriorMirrors status. Park at zero speed also allows central locking to trigger both folds. The tentative numeric lock interpretation uses 1 for unlocked and 2 or 4 for locked. This needs confirmation on the target car. Driving locks alone never trigger the fold. A reported folded mirror stays folded until the mirror status changes or disconnects.

**Ambient lighting.** ComfortFunctionIuK supplies hue or menu selection and AmbientLight supplies the fallback profile, on/off state and two brightness levels. The renderer assumes degrees until a hue above 359 suggests tenths of a degree. Brightness uses a 0–100 scale. Without a usable color it shows blue. Without a brightness reading it uses 82%. To approximate a coded lighting scheme, edit the 12 entries in `materials.ambientSlots` in the Alpine theme. Use `#RRGGBB` for both zones or `#RRGGBB/#RRGGBB` for main and upper trim. The first 11 defaults follow this [iDrive preset reference](https://f90.bimmerpost.com/forums/attachment.php?attachmentid=2528852&d=1613348714#page=10). The twelfth defaults to cyan. A valid direct hue takes priority for the main color. The app reads reported settings only and cannot measure the physical LEDs.

By default, Alpine GT renders a black long-wheelbase sedan with a metallic finish, moving reflections, a full-width light guide and chrome exhaust surrounds. The rear detailing takes inspiration from [BMW’s 2020 7 Series design](https://www.press.bmwgroup.com/usa/article/detail/T0290164EN_US/the-new-2020-bmw-7-series-sedan). The gauge uses a circular blue-and-white roundel with a machined rim. Road markings, reflectors, trees and four mountain ranges move according to distance traveled. Near objects pass faster than the distant summits. Forward travel stops at zero speed.

Alpine GT uses the decoded BMW wheel angle as its sole steering input. Valid primary notifications take precedence for 1.5 seconds. A new backup sample can take over after that interval. A quiet signal holds the last angle until a provider disconnect is detected, so lateral G can never reverse the road. A silent failure with the provider still connected is indistinguishable from a held wheel. Disconnects and missing data target a straight road.

The display filters small movements around center and ramps direction changes with a sensitivity-dependent rate limit. Both axles follow the same projected road curve. The front tires, car heading, scenery and beams use a single filtered steering response. In Park the wheels can turn while the road stays straight, and the curve eases in after leaving Park.

**Wheels and suspension.** Each wheel rolls according to its own path through a bend. The front wheels use Ackermann steering. A 351 mm rolling radius and 14:1 steering ratio are visual assumptions. The body squats under acceleration, dives under braking and settles on damped springs. Longitudinal G drives the animation with speed changes as a fallback. The tires stay grounded. A tricolor M plate sits below the centered roundel.

**Headlights.** The selected vehicle uses the left and right dipped lamps and main beam reported by BMW Light through `LampExterior2`. A valid `Vehicle2.statusLightStatus` supplies missing beam states, including the main-beam flasher. The older `LowBeam` switch is the last vehicle fallback. Explicit off readings keep the beams off even at night. Without usable low-beam telemetry the clock provides dusk-to-dawn illumination, with no lamp symbol. High beams require a reported or simulated high-beam state.

A green symbol indicates dipped beams and blue indicates high beams. Steering aims the light across the inside shoulder, wet pavement and evergreens. The beam shape and turn response are visual approximations. All vehicle inputs are read-only.

**Turn signals.** The rear LED strips and mirror repeaters use the direction reported by BMW Light through `StatusFunctionsIndicators` or `StatusFunctionsIndicators2`. Left, right and hazards flash independently of steering. The reported state starts a local 640 ms cycle with 335 ms lit. Exact phase may differ from the physical lamps. If neither feed is present, the indicators stay off.

**Rolling fog.** The renderer samples a moving three-dimensional density field along each view ray on a 137 × 69 grid. Light scattering comes from the two steering-responsive headlight cones. Distance traveled advances the scenery while wind moves the fog even when parked. Fog density is artistic and varies with daylight and rain. It does not measure actual visibility.

**Weather.** BMW Wiper supplies `rainSensorWiperSpeed` and `wiper` blade position. Rain intensity is a visual estimate based on wiper speed and sensor intensity. Blade movement alone triggers light rain and bridges short pauses between wipes. Each tire throws droplets and fine mist that catch the brake lights and indicators. Speed and residual water control the spray, which stops at rest. Falling rain can continue while parked. A cleaning wipe can trigger the effect too. Without either signal the scene stays dry.

**Brake lights.** A fresh `LampExterior.controlFunctionBrakeLight` reading takes priority, including at a stop. If unavailable for 1.5 seconds, the model estimates braking from longitudinal acceleration or changing speed. That fallback can trigger during engine braking and cannot detect a held pedal at a stop. All lighting and wiper subscriptions are read-only.

The sky, mountain snow, trees, asphalt and paint follow the displayed clock. The default northern schedule puts dusk near 4:24 PM in late December and 8:36 PM in late June. The in-car **Clock time zone** setting defaults to the car clock. After dusk the stars and crescent moon appear.

The central tachometer is 20% smaller in diameter than in 0.6.0 and reads 0–8,000 rpm. Speed and gear stay fixed while the car pitches under acceleration and braking. Shift lamps start at 4,800 rpm, with PREP at 5,300 and SHIFT at 6,000 in the bundled theme. The shift cue reads engine speed directly while the needle uses smoothed data. Camera overrides affect the vehicle while the dial remains aligned with its readouts.

Press **B** in the tester or use the BC stalk in page mode to cycle through four views.

| View | Readings |
| --- | --- |
| [Performance](previews/alpine_gt_comfort.png) | Boost, torque, oil temperature and coolant temperature |
| [Vitals](previews/alpine_gt_vitals.png) | Oil and coolant temperatures, engine speed and stability control |
| [Trip & Fuel](previews/alpine_gt_eco.png) | Session distance, average consumption, fuel volume and odometer |
| [G-Force](previews/alpine_gt_sport.png) | Lateral, longitudinal, combined and peak acceleration |

Session distance uses the change in odometer since Alpine first received a reading during the app session. Unavailable readings show dashes. The PC tester simulates session distance from speed and fuel volume from a 68 L tank.

**Mesh usage.** The Node 8.16.2 smoke test counts 26 of 64 layers with the car strip enabled. One mesh contains 15 parts. Shared terrain strips and indexed upholstery, hood and bumper surfaces reduce duplicate vertices. The dial uses 208 segments. Fog uses a 120 × 60 grid. Projector lenses, machined spokes, drifting clouds and snow cover use existing passes.

| Alpine GT | Vertices | Triangles | Geometry | Estimated renderer memory |
| --- | ---: | ---: | ---: | ---: |
| 2.3.0 | 82,045 | 83,724 | 3,546 KiB | 6.12 MiB |
| 2.4.0 | 59,479 | 74,216 | 2,641 KiB | 5.23 MiB |
| 2.4.1 | 59,475 | 74,214 | 2,640 KiB | 5.23 MiB |

**Renderer update in 0.11.1.** Alpine GT 2.4.0 keeps the same 1920 × 646 scene, mesh, materials, fog samples and particle counts. The shaders skip sky calculations below the horizon, branches outside the scenery, disabled lighting and empty glyph blocks. The native client avoids sending redundant steering, wheel, tachometer and weather data to passes that do not need them.

A local WebGL comparison on an AMD Radeon 860M alternated the previous and updated renderers over daylight, rain, parked cabin and sunset scenes. Across 40 timed batches of 48 frames per version, median render time per frame went from 3.12 ms to 2.93 ms. Eleven matched stills differed by at most one RGB level in at most five pixels per frame. These results describe the PC simulator. Renderer memory is a client estimate. Actual

## Performance monitor

While parked, open **Cluster 3D → Settings → Performance monitor → On**. Return to the main screen to see **Performance**. Use **Switch Tab** to revisit it. The setting is saved and defaults to Off. The monitor works with every theme and adds no layers to the instrument panel.

- **App FPS** counts scene updates per second on the head unit. The [cluster-render protocol](https://github.com/robertnisipeanu/idrive-apps/blob/main/native/cluster-render/PROTOCOL.md) provides visibility events, but no per-frame presentation timestamps or GPU timings. The display can run slower than the app.
- **Mean interval**, **P95** and **Peak** show the average, 95th percentile and slowest start-to-start interval over up to 120 updates. Each bar shows the longer of two intervals. The line marks 16.7 ms and amber marks intervals above 25 ms. Timing resets when output hides or disconnects.
- **Mean JS work** measures elapsed time spent in the app's update function, including any pauses during execution.
- **Resident memory** is RAM occupied by the app process. **JS heap in use** is a subset. Memory readings refresh at most once a second while the tab is open. **Mesh + assets** is a separate renderer budget estimate. Missing measurements show dashes or “Unavailable”.

The PC tester has a **Performance monitor** button and a [direct preview](http://127.0.0.1:8765/?monitor=1). Browser timing and browser heap readings describe only the local preview.

![Performance tab in the PC tester](previews/performance.png)

## PC Interactive 3D Simulator & App Tester

Test the live WebGL 3D cluster, the clickable 1600×520 iDrive central screen, BC stalk button cycling, live theme JSON editing, and local/GitHub theme repos right on your PC:

```powershell
python tools/pc_tester.py
```

In Alpine GT, choose **Park & orbit** for a walkaround. Use the six panel buttons independently or **Close all**. Drag **View** to inspect an angle, then choose **Auto orbit** to resume. [Open the parked preview](http://127.0.0.1:8765/?theme=alpine-gt-3d&gear=P&open=fr,rr,trunk&time=16:55) on the default port. The `open` parameter accepts fl, fr, rl, rr, hood, trunk or all. Set `view` in degrees to hold the camera.

Use the four glass sliders to set percent open. Choose slide or tilt, then try **Park & lock**, **Unlock**, **Cabin color** and **Brightness**. [Preview the cabin at night](http://127.0.0.1:8765/?theme=alpine-gt-3d&gear=P&open=fl,rl&view=308&time=19:38&windows=100,100,64,42&roof=100&ambient=10&brightness=100). The `windows` percentages are front left, front right, rear left and rear right. Use `roof` or `tilt` from 0 to 100, `ambient` from 0 to 12 and `locked=1` for folded mirrors in Park.

While driving, drag **Steering** to take over from Auto-Drive. Use **Lon G** for sustained acceleration or braking, or drag **Speed** at zero longitudinal G to see the body settle. Use **Mountain fog** to select automatic, clear, light, rolling or dense conditions. Choose **Headlights** to follow the clock or force off, low or high beams. Set **Turn signals** to left, right or hazards and select **Wipers** for intermittent, low or high rain. These controls work during Auto-Drive. **Brake lights** can follow longitudinal G or be forced on or off. Choose **Alpine time** to preview a specific hour, then **Use local clock** to resume live lighting. A reproducible night turn is available at [this simulator preset](http://127.0.0.1:8765/?theme=alpine-gt-3d&auto=0&speed=60&steer=-68&brake=1&time=22:15&turn=left&wipers=1&fog=1&headlights=high) when running on the default port.

Shortcuts & features inside the PC Tester:
- Press **`B`** (or click **Press BC Stalk Button**) to cycle BC views (`PERFORMANCE` or `3D ROAD` → `VITALS` → `TRIP & FUEL` → `G-FORCE`)
- Click directly on the **iDrive Central Screen** tabs (**Cockpit**, **Themes**, **Repos**) and buttons
- Edit any theme in `../Cluster-3D-Themes/themes/*.json` and click **Reload Local Themes Repo**, or edit live in the **JSON Editor**
- Add any public GitHub theme repo (`owner/repo`) live

## Theme Repositories (`cluster3d-catalog-v1`)

Default themes live in the separate repository [Raslin777/Cluster-3D-Themes](https://github.com/Raslin777/Cluster-3D-Themes). For the PC tester, clone that repository into a sibling folder named `Cluster-3D-Themes`.
Anyone can fork/publish their own `owner/repo` with `catalog.json` + `themes/*.json` and add it directly in **Cluster 3D → Repos → + Add GitHub Repo**.

### Refresh the official gallery

With the theme repository beside this project, update the theme JSON and run its `python tools/build_catalog.py`. From this project run `python tools/render_theme_gallery.py` with Chrome installed (use `--chrome` to set the executable and `--only THEME_ID` to refresh one theme). This renders the live WebGL simulator, writes full PNGs into the theme repo and generates compressed RGBA images for the app. Run the catalog builder again to include the new preview paths and hashes. Publish the matching app and catalog together.

## Building & Testing

Run the commands below from `projects/Cluster-3D` with Python 3.10+, Git and Node.js. To run the packaged startup check under Node 8.16.2, set CLUSTER_TEST_NODE to the absolute path of that executable and launch the test suite with a current Node.js version. See [NOTICE.md](NOTICE.md) for license details.

```powershell
python tools/build.py             # Builds SDK-free dist/cluster_3d@0.13.10.tgz
python tools/catalog.py          # Writes release metadata and checksums
node tests/cluster_3d.test.cjs    # Runs tests including first launch and tab switching from the .tgz
CLUSTER_RENDER_HOST=<host_service> node tests/renderer_service.cjs    # Asks the real Cluster renderer service
node tests/bracket.test.cjs        # Chicane Pro, also under Node 8
node tests/theme_packs.test.cjs   # Themes with pictures and Grand Touring, also under Node 8. Needs Cluster-3D-Themes beside this repository
node tests/crystal_nav.test.cjs   # Map, download and route of Crystal Deck Nav, also under Node 8
node tools/check-node8.cjs alpine-gt-3d  # Run with Node 8.16.2 for the target smoke test
```
