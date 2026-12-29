# Ghost Race

An iDrive 7 (MGU) app that lets you race a saved run instead of a car beside
you: 0-60 mph, 1/8 mile, 1/4 mile and 60-130 mph. Your rival is one of 8,451
stock cars, another driver's run from the online leaderboard, or your own best.

![A quarter mile against a stock car, both cars side by side](previews/race.png)

**For a drag strip or a closed course only.** Racing on a public road is illegal
and kills people.

**Version:** 0.2.2. The pictures show the app's own screens. The racers in them are
made up.

**On this page:** [Features](#features-at-a-glance) ·
[What you need](#what-you-need) · [Install](#install) ·
[First start](#first-start) · [Race](#race) · [Time slip](#time-slip) ·
[Instrument cluster](#instrument-cluster) · [Bimmer Race Night](#bimmer-race-night) ·
[Rivals and filters](#rivals-and-filters) ·
[Groups](#groups) · [Leaderboard](#leaderboard) · [Posting a run](#posting-a-run) ·
[My runs](#my-runs) · [Driver](#driver-your-name-and-code) · [Settings](#settings) ·
[How right the times are](#how-right-the-times-are) ·
[What leaves the car](#what-leaves-the-car) · [Build](#build)

## Features at a glance

| Feature | What it does |
|---|---|
| Four races | 0-60 mph, 1/8 mile, 1/4 mile and 60-130 mph |
| Bimmer Race Night | Brackets and best-run nights with friends, with a code to join and a crown to win |
| Rivals | 8,451 stock cars, drivers from the leaderboard, your own runs |
| Start lights | Three ambers and a green, with your reaction time |
| Live race | Both cars side by side, your speed, the clock and the gap |
| Instrument cluster | The race in front of the driver as well |
| Time slip | All four times of a run against your rival's |
| Filters | Hide or show stock cars, and filter by make, model, year and more |
| Groups | Your own collections of cars and racers |
| Leaderboard | Stock and tuned cars apart, for each race |
| Posting | Only after you say yes to that run |
| Your name | Yours alone, and it comes back after a reinstall |
| Simulated runs | Try everything in the garage |

## What you need

- A head unit that runs apps made with the
  [idrive7-apps kit](https://github.com/cauliflowermossgrape/idrive7-apps).
- **For your name, the leaderboard and race nights:** the Store's internet uplink (mgu-uplink)
  on the head unit. Racing works without internet.
- **For the instrument cluster:** Cluster renderer 0.9.0 or newer from
  [robertnisipeanu/idrive-apps](https://github.com/robertnisipeanu/idrive-apps).
  Without it everything is on the centre screen.

You need no GitHub account and no key.

## Updating from an older version

Refresh this repository in MGU Store and update Ghost Race in place; do **not**
uninstall first. On launch, Ghost Race now checks the relay without sending a
driver code or run. The Driver page shows connection status and has a Test
internet button. If the hotspot is not connected, connect it in MGU Store;
offline racing remains available, and the connection check retries automatically.
Previously chosen names and saved runs remain in the existing app data, if the
platform preserves it during the update. Keep a photo of your driver code before
updating; a reinstall can erase local runs. An existing registered driver can
recover their name using their driver code or a previously linked head unit.
If you never registered, choose a name on the Driver page and press **Take this name**.
Version 0.2.2 saves that explicit request locally even when offline, and retries
automatically when the connection returns, including after a restart. If the
name has been taken, choose another. Cancel the pending request on Driver. A
failed name request from a version before 0.2.2 may need to be submitted again.
Old offline runs that are still saved appear in **My runs** as unposted; choose
which ones to submit. Older versions did not record a failed posting request,
so unposted historical runs are not uploaded without confirmation. In 0.2.1,
an explicitly confirmed leaderboard post is queued if the connection fails,
and retries while connected; cancel it from My runs. Race Night submissions
still require the normal confirmation and timing rules. Nothing is posted
without your explicit action.

0.2.1 adds source-bound DNS for affected MGU Uplink kernels, a bounded retry
for temporary registration failures, and independent relay-side registration limits.

Version 0.2.2 also counts each opened installation once, independently of
registration. The random installation token is saved locally and reported when
connected. Opt out in Settings. There is no launch history or driver data in
the installation count. Older versions do not report it.

## Install

In the MGU Store add **Raslin777/mgu-private-apps** as a GitHub source, select
**Releases**, refresh, and install **Ghost Race**. Or download the package from the
[release](https://github.com/Raslin777/mgu-private-apps/releases/tag/ghost-race-v0.2.2).

## First start

1. Read the notice and press **I understand**.
2. Pick a name. The app asks at once whether it is free.
3. Type what you drive, and say whether it is stock or tuned.
4. Take a photo of your driver code.

You can skip the name and race right away. You need it to post a run and for race
nights.

![The notice on the first start](previews/first-start.png)

![Picking a name](previews/pick-a-name.png)

## Race

Choose one of the four races at the top, and press the bar beside them to choose a
rival. You can also race the clock alone.

- **0-60, 1/8 mile, 1/4 mile:** stop on the line. After a second the app says
  **Ready**. Go when you like. The clock starts after the first foot of rolling,
  as at a US drag strip.
- **60-130 mph:** drive below 60 mph and accelerate. The clock starts by itself at
  60 mph.

![Ready on the line](previews/race-ready.png)

**Start lights.** When the car stands, press **Start the lights**. Three ambers
come half a second apart, then green. The wait before the first amber changes
every time. You see your reaction time afterwards, or that you left before green.

![Two ambers on](previews/start-lights.png)

**During the race** you see your speed, the clock and the gap in seconds: green
with a plus when you are ahead, orange with a minus when you are behind. Your
rival's car moves the way that run was driven.

**The run ends** when you lift, stop, or have done the 1/4 mile and 130 mph. Stay
on it after the line and one run can give you all four times. A run without any of
them is not kept.

The clock runs only while the Race page is on show, so nothing is timed or kept
in ordinary driving.

## Time slip

After the run you get all your times beside your rival's, with the gap for each,
and your speed at the 1/8 and the 1/4 mile. **Race again** puts both cars back on
the line.

![The time slip of a won race](previews/time-slip.png)

## Instrument cluster

With the Cluster renderer, a small strip in front of the driver shows **Ready**, the
start lights, both cars with the gap, and the result. It is there only while you
race and for 15 seconds afterwards. Settings move it to the top, the middle or the
bottom, or switch it off.

![Ready, lights, race and result on the instrument cluster](previews/cluster.png)

## Bimmer Race Night

A race night is an event you make for your friends: everybody runs when and where it
suits them, on their own strip, and the app keeps score. You need a
[name](#first-start) and the internet uplink.

![The race nights that are open to you](previews/race-nights.png)

### Make a night

Press **New night** and choose:

| Choice | What there is |
|---|---|
| Race | 0-60 mph, 1/8 mile, 1/4 mile or 60-130 mph |
| Type | Best run, or a bracket of 4, 8 or 16 |
| Who wins | The quickest time, or whoever comes closest to their own prediction |
| Cars | Stock, tuned or both |
| When | Tonight, this weekend, one week, or a day in the next two weeks |
| Who can join | One of your groups, people with the code, or everyone |
| Name | The app suggests one, and you can type your own |

![Making a night](previews/race-night-new.png)

You get a code of six letters and digits. Friends type it under **Enter a code**.
Racers in the group you chose find the night in their own list as an invitation. The
QR code opens a page that shows the night live on any phone, without the app.

![The code, the QR code and who is in](previews/race-night-code.png)

### Best run

Everybody runs as often as they like until the night ends, and the best run counts.
You see your place and the time you need for the next one.

![A best-run night](previews/race-night-best-run.png)

### Bracket

- **Qualifying** first: everybody's best run sets the order. The first meets the last,
  the second the one before, and so on.
- **Empty spots go to stock cars** with about the right times.
- **Each round** has a time limit and up to three runs for each driver. The best one
  counts, and the winner moves up by itself. Who does not run is out.

![The final of a bracket of eight](previews/race-night-bracket.png)

**Open my match** shows both sides. **Race against their best run** puts your
rival's run beside you.

![A match](previews/race-night-match.png)

### Closest to your prediction

You say your time before you run. Whoever comes closest to their own time wins, so a
slow car can beat a fast one. Going quicker than you said puts you behind everybody
who did not.

![Saying your time](previews/race-night-your-time.png)

### Counting a run

The app asks before each run counts. Only runs made after the round began count, and
after you said your time if the night is about predictions. You can also count one
later from [My runs](#my-runs).

![The question before a run counts](previews/race-night-question.png)

### What the host can do

Take somebody out, add an hour or a day, draw the bracket early, or end the night. The
host cannot change a time.

### Crowns

The champion wears a crown beside the name on the [leaderboard](#leaderboard) for a
week. The **Hall of Champions** keeps the past nights and shows who has the most
crowns. There is no crown when a stock car wins or when nobody else ran.

![The champion](previews/race-night-champion.png)

![The Hall of Champions](previews/hall-of-champions.png)

## Rivals and filters

The Rivals page lists everybody you can race, the quickest first, with the time for
the race you chose. Press a row to race it.

![The list of rivals](previews/rivals.png)

| Button | What it does |
|---|---|
| Stock cars shown / hidden | Shows or hides all stock cars |
| Drivers | Shows or hides runs from the leaderboard |
| My runs | Shows or hides your own runs |
| Search | Finds words in a make, a model or a driver's name |
| Sort | Quickest, by name, newest, or most power |
| Groups | Only one of your [groups](#groups) |
| Make, Model, Year | One of 74 makes, then its models. Model years from 2000 |
| Type | Cars, or SUVs and trucks |
| Power | Gas, diesel, hybrid or electric |
| Drive, Gearbox | Front, rear or all-wheel. Automatic or manual |
| Close to my best | Only rivals within 0.2, 0.5 or 1 second of your best time |
| Tested | Only cars with a published road test |
| Clear all | Takes every filter off |

The filters work together, and each offers only what still leaves a car. The app
remembers them.

![Filters for a BMW of 2023 within 0.2 seconds of the own best](previews/rivals-filters.png)

![Choosing a make](previews/rivals-makes.png)

![Searching by typing](previews/rivals-search.png)

## Groups

Put cars and racers you care about together: the cars at your next track day, your
friends, the cars you want to beat. **Favorites** is there from the start.

![All groups](previews/groups.png)

- **New group** makes one. You can have 20, with 200 cars and racers in each.
- **Add or remove** opens the list of rivals with all its filters. Press a row to
  put it in, press it again to take it out, then **Done**.
- **The round button** on any row in Rivals or the Leaderboard puts just that car or
  racer into a group, or takes it out.
- **Race them** shows only this group among the rivals.
- **Leaderboard** shows how this group ranks.
- **Rename** and **Delete group** do what they say. Delete asks for a second press.

![One group, with a button to take each one out](previews/group.png)

![Adding cars and racers to a group](previews/groups-add.png)

![Putting one car into a group from its row](previews/group-from-a-row.png)

A racer can be added once they have a run on the leaderboard. Groups are kept on the
head unit, and a reinstall clears them. Nobody else sees one, unless you make a race
night for it.

## Leaderboard

One list for stock and one for tuned cars, for each of the four races. Press a
driver to race that run.

![The leaderboard](previews/leaderboard.png)

- **Show factory times** puts the stock cars between the drivers, so you see what
  you would have beaten.
- **Group** shows only the cars and racers of one group.
- **Refresh** looks for new runs now. The app also looks when you open the page.
  Without internet it shows the last list it has.

![A group's leaderboard with factory times](previews/leaderboard-group.png)

**A crown** beside a name marks a champion of the last week's
[race nights](#bimmer-race-night).

![A leaderboard with two crowns](previews/leaderboard-crown.png)

The same leaderboard is on the web:
[Ghost-Race-Times](https://github.com/Raslin777/Ghost-Race-Times/blob/main/LEADERBOARD.md).

## Posting a run

Nothing is posted by itself. **Post to the leaderboard** first shows what would go
out: your name, your car and the times. It is sent only when you press **Post it**.
**Don't post** keeps the run on the head unit, and you can still post it later from
My runs.

![The question before a run is posted](previews/post-question.png)

A posted run is on the leaderboard after about a minute. To have one removed, open an
issue in [Ghost-Race-Times](https://github.com/Raslin777/Ghost-Race-Times/issues).

## My runs

The app keeps your last 30 runs, and your best one in each race however old it is.
Best times are green. You can race a run, post it, count it for a race night
or delete it.

![Your own runs](previews/my-runs.png)

## Driver: your name and code

![The driver page](previews/driver.png)

- **Name:** 2 to 20 letters and digits. Nobody else can take it. You can change it,
  up to three names in all.
- **What you drive,** and whether it is stock or tuned. That decides which
  leaderboard a run goes to.
- **After a reinstall** your name comes back by itself, because the service knows
  your head unit. See [What leaves the car](#what-leaves-the-car).
- **Driver code:** gives you your name back on another head unit, or where the serial
  number cannot be read. Anybody who has it can post as you, so keep it to yourself.

The name goes with the head unit. If you sell it, whoever installs this app on it is
taken for you.

## Settings

| Setting | Choices |
|---|---|
| Race on the instrument cluster | On (default) or off |
| Place on the instrument cluster | Top (default), middle or bottom |
| Allow typing while driving (for a passenger) | Off (default) or on |
| Simulated runs | Off (default) or on |
| Count this installation once (anonymous, no driver data) | On (default) or off |

**Simulated runs** let you try the app while parked. The car drives by itself, the
screen says SIMULATED, and such a run is never kept,
posted or counted for a race night.

![A simulated run, here the rolling 60-130 race](previews/simulated-run.png)

Everything works by touch and with the iDrive controller. Typing is locked while the
car moves.

## How right the times are

- **Your own times** come from the car's speed signal, not from GPS or a light
  beam. Distance is worked out from speed. Expect small differences to a drag
  strip's slip.
- **Stock times are estimates** unless a car is marked "tested", which 85 are. They
  come from a model fed with the EPA's figures. On cars it had not seen, the 1/4 mile
  was typically 2.3 % off, 0-60 mph 7.3 % and 60-130 mph 6.7 %, and for some cars a
  good deal more.
- **Missing:** cars before model year 2000, cars sold only in Canada or Mexico, heavy
  pickups and some versions. Speed limiters are not known.

## What leaves the car

- **When you take a name:** the name and a secret made from your driver code.
- **When you post a run:** the car you typed, stock or tuned, and the speed readings
  of that run. Posted runs are public, with your name, a driver id and the date.
- **For a race night you make or join:** your name, the car you typed, stock or tuned,
  and the night's name and settings. If you make it for a group, also the group's name
  and the driver ids of its racers.
- **When you say yes to counting a run:** its speed readings and when it was made.
  Others can race against them until about two days after the night. Anybody with the
  code sees the names, cars and times. A night for everyone is listed for all drivers.
  Results stay in the Hall of Champions.
- **After the first start, until the service knows you:** a scrambled number made from
  the head unit's serial number. The app reads the serial number with one read-only
  question to the head unit. It does not keep, show or send the serial number itself.
  The service keeps a second scramble of it and shows it to nobody.

- **For installation statistics:** one random app-specific installation token,
  when the app has been opened and internet is available. The count stores only a
  hash of that token in a separate database; no name, vehicle, driver code,
  head-unit identifier, run, timestamp or launch history is stored with it.
  Opt out in Settings before reporting. Reinstallation or erased app data may
  create a new token. The internet service sees your IP for rate limiting, as
  with other requests; it is not part of the installation count.

No location and no VIN. The leaderboard and the list of cars are read from GitHub,
which sees your internet address like any website does.

## Build

```
python tools/build.py
node --test tests/*.test.cjs
```

- The build fetches the app kit into `.cache`. The tests of the pages use it too.
- `node tools/check-node8.cjs` runs the tests with the head unit's Node version, if
  a `node8.exe` is in `.cache`.
- `tools/sync.cjs` takes the race model and the stock car list from a copy of
  [Ghost-Race-Times](https://github.com/Raslin777/Ghost-Race-Times). It expects that
  copy in a folder `times` beside this one.
- `node tools/preview.cjs --guide` and `node tools/preview-nights.cjs --guide` draw the
  pictures on this page again.
- The tests and pictures of the race nights play them on the online service's
  own code, which is not in this repository. Without it these tests are skipped.
- `python tools/catalog.py --base-url <address>` writes the Store's files for a
  release.

Licenses are in [NOTICE.md](NOTICE.md).
