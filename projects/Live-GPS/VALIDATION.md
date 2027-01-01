# Live GPS 0.3.0 spoken HUD reports

The kit checker matched the speech methods and status getter to a local
iDrive 7 interface catalog. The packaged adapter was exercised with a
simulated provider for registration, assignment of a readout instance,
readiness, text submission, access refusal and cleanup.

The HUD and voice tests cover rank, filters, imperial and metric distances,
background opt-in, stale position, suspended layers, parked testing, brief
gaps and cancellation while BMW is busy. A report ID is remembered for
ten minutes after it leaves the list, in memory only. Speech testing in the
car is still needed to establish service availability, background access,
speaker output and interaction with other audio.

# Live GPS 0.2.1 HUD continuity

A simulated background drive reproduced a report disappearing at 122 seconds
as a crowded search narrowed, then returning at 242 seconds. A second test
paused navigation updates while a valid satellite position continued. In both
cases the updated HUD kept the report visible. Additional tests cover explicit
removal, expiry, renderer suspension and GPS recovery.

The packaged client also ran on the PC renderer simulator for ten minutes
with an unchanged alert list, followed by layout and visibility checks.
All 608 checks passed over 38,304 frames. This does not establish which
condition occurred in the car or verify a physical HUD subscription.

# Live GPS 0.2.0 HUD verification

The packaged client produced a transparent list and an eight-second position
guide. A PC build of Cluster renderer 0.10.0 with a simulated HUD accepted
23 protocol packets across 504 frames, including eight layer checks. The test
covered changes to row count, placement, filters, guide and clearing the HUD.
It cannot confirm a physical RAMSES subscription, windshield alignment, or
operation on the car. Test data and network responses were simulated.

The automated suite now includes headless opt-in, saved key, background limits,
HUD controls, age and direction filters, traffic distance, disconnect and renderer
refusal. The previous release's results below are historical.

# Live GPS 0.1.1 validation — December 25, 2026

Built and tested on a PC, also with a real key and real answers of the Waze API.
**Nothing was run on a car.**

## Tested

**Automated tests:** all 524 pass, on Node 26.14.0 and on the head unit's own
version, Node 8.16.2. Among other things they cover broken, slow, oversized and
unexpected answers of every server, a full or failing disk, a wrong clock and one
that is put right, every page with a finger and with the controller, and what is
in the finished package.

To see whether the tests notice mistakes, 490 were put into the code on purpose,
one at a time, in 0.1.0, before its last round of changes. The tests noticed all but 18.
About eight of those change nothing but the speed, or nothing at all; the other
ten concern details of finding the road and of roundabouts.

**In the app kit's emulator** (`node tools/try.cjs`: the real app process, drawn
by the head unit's own drawing engine in a browser, with finger and controller):

- the simulated drive with the three map views, zoom by hand and back to Auto,
  the alerts list and its filters, a report picked in the list, on the map and
  with "Next alert", the settings, and typing on both keyboards;
- a character of the typed key touched, deleted and replaced;
- BACK leaves the app, also with a report picked, as the head unit does it with
  every app of this kit; opened again, the app stands where it was;
- the wide layout and the narrow one, in which the head unit keeps its own bar;
- with `--drive`, a car that drives through Chicago while the app fetches the
  roads itself from the public OpenStreetMap servers: 9 squares, about 460 KB.
  The first try met a busy server and was repeated; one square took 52 seconds.
  After a restart the saved roads were on the screen at once;
- the key page said "Typing works while the car is parked" while that car drove;
- in 0.1.1, a restart with ten saved squares: their roads were on the map within
  two seconds of opening it. Then the app fetched the one square that was missing
  and renewed the others in the background, while the map stayed as it was.

**With a real key** (about 34 requests, big cities in the US and one in Turkey):

- Reports, traffic, search and routes are all answered and read, also with the
  head unit's Node version. Answers took 0.6 to 9.4 seconds, the longest for a
  route of 340 km.
