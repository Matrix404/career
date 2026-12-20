// Panel drawing: a simplified, shop-drawing-style sheet for one wall or floor panel, generated from the
// model geometry. Walls are drawn as an elevation, floors and roof decks as a plan, with a cut list beside.
// Nothing here is read from drawing files: every line comes from the parts' 3D shapes (part.verts, metres).

// Plain names for the beam types stored in the model (window/door parts already carry theirs).
const TYPE_NAME = { SFStudLeft: "End stud", SFStudRight: "End stud", SFTopPlate: "Top plate", SFBottomPlate: "Bottom plate",
  Stellbrett: "Blocking", Brace: "Brace", PanelFillerLetIn: "Filler", Post: "Post", DakCenterJoist: "Joist",
  DakFrontEdge: "Rim board", DakBackEdge: "Rim board", DakLeftEdge: "Rim board", DakRightEdge: "Rim board",
  Sheeting: "Sheathing", OpeningWrap: "Opening wrap" };
const ROLE_NAME = { Stud: "Stud", Plate: "Plate", Header: "Header", Sill: "Sill", Blocking: "Blocking", Filler: "Filler",
  Beam: "Beam", Joist: "Joist", Rim: "Rim board", Sheathing: "Sheathing" };
const ORDER = ["Bottom plate", "Top plate", "Plate", "End stud", "Stud", "King stud", "Jack stud", "Header", "Transom", "Sill",
  "Cripple above opening", "Cripple below opening", "Blocking", "Brace", "Filler", "Post", "Beam", "Member", "Joist",
  "Rim board", "Sheathing", "Opening wrap"];
const OPENING_COLOR = "#bfaaff", MULTI_COLOR = "#a8e08f", L_COLOR = "#e07b5f";   // window/door framing (as in 3D), built-up studs, L-corners
const NOM_T = { 38: "2", 64: "3", 89: "4" }, NOM_D = { 64: "3", 89: "4", 140: "6", 184: "8", 235: "10", 286: "12" };

function partName(p) {
  const i = p.info;
  if (i.isComp) return i.type;
  if (p.group === "Decking" && i.role === "Stud") return "Member";
  return TYPE_NAME[i.type] || ROLE_NAME[i.role] || i.role;
}
const near = (v, table) => Object.keys(table).find(k => Math.abs(v - k) <= 2);
function sectionLabel(t, w) {
  const a = near(t, NOM_T), b = near(w, NOM_D);
  if (a && b && NOM_T[a] && (NOM_D[b])) return `${NOM_T[a]}×${NOM_D[b]}`;
  if (near(t, { 89: 1 }) && near(w, { 89: 1 })) return "4×4";
  return `${inch(t)} × ${inch(w)}`;
}

// --- 2D helpers -------------------------------------------------------------------------------
function hull(pts) {   // monotone chain; pts = [[x, y], ...]
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length > 1 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i];
    while (up.length > 1 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function minRect(h) {   // smallest rectangle around a convex hull: { long, short, cx, cy }
  if (h.length < 2) return { long: 0, short: 0, cx: h[0]?.[0] || 0, cy: h[0]?.[1] || 0 };
  let best = null;
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1e-6) continue;
    const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const q of h) { const u = q[0] * ux + q[1] * uy, v = -q[0] * uy + q[1] * ux;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) {
      const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
      best = { area, long: Math.max(u1 - u0, v1 - v0), short: Math.min(u1 - u0, v1 - v0), cx: cu * ux - cv * uy, cy: cu * uy + cv * ux };
    }
  }
  return best || { long: 0, short: 0, cx: h[0][0], cy: h[0][1] };
}

