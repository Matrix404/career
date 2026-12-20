"""Build a whole-house GLB from an hsbCAD IFC export.

Usage: python3 build_house.py input.ifc output.glb

- keeps only the real storeys (skips any storey whose name starts with 'X' or '[X]')
- keeps timber parts (members with an hsbCAD 'Beam type') and wall openings
- drops DummyBeam and TSL-generated helper geometry (e.g. BP_WALL_LIFT_DRILLS)
- keeps every panel in its real position; recentres the house, floor at y=0
- re-centres each window/door opening inside its host wall's framing
- names every node  "<storey>|<layer>|<panel>|<beam type>|<grade>|<length mm>|<part no>|<group>"
  (part no is a plain running number that only keeps names unique; IFC ids are not written to the model)
  (group = Walls / Decking / Steel Elements / Concrete, as in the hsbCAD model tree)
- loose square vertical members (not 89x89) = square HSS steel columns, drawn as hollow tubes
- loose members with no panel, grade or material = concrete (slabs, walls, cores) -> 'Concrete' layer
  so a viewer can show a storey > group > panel tree, toggle layers and show part info on click
"""
import sys, collections, re
import numpy as np
import trimesh
from trimesh.visual.material import PBRMaterial
import ifcopenshell, ifcopenshell.geom as geom
import ifcopenshell.util.element as uel
import ifcopenshell.util.placement as upl

src, dst = sys.argv[1], sys.argv[2]
f = ifcopenshell.open(src)
s = geom.settings()
s.set("use-world-coords", True)
TO_YUP = np.array([[1,0,0,0],[0,0,1,0],[0,-1,0,0],[0,0,0,1]], float)

COLORS = {
    "Stud":      (0.80, 0.40, 0.00, 1.0),
    "Plate":     (1.00, 0.50, 0.50, 1.0),
    "Header":    (0.55, 0.40, 0.25, 1.0),
    "Sill":      (0.62, 0.50, 1.00, 1.0),
    "Filler":    (0.85, 0.80, 0.65, 1.0),
    "Joist":     (0.86, 0.66, 0.36, 1.0),
    "Rim":       (0.70, 0.52, 0.32, 1.0),
    "Beam":      (0.45, 0.30, 0.18, 1.0),
    "Blocking":  (0.95, 0.60, 0.70, 1.0),
    "Sheathing": (0.90, 0.85, 0.70, 0.30),
    "Opening":   (0.30, 0.65, 1.00, 0.35),
    "Column":    (0.55, 0.58, 0.62, 1.0),   # steel columns
    "SteelBeam": (0.50, 0.54, 0.60, 1.0),   # steel beams
    "Concrete":  (0.74, 0.74, 0.72, 1.0),   # foundation slabs, walls, cores
    "Other":     (0.70, 0.70, 0.70, 1.0),
}
STEEL_COLUMN_DIA = 0.0889   # 3-1/2" round steel column

def is_steel_column(e, d, v):
    """hsbCAD draws round steel columns as loose square 89x89 'Beam' members (no panel, no grade)."""
    if not e.is_a("IfcMember") or d.get("Beam type") != "Beam" or d.get("Grade"): return False
    if uel.get_aggregate(e) is not None: return False
    size = v.max(0) - v.min(0)
    return size[2] > 1.0 and abs(size[0] - 0.0889) < 0.003 and abs(size[1] - 0.0889) < 0.003

def is_hss_column(e, d, v):
    """Loose, ungraded, vertical square members other than 89x89 = square HSS steel columns (e.g. "HSS4x4x1_4")."""
    if not e.is_a("IfcMember") or d.get("Beam type") != "Beam" or d.get("Grade"): return False
    if uel.get_aggregate(e) is not None: return False
    size = v.max(0) - v.min(0)
    if (d.get("Name") or "").upper().startswith("HSS"): return size[2] > max(size[0], size[1])
    return size[2] > 1.0 and abs(size[0] - size[1]) < 0.003 and size[0] < 0.4

def hss_tube(v, name):
    """Hollow square tube filling the member's bounding box; wall thickness from the section name (x1_4 = 1/4")."""
    lo, hi = v.min(0), v.max(0); size = hi - lo; c = (lo + hi) / 2
    m = re.search(r"x(\d+)_(\d+)\s*$", name or "")
    t = (int(m.group(1)) / int(m.group(2)) * 0.0254) if m else 0.0064
    t = min(t, 0.25 * min(size[0], size[1]))
    def box(ex, ey, dx, dy):
        b = trimesh.creation.box(extents=[ex, ey, size[2]]); b.apply_translation(c + [dx, dy, 0]); return b
    w, dpt = size[0], size[1]
    m = trimesh.util.concatenate([box(w, t, 0, (dpt - t) / 2), box(w, t, 0, -(dpt - t) / 2),
                                  box(t, dpt - 2 * t, (w - t) / 2, 0), box(t, dpt - 2 * t, -(w - t) / 2, 0)])
    return np.asarray(m.vertices), np.asarray(m.faces)

