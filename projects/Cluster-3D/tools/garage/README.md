# Alpine GT vehicle assets

The app ships with the baked WADs. Regeneration is optional.

Use the GLB downloads linked in [NOTICE.md](../../NOTICE.md). Save each to
`tools/garage/sources/<key>.glb`, with the key from the corresponding
`vehicle_<key>.wad`. These are independent third-party models. Follow their
respective licenses. The scripts assume the source revision, material order
and mesh IDs used for this release. A re-export can change these.

Run `npm install` in this directory, then `node bake.mjs` for all vehicles or
`node bake.mjs g12` for one. Inspect the output and run the app tests before
publishing. Keep the downloaded files outside version control.

The AG02 format stores the rig at quarter-unit resolution. Each of the two
indexed parts uses fixed-point positions (1/32), signed 8-bit normals,
material and motion identifiers, a detail byte and 16-bit triangle indices.
The baker separates byte planes and delta codes coordinates, normals and
indices before deflate. The Node 8 reader expands a single selected vehicle
and passes its hinges through existing vertex attributes.
