// Shared code for every model viewer in models/<name>/index.html.
// Each page loads its own house.glb and sets its name; everything else lives here.
//
// Speed: parts are drawn in batches, one THREE.BatchedMesh per material (studs, plates, sheathing, ...),
// so a 13,000-part model is ~15 draw calls instead of 13,000. Every part keeps its own slot in its batch
// (p.batch + p.iid), which is how it is shown/hidden, highlighted and identified on click.
// The scene is only redrawn when something changes (camera move, toggle, hover).
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { initPanels, openPanel, colourWalls, PANEL_COLOURS } from "./panel.js";

const MODEL = "house.glb";
// Layers: model-wide on/off switches. Steel and concrete are only here (not in the tree).
const LAYERS = {
  "Openings":         { roles: ["Opening"],              on: true },
  "Sheathing":        { roles: ["Sheathing"],            on: true },
  "Steel Components": { roles: ["Column", "SteelBeam"],  on: true },
  "Concrete":         { roles: ["Concrete"],             on: true },
};
const layerOf = {};
for (const [k, v] of Object.entries(LAYERS)) v.roles.forEach(r => layerOf[r] = k);
const isSteel = (role) => ["Steel Components", "Concrete"].includes(layerOf[role]);   // layer-only parts
// Window/door components: every framing part built around an opening gets one colour,
// so an opening reads as a single assembly. Keys are beam types; values are the names shown on click.
const COMPONENT = { KingStud: "King stud", SFSupportingBeam: "Jack stud", Header: "Header", Sill: "Sill",
  SFTransom: "Transom", SFJackOverOpening: "Cripple above opening", SFJackUnderOpening: "Cripple below opening" };
const COMPONENT_COLOR = new THREE.Color(0xbfaaff);   // light violet: apart from studs, plates, sheathing and glass
const hidden = new Set();   // tree keys switched off: "storey", "storey/group", "storey/group/panel"

// --- scene ---
const host = document.getElementById("view");
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
host.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 500);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = false;   // stop as soon as the mouse is released (like AutoCAD), no coasting
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7a66, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(20, 30, 15); scene.add(sun);
const grid = new THREE.GridHelper(40, 40, 0x99a3ad, 0xc4cbd2); scene.add(grid);

const parts = [];   // { batch, iid, color, box, storey, group, panel, keys, layer, visible, info }
let dirty = true;   // redraw on the next frame
const redraw = () => { dirty = true; };

function frame() {
  const box = new THREE.Box3();
  parts.forEach(p => { if (p.visible) box.union(p.box); });
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2;
  controls.target.copy(c);
  const vf = THREE.MathUtils.degToRad(camera.fov) / 2, hf = Math.atan(Math.tan(vf) * camera.aspect);
  const dist = r / Math.sin(Math.min(vf, hf)) * 1.05;   // fit the whole house in portrait screens too
  camera.position.copy(c).add(new THREE.Vector3(1, 0.7, 1.2).normalize().multiplyScalar(Math.max(dist, r * 2.4)));
  camera.updateProjectionMatrix(); controls.update(); redraw();
}

function applyVisibility() {
  for (const p of parts) {
    const v = !p.keys.some(k => hidden.has(k)) && (!p.layer || LAYERS[p.layer].on);
    if (v !== p.visible) { p.visible = v; p.batch.setVisibleAt(p.iid, v); }
  }
  refreshBulbs(); redraw();
}