def is_steel_beam(e, d, v):
    """Loose, ungraded, horizontal 'Beam' members not in any panel = steel beams (hsbCAD draws them as boxes)."""
    if not e.is_a("IfcMember") or d.get("Beam type") != "Beam" or d.get("Grade"): return False
    if uel.get_aggregate(e) is not None: return False
    size = v.max(0) - v.min(0)
    return size[2] < 0.6 and max(size[0], size[1]) > 1.0

def is_concrete(e, d):
    """hsbCAD draws concrete (slabs, foundation walls, cores) as loose members with no panel, grade or material.
    Checked after the steel tests, so loose steel columns/beams never land here."""
    if not e.is_a("IfcMember") or uel.get_aggregate(e) is not None: return False
    return not d.get("Grade") and not d.get("hsbcad Material") and d.get("Zone", "0") in ("", "0")

def concrete_kind(v):
    size = v.max(0) - v.min(0)
    if size[2] < 0.7 and min(size[0], size[1]) > size[2] * 2: return "Concrete slab"
    if size[2] >= 2.5 and min(size[0], size[1]) > 1.0: return "Concrete core"
    return "Concrete wall"

def i_beam(v):
    """Wide-flange I-section filling the member's bounding box. Depth and flange width come from the box;
    flange/web thickness use typical W-shape proportions (tf ~ 4.5% d, tw ~ 2.8% d)."""
    lo, hi = v.min(0), v.max(0); size = hi - lo; c = (lo + hi) / 2
    along = 0 if size[0] >= size[1] else 1; across = 1 - along
    L, bf, d = size[along], size[across], size[2]
    tf, tw = max(0.045 * d, 0.006), max(0.028 * d, 0.005)
    def box(ext_along, ext_across, ext_z, dz):
        ext = [0, 0, ext_z]; ext[along], ext[across] = ext_along, ext_across
        b = trimesh.creation.box(extents=ext); b.apply_translation(c + [0, 0, dz]); return b
    m = trimesh.util.concatenate([box(L, bf, tf, (d - tf) / 2), box(L, bf, tf, -(d - tf) / 2), box(L, tw, d - 2 * tf, 0)])
    return np.asarray(m.vertices), np.asarray(m.faces), d, bf

def classify(e, d):
    if e.is_a("IfcOpeningElement"): return "Opening"
    bt, grade, mat = d.get("Beam type", ""), d.get("Grade", ""), d.get("hsbcad Material", "")
    if "Joist" in bt:                                   return "Joist"
    if "Edge" in bt or grade == "Rim":                  return "Rim"
    if "Stellbrett" in bt:                              return "Blocking"
    # hsbCAD puts every sheet layer (OSB, plywood, gypsum, subfloor) in zone 1..n; framing is zone 0
    if d.get("Zone") not in (None, "", "0") or "Sheet" in bt: return "Sheathing"
    if bt == "OpeningWrap" or grade == "DensGlass":     return "Sheathing"   # gypsum wrap around openings
    if "Plate" in bt:                                   return "Plate"
    if "Header" in bt or "Supporting" in bt or "Transom" in bt: return "Header"
    if "Sill" in bt:                                    return "Sill"
    if "Stud" in bt or "Jack" in bt:                    return "Stud"     # before grade: mid-rise studs are LSL
    if grade == "FILLER" or bt == "Brace" or "Filler" in bt: return "Filler"
    if grade.endswith(("LVL", "LSL", "PSL")):           return "Beam"
    if grade.startswith("STUD"):                        return "Stud"
    if bt == "Beam":                                    return "Stud"   # hsbCAD generic beam in walls = framing lumber
    return "Other"

def storey_of(e):
    for _ in range(10):
        c = uel.get_container(e)
        if c is not None: return c
        e = uel.get_aggregate(e)
        if e is None: return None
    return None

def panel_of(e):
    a = uel.get_aggregate(e)
    if a is not None: return a.Name or ""
    if e.is_a("IfcOpeningElement") and e.VoidsElements:
        return e.VoidsElements[0].RelatingBuildingElement.Name or ""
    return ""

