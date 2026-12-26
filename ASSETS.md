# Assets

Add a row on the day an asset is added. The credits screen must match this list.

| File | What it is | Author | Source link | License | Added |
|---|---|---|---|---|---|
| `audio/*.wav` (83 files) | Every sound, calculated by `npm run sounds` (`tools/sound/make.ts`). Stand-ins for real recordings | Ridgeline project | none, made here | Own work | 25 Dec 2026 |
| none, drawn while the game loads (`src/view/plantTextures.ts`, `src/weather/visor.ts`) | Needles, grass, bark, mud and water pictures | Ridgeline project | none, made here | Own work | 25 Dec 2026 |
| none, built in code (`src/view/cockpit.ts`, `src/world/vegetation.ts`, `src/world/terrain.ts`) | Bike, gloves, trees, rocks and land | Ridgeline project | none, made here | Own work | 25 Dec 2026 |
| `textures/ground-*.jpg`, part 1 | Gravelly Sand, packed by `tools/textures.sh` | Dario Barresi (Poly Haven) | https://polyhaven.com/a/gravelly_sand | CC0 | 26 Dec 2026 |
| `textures/ground-*.jpg`, part 2 | Rocky Trail, packed by `tools/textures.sh` | Amal Kumar (Poly Haven) | https://polyhaven.com/a/rocky_trail | CC0 | 26 Dec 2026 |
| `textures/ground-*.jpg`, part 3 | Brown Mud 03, packed by `tools/textures.sh` | Rob Tuytel (Poly Haven) | https://polyhaven.com/a/brown_mud_03 | CC0 | 26 Dec 2026 |
| `textures/ground-*.jpg`, part 4 | Rock Face 03, packed by `tools/textures.sh` | Dario Barresi, Rico Cilliers (Poly Haven) | https://polyhaven.com/a/rock_face_03 | CC0 | 26 Dec 2026 |
| `textures/ground-*.jpg`, part 5 | Forest Ground 01, packed by `tools/textures.sh` | Rob Tuytel (Poly Haven) | https://polyhaven.com/a/forrest_ground_01 | CC0 | 26 Dec 2026 |
| `share.jpg` | Picture for shared links, made from pictures of the game. Title set in Bahnschrift, the font itself is not included | Ridgeline project | none, made here | Own work | 26 Dec 2026 |
| `icon-*.png` | Home screen icon, drawn with ImageMagick | Ridgeline project | none, made here | Own work | 26 Dec 2026 |

## Credits screen

These lines are what `src/ui/credits.ts` shows. A test compares them.

| What | Who | License |
|---|---|---|
| Game, bike, mountain, plants and sound | Ridgeline project | Own work |
| Ground and rock scans | Dario Barresi, Amal Kumar, Rob Tuytel and Rico Cilliers, Poly Haven | CC0 |
| 3D graphics: three.js | three.js authors | MIT license |
| Physics: Rapier | Dimforge | Apache 2.0 license |