// --- model tree (storey > group > panel) ---
const nodes = [];   // { key, parent, bulb, row, depth }
const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true });
const under = (key) => nodes.filter(n => n.key.startsWith(key + "/"));
function setHidden(key, off) {
  for (const k of [key, ...under(key).map(n => n.key)]) off ? hidden.add(k) : hidden.delete(k);
  // a parent shown again shows its whole branch; a parent stays "on" while any child is on
  if (!off) { let k = key; while (k.includes("/")) { k = k.slice(0, k.lastIndexOf("/")); hidden.delete(k); } }
  applyVisibility();
}
function refreshBulbs() {
  for (const n of nodes) {
    const offSelf = hidden.has(n.key) || nodes.some(m => hidden.has(m.key) && n.key.startsWith(m.key + "/"));
    const kids = under(n.key);
    const someOff = kids.some(k => hidden.has(k.key));
    n.bulb.classList.toggle("off", offSelf);
    n.bulb.classList.toggle("part", !offSelf && someOff);
    n.row.classList.toggle("dim", offSelf);
  }
}
function addNode(ul, key, label, count, depth, hasKids, drawing) {
  const li = document.createElement("li");
  if (depth > 0) li.className = "shut";
  li.innerHTML = `<div class="row"><span class="tw ${hasKids ? "" : "leaf"}">&#9654;</span>` +
    `<button class="bulb" title="Show / hide" aria-label="Show / hide"></button><span class="lbl"></span>` +
    (drawing ? `<button class="dwg" title="Panel drawing" aria-label="Panel drawing"></button>` : "") + `<span class="n">${count}</span></div>`;
  const row = li.firstChild, bulb = row.querySelector(".bulb");
  if (drawing) row.querySelector(".dwg").onclick = () => openPanel(key);
  row.querySelector(".lbl").textContent = label;
  const toggle = () => li.classList.toggle("shut");
  row.querySelector(".tw").onclick = toggle;
  row.querySelector(".lbl").onclick = hasKids ? toggle : () => focusOn(key);
  row.querySelector(".lbl").ondblclick = () => focusOn(key);
  bulb.onclick = () => setHidden(key, !(hidden.has(key) || bulb.classList.contains("off")));
  row.onmouseenter = () => hover(key); row.onmouseleave = () => hover(null);
  ul.appendChild(li);
  nodes.push({ key, bulb, row });
  if (!hasKids) return null;
  const sub = document.createElement("ul"); sub.className = "tree"; li.appendChild(sub);
  return sub;
}
function buildLayers() {
  const box = document.getElementById("layers");
  for (const [name, L] of Object.entries(LAYERS)) {
    if (!parts.some(p => p.layer === name)) continue;   // e.g. no steel in this model
    const row = document.createElement("div"); row.className = "row";
    row.innerHTML = `<span class="tw leaf"></span><button class="bulb" title="Show / hide" aria-label="Show / hide"></button><span class="lbl"></span>`;
    row.querySelector(".lbl").textContent = name;
    const bulb = row.querySelector(".bulb");
    const flip = () => { L.on = !L.on; bulb.classList.toggle("off", !L.on); row.classList.toggle("dim", !L.on); applyVisibility(); };
    bulb.onclick = flip; row.querySelector(".lbl").onclick = flip;
    box.appendChild(row);
  }
}
const panelOrder = [];   // wall and floor panels in tree order, for stepping through drawings
function buildTree() {
  const t = {};
  for (const p of parts) if (!isSteel(p.info.role)) (((t[p.storey] ??= {})[p.group] ??= {})[p.panel] ??= []).push(p);
  const root = document.getElementById("tree");
  const n = (o) => Array.isArray(o) ? o.length : Object.values(o).reduce((a, v) => a + n(v), 0);
  // storeys bottom to top (by their lowest part), so any naming scheme lists in building order
  const base = {};
  for (const p of parts) base[p.storey] = Math.min(base[p.storey] ?? Infinity, p.box.min.y);
  for (const s of Object.keys(t).sort((a, b) => base[a] - base[b] || a.localeCompare(b))) {
    const sUl = addNode(root, s, s, n(t[s]), 0, true);
    for (const g of Object.keys(t[s]).sort()) {
      const panels = Object.keys(t[s][g]).filter(Boolean).sort(natural);
      const gUl = addNode(sUl, `${s}/${g}`, g, n(t[s][g]), 1, panels.length > 0);
      for (const pn of panels) {
        const drawing = g === "Walls" || g === "Decking";
        addNode(gUl, `${s}/${g}/${pn}`, pn, t[s][g][pn].length, 2, false, drawing);
        if (drawing) panelOrder.push(`${s}/${g}/${pn}`);
      }
    }
  }
}
// hover a tree row: tint its parts; click a panel name (or double-click any row): zoom to it
const HILITE = new THREE.Color(0x00c8ff);
const tint = (p, on) => p.batch.setColorAt(p.iid, on ? HILITE : p.color);
let hovered = [];
function hover(key) {
  hovered.forEach(p => { if (p !== selected) tint(p, false); }); hovered = [];
  if (key) {
    hovered = parts.filter(p => p.keys.includes(key) && p.visible);
    hovered.forEach(p => tint(p, true));
  }
  redraw();
}
function focusOn(key) {
  const box = new THREE.Box3();
  parts.forEach(p => { if (p.keys.includes(key) && p.visible) box.union(p.box); });
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3()), r = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1.5);
  const dir = camera.position.clone().sub(controls.target).normalize();
  controls.target.copy(c); camera.position.copy(c).add(dir.multiplyScalar(r * 2.6)); controls.update(); redraw();
}