// Panel axes. Framing runs at right angles, so the members' plan directions, folded to 0-90 degrees,
// agree on one angle; averaging them as 4x-angle vectors avoids the wrap-around at 0/90.
function panelAxes(ps, isWall) {
  let sx = 0, sy = 0;
  for (const p of ps) {
    const v = p.verts; let mx = 0, mz = 0; const n = v.length / 3;
    for (let i = 0; i < v.length; i += 3) { mx += v[i]; mz += v[i + 2]; }
    mx /= n; mz /= n;
    let a = 0, b = 0, c = 0;
    for (let i = 0; i < v.length; i += 3) { const x = v[i] - mx, z = v[i + 2] - mz; a += x * x; b += x * z; c += z * z; }
    const phi = 0.5 * Math.atan2(2 * b, a - c), w = Math.sqrt(Math.max(a, c) / n) + 1e-6;
    sx += w * Math.cos(4 * phi); sy += w * Math.sin(4 * phi);
  }
  const th = Math.atan2(sy, sx) / 4;
  let u = [Math.cos(th), Math.sin(th)], w = [-Math.sin(th), Math.cos(th)];   // [x, z]
  const ext = (d) => { let lo = Infinity, hi = -Infinity;
    for (const p of ps) for (let i = 0; i < p.verts.length; i += 3) { const s = p.verts[i] * d[0] + p.verts[i + 2] * d[1]; lo = Math.min(lo, s); hi = Math.max(hi, s); }
    return hi - lo; };
  if (ext(w) > ext(u)) [u, w] = [w, u];   // u = the panel's long direction
  if (isWall) {
    // look at the wall from its sheathing side, so the drawing matches the panel as sheathed
    let n = w;
    const side = (sel) => { let s = 0, k = 0; for (const p of ps.filter(sel)) for (let i = 0; i < p.verts.length; i += 3) { s += p.verts[i] * n[0] + p.verts[i + 2] * n[1]; k++; } return k ? s / k : null; };
    const sh = side(p => p.info.role === "Sheathing"), fr = side(p => p.info.role !== "Sheathing" && p.info.role !== "Opening");
    if (sh !== null && fr !== null && sh < fr) n = [-n[0], -n[1]];
    const r = [n[1], -n[0]];   // screen right when looking at the wall from +n with y up
    return { x: (X, Y, Z) => X * r[0] + Z * r[1], y: (X, Y) => Y, d: (X, Y, Z) => X * n[0] + Z * n[1] };
  }
  const up = [u[1], -u[0]];   // screen up when looking down at a floor (keeps the plan unmirrored)
  return { x: (X, Y, Z) => X * u[0] + Z * u[1], y: (X, Y, Z) => X * up[0] + Z * up[1], d: (X, Y) => Y };
}

// --- units: inches to the nearest 1/16" -------------------------------------------------------
const IN = 25.4;
function inch(mm, mark = true) {
  const n = Math.round(Math.abs(mm) / IN * 16), sign = mm < 0 && n ? "-" : "";
  const whole = Math.floor(n / 16); let f = n % 16, d = 16;
  while (f && f % 2 === 0) { f /= 2; d /= 2; }
  const txt = f ? (whole ? `${whole} ${f}/${d}` : `${f}/${d}`) : `${whole}`;
  return sign + txt + (mark ? '"' : "");
}

// --- the sheet ------------------------------------------------------------------------------------
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
let sheet, current = null, order = [], showSheathing = true, allParts = [];

