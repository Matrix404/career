# Single-detached house A - framing model

3D web viewer for the hsbCAD model, built from the hsbCAD IFC export.

## Files
- `index.html` - the viewer (three.js, storey/layer toggles, click a part for details)
- `house.glb` - the model (2,787 parts, incl. 2 steel beams)
- `lib/` - three.js r170 (MIT licence), bundled so the site has no outside dependencies
- `tools/build_house.py` - rebuilds `house.glb` from a new IFC export

## Publish on GitHub Pages
1. Create a repository and upload everything in this folder (keep the folder structure).
2. Repository -> Settings -> Pages -> Source: "Deploy from a branch", Branch: `main`, folder `/ (root)`.
3. After a minute the site is live at `https://<user>.github.io/<repo>/`.

The page must be served over http(s); opening `index.html` straight from disk will not load the model.
To preview locally: `python -m http.server` in this folder, then open http://localhost:8000.

## Updating the model after design changes
```
pip install ifcopenshell trimesh
python tools/build_house.py house.ifc house.glb
```
Commit the new `house.glb`. The script skips storeys whose names start with `X` or `[X]`,
DummyBeams and TSL helper geometry, and keeps every panel in its real position.

Steel beams: hsbCAD exports them as plain boxes. The script draws them as wide-flange I-beams using the box's
depth and width; flange and web thickness are typical proportions, not the exact steel section.