new GLTFLoader().load(MODEL, gltf => {
  const storeys = new Set();
  const byMat = new Map();   // material -> [{ geo, part }]
  const panelGroup = (panel, role) => ["Column", "SteelBeam"].includes(role) ? "Steel Elements"
    : /^[A-Z]-?[A-Z]?[FB]\d|^[FB]D?\d/.test(panel) ? "Decking" : panel ? "Walls" : "Other";   // fallback for older house.glb files
  gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    // node name: storey|role|panel|beam type|grade|length mm|part number|group  (part number only keeps names unique)
    // three.js sanitises o.name (spaces, dots, slashes), so read the original glTF node name
    const nameOf = obj => { const a = gltf.parser.associations.get(obj);
      return a && a.nodes !== undefined ? gltf.parser.json.nodes[a.nodes].name : null; };
    const name = nameOf(o) || nameOf(o.parent) || o.name || "";
    const [storey, role, panel, type, grade, length, , grp] = name.split("|");
    if (!role) return;
    storeys.add(storey);
    const group = grp || panelGroup(panel, role);
    // steel and concrete hide with their storey but are otherwise switched from Layers, not the tree
    const keys = isSteel(role) ? [storey] : [storey, `${storey}/${group}`]; if (panel && !isSteel(role)) keys.push(`${storey}/${group}/${panel}`);
    // bake the node's placement into the geometry and keep only what the batch needs
    o.updateWorldMatrix(true, false);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", o.geometry.attributes.position.clone());
    if (o.geometry.attributes.normal) geo.setAttribute("normal", o.geometry.attributes.normal.clone()); else geo.computeVertexNormals();
    geo.setIndex(o.geometry.index ? o.geometry.index.clone() : [...Array(geo.attributes.position.count).keys()]);
    geo.applyMatrix4(o.matrixWorld);
    geo.computeBoundingBox();
    const comp = group === "Walls" && COMPONENT[type];
    const part = { color: comp ? COMPONENT_COLOR.clone() : o.material.color.clone(), box: geo.boundingBox.clone(), storey, group, panel, keys,
                   verts: panel && (group === "Walls" || group === "Decking") ? geo.attributes.position.array.slice() : null,   // for panel drawings
                   layer: layerOf[role], visible: true,
                   info: { role, title: comp ? "Window/door component" : role, isComp: !!comp, panel, group, type: comp || type, grade, length } };
    parts.push(part);
    if (!byMat.has(o.material)) byMat.set(o.material, []);
    byMat.get(o.material).push({ geo, part });
  });

  // one batch per material; the material is white and each part carries its own colour,
  // so a single part can be tinted for hover/selection without touching the others
  for (const [mat, items] of byMat) {
    const verts = items.reduce((a, i) => a + i.geo.attributes.position.count, 0);
    const idx = items.reduce((a, i) => a + i.geo.index.count, 0);
    const m = mat.clone(); m.color.set(0xffffff);
    if (m.transparent) m.depthWrite = false;
    const batch = new THREE.BatchedMesh(items.length, verts, idx, m);
    if (m.transparent) batch.renderOrder = 1;
    for (const { geo, part } of items) {
      part.batch = batch;
      part.iid = batch.addInstance(batch.addGeometry(geo));
      batch.setColorAt(part.iid, part.color);
      geo.dispose();
    }
    batch.computeBoundingBox(); batch.computeBoundingSphere();
    scene.add(batch);
  }
  gltf.scene.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
  buildTree();
  buildLayers();
  initPanels(parts, panelOrder);
  // colour wall framing the way the panel drawings do: whole window/door assemblies violet,
  // built-up studs light green, L-corners terracotta (rules live in panel.js)
  const TITLE = { [PANEL_COLOURS.opening]: "Window/door component", [PANEL_COLOURS.multi]: "Built-up stud", [PANEL_COLOURS.l]: "L-corner stud" };
  for (const [p, hex] of colourWalls(parts)) {
    p.color = new THREE.Color(hex); p.batch.setColorAt(p.iid, p.color);
    p.info.title = TITLE[hex] || p.info.title;
  }
  applyVisibility(); frame();
  document.getElementById("loading").remove();
  window.__modelReady = { parts: parts.length, storeys: [...storeys], batches: byMat.size };   // used by automated test
  window.__viewer = { renderer, scene, camera, parts, hidden };   // for testing from the console
}, undefined, err => {
  document.getElementById("loading").textContent = "Could not load " + MODEL + ": " + err.message;
});