function build() {
  sheet = document.createElement("div");
  sheet.id = "sheet"; sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-modal", "true"); sheet.setAttribute("aria-label", "Panel drawing");
  sheet.innerHTML = `
    <div class="sh-head">
      <div class="sh-title"><b></b><span></span></div>
      <div class="sh-tools">
        <button class="sh-prev" title="Previous panel" aria-label="Previous panel">&#8249;</button>
        <button class="sh-next" title="Next panel" aria-label="Next panel">&#8250;</button>
        <button class="sh-sheath on" title="Show or hide the sheathing layout">Sheathing</button>
        <button class="sh-print" title="Print this drawing">Print</button>
        <button class="sh-close" title="Close (Esc)" aria-label="Close">&times;</button>
      </div>
    </div>
    <div class="sh-body"><div class="sh-draw"><svg></svg></div><div class="sh-list"></div></div>
    <p class="sh-note">Simplified drawing generated from the 3D model, for illustration only. Not a construction document.</p>`;
  document.body.appendChild(sheet);
  const $ = s => sheet.querySelector(s);
  $(".sh-close").onclick = close;
  $(".sh-print").onclick = () => print();
  $(".sh-sheath").onclick = () => { showSheathing = !showSheathing; $(".sh-sheath").classList.toggle("on", showSheathing); render(); };
  $(".sh-prev").onclick = () => step(-1);
  $(".sh-next").onclick = () => step(1);
  addEventListener("keydown", e => {
    if (!current) return;
    if (e.key === "Escape") close();
    if (e.key === "ArrowLeft") step(-1);
    if (e.key === "ArrowRight") step(1);
  });
  addEventListener("resize", () => { if (current) render(); });
  // hover a cut-list row or a member: highlight every member with that mark
  const mark = (m, on) => sheet.querySelectorAll(`[data-m="${m}"]`).forEach(e => e.classList.toggle("hl", on));
  sheet.addEventListener("mouseover", e => { const t = e.target.closest("[data-m]"); if (t) mark(t.dataset.m, true); });
  sheet.addEventListener("mouseout", e => { const t = e.target.closest("[data-m]"); if (t) mark(t.dataset.m); });
}

function step(n) {
  const i = order.indexOf(current);
  if (i < 0) return;
  current = order[(i + n + order.length) % order.length]; render();
}
function close() { current = null; sheet.classList.remove("open"); }

export function initPanels(parts, panelOrder) { allParts = parts; order = panelOrder; }
export function openPanel(key) {
  if (!sheet) build();
  current = key; sheet.classList.add("open"); render();
  sheet.querySelector(".sh-close").focus();
}

const bboxOf = list => { let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const it of list) for (const [x, y] of it.h) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { x0, x1, y0, y1 }; };
// start of each run of touching members along one axis (ordinate dimensions mark where each run begins)
function runStarts(spans) {
  const s = spans.slice().sort((a, b) => a[0] - b[0]), out = [];
  let end = -Infinity;
  for (const [a, b] of s) { if (a > end + 1) out.push(a); end = Math.max(end, b); }
  return out;
}

