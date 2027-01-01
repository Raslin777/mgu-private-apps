# Live GPS

An iDrive 7 (MGU) app with a live map: the roads around the car from
OpenStreetMap, and on them what Waze's drivers report (police, accidents,
hazards, road work, closed roads) and how the traffic flows. The reports come
through the OpenWeb Ninja Waze API with **your own API key**, about one request
a minute. You type the key in the app.

**Version:** 0.3.0.

This is not an app by Waze, Google, OpenWeb Ninja or BMW.

## What you need

- A head unit that runs apps made with the
  [idrive7-apps kit](https://github.com/cauliflowermossgrape/idrive7-apps).
- The Store's internet uplink (mgu-uplink) on the head unit. A phone's hotspot
  will do.
- An API key from [OpenWeb Ninja](https://www.openwebninja.com/api/waze). Their
  Free plan has 100 requests a month, which is less than two hours of driving at
  one a minute. Pro has 10,000, which is about 166 hours. (These numbers are
  theirs and may change.)

## Install

In the MGU Store add **Raslin777/mgu-private-apps** as a GitHub source, select
**Releases**, refresh, and install **Live GPS**. Or download the package from the
[release](https://github.com/Raslin777/mgu-private-apps/releases/tag/live-gps-v0.3.0).

## Spoken alerts

Live GPS 0.3.0 adds optional spoken HUD reports through BMW Readout2.

1. While parked, open **Live GPS → HUD** and turn on **HUD list** and **Speak alerts**. Voice is off by default. Press **Test voice** once the car reports zero speed. A successful request shows **Test sent to BMW**.
2. Choose **Max alerts**. Select **3** for the top three. Speech follows your HUD categories, range, distance units, area setting and row count. It distinguishes reports ahead from those in the area.
3. Enable **Start with car** with a saved API key for background alerts. Speech uses the same report requests as the HUD.

The app announces new entries one at a time and suppresses repeats from changing distances, reordering and brief dropouts. Pending reports drop out when they leave the list or wait longer than 25 seconds. Turn off **Speak alerts** to keep the visual list alone.

Speech requires BMW to accept the app's readout requests. The HUD tab shows errors if the service is unavailable or refuses access. The software tests used a simulated BMW service. Actual speaker playback, audio mixing and background permissions on a physical car remain unverified.

## HUD interruptions

Live GPS 0.2.1 fixes two ways the HUD list could blink out between updates.

- A narrower or capped search can omit a nearby report. Live GPS now keeps it through one incomplete refresh, within its original lifetime. Complete results can still clear it immediately.
- If navigation stops updating, Live GPS can use a current valid backup position even when the car has moved only a short distance.

Enable **HUD list** and **Start with car** for background alerts. If the list disappears again, check **Live GPS → HUD → Last gap** once parked, before turning the HUD off or ending the session. The message stays available after alerts return.

The request rate is unchanged. Both dropouts were reproduced and retested locally with simulated data. The physical HUD still needs in-car verification.

## Movable HUD alerts

Open **Live GPS → HUD** while parked. Turn on **HUD list** to show up to three reports on a compatible BMW head-up display. The HUD needs Cluster renderer installed separately. The map works without it.

- Select **Police**, **Accidents**, **Hazards** and **Traffic** independently. Police includes camera reports. Hazards includes weather and road work. Traffic includes closures.
- **Ahead** gives distance along the matched road or route. **Area** gives straight-line distance. Turn off **In the area** for matched reports only. The HUD skips reports classified as behind you or for the other side. Congested road segments without a known direction can appear as Area.
- Choose **1–3** alerts and a range of **1, 3, 5 or 10** in your selected miles or kilometers. The Waze search area still limits availability.
- While stationary, use **Locate on HUD** for an eight-second outline. Move the list with **Left**, **Right**, **Up** and **Down**. The app saves the position. **Reset** returns it to the upper right. Keep the speed readout and factory warnings clear.
- **Start with car** keeps reports updating after leaving Live GPS and starts updates at the next head-unit boot with a saved key. The HUD and background switches both default to off. Enable both for a persistent list. Background updates use your existing OpenWeb Ninja quota, internet connection and map download settings.

![Live GPS HUD controls with example distances](https://github.com/Raslin777/mgu-private-apps/releases/download/live-gps-v0.3.0/live-gps-hud.png)

The example list stays on iDrive. The windshield shows only matching live reports or the temporary placement outline. A blank HUD does not mean the road is clear. Community reports may be inaccurate, incomplete or delayed.

Tested in software with Node 8.16.2 and a simulated 800 × 480 HUD. Physical HUD visibility and startup on a car remain unverified.

## First start

The app opens on the page **API key**. Type the key with a finger or the iDrive
controller and press **Save**. The app tries it at once (one request) and says
whether it works. Digits, capitals and small letters have a color each, because
0 and O look alike.

To correct a character, touch it: **Delete** takes it off, and the next one you
type goes in its place. What you typed is kept for five minutes if you leave the
page.

Typing works while the car is parked. For a passenger there is a setting that
allows it while driving.

No key yet? Switch on **Simulated drive** in the settings. It shows everything
on a drive through Chicago with invented reports, and sends no requests. (Only
a press on "Test" sends one.) It ends by itself when the car drives off.

## The pages

| Page | What it shows |
|---|---|
| **Map** | The roads around the car, the traffic on them in yellow to red, a round sign for each report. Top left the next report on your way with its distance, or one nearby if there is none. Tap a sign to see what it is. |
| **Alerts** | All reports around you as a list. Press one to see it on the map, which zooms out as far as that takes. If it lies behind you, its sign beside the car points the way. |
| **Go to** | Search for a place, pick it, and the route is drawn on the map, with distance and time. The places you drove to are kept in a list. |
| **API key** | Whether the key works, how many requests went out today and in the last 31 days. Test, change or remove the key. |

The map zooms by itself with the speed, until you zoom by hand; **Auto** gives
it back. The button at the bottom right goes through tilted, from above, and
north up.

**No turn-by-turn directions.** The API sends a route's line, length and time,
but no turns. The app draws the line. It does not speak and does not say when to
turn. It takes the route Waze recommends, or another one that is more than 5 %
quicker by Waze's own times, but not if only that one costs a toll. It does not
say whether the route costs a toll, and never takes one for cars with several
people in them while there is another.

### Which reports count as on your way

A report is on your way if it lies ahead on your route, or without a route, ahead
on the road you are on, and if it is for your direction of travel. Waze says for
which direction a report is. Where one does not say, the app looks at the map: on
a road with a median it tells the two sides apart, because the map has them as
two one-way roads, and on any other street the report counts for both directions.

**Reports for the other side of your road** are shown too, and marked: the sign is
dimmed and carries a small white disc with two arrows, and the card, the rows
under it and the list say "Other side". The large card at the top left is for your
own side first. It shows one for the other side only when there is none for yours
within its reach.

The list starts with what you come to first, on either side. Reports behind you
and farther away follow, marked "Behind you" and "In the area". They are never
shown as the next one.

"No alerts for 8 mi" means that the last answer had no report on the next 8
miles of your way, on either side. The app says so only as far as that answer
reached.

## The roads

The roads come from the internet the first time you drive somewhere, and then stay
on the head unit, also when it restarts and where there is no internet. In the
middle of a big city that first time takes 1 to 1.5 MB of
data for every 5 km square and about 5 MB for every 20 km square, a quarter of
that or less when the map server packs its answers, and much less in the country.

**Changes on the map.** After a start, the saved squares are on the map at once.
In the background the app then asks for each square around the car what has
changed since it was saved. Mostly that is nothing, or a few roads, and takes 0 to
50 KB. Only what has changed is put in. When roads were removed, the app fetches
the whole square again, because the servers do not say which ones are gone. Each
square is asked about once after a start and not again within 20 hours. If no
server answers, the saved square simply stays.

**Room.** The app asks the head unit for 100 MB and uses up to 80 MB of it for the
map. A 5 km square of a big city takes about 45 KB there and a 20 km square of
main roads about 125 KB, so that is about a hundred 20 km squares of dense city with
every street, and far more in the country. When it is full, the squares farthest
from the car make room.

The map servers are free public ones. They are often busy: on some days every
second question is refused, or takes half a minute. The app then asks the other
one after a few seconds, and waits longer after each failure. It asks for the
roads ahead of the car early, so you notice this mainly on a fast drive through a
new area.

## Requests

At most one request goes out by itself in the time you set (one minute by
default, 30 seconds to 5 minutes). Alerts and traffic take turns, so with one
request a minute each is up to two minutes old. Switch traffic off in the
settings to ask for alerts every minute.

Asked for at once, on top of that, at most ten times in ten minutes: a test of
the key, a search, and the route to a place you picked. While a route is under
way its times are asked for again every five minutes, in place of one of the
others.

Automatic Waze requests pause with Live GPS off screen unless **Start with car**
is on. As long as that option is enabled, the same map and report requests can
continue in the background, including refreshes of an active route. The package
starts at boot to check the saved preference. With the option off it waits for
the first visible page before reading GPS and speed. Automatic Waze requests
also require internet and a known position. A car that stands for long is asked for less
often. At the limit in the settings (10,000 requests in 31 days by default) the
app stops asking. **On another plan, set the limit to match it.** The app counts
its own requests only: the same key used elsewhere is not in that number, and
OpenWeb Ninja's month may start on another day.

If the key is refused, the app tries again after 10 minutes, then after 30, then
once an hour. A new key, or a press on "Test", is tried at once. After other
errors it waits from one minute up to an hour, depending on what the server says.

## What is sent where

| To | What |
|---|---|
| OpenWeb Ninja, about once a minute | Your key, and a box of some kilometers around the car, with its edges rounded to about 1 km. |
| OpenWeb Ninja, for a search | Your key, what you typed, and the car's place rounded to about 1 km, so that places near you come first. |
| OpenWeb Ninja, for a route | Your key, **exactly where the car is**, and where you want to go. Again every five minutes while the route is on, and when you leave it. |
| Public OpenStreetMap servers (Overpass) | Which squares of the map are needed, about 5 km and 20 km wide. Each is fetched once and kept. After a start, what has changed in it since. |

The key is saved in the app's own folder on the head unit, **not encrypted**. It
is not in the package and not in the log, and once it is saved the app shows only
its last four characters. The places you drove to are saved there too ("Forget
all" on the page **Go to** removes them). Where the car is, is never saved or
logged. But the map squares that were downloaded stay on the head unit (80 MB at
most, those nearest the car), and they show which areas the car has been in.

Everything is sent encrypted, and the app checks that it talks to the right
server before it sends the key. It does not check whether a server's certificate
is out of date, because a head unit's clock can be wrong.

## Settings

| Setting | Default |
|---|---|
| HUD list / Speak alerts / Start with car | all off |
| Police, accidents, hazards, traffic and area filters | all on |
| HUD maximum reports / range | 2 / 3 mi or km |
| Map view: tilted, from above, north up | tilted |
| Distances and speed: miles or kilometers | miles |
| One Waze request every: 30 s to 5 min | 1 minute |
| Traffic on the roads | on |
| Stop at this many requests in 31 days | 10,000 |
| Download the roads around the car | on |
| Allow typing while driving (for a passenger) | off |
| Simulated drive | off |

## Please note

Reports come from other drivers. They can be wrong, late or missing. Look at
the road, not at the map, and follow the signs and the law. In some countries
and states an app that warns of police or speed cameras may not be used while
driving: you have to know the rule where you drive.

## Build and test

Needs Node 22 or later (26 was used) and Python 3. The head unit itself runs
Node 8.16.2; for the second line a copy of its `node.exe` has to be in `.cache/`
as `node8.exe`.

```
python tools/build.py
node --test tests/*.test.cjs
node tools/check-node8.cjs
```

The first build fetches the app kit at a fixed commit into `.cache/`. The package
is `dist/live_gps@<version>.tgz`. BMW's software is neither needed nor included.

`node tools/try.cjs` runs the whole app in a browser on the PC (it prints the
address). It opens with the simulated drive. You can try your key there before it
goes into the car:

1. Type it on the page **API key** and save it.
2. Stop the program and start it again with `--drive`. Now a car drives through
   Chicago, with real roads and real reports around it. (Typing is locked while it
   drives, so the key has to be in before.)

The key is then saved on the PC as well, not encrypted. **Remove** on the page
**API key** deletes it there.

## License

GPL-3.0-or-later as a whole, because it uses the network and certificate code of
the [idv7lol](https://idv7lol.com) contributors. The files written for this
app are also available under MIT. Map data © OpenStreetMap contributors, Open
Database License. Traffic data: Waze via OpenWeb Ninja. See
[NOTICE.md](NOTICE.md).
