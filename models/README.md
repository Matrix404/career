# 3D framing models

One folder per model, each a three.js viewer built from an hsbCAD IFC export.
The viewer's Model panel mirrors the hsbCAD model explorer: storey > Decking / Walls > panel,
each with a show/hide dot. A Layers section switches Openings, Sheathing, Steel Components and Concrete on or off for the whole model. Hover a row to highlight it; click a panel name to zoom to it.
Window and door framing (king studs, jack studs, headers, sills, transoms and cripples) is drawn in one light violet (#BFAAFF). This is done in `viewer.js` from each part's hsbCAD beam type, so no model needs rebuilding.

Panel drawings (`viewer/panel.js`): every wall and floor panel can be opened as a simplified drawing, from the
drawing icon on its row in the Model tree or the "Panel drawing" button after clicking one of its parts.
All dimensions are in inches to the nearest 1/16".
- Walls: elevation seen from the sheathing side, with mark letters on every member, overall height and an inner
  height chain at opening heads/sills, a dashed squaring diagonal with its length at the top right, and each rough
  opening as Head / RSO / Sill text, the RSO measured from the framing (jack stud inner faces, sill top to header underside). Below it, a bottom-up view
  of the wall: members sitting on the bottom plate are crossed (X), others (e.g. cripples above a header) slashed,
  with running dimensions from 0 to the start of each stud group, every RSO edge and the panel end.
  Sheathing on the sheathed face is drawn as dashed sheet outlines over the framing, so every joint and sheet
  end shows (the Sheathing button turns them off; small wraps inside openings are left out).
  Colours: everything framed for a window or door, king stud to king stud (headers, sills, jacks, cripples, flat
  studs and fillers), is violet; straight built-up studs (two or more upright members
  touching side by side) are light green (#a8e08f), and L-corners (a pack with a stud turned flat against one on
  edge) are terracotta (#e07b5f); cut-list rows split by colour so each swatch matches the drawing.
  The 3D model uses the same colours (computed once at load by colourWalls() in panel.js), and clicking a part
  names its group: Window/door component, Built-up stud or L-corner stud.
- Floors and roof decks: plan with sheathing as sheet outlines (one diagonal per sheet), overall length and width,
  and running dimensions to members across the deck (below) and along it (right).
- Cut list: mark, qty, part, size (nominal lumber where standard), length, grade, grouped by identical pieces.
The arrows step through panels in tree order; Print prints just the sheet. Everything is generated from the
model geometry in the browser, no drawing files are used, and the sheet says it is not a construction document.
All viewers share `lib/` (three.js r170, MIT licence).
For speed the viewer draws parts in batches, one per material (about 15 draw calls even for a 13,000-part model),
and only redraws when the view or a toggle changes.

| Folder | Model | Parts |
|---|---|---|
| `bungalow-a/` | Bungalow | 908 |
| `bungaloft-a/` | Bungaloft | 2,202 |
| `single-a/` | Single-Detached House | 2,789 |
| `semi-a/` | Semi-Detached House | 2,689 |
| `street-a/` | Street Townhouse | 8,946 |
| `stacked-a/` | Stacked Townhouse | 15,796 |
| `back-to-back-a/` | Back-to-Back Townhouse | 17,960 |
| `rear-lane-a/` | Rear-Lane Townhouse | 13,428 |
| `midrise-a/` | Six-Storey Mid-Rise Building | 22,327 |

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
`1 - LOWER FLOOR`, `2 - MAIN FLOOR`, `3 - UPPER FLOOR`, `4 - TERRACE FLOOR`, `5 - ROOF`, and the mid-rise set `0 - LEVEL 0` to `6 - LEVEL 6`, `7 - MECH ROOF`, `8 - HIGH ROOF`.
The viewer lists storeys bottom to top by height, whatever they are called.
Loose parts in any other storey (e.g. hsbCAD `FreeObjects`) are moved to the storey they stand on.
Loose square vertical members other than 89x89 (e.g. hsbCAD `HSS4x4x1_4`) are drawn as hollow square HSS steel columns.
Concrete (slabs, foundation walls, cores) comes from hsbCAD as loose members with no panel, grade or material;
the script draws these grey on a Concrete layer, which like steel appears only under Layers, not in the tree.