// Measure one panel in its own 2D frame (mm) and work out the drawing colours.
// Shared by the drawing and by colourWalls(), so the 3D model and the drawings always agree.
function analyse(ps, isWall) {
  const ax = panelAxes(ps.filter(p => p.info.role !== "Opening"), isWall);

  // project every part to 2D (mm) and measure it
  const items = ps.map(p => {
    const v = p.verts, pts = []; let d = 0, d0 = Infinity, d1 = -Infinity;
    for (let k = 0; k < v.length; k += 3) {
      const X = v[k], Y = v[k + 1], Z = v[k + 2], dd = ax.d(X, Y, Z) * 1000;
      pts.push([ax.x(X, Y, Z) * 1000, ax.y(X, Y, Z) * 1000]); d += dd; d0 = Math.min(d0, dd); d1 = Math.max(d1, dd);
    }
    const h = hull(pts), r = minRect(h), it = { p, name: partName(p), h, r, depth: d / (v.length / 3), d0, d1, thick: d1 - d0 };
    it.b = bboxOf([it]);
    it.kind = p.info.role === "Opening" ? "open" : p.info.role === "Sheathing" ? "sheath" : "frame";
    it.vertical = it.b.y1 - it.b.y0 > (it.b.x1 - it.b.x0) * 1.5;
    return it;
  });
  const frame = items.filter(it => it.kind === "frame"), openings = items.filter(it => it.kind === "open");
  const sheathing = items.filter(it => it.kind === "sheath");
  const F = bboxOf(frame.length ? frame : items);
  const W = F.x1 - F.x0, H = F.y1 - F.y0;
  // rough stud opening (RSO): the framed gap around each opening, i.e. between the jack studs' inner faces and
  // from the top of the sill to the underside of the header. Where the opening runs past the framing
  // (a door below the plate), the opening's own edge is kept, so a door reads "Sill: -1 1/2".
  for (const it of openings) {
    const b = it.b, cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    const side = frame.filter(m => m.vertical && m.b.y0 < cy && m.b.y1 > cy);
    const across = frame.filter(m => !m.vertical && m.b.x0 < cx && m.b.x1 > cx);
    const L = Math.max(-Infinity, ...side.filter(m => m.b.x1 <= cx).map(m => m.b.x1));
    const R = Math.min(Infinity, ...side.filter(m => m.b.x0 >= cx).map(m => m.b.x0));
    const B = Math.max(-Infinity, ...across.filter(m => m.b.y1 <= cy).map(m => m.b.y1));
    const T = Math.min(Infinity, ...across.filter(m => m.b.y0 >= cy).map(m => m.b.y0));
    it.rso = { x0: isFinite(L) ? Math.min(L, b.x0) : b.x0, x1: isFinite(R) ? Math.max(R, b.x1) : b.x1,
               y0: isFinite(B) ? Math.min(B, b.y0) : b.y0, y1: isFinite(T) ? Math.max(T, b.y1) : b.y1 };
  }

  // drawing colours (walls): one violet for everything framed for a window or door, from king stud to king stud,
  // and one colour for built-up studs, i.e. two or more upright members touching side by side (L-corners included)
  if (isWall) {
    for (const m of frame) if (m.p.info.isComp) m.fill = OPENING_COLOR;   // king/jack/header/sill/... by type
    for (const o of openings) {
      const kings = frame.filter(m => m.vertical && m.name === "King stud");
      const lk = kings.filter(m => m.b.x1 <= o.rso.x0 + 2).sort((a, b) => b.b.x1 - a.b.x1)[0];
      const rk = kings.filter(m => m.b.x0 >= o.rso.x1 - 2).sort((a, b) => a.b.x0 - b.b.x0)[0];
      const x0 = lk ? lk.b.x0 : o.rso.x0, x1 = rk ? rk.b.x1 : o.rso.x1;
      for (const m of frame) if (m.b.x0 >= x0 - 1 && m.b.x1 <= x1 + 1 && !/plate/i.test(m.name)) m.fill = OPENING_COLOR;
    }
    // group upright members that touch side by side along most of their height
    const ups = frame.filter(m => m.vertical).sort((a, b) => a.b.x0 - b.b.x0);
    const root = new Map(ups.map(m => [m, m])), find = m => root.get(m) === m ? m : find(root.get(m));
    for (let i = 0; i < ups.length; i++) for (let j = i + 1; j < ups.length && ups[j].b.x0 <= ups[i].b.x1 + 1.5; j++) {
      const a = ups[i], b = ups[j], overlap = Math.min(a.b.y1, b.b.y1) - Math.max(a.b.y0, b.b.y0);
      if (overlap >= 0.5 * Math.min(a.b.y1 - a.b.y0, b.b.y1 - b.b.y0)) root.set(find(a), find(b));
    }
    const groups = new Map();
    for (const m of ups) { const r = find(m); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(m); }
    // an L-corner has a stud turned flat (wide face toward us) against one on edge; straight packs are all one way
    const flat = m => m.b.x1 - m.b.x0 > m.thick * 1.5, edge = m => m.thick > (m.b.x1 - m.b.x0) * 1.5;
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      // a pack that includes any window/door member belongs to that opening's assembly: all violet
      const c = g.some(m => m.fill === OPENING_COLOR) ? OPENING_COLOR : g.some(flat) && g.some(edge) ? L_COLOR : MULTI_COLOR;
      for (const m of g) m.fill = c;
    }
  }
  return { items, frame, openings, sheathing, F, W, H };
}

