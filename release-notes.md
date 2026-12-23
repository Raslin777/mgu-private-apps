## Cluster 3D 0.15.0 for iDrive 7

Adds **Crystal Deck 3D**, a path-traced glass cockpit over a night valley. Ice-blue slabs rise with speed, eight ribbed blocks light up with RPM, and a solid glass cube turns through each gear change. Crystal 3D and every other theme are unchanged.

![Crystal Deck 3D](https://raw.githubusercontent.com/Raslin777/mgu-private-apps/2d9a28a64176a80358a842edc827bb1f6efa208b/projects/Cluster-3D/previews/crystal_deck.png)

- Live speed, RPM, gear, fuel, range, coolant, oil, drive mode, odometer, trip, clock and outside temperature
- Speed limit sign from the front camera and exit sign from route guidance, when the car provides them
- If speed, RPM or gear stops arriving, the reading goes blank instead of freezing
- A speed limit clears two minutes after the camera last saw it
- The redline pulse runs at 2.5 a second, below the photosensitive limit of three
- Simulated driving is labeled **DEMO** on the cluster

### After updating

Refresh Raslin777/mgu-private-apps in MGU Store and update Cluster 3D. Then open **Themes > Crystal Deck 3D > Apply**. Your current theme stays selected until you do.

**Not tested on a car.** Try it parked first. This theme has no turn signal or high beam symbols, so check that BMW's own stay visible, along with BMW warning pop-ups. The limit and exit signs use payload shapes from Road Sight that have not been confirmed from this app. No signal for the current track is known, so that card shows the trip average.

All 88 app tests passed locally, along with a Node 8.16.2 smoke test. The theme uses 28 of 64 layers and 7.7 MiB of renderer memory.

[Settings and source](https://github.com/Raslin777/mgu-private-apps/tree/cluster-3d-v0.15.0/projects/Cluster-3D)
