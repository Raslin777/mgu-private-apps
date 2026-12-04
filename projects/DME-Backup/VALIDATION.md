# Validation: DME Backup 0.1.1

**No backup has been made on a car.** The app has run once, on one car whose
engine control unit is tuned, and the control unit refused the first read
(see "On the car" below). **It will not work on a tuned car.** Everything
else below was checked on a PC, against a control unit and a relay made up
in the tests from what was read in the real ones' code. The made-up ones can
only be as right as that reading.

0.1.1 is the app of 0.1.0 with a smaller package: it leaves out the app
kit's translation tables, which this English app never read. The run on the
car below was with 0.1.0; no package without the tables has run on a car.

## On the car (one run, December 2026)

A car of the model the app was written for, with an engine control unit
that had been unlocked and tuned with a flashing tool. App version 0.1.0,
parked.

| Looked at | Result |
|---|---|
| Install from the release, start, screen, buttons, Settings tab | works |
| A request reaches the engine control unit through the head unit's relay | yes: an answer came back from unit `12` |
| Framing of a short answer (9-byte header, unit in byte 6) | as assumed |
| First read, `23 24 80 02 80 00 0F F7` | refused: `7F 23 10`. The app stopped at 0.0 % and named the address `80028000` |
| Anything after the first read (long answers, pace, phone page on the car, comparison, download) | not reached |

The stock software of this control unit allows that read (worked out from
its code and replayed against its table of readable ranges). The tuned
control unit does not. An unlock made for flashing can close memory reading
on purpose; one flashing tool's own documentation says that its unlock does.
The app has no way round that and does not look for one.

Small flaw seen on that run: the line "This run" counts the refusal as
"1 asked again". The request was not repeated.

## Checked on a PC

| Check | Result |
|---|---|
| `node --test tests/*.test.cjs` | 53 of 53 pass |
| `node tools/check-node8.cjs` (Node 8.16.2, the head unit's version) | passes; run 8 times in a row after the last change to saving |
| `python tools/build.py` | `dist/dme_backup@0.1.1.tgz` (833,642 bytes), built without BMW's SDK and without the app kit's translation tables. Compared file by file with the published 0.1.0 package (965,372 bytes): the four tables are gone, four files differ in the version number alone, the other 86 are the same |
| The phone page in a desktop browser (Chromium) at phone width, against `tools/demo.cjs`, once by hand | linked by the scanned address; progress updated live; download gave 8,388,608 bytes with the SHA-256 the page showed; an identical file compared as identical; a file with 5 bytes changed gave 5 bytes in 3 areas at the right addresses; a file of another size was refused with the reason |

What the Node 8 check does in one go: compiles every module, reads all
8,093,696 bytes through the real reader and engine into a file (1,983
requests), serves the phone page over real HTTP, pairs, compares an 8 MiB
file with three bytes changed, downloads the backup and checks it byte for
byte, and draws both screen pages.

### What the tests cover

**Only reads leave the app** (`memread`, `app`, `package`)

- Only service `23` to unit `12`, with an address range wholly inside one of
  the two readable ranges, passes the check; everything else throws before
  anything is sent.
- The source calls the diagnostic service in one place only; the package
  asks the head unit for `sendTasuRequest` / `sendTasuResponse` and the
  car's speed (read and watch), and nothing else.
- Opening the app sends nothing. Start reads, Stop stops.

**The right bytes end up in the file** (`backup`, `memread`)

- A whole read: every readable byte exactly once, in order, the two closed
  parts left as filler, the SHA-256 right.
- Two requests in a row never have the same size, so an answer that arrives
  late cannot be taken for the next one.
- An answer from another unit, of another length, or to another app's
  request is not used. Bytes after the declared length are left off.
- Progress that was not saved is read again, never assumed. A failed save is
  tried again; an image that was finished without the note of it is
  recognised, not read again.

**When the car does not play along** (`backup`, `memread`, `app`)

- No answer at a block size: step down and keep the smaller size. No answer
  at any size: stop and say so.
- Busy relay: waited out, with a limit. Refused address: stop and name it.
  "Too long": smaller blocks. "Wait" from the control unit: more time.
- Car moving or link down: nothing is sent.
- Shutdown in the middle of a read saves how far it came.

**The phone page** (`link`, `app`)

- Nothing but the page is served without the code; wrong codes lock pairing;
  a second phone replaces the first; off closes the port and forgets the
  phone; the page switches itself off when unused.
- The stock file is compared as it arrives and nothing of it is kept, also
  when the upload breaks off. A file of another size is not compared.
- The download works only for a complete backup, through a link that expires.
- The page holds three buttons (link, download, compare) and no way to
  start, stop or delete.

**The comparison** (`compare`)

- Identical files, differences per part and as areas with addresses, an
  unfinished backup compared as far as it was read, data in the closed parts
  reported and not compared.

## Not checked, and why it matters

| Not checked | If it is not as assumed |
|---|---|
| Does the head unit hand a 4 KB answer to an app? | the app steps down to smaller blocks by itself; the read takes longer |
| Is the length in the head unit's 9-byte header right for long answers? | no answer is accepted; the screen says "an answer of N bytes came where S were asked for"; nothing wrong is written |
| Time for one answer | decides whether the read takes minutes or more than an hour |
| Are the readable ranges the same on the car's software? | the control unit refuses an address; the app stops and names it |
| Calibration read through the active page (`8075A888`-`807A775F`) | those bytes would be the working copy, not the flash; a comparison with the stock file would show it as differences there |
| Can a phone on the hotspot reach the port? Which address? | the page does not open; the read itself is not affected |
| Upload and download in a real phone browser (8 MiB each way; only a desktop browser was tried) | comparison or download fails on that phone; the backup stays on the head unit |
| Does the app keep running when its screen is left? | the read stops and carries on when the app is opened again |
| 8 MiB in the app's data folder (the kit's default allowance is 20 MiB) | the image cannot be made or written; the app stops and says the image file could not be opened or written |
| Other diagnostic apps running at the same time | both get "busy" now and then; the backup waits, the other apps' requests fail meanwhile |

## First run on the car: what to look at

Parked, ignition on, other diagnostic apps closed if possible.

1. Open the app. Top right should read "Nothing read yet"; the lower lines
   should not say "Diagnostic link: not available yet" for long.
2. **Start**, and watch the first ten seconds:
   - Percent moving and "Answer: 63 + 4087 bytes, N ms": large answers work.
     Note N.
   - "No answer: asking again", then "Blocks of 2040 bytes" (or smaller) and
     the percent moving: large answers do not arrive, smaller ones do.
   - An "an answer of N bytes came where S were asked for" message: the
     framing is not as assumed. Stop, and note N and S.
   - A refusal with a code (`7F 23 xx`) and an address: note both. `7F 23 10`
     at `80028000`, the very first address, is what a tuned or unlocked
     control unit answers. The app cannot back that one up.
3. **Stop** after a minute, then **Carry on**: the percent should continue
   from where it was.
4. **Phone page**: scan the code with a phone on the car's hotspot. If the
   page does not open, try the other addresses shown on the screen.
5. Let the read finish. Note the SHA-256 on the screen.
6. On the phone: compare the stock file, then download the backup. On a PC,
   the downloaded file's SHA-256 should be the one the car screen showed.

Useful to report back: the block size that worked, the answer time, whether
the page opened and on which address, and any message shown in red.
