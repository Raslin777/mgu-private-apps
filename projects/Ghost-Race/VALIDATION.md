# What was tested, and what was not

Version 0.1.0. **It has not run on a car.** Everything below was done on a PC.

## Tested

- **All tests**, with a current Node and with the head unit's own version
  (8.16.2). They cover the clock and the distance, the four races, start lights,
  reaction and jump start, the filters, groups, names, posting, the leaderboard,
  every page in every state, the keyboard and the network code. Nothing is sent
  before "Post it" is pressed.
- **The name after a reinstall**, with the service's own code: a new install on the
  same head unit is the same driver again, another head unit is not. The serial
  number is in no message, no log and no file.
- **The whole app inside the kit's own display**, with a stand-in for the head
  unit: fingers, the controller, scrolling, the settings, and drawing without the
  renderer. While racing it sends more than 20 pictures a second.
- **The instrument cluster**, against a stand-in for the Cluster renderer: where
  the pictures are, how much is sent (below 2.2 MB a second while racing), and
  that a renderer that refuses or goes away does no harm. It shows plain pictures
  only and brings no shader of its own.
- **The service**: its own code takes the runs as the app sends them and works out
  the same times. (These tests need the service's code beside the app, so they are
  skipped in a copy of this repository.) The live leaderboard and the live list of cars were read with
  the app's network code.

## Not tested

- The app on a head unit, and the race on a real instrument cluster.
- The car's speed signal: how often it comes and how late. The times depend on it.
  Compare the first runs with a drag strip's slip or a GPS timer.
- Taking a name and posting a run from a car.
- Whether the head unit answers the question for its own serial number. If it does
  not, the app works as before and the driver code brings the name back.
- How quick the list of about 8,450 cars is on the head unit. On a PC, with the
  head unit's Node version, it is there in about 50 ms.

## First try on the car

1. Parked: settings, "Simulated runs" on. Watch a race on the screen and on the
   cluster. Such a run is never kept or posted. Switch it off again.
2. Parked, with internet: take a name and take a photo of the driver code. After a
   minute the card with the code should say "This head unit knows you". If it still
   says "Take a photo of it", the serial number could not be read.
3. On a closed course: one 0-60 mph without a rival, beside another timer.