// --- click to identify ---
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let down = null, selected = null;
const batches = () => scene.children.filter(o => o.isBatchedMesh);
renderer.domElement.addEventListener("pointerdown", e => down = [e.clientX, e.clientY]);
renderer.domElement.addEventListener("pointerup", e => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
  ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(batches(), false);   // batches skip hidden parts themselves
  const hit = hits.find(h => !h.object.material.transparent) || hits[0];   // prefer solid lumber behind sheathing
  if (selected) tint(selected, false);
  const box = document.getElementById("info");
  if (!hit) { selected = null; box.style.display = "none"; redraw(); return; }
  selected = parts.find(q => q.batch === hit.object && q.iid === hit.batchId);
  tint(selected, true); redraw();
  const p = selected.info;
  const rows = [["Panel", p.panel ? `${p.panel} (${p.group})` : p.group], ["Type", p.type], ["Grade", p.grade], ["Length", p.length ? p.length + " mm" : ""]]
    .filter(r => r[1]).map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join("");
  box.innerHTML = `<b>${p.title || p.role}</b><table>${rows}</table>`;
  if (selected.verts) {   // wall and floor parts: open their panel's drawing
    const b = document.createElement("button"); b.className = "dwg-open"; b.textContent = "Panel drawing";
    b.onclick = () => openPanel(`${selected.storey}/${selected.group}/${selected.panel}`);
    box.appendChild(b);
  }
  box.style.display = "block";
});

document.getElementById("reset").addEventListener("click", frame);
document.getElementById("fold").addEventListener("click", e => {
  const c = document.getElementById("controls"); c.classList.toggle("folded");
  e.target.textContent = c.classList.contains("folded") ? "Show" : "Hide";
});
if (innerWidth < 600) document.getElementById("fold").click();   // start folded on small screens
addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); redraw();
});
controls.addEventListener("change", redraw);
renderer.setAnimationLoop(() => {
  if (controls.update()) dirty = true;
  if (dirty) { dirty = false; renderer.render(scene, camera); }
});
