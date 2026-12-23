## Cluster 3D 0.14.1 for iDrive 7

Adds **Crystal 3D**, a photorealistic instrument cluster. Two rings of forty cut-crystal stones light up with speed and RPM on dark metal and lacquer. The picture is path traced at the panel's exact resolution, then lit live as you drive.

![Crystal 3D in Sport](https://raw.githubusercontent.com/Raslin777/mgu-private-apps/4dd5027e4d7bec6aceb056fce53079fe96b13d90/projects/Cluster-3D/previews/crystal_drive.jpg)

[Redline](https://raw.githubusercontent.com/Raslin777/mgu-private-apps/4dd5027e4d7bec6aceb056fce53079fe96b13d90/projects/Cluster-3D/previews/crystal_shift.jpg) · [Vitals and warnings](https://raw.githubusercontent.com/Raslin777/mgu-private-apps/4dd5027e4d7bec6aceb056fce53079fe96b13d90/projects/Cluster-3D/previews/crystal_vitals.jpg) · [G-Force](https://raw.githubusercontent.com/Raslin777/mgu-private-apps/4dd5027e4d7bec6aceb056fce53079fe96b13d90/projects/Cluster-3D/previews/crystal_gforce.jpg) · [Following the drive mode](https://raw.githubusercontent.com/Raslin777/mgu-private-apps/4dd5027e4d7bec6aceb056fce53079fe96b13d90/projects/Cluster-3D/previews/crystal_eco.jpg)

- All four BC views, both units, drive modes, turn signals, headlights and door, temperature and fuel warnings
- **Settings > Crystal color:** ice blue, follow the drive mode or follow the cabin lighting
- If speed or RPM stops arriving, the number changes to dashes with **NO DATA**
- The shift cue never flashes more than three times a second
- Simulated driving is labeled **DEMO** on the cluster

### After updating

Refresh Raslin777/mgu-private-apps in MGU Store and update Cluster 3D. Then open **Themes > Crystal 3D > Apply**. Your other themes are unchanged.

**Not tested on a car.** Try it parked first. Check that BMW warning pop-ups show and that every reading is visible from your normal seat position.

All 84 app tests passed locally. The packaged app also ran on Node 8.16.2 against the cluster-render 0.11.0 service with a simulated display. Nothing was refused and uploads stayed at the 5,500 KB/s cap.

[Settings and source](https://github.com/Raslin777/mgu-private-apps/tree/cluster-3d-v0.14.1/projects/Cluster-3D)