- With `--drive`, the whole app ran for about three minutes on real roads with
  real reports: the map, the list, the distances and one request a minute.
- The app's core searched for an airport, got a route of 38 miles, followed it for
  5.5 simulated minutes without once taking the car to be off it, noticed when the
  car drove 250 m beside it, and got a new one.
- This showed mistakes that are now put right. No route was read, because its
  points are written differently than documented. The direction of a report was not
  used. When an answer about traffic was full, the app did not ask for a smaller
  area. Closed turns had no name of their own.
- 42 of 46 reports in the last answer of that drive say for which direction they
  are. Compared with the map, the direction is that of the road within 10 degrees
  nearly always. The others are mostly closed side streets at a crossing. On 35
  divided roads the place alone would have put 2 reports on the wrong side.
- On 17 real routes, a calculation of its own found the same reports on the way as
  the app did, apart from those more than 40 km away, which the app leaves out.
- One answer holds at most 200 reports, the newest first. In the middle of a very
  big city the box around the car can hold more. The app then asks for a smaller
  one.
- A route of 340 km has fewer points than a short one. On two parts of it that
  were compared with short routes, its line was at most 38 m beside the road.
  The app takes a car to be off the route from 60 m on.

**Requests.** Four simulated hours each, with a made-up key and invented answers:

| What happens | Requests to the Waze API |
|---|---|
| Driving, alerts and traffic in turn | 60 an hour, never two within 60 seconds |
| The same with a route | 60 an hour, and one for the route when it is picked |
| Parked | 13 an hour |
| The app is not on the screen | none |
| Internet for five of every ten minutes | 30 an hour |
| The API answers every request with an error | 7 an hour |
| "Too many requests" or "quota used up" every time | 7 in four hours |
| The key is refused every time | 6 in four hours |
| The limit is set to 200 | 200, then none |
| Search, route and test pressed without a pause | 114 an hour |

The app's own count was right each time. It leaves out requests that reached no
server. If the head unit loses power, those of the last minute can be missing.

**The key** is in one header of the requests to `api.openwebninja.com`, and in no
address, log line or other request. A server with another name in its
certificate, or a certificate that is self-signed or from an unknown issuer, got
nothing: the app hung up first. Certificates with wrong dates are taken, because
a head unit's clock can be wrong.

**Which road the car is on.** 18 simulated drives, 375 km, over the real map of
Chicago, with the car's position made wrong on purpose:

| Error of the position: half of the time below, 95 % of the time below | In town | City with its expressways | Motorways |
|---|---|---|---|
| 4 m, 10 m | right 99 to 100 % of the time | 99 % | 94 to 98 % |
| 8 m, 24 m | 97 to 99 % | 92 to 97 % | 86 to 89 % |

Where it is wrong, it is mostly a road a few meters alongside: an exit, or the
express lanes next to the others. The name was wrong less often (motorways: 0 to
2 % and 5 to 11 % of the time). The longest stretch on the wrong road was 47
seconds.

**Which reports count as on the way.** Six drives over the same map without a
route, the position wrong by about 4 m, and reports put in places where the right
answer is known, each with its direction, wrong by about 6 degrees. So often each
was shown as on the driver's own way:

| Report | Motorways | City |
|---|---|---|
| On the way the car then took, 200 m ahead | 89 to 92 % | 80 to 84 % |
| The same, 600 m ahead | 76 to 84 % | 58 to 62 % |
| The same, 1200 m ahead | 64 to 74 % | 33 to 46 % |
| On the other side of a divided road, 300 m ahead | 0 % | 0 % |
| The same, 1000 m ahead | 0 to 3 % | 0 % |
| The same, 2000 m ahead | 7 to 15 % | 0 % |
| Ahead on a street without a median, for the other direction, 200 m | too few | 0 to 5 % |
| The same, 600 m ahead | too few | 0 to 2 % |
| Behind the car, 60 to 900 m | 0 % | 0 % |

And so often as "Other side", new in 0.1.1:

| Report | Motorways | City |
|---|---|---|
| On the other side of a divided road, 300 m ahead | 99 to 100 % | 100 % |
| The same, 1000 m ahead | 94 to 97 % | 92 to 100 % |
| The same, 2000 m ahead | 74 to 83 % | 22 to 100 % |
| Wrongly: on the way the car then took, 200 m ahead | 1 to 3 % | 0 to 3 % |
| The same, 600 m ahead | 1 to 4 % | 0 to 3 % |
| The same, 1200 m ahead | 1 to 8 % | 0 to 4 % |

Without the direction, 71 to 88 % of those on a street without a median were shown
at 200 m. The reports for the other side of a motorway that were still shown lie
where the car then took an exit: on the road it was on, the other side was never
shown.

Without a route the app cannot know where you will turn. In an earlier round 97 %
of the 970 reports ahead that it did not name lay behind a turn of more than 35
degrees or an exit. They are in the list all the same. With a route it named every
report ahead, at 196 places on three drives.

**Fetching the roads,** on simulated drives through an area never seen before:

| Drive | Small streets missing around the car | Main roads missing | No road at all |
|---|---|---|---|
| 130 km/h, each answer takes 20 s | 0 % of the time | 0 % | 0 % |
| 130 km/h, 40 s | 0.2 % | 0 % | 0 % |
| 200 km/h, 40 s | 19 % | 1 % | 1 %, at most 16 s in a row |
| 60 km/h, every second answer is an error | 0.4 % | 0 % | 0 % |
| 100 km/h, every second answer is an error | 0.3 % | 0 % | 0 % |
| 130 km/h, every second answer is an error | 10 % | 0 % | 0 % |

The last two were 6 % and 16 % in 0.1.0, which waited longer after an error.

**What has changed in a saved square** (0.1.1, with the real map servers): two
squares as they were 7 and 5 days ago, taken from the servers' history, were
brought up to date from the answer about changes alone, 45 and 6 KB. The result
was the same as a square fetched whole at that moment, road for road: 3,579 and
7,974 of them, of which 42 and 5 had changed. Seven squares in a row, three days
old, took 28 seconds with 0 to 14 KB each, and two refused questions among them. A
few minutes earlier the same servers had answered one of four in 75 seconds.
Putting the changes in takes up to 22 ms at a time with the head unit's Node
version on the PC. Looking through a full map folder, 4,000 squares with 80 MB,
takes 0.16 seconds there, once after a start.

**Memory,** one simulated hour with the head unit's Node version: 113 MB on
average and at most 141 MB in the city, 109 MB and at most 142 MB on a motorway
at 200 km/h. The head unit allows 192 MB.

**Speed,** on the PC with the head unit's Node version: working out one picture
took 0.1 to 0.4 ms in the middle and less than 1.6 ms in 99 of 100 cases. The
picture stands still for up to 20 ms when a new square of the map comes in, for
about 100 ms once after the start, and two or three times an hour for up to 36 ms
while the engine clears its memory. The head unit is slower than a PC. How much,
has not been measured.

**Without a key** the API refused a request with status 401, and one with a made-up
key too, as it should.

## Known weak spots

- Roads above one another, local and express lanes side by side, and the first
  100 m after an exit. There the name, and which reports count as on the way, can
  be those of the other road for some seconds.
- When the car backs up for more than about 17 to 33 m, the map turns around. It
  turns back 5 to 10 seconds after the car drives forward again.
- Changes on the map show only after the next start, at the earliest 20 hours
  after the square was last checked, and only when a server answers.
- Where roads run close to each other, a report on an exit, a frontage road or a
  loop that runs against you can be called "Other side".
- Names are shown in plain letters: accents are left off, and names in another
  script are left out.

## Not tested

- **On a head unit:** how fast it draws there, touch and the iDrive controller,
  the car's position and speed as the app reads them, the Store's internet
  uplink, and how much room the app gets for its map squares.
- What the API answers when the month's requests are used up, and whether OpenWeb
  Ninja counts a request that it answers with an error.
- A long drive with real answers.
