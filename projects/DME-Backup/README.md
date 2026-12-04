# DME Backup (0.1.1)

An iDrive 7 (MGU) head-unit app that copies the readable flash of the engine
control unit (DME) into a file on the head unit, using memory reads only, and
serves a temporary web page to a phone on the car's Wi-Fi hotspot. On that
page you can

- **download the backup** as a `.bin` file, and
- **upload a stock file** to see whether it is the same as the backup, and
  where it is not.

> **This will not work if your car is tuned.** An engine control unit that has
> been unlocked or tuned with a flashing tool refuses the read, and no backup
> can be made. See [Tuned cars](#tuned-cars-this-will-not-work).

**Status: no backup has been made on a car yet.** The app was built and
tested on a PC. It has run once on one car, which is tuned: the control unit
refused the first read. On a control unit that was never unlocked or tuned
the app has not been tried. See
[What is not verified](#what-is-not-verified-on-a-car) before the first run,
and `VALIDATION.md` for what was checked and a first-run checklist.

Written for one car: a 2020 G11/G12 750i with a Bosch MG1CS201 engine control
unit (DME_88T0). The readable addresses were worked out from that control
unit's stock software. On other software the control unit may refuse an
address; the app then stops and names the address.

## Tuned cars: this will not work

If the engine control unit was unlocked or tuned with a flashing tool, expect
the app to stop at the very first read, at 0.0 %, with this on the screen:

```
Asked: 23 24 80 02 80 00 0F F7   Answer: 7F 23 10 (refused: this address is not open for reading)
```

- **Seen on a tuned car** (December 2026). Its control unit had been
  unlocked and tuned with a flashing tool. The first request was refused
  with `7F 23 10`. Nothing was read.
- **Why.** The stock software of this control unit allows that read; that was
  worked out from its code. The software on a tuned control unit is no longer
  the stock one, and an unlock made for flashing can close memory reading on
  purpose, so that a tune cannot be read out through the diagnostic socket.
  The control unit says no, and the app has no way round that. It does not
  try to find one, and no setting changes it.
- **What that means.** A tuned control unit cannot be backed up or compared
  with this app. The stock file you got when the car was tuned stays your
  backup.
- **Not known.** Whether reading opens again after the control unit is
  flashed back to stock (an unlock can stay). And whether a control unit that
  was never unlocked answers the way its code says: that has not been tried
  on any car.

What the one run did show: the app installs and starts, the request reaches
the engine control unit through the head unit's relay, and a short answer
comes back framed the way the app expects.

## Read only

The app sends one kind of message to the car and nothing else:

| | |
|---|---|
| To | the engine control unit (diagnostic address `12`) |
| Through | the head unit's own diagnostic relay (`sendTasuRequest`) |
| Request | `23 24 AA AA AA AA SS SS`: read `SSSS` bytes of memory at address `AAAAAAAA` |
| Answer | `63` and the bytes |

- No diagnostic session is opened, no security access is asked for, nothing
  is written, erased, coded, reset or cleared. The control unit's read
  routine copies bytes into its answer and keeps no state (found by reading
  its code).
- One module (`memread.js`) talks to the car. Before every request it checks
  again that the target is unit `12`, the service is `23`, and the address
  range lies wholly inside the two readable ranges. Anything else throws
  instead of being sent. A test checks that the app's source reaches the
  diagnostic service in exactly one place.
- The car's speed is read (never set) so the read pauses while the car moves.
- The phone page cannot start, stop or delete anything, and nothing a phone
  sends is passed on to the car. Start, Stop and Delete are on the car screen.
- The app writes three files, all in its own data folder on the head unit:
  the image, a small progress note, and nothing else.

## What ends up in the file

An 8 MiB image (8,388,608 bytes). A byte's place in the file is its address
minus `80000000`.

| Addresses | Bytes | In the file |
|---|---|---|
| `80000000`-`80027FFF` | 163,840 | filler `69` (the control unit lets nothing be read here) |
| `80028000`-`8005FFFF` | 229,376 | read |
| `80060000`-`8007FFFF` | 131,072 | filler `69` (not readable) |
| `80080000`-`806FFFFF` | 6,815,744 | read: program |
| `80700000`-`807FFFFF` | 1,048,576 | read: calibration |

That is 8,093,696 readable bytes, about 2,000 requests of up to 4087 bytes.
The filler is the same one a flashing tool's stock backup of this control
unit has in those places, so the two files line up byte for byte. The boot
areas are not readable and so are not in the backup: **this file is for
comparing and keeping, not a complete image of the control unit.**

When the last byte is in, the file is renamed from `dme-backup.part` to
`dme-backup.bin` and its SHA-256 is shown on the car screen and on the page.

## Install

Through **MGU Store**: add `Raslin777/mgu-private-apps` as a GitHub source,
select **Releases**, refresh, and install **DME Backup 0.1.1** (or use the
`catalog.json` attached to the release). The app needs nothing else
installed. It does not start by itself; it runs only while it is open.

0.1.1 is the app of 0.1.0 in a smaller package: the build now leaves out the
app kit's translation tables for all of the kit's apps, which this English
app never read. Nothing else differs. A package without the tables has not
run on a car.

## Use

Park. Ignition on, so the engine control unit is awake for the whole read.

1. Open **DME Backup** and choose **Start**. The screen shows the percentage,
   the next address, the pace, an estimate of the time left, and the last
   request and answer.
2. **Stop** stops after the current read and saves where it is. **Start**
   then reads **Carry on** and continues from there, also after the app or
   the head unit has been restarted.
3. Choose **Phone page**. The screen shows a QR code, an address and a
   six-digit code. Join the car's Wi-Fi hotspot on the phone and scan the QR
   code (the code is carried in the scanned address), or open the address
   and type the code.
4. On the page:
   - **Download the backup** can be pressed once the backup is complete. The
     file is named `dme-backup-<first 8 characters of its SHA-256>.bin`.
   - **Compare with a stock file**: choose the stock file. It must be a full
     image, exactly 8,388,608 bytes (a flashing tool's own container format
     is not one). It can be compared while the read is still running; only
     the part read so far is then compared.
5. Choose **Phone page off** when done. The page also switches itself off
   after 15 minutes without use, and when the app closes.

**Delete backup** removes the backup from the head unit. It takes two presses
within ten seconds and does nothing while a read is running. A complete
backup is not read again until it has been deleted.

### What the comparison says

- A headline: identical, or how many bytes differ in how many areas.
- Per part (lower block, program, calibration): same, or the number of
  differing bytes.
- The first 24 differing areas with their addresses and sizes. Differing
  bytes within 16 bytes of each other count as one area.
- What the stock file holds in the two parts that cannot be read: filler
  only, or data. Data there cannot be compared, because the backup cannot
  hold it.
- The SHA-256 of the stock file and of the backup. If both are the same, the
  two files are the same byte for byte.

The stock file is compared as it arrives and is not stored on the head unit.
The result (not the file) is kept in memory until the app closes.

### Settings

| Setting | Choices | For |
|---|---|---|
| Block size to begin with | Automatic (as last time, else 4087), 4087, 2040, 1016, 504 bytes | start smaller if large answers do not arrive |
| Pause between two reads | Short (30 ms), Long (250 ms) | leave more room for other apps' diagnostic requests |

## When something does not go as planned

| What happens | What the app does |
|---|---|
| No answer to a read | waits 4 s for a late answer to pass, then asks again with a different size, so a late answer cannot be taken for the new one |
| No answer at all at this block size | after 2 tries steps down: 4087, 2040, 1016, 504, 248, 120 bytes. If nothing gets through at any size it stops and says so |
| Answers stop after they had been arriving | stops after 6 in a row and says so. **Carry on** resumes |
| The relay is busy with another app's request | waits and asks again, up to 40 times in a row |
| The control unit refuses an address (`7F 23 10`) | stops and names the address. It is not asked again by itself. At the very first address (`80028000`) this is what a tuned or unlocked control unit does: see [Tuned cars](#tuned-cars-this-will-not-work) |
| "Answer too long" (`7F 23 14`) | steps down one block size |
| The car moves | pauses, carries on when it stands again |
| The diagnostic link is not there | waits for it |
| Power is cut | at most the last 32 blocks are read again; the progress note never claims bytes that were not written to storage |
| An answer of the wrong length or from another unit | not used. Every head-unit app receives every diagnostic answer, so the app takes an answer only when it comes from unit `12` and is exactly as long as what was asked |

While a read is open the head unit's relay serves no other app: other apps
that use diagnostics (lighting, blind spot) will have requests refused as
"busy" during the backup, and the backup will sometimes wait for theirs.
Closing those apps makes the read faster and quieter.

## The phone page: what protects it and what does not

- Plain HTTP on port 8378 (another free port if that one is taken), on every
  network interface of the head unit while the page is on.
- Nothing but the page itself is served before pairing. Pairing needs the
  six-digit code from the car screen; five wrong codes lock pairing for 30 s
  and change the code. One phone at a time; a new pairing replaces the old.
- The download link works for two minutes and only for the complete backup.
- **No encryption.** Anyone else on the car's hotspot could see the stock
  file as it is uploaded and the backup as it is downloaded. Use it on a
  hotspot only you are on, and switch the page off afterwards.

## What is not verified on a car

Almost everything. One run on one tuned car showed that the app starts and
that a request reaches the control unit and is answered (with a refusal, see
[Tuned cars](#tuned-cars-this-will-not-work)). No byte of a backup has been
read on a car. In particular:

- **Whether a control unit that was never unlocked or tuned lets itself be
  read.** Its stock code says so. No such car has been tried.

- **Whether 4 KB answers arrive.** The control unit and the gateway carry up
  to 4087 data bytes on this route according to their code. Whether the head
  unit's own diagnostic service hands an answer that long to an app is not
  known. This is why the app steps down by itself.
- **How long a read takes.** The time of one answer on the car's bus was not
  established. At 0.3 s a request the whole read is about 10 minutes; at 1 s
  about half an hour; the relay's own limit is 3 s a request. The screen
  shows the real pace after a few blocks.
- **The answer's framing.** The app reads the length of an answer from the
  9-byte header the head unit puts in front, as other apps on this car do
  for short answers. If long answers are framed differently, the screen will
  say "an answer of N bytes came where S were asked for" and the read will
  not progress. Nothing wrong is written to the file in that case.
- **The calibration part.** Part of it (`8075A888`-`807A775F`) is read
  through the control unit's active calibration page. Without a calibration
  tool attached that should be the flash itself; this was inferred, not
  traced to the end.
- **Other software versions.** The ranges come from one software version. A
  different one may refuse some addresses; the app stops there.
- **Whether a phone on the hotspot can reach the page** (the head unit's
  firewall), which address the hotspot uses (`172.16.222.x` is shown first,
  others below it), and how the page, the upload and the download behave in
  a real phone browser.
- **Whether the read continues when you leave the app's screen.** Stay on it
  for the first run.
- **Battery.** The ignition is on for the whole read. For a long read, mind
  the battery.
- Whether the engine may be running during the read was not traced. If the
  control unit minds, it answers with a refusal code, which the screen shows.

## Build and test

Needs Node (any current version), Python 3, and git for the first build
(the app kit is fetched once into `.cache/`).

```
node --test tests/*.test.cjs     # 53 tests
node tools/check-node8.cjs       # the same code under Node 8.16.2, the head unit's version
python tools/build.py            # dist/dme_backup@0.1.1.tgz
node tools/preview.cjs           # simulated screens in preview/
node tools/demo.cjs              # the phone page on this PC, against a made-up control unit
```

`tools/demo.cjs` runs the real reader, engine, comparer and phone page
against a control unit made up in the script, and prints the page's address
and code, so the page can be tried in a browser without a car (`--lan` to
reach it from a phone on the same network as the PC). Its "backup" is test
data. It also writes two test "stock" files, one identical and one with five
bytes changed.

`tools/check-node8.cjs` needs a `node8.exe` (Node 8.16.2) in `.cache/` here
or beside one of the sibling apps. `tools/catalog.py --base-url <https
release URL>` writes `dist/catalog.json` and `dist/SHA256SUMS.txt` for a
release; it uploads nothing.

The package is built without BMW's `oap-sdk`; the app uses the one on the
head unit. The build refuses to run if an SDK folder is present.

| File | What it is |
|---|---|
| `apps/dme_backup/layout.js` | the readable ranges, block sizes, address arithmetic |
| `apps/dme_backup/memread.js` | the only module that talks to the car: one checked memory read at a time |
| `apps/dme_backup/backup.js` | the read from start to finish: retries, step-down, pauses, saving |
| `apps/dme_backup/store.js` | the image and the progress note on the head unit's storage |
| `apps/dme_backup/compare.js` | compares an uploaded file with the backup as it arrives |
| `apps/dme_backup/link.js` | the phone page: pairing, state, comparison, download |
| `apps/dme_backup/view.js` | the car screen |
| `apps/dme_backup/main.js` | buttons, settings, start and shutdown |
| `apps/dme_backup/qrcodegen.js` | Project Nayuki's QR code library (MIT) |

Licences and provenance: `NOTICE.md`.
