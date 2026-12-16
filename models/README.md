# 3D framing models

One folder per model, each a three.js viewer built from an hsbCAD IFC export.
The viewer's Model panel mirrors the hsbCAD model explorer: storey > Decking / Walls > panel,
each with a show/hide dot. A Layers section switches Openings, Sheathing and Steel Components on or off for the whole model. Hover a row to highlight it; click a panel name to zoom to it.
All viewers share `lib/` (three.js r170, MIT licence).
For speed the viewer draws parts in batches, one per material (about 15 draw calls even for a 13,000-part model),
and only redraws when the view or a toggle changes.

| Folder | Model | Parts |
|---|---|---|
| `bungalow-a/` | Bungalow | 907 |
| `bungaloft-a/` | Bungaloft | 2,202 |
| `single-a/` | Single-Detached House | 2,789 |
| `semi-a/` | Semi-Detached House | 2,689 |
| `rear-lane-a/` | Rear-Lane Townhouse | 13,428 |
| `back-to-back-a/` | Back-to-Back Townhouse | 17,960 |

## Adding a model
```
pip install ifcopenshell trimesh
python models/tools/build_house.py <export>.ifc models/<new-folder>/house.glb
```
Copy `index.html` from an existing model folder into the new folder and change the name (in `<title>` and `<h1>`).
All viewer code is shared in `viewer/viewer.js` and `viewer/viewer.css`, so a change there
applies to every model. Then add the model to the `MODELS` list near the bottom of the main `index.html`
(`src: 'models/<new-folder>/'` and `note` on the model's entry).

The script skips storeys whose names start with `X` or `[X]`, DummyBeams and TSL helper geometry.
Loose 89x89 vertical members are drawn as 3-1/2" round steel columns and loose ungraded horizontal
members as steel I-beams (typical proportions, not the exact steel section). When hsbCAD names the
section (e.g. `W8x18`), the part info shows that name; otherwise an approximate depth x width.
Storey names it recognises: `0 - BASEMENT FLOOR` up to `6 - SIXTH FLOOR`, and the townhouse set
`1 - LOWER FLOOR`, `2 - MAIN FLOOR`, `3 - UPPER FLOOR`, `4 - TERRACE FLOOR`, `5 - ROOF`.
The viewer lists storeys bottom to top by height, whatever they are called.
Loose parts in any other storey (e.g. hsbCAD `FreeObjects`) are moved to the storey they stand on.
