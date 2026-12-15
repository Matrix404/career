# 3D framing models

One folder per model, each a three.js viewer built from an hsbCAD IFC export.
The viewer's Model panel mirrors the hsbCAD model explorer: storey > Decking / Steel Elements / Walls > panel,
each with a show/hide bulb. Hover a row to highlight it; click a panel name to zoom to it.
All viewers share `lib/` (three.js r170, MIT licence).

| Folder | Model | Parts |
|---|---|---|
| `bungalow-a/` | Bungalow | 907 |
| `single-a/` | Single | 2,789 |
| `semi-a/` | Semi | 2,689 |

## Adding a model
```
pip install ifcopenshell trimesh
python models/tools/build_house.py <export>.ifc models/<new-folder>/house.glb
```
Copy `index.html` from an existing model folder into the new folder and change the name (in `<title>` and `<h1>`)
and the `--dot` colour. All viewer code is shared in `viewer/viewer.js` and `viewer/viewer.css`, so a change there
applies to every model. Then add the model to the `MODELS` list near the bottom of the main `index.html`
(`name`, `src: 'models/<new-folder>/'`, `note`).

After changing any model or the shared viewer, bump the `?v=` number in each model's `index.html` and
`MODEL_VERSION` in the main `index.html`, so browsers load the new copy instead of a cached one.

The script skips storeys whose names start with `X` or `[X]`, DummyBeams and TSL helper geometry.
Loose 89x89 vertical members are drawn as 3-1/2" round steel columns and loose ungraded horizontal
members as steel I-beams (typical proportions, not the exact steel section).
Storey names it recognises: `0 - BASEMENT FLOOR`, `1 - GROUND FLOOR`, `2 - SECOND FLOOR`.
