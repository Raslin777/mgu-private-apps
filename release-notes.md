## Cluster 3D 0.18.2 for iDrive 7

Fixes **Crystal Deck Nav** going back to the previous theme about a second after it was applied. This happened every time in 0.18.0 and 0.18.1.

**Cause.** The Cluster renderer takes new geometry for a part of a mesh once a second at most. The theme sent blank stand-ins for the roads when it started and renewed them on its first picture. The renderer refused that, and the app took the refusal for a theme that does not work. **Cockpit** then showed "a part's geometry is replaced at most once a second".

**What changed**

- The map's roads are sent no faster than the renderer takes them
- If the renderer still refuses roads, they are sent again and the gauges stay on the panel
- Every other theme draws as it did in 0.18.1

### Using Crystal Deck Nav

The map starts empty. Choose **Settings → Nav map (Crystal Deck Nav) → Download** to fetch the roads round the car. The default uses saved roads only.

**Not tested on a car.** Update while parked and try the theme parked first. If the display changes or goes away, open **Cockpit** in Cluster 3D for the reason, switch to another theme and do not drive with this one.

All 98 app tests passed on a PC, with the packaged start on Node 8.16.2. All 16 themes were accepted by the cluster-render 0.9.0 and 0.11.0 services with a simulated display. That service does not include the cluster's own shader compiler or watchdog.

Map data (c) [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.

[Settings and source](https://github.com/Raslin777/mgu-private-apps/tree/cluster-3d-v0.18.2/projects/Cluster-3D)
