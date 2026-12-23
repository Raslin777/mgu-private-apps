## Cluster 3D 0.16.0 for iDrive 7

Adds **Classic Black 3D**, a photorealistic analog cluster. Satin chrome speedometer and tachometer, inset fuel and oil gauges, and a center screen with the features of Alpine GT. No road and no car.

![Classic Black by day](https://raw.githubusercontent.com/Raslin777/mgu-private-apps/bb85716bd223d712d7745e4b4a9963d8c3ea0da4/projects/Cluster-3D/previews/classic_black_day.png)

[Night](https://raw.githubusercontent.com/Raslin777/mgu-private-apps/bb85716bd223d712d7745e4b4a9963d8c3ea0da4/projects/Cluster-3D/previews/classic_black_night.png) · [Redline](https://raw.githubusercontent.com/Raslin777/mgu-private-apps/bb85716bd223d712d7745e4b4a9963d8c3ea0da4/projects/Cluster-3D/previews/classic_black_redline.png) · [G-Force](https://raw.githubusercontent.com/Raslin777/mgu-private-apps/bb85716bd223d712d7745e4b4a9963d8c3ea0da4/projects/Cluster-3D/previews/classic_black_gforce.png)

- All four BC views, drive modes, turn signals, headlights, and door, fuel, oil and coolant warnings
- Dials follow the units setting: 180 mph and °F, or 280 km/h and °C
- Eight shift lights fill from 4,800 rpm. At 6,000 they flash red 2.5 times a second, below the photosensitive limit of three
- If speed, RPM, gear, oil, coolant or torque stops arriving, the reading changes to dashes and the speed and RPM needles drop to zero
- Simulated driving is labeled **DEMO** on the cluster

**For every theme:** when the demo drive ends, its simulated speed, fuel, range and odometer are cleared instead of staying on screen as if they were live. No other theme's look changes.

### After updating

Refresh Raslin777/mgu-private-apps in MGU Store and update Cluster 3D. Then open **Themes > Classic Black 3D > Apply**. Your current theme stays selected until you do.

**Not tested on a car.** Try it parked first. Check that BMW warning pop-ups show and that every reading is visible from your normal seat position.

All 92 app tests passed locally. The packaged app also ran on Node 8.16.2, and the theme ran against the cluster-render 0.8.19 and 0.11.0 services with a simulated display. Nothing was refused. It uses 29 of 64 layers and 2.8 MiB of renderer memory.

[Settings and source](https://github.com/Raslin777/mgu-private-apps/tree/cluster-3d-v0.16.0/projects/Cluster-3D)