def group_of(e, role):
    """hsbCAD model-tree group: wall panels, floor (decking) panels, or loose steel."""
    if role in ("Column", "SteelBeam"): return "Steel Elements"
    if role == "Concrete": return "Concrete"
    a = uel.get_aggregate(e)
    if a is None and e.is_a("IfcOpeningElement") and e.VoidsElements:
        a = e.VoidsElements[0].RelatingBuildingElement
    if a is None: return "Other"
    if a.is_a("IfcWall"): return "Walls"
    if a.is_a("IfcElementAssembly") or a.is_a("IfcSlab"): return "Decking"
    return a.is_a().replace("Ifc", "")

def shape_m(e):
    g = geom.create_shape(s, e).geometry
    return np.array(g.verts).reshape(-1, 3), np.array(g.faces).reshape(-1, 3)

keep, skipped = [], collections.Counter()
for e in f.by_type("IfcProduct"):
    if e.Representation is None: continue
    st = storey_of(e)
    if st is None or (st.Name or "").lstrip("[").upper().startswith("X"):
        skipped["outside kept storeys"] += 1; continue
    d = uel.get_psets(e).get("Data", {})
    if e.is_a("IfcMember"):
        if "Beam type" not in d: skipped[f"TSL geometry ({e.Name})"] += 1; continue
        if d["Beam type"] == "DummyBeam": skipped["DummyBeam"] += 1; continue
    elif not e.is_a("IfcOpeningElement"):
        skipped[e.is_a()] += 1; continue
    keep.append((e, st.Name, d))

# geometry
parts = []
for e, st, d in keep:
    v, t = shape_m(e)
    if len(t) == 0: skipped["empty geometry"] += 1; continue
    role = classify(e, d)
    if is_steel_column(e, d, v):
        lo_, hi_ = v.min(0), v.max(0)
        cyl = trimesh.creation.cylinder(radius=STEEL_COLUMN_DIA / 2, height=hi_[2] - lo_[2], sections=24)
        cyl.apply_translation((lo_ + hi_) / 2)
        v, t, role = np.asarray(cyl.vertices), np.asarray(cyl.faces), "Column"
        d = dict(d, **{"Beam type": "Steel column", "Grade": 'Round steel 3-1/2"'})
    elif is_hss_column(e, d, v):
        sec = (d.get("Name") or "").strip()
        v, t = hss_tube(v, sec); role = "Column"
        size = np.ptp(v, 0)
        label = f"Steel {sec.replace('_', '/')}" if sec.upper().startswith("HSS") else f"Steel HSS ~{size[0]*1000:.0f} x {size[1]*1000:.0f} mm"
        d = dict(d, **{"Beam type": "Steel column", "Grade": label})
    elif is_steel_beam(e, d, v):
        v, t, depth, bf = i_beam(v); role = "SteelBeam"
        sec = (d.get("Name") or "").strip()   # hsbCAD often names the section, e.g. "W8x18"
        grade = f"Steel {sec}" if re.fullmatch(r"W\d+\s*[xX]\s*\d+(\.\d+)?", sec) else f"Steel W-shape ~{depth*1000:.0f} x {bf*1000:.0f} mm"
        d = dict(d, **{"Beam type": "Steel beam", "Grade": grade})
    elif is_concrete(e, d):
        role = "Concrete"; d = dict(d, **{"Beam type": concrete_kind(v), "Grade": ""})
    parts.append(dict(e=e, storey=st, d=d, role=role, v=v, t=t, panel=panel_of(e)))

# --- loose parts in an unrecognised storey (e.g. hsbCAD "FreeObjects"): move them to the real storey
#     they stand on = the highest storey whose walls start at or below the part's base (+300 mm)
KNOWN = {"0 - BASEMENT FLOOR", "1 - GROUND FLOOR", "2 - SECOND FLOOR", "3 - THIRD FLOOR", "4 - FOURTH FLOOR",
         "5 - FIFTH FLOOR", "6 - SIXTH FLOOR", "1 - LOWER FLOOR", "2 - MAIN FLOOR", "3 - UPPER FLOOR",
         "4 - TERRACE FLOOR", "5 - ROOF",
         "0 - LEVEL 0", "1 - LEVEL 1", "2 - LEVEL 2", "3 - LEVEL 3", "4 - LEVEL 4", "5 - LEVEL 5", "6 - LEVEL 6",
         "7 - MECH ROOF", "8 - HIGH ROOF"}
wall_base = {}
for p in parts:
    if p["storey"] in KNOWN and p["role"] in ("Stud", "Plate"):
        wall_base[p["storey"]] = min(wall_base.get(p["storey"], 9e9), p["v"][:, 2].min())
