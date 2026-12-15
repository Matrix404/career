// Shared code for every model viewer in models/<name>/index.html.
// Each page loads its own house.glb and sets its name and dot colour; everything else lives here.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const MODEL = "house.glb";
// Layers: model-wide on/off switches. Steel is only here (not in the tree).
const LAYERS = {
  "Openings":         { roles: ["Opening"],              on: true },
  "Sheathing":        { roles: ["Sheathing"],            on: true },
  "Steel Components": { roles: ["Column", "SteelBeam"],  on: true },
};
const layerOf = {};
for (const [k, v] of Object.entries(LAYERS)) v.roles.forEach(r => layerOf[r] = k);
const isSteel = (role) => layerOf[role] === "Steel Components";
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
controls.enableDamping = true;
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7a66, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(20, 30, 15); scene.add(sun);
const grid = new THREE.GridHelper(40, 40, 0x99a3ad, 0xc4cbd2); scene.add(grid);

let home = null;
const parts = [];   // { mesh, mat, storey, group, panel, keys, info }

function frame() {
  const box = new THREE.Box3();
  parts.forEach(p => { if (p.mesh.visible) box.expandByObject(p.mesh); });
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2;
  controls.target.copy(c);
  const vf = THREE.MathUtils.degToRad(camera.fov) / 2, hf = Math.atan(Math.tan(vf) * camera.aspect);
  const dist = r / Math.sin(Math.min(vf, hf)) * 1.05;   // fit the whole house in portrait screens too
  camera.position.copy(c).add(new THREE.Vector3(1, 0.7, 1.2).normalize().multiplyScalar(Math.max(dist, r * 2.4)));
  camera.updateProjectionMatrix(); controls.update();
}

function applyVisibility() {
  parts.forEach(p => p.mesh.visible = !p.keys.some(k => hidden.has(k)) && (!p.layer || LAYERS[p.layer].on));
  refreshBulbs();
}

// --- model tree (storey > group > panel), like the hsbCAD model explorer ---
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
function addNode(ul, key, label, count, depth, hasKids) {
  const li = document.createElement("li");
  if (depth > 0) li.className = "shut";
  li.innerHTML = `<div class="row"><span class="tw ${hasKids ? "" : "leaf"}">&#9654;</span>` +
    `<button class="bulb" title="Show / hide" aria-label="Show / hide"></button><span class="lbl"></span><span class="n">${count}</span></div>`;
  const row = li.firstChild, bulb = row.querySelector(".bulb");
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
function buildTree() {
  const t = {};
  for (const p of parts) if (!isSteel(p.info.role)) (((t[p.storey] ??= {})[p.group] ??= {})[p.panel] ??= []).push(p);
  const root = document.getElementById("tree");
  const n = (o) => Array.isArray(o) ? o.length : Object.values(o).reduce((a, v) => a + n(v), 0);
  for (const s of Object.keys(t).sort()) {
    const sUl = addNode(root, s, s, n(t[s]), 0, true);
    for (const g of Object.keys(t[s]).sort()) {
      const panels = Object.keys(t[s][g]).filter(Boolean).sort(natural);
      const gUl = addNode(sUl, `${s}/${g}`, g, n(t[s][g]), 1, panels.length > 0);
      for (const pn of panels) addNode(gUl, `${s}/${g}/${pn}`, pn, t[s][g][pn].length, 2, false);
    }
  }
}
// hover a tree row: tint its parts; click a panel name (or double-click any row): zoom to it
const hoverMat = new THREE.MeshBasicMaterial({ color: 0x00c8ff, side: THREE.DoubleSide, transparent: true, opacity: 0.85 });
let hovered = [];
function hover(key) {
  hovered.forEach(p => { if (p.mesh !== selected) p.mesh.material = p.mat; }); hovered = [];
  if (!key) return;
  hovered = parts.filter(p => p.keys.includes(key) && p.mesh.visible);
  hovered.forEach(p => { if (p.mesh !== selected) p.mesh.material = hoverMat; });
}
function focusOn(key) {
  const box = new THREE.Box3();
  parts.forEach(p => { if (p.keys.includes(key) && p.mesh.visible) box.expandByObject(p.mesh); });
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3()), r = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1.5);
  const dir = camera.position.clone().sub(controls.target).normalize();
  controls.target.copy(c); camera.position.copy(c).add(dir.multiplyScalar(r * 2.6)); controls.update();
}

new GLTFLoader().load(MODEL, gltf => {
  scene.add(gltf.scene);
  const storeys = new Set();
  const panelGroup = (panel, role) => ["Column", "SteelBeam"].includes(role) ? "Steel Elements"
    : /^[A-Z]-?[A-Z]?[FB]\d|^[FB]D?\d/.test(panel) ? "Decking" : panel ? "Walls" : "Other";   // fallback for older house.glb files
  gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    // node name: storey|role|panel|beam type|grade|length mm|ifc id|group
    // three.js sanitises o.name (spaces, dots, slashes), so read the original glTF node name
    const nameOf = obj => { const a = gltf.parser.associations.get(obj);
      return a && a.nodes !== undefined ? gltf.parser.json.nodes[a.nodes].name : null; };
    const name = nameOf(o) || nameOf(o.parent) || o.name || "";
    const [storey, role, panel, type, grade, length, id, grp] = name.split("|");
    if (!role) return;
    if (o.material.transparent) { o.material.depthWrite = false; o.renderOrder = 1; }
    storeys.add(storey);
    const group = grp || panelGroup(panel, role);
    // steel hides with its storey but is otherwise switched from Layers, not the tree
    const keys = isSteel(role) ? [storey] : [storey, `${storey}/${group}`]; if (panel && !isSteel(role)) keys.push(`${storey}/${group}/${panel}`);
    parts.push({ mesh: o, mat: o.material, storey, group, panel, keys, layer: layerOf[role],
                 info: { role, panel, group, type, grade, length, id } });
  });
  buildTree();
  buildLayers();
  applyVisibility(); frame();
  document.getElementById("loading").remove();
  window.__modelReady = { parts: parts.length, storeys: [...storeys] };   // used by automated test
}, undefined, err => {
  document.getElementById("loading").textContent = "Could not load " + MODEL + ": " + err.message;
});

// --- click to identify ---
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let down = null, selected = null, savedMat = null;
const hiMat = new THREE.MeshBasicMaterial({ color: 0x00c8ff, side: THREE.DoubleSide });
renderer.domElement.addEventListener("pointerdown", e => down = [e.clientX, e.clientY]);
renderer.domElement.addEventListener("pointerup", e => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
  ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(parts.filter(p => p.mesh.visible).map(p => p.mesh), false);
  const hit = hits.find(h => !h.object.material.transparent) || hits[0];   // prefer solid lumber behind sheathing
  if (selected) selected.material = parts.find(q => q.mesh === selected).mat;
  const box = document.getElementById("info");
  if (!hit) { selected = null; box.style.display = "none"; return; }
  selected = hit.object; selected.material = hiMat;
  const p = parts.find(q => q.mesh === selected).info;
  const rows = [["Panel", p.panel ? `${p.panel} (${p.group})` : p.group], ["Type", p.type], ["Grade", p.grade], ["Length", p.length ? p.length + " mm" : ""], ["IFC id", "#" + p.id]]
    .filter(r => r[1]).map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join("");
  box.innerHTML = `<b>${p.role}</b><table>${rows}</table>`;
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
  renderer.setSize(innerWidth, innerHeight);
});
renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
