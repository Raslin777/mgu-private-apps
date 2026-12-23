## Cluster 3D 0.17.0 for iDrive 7

Adds **Pacific GT 3D**, a photorealistic coast road across the whole panel with a blue BMW M6. The rev counter arcs along the bottom and two smoked glass panels carry the readings.

![Pacific GT by day](https://raw.githubusercontent.com/Raslin777/mgu-private-apps/ab2533b9f66884aca0947901b5d89239c322ff8b/projects/Cluster-3D/previews/pacific_day.jpg)

[Sunset](https://raw.githubusercontent.com/Raslin777/mgu-private-apps/ab2533b9f66884aca0947901b5d89239c322ff8b/projects/Cluster-3D/previews/pacific_sunset.jpg) · [Night](https://raw.githubusercontent.com/Raslin777/mgu-private-apps/ab2533b9f66884aca0947901b5d89239c322ff8b/projects/Cluster-3D/previews/pacific_night.jpg) · [Rain](https://raw.githubusercontent.com/Raslin777/mgu-private-apps/ab2533b9f66884aca0947901b5d89239c322ff8b/projects/Cluster-3D/previews/pacific_rain.jpg) · [Parked, hood open](https://raw.githubusercontent.com/Raslin777/mgu-private-apps/ab2533b9f66884aca0947901b5d89239c322ff8b/projects/Cluster-3D/previews/pacific_parked.jpg)

- Runs on Alpine GT's mechanics: steering, suspension, rolling wheels, all four BC views, drive modes, headlights, turn signals, brake lights and wipers
- Daylight, sunset and moonlight follow the clock. Rain starts with your wipers, and the haze follows both
- In Park, the doors, trunk and hood open with the real ones
- Leaves room for a map, a camera or a HUD picture beside it. If other apps already hold the memory, it uses lighter road, rock and plant textures instead of failing. A full map and a full HUD video do not fit beside it together
- No other theme's look changes. Their pictures and fonts are now stored packed, without loss

### Before updating

**Update Cluster renderer to 0.9.0 or newer first.** From this version on, every theme needs it.

### After updating

Refresh Raslin777/mgu-private-apps in MGU Store and update Cluster 3D. Then open **Themes > Pacific GT 3D > Apply**. Your current theme stays selected until you do.

**Not tested on a car, and the frame rate there has not been measured.** Select it while parked. If the panel flickers or the scene does not appear, turn **Show on the cluster** off and check **Cockpit** for the reason. The paint is always blue while driving.

All 97 app tests passed locally on Node 22 and Node 8.17. The packaged app also ran all 15 themes against the real cluster-render 0.9.0 and 0.11.0 services with a simulated display. Nothing was refused. Pacific GT uses 27 of 64 layers and 11.4 MiB of the 16 MiB renderer memory.

[Settings and source](https://github.com/Raslin777/mgu-private-apps/tree/cluster-3d-v0.17.0/projects/Cluster-3D)
