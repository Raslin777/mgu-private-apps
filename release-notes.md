## Cluster 3D 0.17.1 for iDrive 7

Fixes **Crystal Deck 3D** appearing for a second and then losing the display. Install this before using that theme again.

**Likely cause.** The instrument cluster compiles a theme's shaders inside its render loop, and a watchdog restarts the cluster and the HUD when that loop stalls for 1.2 seconds. The shift cube's shader came to 6,383 instructions once unrolled, and it was compiled as soon as the theme started.

**What changed**

- The shift cube has about 340 instructions and 2 texture reads instead of 6,383 and 92
- The full-panel shader has 30 instructions instead of 831, and each gauge draws only its own area
- Renderer memory is 5.8 MiB instead of 7.7
- The gauges, signs and readings look the same. Lane dashes no longer show through the shift cube.
- A test now rejects loops and long shaders in this theme
- Every other theme draws as it did in 0.17.0

![Crystal Deck 3D](https://raw.githubusercontent.com/Raslin777/mgu-private-apps/daa51861e4bab6e301d7f806938355e690ad78db/projects/Cluster-3D/previews/crystal_deck.png)

### Before you apply it

Update while parked, then switch the car off for at least five minutes. After two display restarts within ten minutes, Cluster renderer keeps an app off the cluster until the display has been off for two minutes.

**Not confirmed on a car.** Try it parked first. If the display changes again, open **Cockpit** in Cluster 3D for the reason, switch to another theme and do not drive with this one.

All 98 app tests passed locally, along with a Node 8.16.2 smoke test and a run of every theme against the cluster-render 0.11.0 service with a simulated display. That service does not include the cluster's own shader compiler or watchdog.

[Settings and source](https://github.com/Raslin777/mgu-private-apps/tree/cluster-3d-v0.17.1/projects/Cluster-3D)