reassigned = collections.Counter()
for p in parts:
    if p["storey"] in KNOWN or not wall_base: continue
    z = p["v"][:, 2].min()
    below = [s for s, b in wall_base.items() if b <= z + 0.3]
    new = max(below, key=wall_base.get) if below else min(wall_base, key=wall_base.get)
    reassigned[(p["storey"], new)] += 1; p["storey"] = new

# --- centre each opening inside its host wall framing (hsbCAD offsets it to one face) ---
by_wall = collections.defaultdict(list)
for p in parts:
    if p["role"] in ("Stud", "Plate"):
        a = uel.get_aggregate(p["e"])
        if a is not None: by_wall[a.id()].append(p["v"])
moved = 0
for p in parts:
    if p["role"] != "Opening" or not p["e"].VoidsElements: continue
    wall = p["e"].VoidsElements[0].RelatingBuildingElement
    if wall.id() not in by_wall: continue
    M = upl.get_local_placement(p["e"].ObjectPlacement).copy(); M[:3, 3] /= 1000.0  # mm -> m
    Minv = np.linalg.inv(M)
    loc = lambda V: (np.c_[V, np.ones(len(V))] @ Minv.T)[:, :3]
    ov, fv = loc(p["v"]), loc(np.vstack(by_wall[wall.id()]))
    ax = int(np.argmin(ov.max(0) - ov.min(0)))          # thin axis = through the wall
    delta = (fv[:, ax].min() + fv[:, ax].max()) / 2 - (ov[:, ax].min() + ov[:, ax].max()) / 2
    p["v"] = p["v"] + M[:3, ax] * delta
    moved += 1

# recentre: x/z centred, lowest point at y=0 (after Z-up -> Y-up)
allv = np.vstack([p["v"] for p in parts]) @ TO_YUP[:3, :3].T
lo, hi = allv.min(0), allv.max(0)
shift = np.array([-(lo[0] + hi[0]) / 2, -lo[1], -(lo[2] + hi[2]) / 2])

LEVEL = {"0 - BASEMENT FLOOR": "Basement", "1 - GROUND FLOOR": "Ground floor", "2 - SECOND FLOOR": "Second floor",
         "3 - THIRD FLOOR": "Third floor", "4 - FOURTH FLOOR": "Fourth floor", "5 - FIFTH FLOOR": "Fifth floor", "6 - SIXTH FLOOR": "Sixth floor",
         # townhouse naming (back-to-back): lower / main / upper / terrace / roof
         "1 - LOWER FLOOR": "Lower floor", "2 - MAIN FLOOR": "Main floor", "3 - UPPER FLOOR": "Upper floor",
         "4 - TERRACE FLOOR": "Terrace floor", "5 - ROOF": "Roof",
         # mid-rise naming: numbered levels plus mechanical / high roof
         **{f"{i} - LEVEL {i}": f"Level {i}" for i in range(7)}, "7 - MECH ROOF": "Mech roof", "8 - HIGH ROOF": "High roof"}
mats = {r: PBRMaterial(name=r, baseColorFactor=c, metallicFactor=0.0, roughnessFactor=0.8,
                       alphaMode="BLEND" if c[3] < 1 else "OPAQUE", doubleSided=True)
        for r, c in COLORS.items()}
scene = trimesh.Scene()
summary = collections.Counter()
part_no = 0
for p in parts:
    m = trimesh.Trimesh(p["v"] @ TO_YUP[:3, :3].T + shift, p["t"], process=True)
    m.visual = trimesh.visual.TextureVisuals(material=mats[p["role"]])
    d = p["d"]
    lvl = LEVEL.get(p["storey"], p["storey"])
    length = d.get("Length") or (f"{max(np.ptp(p['v'], 0))*1000:.0f}" if p['role'] in ('SteelBeam','Column','Concrete') else None) or uel.get_psets(p["e"]).get("Geometry", {}).get("Length", "")
    try: length = f"{float(length):.0f}"
    except (TypeError, ValueError): length = ""
    bt = d.get("Beam type") or ("Opening" if p["role"] == "Opening" else p["e"].is_a())
    part_no += 1
    name = "|".join([lvl, p["role"], p["panel"], bt, d.get("Grade", ""), length, str(part_no), group_of(p["e"], p["role"])])
    scene.add_geometry(m, node_name=name, geom_name=name)
    summary[(lvl, group_of(p["e"], p["role"]))] += 1

scene.export(dst)
print(f"kept {len(parts)} parts, re-centred {moved} openings")
for k, v in sorted(summary.items()): print(f"  {k[0]:13s} {k[1]:10s} {v}")
print("skipped:", dict(skipped))
if reassigned: print("moved from unrecognised storeys:", {f"{a} -> {b}": n for (a, b), n in reassigned.items()})
print("house size (m) W x H x D:", scene.extents.round(2).tolist())