// Colour every wall part in the 3D model the way the drawings do: returns { part: hex } for parts that change.
export function colourWalls(parts) {
  const byPanel = new Map();
  for (const p of parts) if (p.verts && p.group === "Walls") {
    const k = `${p.storey}/${p.panel}`;
    if (!byPanel.has(k)) byPanel.set(k, []);
    byPanel.get(k).push(p);
  }
  const out = new Map();
  for (const ps of byPanel.values()) {
    const { frame } = analyse(ps, true);
    for (const it of frame) if (it.fill) out.set(it.p, it.fill);
  }
  return out;
}
export const PANEL_COLOURS = { opening: OPENING_COLOR, multi: MULTI_COLOR, l: L_COLOR };

function render() {
  const [storey, group, panel] = current.split("/");
  const isWall = group === "Walls";
  const ps = allParts.filter(p => p.verts && p.storey === storey && p.group === group && p.panel === panel);
  const idx = order.indexOf(current);
  sheet.querySelector(".sh-prev").disabled = sheet.querySelector(".sh-next").disabled = order.length < 2;
  if (!ps.length) return;
  const { items, frame, openings, sheathing, F, W, H } = analyse(ps, isWall);

  // cut list: same name, section, grade and length = one mark
  const rows = new Map();
  for (const it of items) {
    if (it.kind === "open") continue;
    // length = the longest of the three dimensions, section = the other two (upright blocks in floors included)
    const [t, w, len] = [it.thick, it.r.short, it.r.long].map(Math.round).sort((x, y) => x - y);
    const size = it.kind === "sheath" ? `${inch(t)} × ${inch(w)}` : sectionLabel(t, w);
    const key = [it.name, size, it.p.info.grade || "", inch(len), it.fill || ""].join("|");   // colour too, so each row's swatch matches the drawing
    if (!rows.has(key)) rows.set(key, { name: it.name, size, grade: it.p.info.grade || "", len, items: [] });
    rows.get(key).items.push(it);
  }
  const list = [...rows.values()].sort((a, b) => (ORDER.indexOf(a.name) + 1 || 99) - (ORDER.indexOf(b.name) + 1 || 99) || b.len - a.len);
  const letter = n => n < 26 ? String.fromCharCode(65 + n) : letter(Math.floor(n / 26) - 1) + String.fromCharCode(65 + n % 26);
  list.forEach((r, n) => { r.mark = letter(n); r.items.forEach(it => it.mark = r.mark); });

  // header
  sheet.querySelector(".sh-title b").textContent = `Panel ${panel}`;
  sheet.querySelector(".sh-title span").textContent =
    `${storey} · ${isWall ? "Wall elevation" : "Floor plan"} · ${inch(W)} × ${inch(H)}` +
    `${openings.length ? ` · ${openings.length} opening${openings.length > 1 ? "s" : ""}` : ""}` + (order.length > 1 ? ` · ${idx + 1} of ${order.length}` : "");
  sheet.querySelector(".sh-sheath").hidden = !isWall || !sheathing.length;

  // what is drawn decides the view's extent
  // wall sheathing layout: sheets on the face we look at (the sheathed side), not the small wraps inside openings
  const midD = frame.length ? frame.reduce((a, it) => a + it.depth, 0) / frame.length : 0;
  const wallSheets = isWall ? sheathing.filter(it => it.name !== "Opening wrap" && it.depth >= midD) : [];
  const shown = [...frame, ...openings, ...(isWall ? (showSheathing ? wallSheets : []) : sheathing)];
  const A = bboxOf(shown);

  // wall depth for the bottom-up view
  const Dmin = Math.min(...frame.map(it => it.d0)), Dmax = Math.max(...frame.map(it => it.d1)), D = isWall ? Dmax - Dmin : 0;

  // layout in screen pixels around the drawing; k = mm per pixel
  const svg = sheet.querySelector("svg"), box = sheet.querySelector(".sh-draw");
  const cw = box.clientWidth || 600, ch = box.clientHeight || 400;
  const pad = isWall ? { l: 104, r: 40, t: 38, gap: 34, lab: 92 } : { l: 64, r: 104, t: 56, gap: 0, lab: 92 };
  const k = Math.max((A.x1 - A.x0) / Math.max(cw - pad.l - pad.r, 80),
                     (A.y1 - A.y0 + D) / Math.max(ch - pad.t - pad.gap - pad.lab, 80));
  const vx = A.x0 - pad.l * k, vy = -A.y1 - pad.t * k;
  svg.setAttribute("viewBox", `${vx} ${vy} ${A.x1 - A.x0 + (pad.l + pad.r) * k} ${A.y1 - A.y0 + D + (pad.t + pad.gap + pad.lab) * k}`);
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  const fs = 11 * k, out = [];
  const pt = h => h.map(([x, y]) => `${x.toFixed(1)},${(-y).toFixed(1)}`).join(" ");
  const col = it => it.fill || "#" + it.p.color.getHexString();
  const tip = it => `<title>${esc(it.mark + " · " + it.name + " · " + inch(it.r.long))}</title>`;

  // members, back to front
  for (const it of frame.slice().sort((a, b) => a.depth - b.depth))
    out.push(`<polygon class="m" data-m="${it.mark}" points="${pt(it.h)}" fill="${col(it)}">${tip(it)}</polygon>`);
  // sheathing: walls on request (dashed), floors always as sheet outlines with a diagonal, like a layout sheet
  if (isWall && showSheathing)   // dashed sheet outlines on top, so every joint and sheet end shows
    for (const it of wallSheets) out.push(`<polygon class="sw" data-m="${it.mark}" points="${pt(it.h)}">${tip(it)}</polygon>`);
  if (!isWall)
    for (const it of sheathing) {
      out.push(`<polygon class="so" data-m="${it.mark}" points="${pt(it.h)}">${tip(it)}</polygon>`);
      out.push(`<line class="so-d" x1="${it.b.x0}" y1="${-it.b.y0}" x2="${it.b.x1}" y2="${-it.b.y1}"/>`);
    }

  // mark letters on every member; upright members alternate height so neighbours don't collide
  const lab = (x, y, m) => out.push(`<text class="mk" x="${x}" y="${-y}" font-size="${10 * k}" dy="0.35em">${m}</text>`);
  frame.filter(it => it.vertical).sort((a, b) => a.b.x0 - b.b.x0)
    .forEach((it, n) => lab((it.b.x0 + it.b.x1) / 2, it.b.y0 + (it.b.y1 - it.b.y0) * (n % 2 ? 0.66 : 0.5), it.mark));
  for (const it of frame.filter(it => !it.vertical)) {
    const w = it.b.x1 - it.b.x0;
    lab(it.b.x0 + Math.min(w * 0.18 + 6 * k, w / 2), (it.b.y0 + it.b.y1) / 2, it.mark);
  }

  // dimension helpers (ticks at 45 degrees, text above the line)
  const t = 5 * k;
  const dimH = (x1, x2, y, label) => {
    out.push(`<line class="dl" x1="${x1}" y1="${-y}" x2="${x2}" y2="${-y}"/>`);
    for (const x of [x1, x2]) out.push(`<line class="dt" x1="${x - t}" y1="${-y + t}" x2="${x + t}" y2="${-y - t}"/>`);
    out.push(`<text class="dx" x="${(x1 + x2) / 2}" y="${-y}" dy="-0.45em" font-size="${fs}">${label}</text>`);
  };
  const dimV = (y1, y2, x, label, ext) => {
    out.push(`<line class="dl" x1="${x}" y1="${-y1}" x2="${x}" y2="${-y2}"/>`);
    for (const y of [y1, y2]) {
      out.push(`<line class="dt" x1="${x - t}" y1="${-y + t}" x2="${x + t}" y2="${-y - t}"/>`);
      if (ext !== undefined) out.push(`<line class="de" x1="${ext}" y1="${-y}" x2="${x}" y2="${-y}"/>`);
    }
    const cy = -(y1 + y2) / 2;
    out.push(`<text class="dx" x="${x}" y="${cy}" dy="-0.45em" font-size="${fs}" transform="rotate(-90 ${x} ${cy})">${label}</text>`);
  };
  // ordinate labels: running dimensions from 0, spread apart where they would overlap
  const spread = (vals, gap) => { const pos = []; let last = -Infinity;
    for (const v of vals) { const p = Math.max(v, last + gap); pos.push(p); last = p; } return pos; };

  if (isWall) {
    // rough openings: head, RSO size and sill as text (measured from the bottom of the panel), no outline
    for (const it of openings) {
      const b = it.rso, cx = (b.x0 + b.x1) / 2, cy = -(b.y0 + b.y1) / 2;
      const lines = [`Head: ${inch(b.y1 - F.y0)}`, `RSO: ${inch(b.x1 - b.x0)} x ${inch(b.y1 - b.y0)}`, `Sill: ${inch(b.y0 - F.y0)}`];
      lines.forEach((s, n) => out.push(`<text class="ol" x="${cx}" y="${cy}" dy="${(n - 1) * 1.25}em" font-size="${fs}">${s}</text>`));
    }
    // squaring diagonal, its length at the top right
    out.push(`<line class="dg" x1="${F.x0}" y1="${-F.y0}" x2="${F.x1}" y2="${-F.y1}"/>`);
    out.push(`<text class="dx" x="${F.x1}" y="${-F.y1 - 12 * k}" font-size="${fs * 1.1}" text-anchor="end">${inch(Math.hypot(W, H))}</text>`);
    // heights: overall outside, opening heads and sills inside
    dimV(F.y0, F.y1, A.x0 - 72 * k, inch(H), F.x0);
    const ys = [F.y0, F.y1];
    for (const it of openings) ys.push(it.rso.y0, it.rso.y1);
    const chain = [...new Set(ys.map(Math.round))].filter(y => y >= F.y0 - 1 && y <= F.y1 + 1).sort((a, b) => a - b);
    if (chain.length > 2)
      for (let n = 0; n + 1 < chain.length; n++) if (chain[n + 1] - chain[n] > 1) dimV(chain[n], chain[n + 1], A.x0 - 36 * k, inch(chain[n + 1] - chain[n]), F.x0);

    // bottom-up view under the elevation: wall depth to scale, upright members cut through
    const top = -A.y0 + pad.gap * k, sy = d => top + (Dmax - d);   // viewer's side of the wall at the top
    out.push(`<rect class="pl" x="${F.x0}" y="${top}" width="${W}" height="${D}"/>`);
    const plateTop = Math.max(F.y0 + 30, ...frame.filter(it => it.name === "Bottom plate").map(it => it.b.y1));
    const ups = frame.filter(it => it.vertical);
    for (const it of ups) {
      const x0 = it.b.x0, x1 = it.b.x1, y0 = sy(it.d1), y1 = sy(it.d0);
      out.push(`<rect class="m" data-m="${it.mark}" x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="${col(it)}">${tip(it)}</rect>`);
      out.push(`<line class="x" x1="${x0}" y1="${y1}" x2="${x1}" y2="${y0}"/>`);   // slash: member seen from below
      if (it.b.y0 <= plateTop + 3) out.push(`<line class="x" x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}"/>`);   // X: sits on the bottom plate
    }
    // running dimensions below: start of each stud group, rough opening edges, panel end
    const marks = runStarts(ups.map(it => [it.b.x0, it.b.x1])).map(x => ({ x, s: inch(x - F.x0) }));
    for (const it of openings) for (const x of [it.rso.x0, it.rso.x1]) if (x > F.x0 + 1 && x < F.x1 - 1) marks.push({ x, s: `RSO-${inch(x - F.x0)}` });
    marks.push({ x: F.x0, s: '0"' }, { x: F.x1, s: inch(W) });
    const uniq = [...new Map(marks.sort((a, b) => a.x - b.x || b.s.length - a.s.length).map(m => [Math.round(m.x) + m.s, m])).values()]
      .filter((m, i, a) => !(i && Math.abs(m.x - a[i - 1].x) < 1 && !m.s.startsWith("RSO") && !a[i - 1].s.startsWith("RSO")));
    const base = top + D, lx = spread(uniq.map(m => m.x), fs * 1.25);
    uniq.forEach((m, i) => {
      out.push(`<polyline class="ld" points="${m.x},${base + 3 * k} ${m.x},${base + 9 * k} ${lx[i]},${base + 15 * k}"/>`);
      out.push(`<text class="od" x="${lx[i]}" y="${base + 18 * k}" font-size="${fs}" transform="rotate(-90 ${lx[i]} ${base + 18 * k})" dy="0.35em">${m.s}</text>`);
    });
  } else {
    // floors: overall length above, overall width left, running dimensions below (across) and right (along)
    dimH(F.x0, F.x1, A.y1 + 30 * k, inch(W));
    dimV(F.y0, F.y1, A.x0 - 30 * k, inch(H), F.x0);
    const across = runStarts(frame.filter(it => it.vertical).map(it => [it.b.x0, it.b.x1]));
    const along = runStarts(frame.filter(it => !it.vertical).map(it => [it.b.y0, it.b.y1]));
    const xs = [...new Set([F.x0, ...across, F.x1].map(Math.round))].sort((a, b) => a - b);
    const ys = [...new Set([F.y0, ...along, F.y1].map(Math.round))].sort((a, b) => a - b);
    const base = -A.y0, lx = spread(xs, fs * 1.25);
    xs.forEach((x, i) => {
      out.push(`<polyline class="ld" points="${x},${base + 3 * k} ${x},${base + 9 * k} ${lx[i]},${base + 15 * k}"/>`);
      out.push(`<text class="od" x="${lx[i]}" y="${base + 18 * k}" font-size="${fs}" transform="rotate(-90 ${lx[i]} ${base + 18 * k})" dy="0.35em">${inch(x - F.x0)}</text>`);
    });
    const rx = A.x1, ly = spread(ys, fs * 1.25);   // spread upwards in drawing units
    ys.forEach((y, i) => {
      out.push(`<polyline class="ld" points="${rx + 3 * k},${-y} ${rx + 9 * k},${-y} ${rx + 15 * k},${-ly[i]}"/>`);
      out.push(`<text class="od od-r" x="${rx + 18 * k}" y="${-ly[i]}" font-size="${fs}" dy="0.35em">${inch(y - F.y0)}</text>`);
    });
  }
  svg.innerHTML = out.join("");

  // cut list
  const total = list.reduce((a, r) => a + r.items.length, 0);
  sheet.querySelector(".sh-list").innerHTML = `<table>
    <thead><tr><th>Mark</th><th>Qty</th><th>Part</th><th>Size</th><th>Length</th><th>Grade</th></tr></thead>
    <tbody>${list.map(r => `<tr data-m="${r.mark}"><td><i style="background:${col(r.items[0])}"></i>${r.mark}</td><td>${r.items.length}</td>` +
      `<td>${esc(r.name)}</td><td>${esc(r.size)}</td><td>${inch(r.len)}</td><td>${esc(r.grade)}</td></tr>`).join("")}</tbody>
    <tfoot><tr><td></td><td>${total}</td><td colspan="4">parts · inches, nominal lumber sizes where standard</td></tr></tfoot>
  </table>`;
}
