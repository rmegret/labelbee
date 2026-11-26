// Layered dependency diagrams of the page modules (refactor/analysis/10-module-layers.md).
// Usage (repo root):
//   node refactor/tools/modularity_scan.js <dir holding node_modules/acorn> $TMPDIR/facts.json
//   node refactor/tools/layer_diagrams.js $TMPDIR/facts.json
// Writes refactor/analysis/module-layers/{index.html, *.svg, edges.md}. Runs no page code.
//
// Edges: static imports, plus "page object" edges: a file that imports `chrono`, `overlay`, ... from core/PageObjects.js
// depends on the module that builds that object, although no import says so (drawn dashed).
// Left out: extern/, the composition roots (they import everything by design), SQLiteDB.js and DuckDB.js (not loaded).
// Layer order: chosen by exhaustive search over the folder orders, to leave the fewest names going upwards; ORDER below
// is one optimal order (the script checks that it still is). A "reverse" edge goes from a lower layer to a higher one.
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..", "..");
const OUT = path.join(ROOT, "refactor/analysis/module-layers");
const facts = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));

// top -> bottom
const ORDER = ["labelBee", "layout", "dialogs", "form", "zoom", "overlay", "SelectionControl", "chrono", "commands", "codecs", "annotation", "video", "session", "io", "core"];
const LEFT_OUT = /^(extern\/|(labelbeeBridge|debugModules|SQLiteDB|DuckDB)\.js$)/;
const PAGE_OBJECTS = {
  videoManager: "video/VideoList.js", videoControl: "video/VideoControl.js", overlay: "overlay/Overlay.js",
  zoomOverlay: "zoom/ZoomView.js", chrono: "chrono/Chrono.js", videoCacheStatus: "chrono/VideoCacheStatus.js",
  labelForm: "form/Form.js", labelListDialog: "form/Form.js", fromServerDialog: "dialogs/FromServerDialog.js",
  labelListFromServerDialog: "dialogs/LabelListFromServerDialog.js", pickEventsCSVDialog: "dialogs/EventsCSVManualFilePicker.js",
};
// Why each reverse edge exists. Key: "from>to" (files). The script fails on a reverse edge without a cause.
const CAUSES = {
  Lay1: { title: "Refresh mediator sits in the data layer" },
  Lay2: { title: "A view calls the form to update its panels" },
  Lay3: { title: "Video code drives its consumers (chrono, tags load, overlay, dialogs)" },
  Lay4: { title: "Low layer reaches into a dialog" },
  Lay5: { title: "Selection logic and the views call each other" },
  Lay6: { title: "Single direct call upwards" },
};
const CAUSE_OF = {
  "annotation/RefreshBridge.js": "Lay1",
  "overlay/TimelinePicker.js>form/Form.js": "Lay2", "overlay/Overlay.js>form/Form.js": "Lay2", "overlay/Mouse.js>form/Form.js": "Lay2",
  "overlay/Overlay.js>form/VisitControl.js": "Lay2", "SelectionControl.js>form/Form.js": "Lay2",
  "video/VideoControl.js>chrono/ChronoRender.js": "Lay3", "video/VideoList.js>chrono/ChronoRender.js": "Lay3",
  "video/VideoControl.js>commands/LoadFromServer.js": "Lay3", "video/VideoControl.js>overlay/Overlay.js": "Lay3",
  "video/VideoControl.js>dialogs/FromServerDialog.js": "Lay4", "video/VideoList.js>dialogs/FromServerDialog.js": "Lay4",
  "video/VideoList.js>dialogs/FilePickerFromServerDialog.js": "Lay4", "core/Alerts.js>dialogs/FromServerDialog.js": "Lay4",
  "commands/LoadFromServer.js>dialogs/FromServerDialog.js": "Lay4",
  "SelectionControl.js>overlay/Overlay.js": "Lay5", "SelectionControl.js>overlay/BeeRect.js": "Lay5", "chrono/ChronoControlInteraction.js>SelectionControl.js": "Lay5",
  "chrono/ChronoControlInteraction.js>overlay/Overlay.js": "Lay5", "chrono/ChronoControlInteraction.js>overlay/Mouse.js": "Lay5",
  "overlay/BeeRect.js>zoom/ZoomView.js": "Lay5",
  "video/VideoControl.js>annotation/SelectionModelBridge.js": "Lay6", "video/VideoList.js>commands/SaveToFile.js": "Lay6",
  "commands/Load.js>form/EventsNotes.js": "Lay6",
};

// ---------------------------------------------------------------- graph
const known = new Set(facts.units.map((u) => u.file));
const edges = new Map(); // "a>b" -> {a, b, names:Set, page:Set}
function addEdge(a, b, name, kind) {
  if (a === b) return;
  const k = a + ">" + b;
  if (!edges.has(k)) edges.set(k, { a, b, names: new Set(), page: new Set() });
  edges.get(k)[kind].add(name);
}
const target = (i) => (known.has(i.to) ? i.to : path.posix.join(path.posix.dirname(i.from), i.to));
for (const i of facts.imports) {
  const to = target(i);
  if (LEFT_OUT.test(i.from) || LEFT_OUT.test(to)) continue;
  for (const n of i.names) {
    if (to === "core/PageObjects.js" && PAGE_OBJECTS[n]) addEdge(i.from, PAGE_OBJECTS[n], n, "page");
    else addEdge(i.from, to, n, "names");
  }
}
const E = [...edges.values()];
const FILES = [...new Set([...known, ...E.flatMap((e) => [e.a, e.b])])].filter((f) => !LEFT_OUT.test(f)).sort();
const folder = (f) => (f.includes("/") ? f.split("/")[0] : f.replace(".js", ""));
for (const f of FILES) if (!ORDER.includes(folder(f))) throw new Error("folder not in ORDER: " + folder(f));
const weight = (e) => e.names.size + e.page.size;

// optimal order of a small node set: fewest weight going upwards (dynamic programming over subsets, built bottom-up)
function bestOrder(nodes, W) {
  const n = nodes.length, cost = new Float64Array(1 << n).fill(Infinity), last = new Int8Array(1 << n);
  cost[0] = 0;
  for (let S = 0; S < 1 << n; S++) for (let v = 0; v < n; v++) if (!((S >> v) & 1)) {
    let c = 0; // v is placed above S: edges from S up to v go upwards
    for (let u = 0; u < n; u++) if ((S >> u) & 1) c += W(nodes[u], nodes[v]);
    const T = S | (1 << v);
    if (cost[S] + c < cost[T]) { cost[T] = cost[S] + c; last[T] = v; }
  }
  const out = [];
  for (let S = (1 << n) - 1; S; S ^= 1 << last[S]) out.push(nodes[last[S]]);
  return { order: out, cost: cost[(1 << n) - 1] }; // top -> bottom
}
const folderW = new Map();
for (const e of E) { const k = folder(e.a) + ">" + folder(e.b); if (folder(e.a) !== folder(e.b)) folderW.set(k, (folderW.get(k) || 0) + weight(e)); }
const FW = (a, b) => folderW.get(a + ">" + b) || 0;
const upCost = (order) => order.reduce((s, hi, i) => s + order.slice(i + 1).reduce((t, lo) => t + FW(lo, hi), 0), 0);
const best = bestOrder(ORDER, FW);
if (upCost(ORDER) !== best.cost) throw new Error(`ORDER is no longer optimal: ${upCost(ORDER)} vs ${best.cost} for ${best.order.join(" > ")}`);

// order of the files: folder order, then the optimal order inside each folder
const FILE_ORDER = ORDER.flatMap((d) => {
  const inside = FILES.filter((f) => folder(f) === d);
  const W = (a, b) => { const e = edges.get(a + ">" + b); return e ? weight(e) : 0; };
  return inside.length > 16 ? inside : bestOrder(inside, W).order;
});
const pos = new Map(FILE_ORDER.map((f, i) => [f, i]));
const isUp = (e) => pos.get(e.a) > pos.get(e.b);
const reverse = E.filter(isUp);
const cross = reverse.filter((e) => folder(e.a) !== folder(e.b));
const causeOf = (e) => CAUSE_OF[e.a] || CAUSE_OF[e.a + ">" + e.b];
const noCause = cross.filter((e) => !causeOf(e));
if (noCause.length) throw new Error("reverse edges without a cause: " + noCause.map((e) => e.a + ">" + e.b).join(" "));

function cycles(list) { // strongly connected components with more than one file
  const adj = new Map(FILES.map((f) => [f, []]));
  for (const e of list) adj.get(e.a).push(e.b);
  let i = 0; const stack = [], on = new Set(), ix = new Map(), low = new Map(), out = [];
  const go = (v) => {
    ix.set(v, i); low.set(v, i++); stack.push(v); on.add(v);
    for (const w of adj.get(v)) {
      if (!ix.has(w)) { go(w); low.set(v, Math.min(low.get(v), low.get(w))); } else if (on.has(w)) low.set(v, Math.min(low.get(v), ix.get(w)));
    }
    if (low.get(v) === ix.get(v)) { const c = []; let w; do { w = stack.pop(); on.delete(w); c.push(w); } while (w !== v); if (c.length > 1) out.push(c); }
  };
  for (const f of FILES) if (!ix.has(f)) go(f);
  return out.sort((a, b) => b.length - a.length);
}
const sizes = (list) => cycles(list).map((c) => c.length).join(" + ") || "none";
const without = (...ids) => E.filter((e) => !(isUp(e) && ids.includes(causeOf(e))));
const total = E.reduce((s, e) => s + weight(e), 0);

// ---------------------------------------------------------------- drawing
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const short = (names, n = 3) => (names.length > n ? names.slice(0, n).join(", ") + " +" + (names.length - n) : names.join(", "));
const SVG_STYLE = `
svg{--ink:#1c2430;--dim:#7a8494;--box:#f4f6f9;--line:#aab4c3;--red:#c22f2f;--bg:#fff;background:var(--bg);font:12px ui-monospace,Menlo,Consolas,monospace}
@media (prefers-color-scheme:dark){svg{--ink:#e3e8ef;--dim:#8b95a6;--box:#222a36;--line:#56627a;--red:#ff7b72;--bg:#141920}}
g.rev:hover path{stroke-width:3px!important;opacity:1!important}g.rev:hover text{font-weight:700}`;

// Arc diagram. items: [{id, label, sub, group, external}] listed top -> bottom. arcs: [{a, b, w, names, dashed, label}]
// Downward arcs (a above b) go on the left in gray; upward arcs go on the right in red with their names.
function arcDiagram(items, arcs, opts = {}) {
  const rowH = opts.rowH || 30, boxW = opts.boxW || 280, top = 34;
  const y = new Map(); let cur = top, prevGroup = null;
  for (const it of items) { if (prevGroup !== null && it.group !== prevGroup) cur += 12; prevGroup = it.group; y.set(it.id, cur + rowH / 2); cur += rowH; }
  const down = arcs.filter((e) => y.get(e.a) < y.get(e.b)), up = arcs.filter((e) => y.get(e.a) > y.get(e.b));
  const span = (e) => Math.abs(y.get(e.a) - y.get(e.b));
  const maxSpan = (list) => Math.max(rowH, ...list.map(span));
  const leftW = down.length ? 210 : 20, rightArc = up.length ? 230 : 0;
  const bx = leftW + 10, right = bx + boxW;
  const bulge = (e, list, room) => 22 + (room - 30) * Math.sqrt(span(e) / maxSpan(list));
  // red labels in one column, pushed apart so that none overlap
  const labels = up.map((e) => ({ e, want: (y.get(e.a) + y.get(e.b)) / 2, text: e.label || short(e.names) })).sort((p, q) => p.want - q.want);
  let floor = top - 8;
  for (const l of labels) { l.y = Math.max(l.want, floor + 19); floor = l.y; }
  const labelX = right + rightArc + 16;
  const textW = Math.max(0, ...labels.map((l) => l.text.length * 7.3));
  const width = up.length ? Math.ceil(labelX + textW + 12) : right + 20;
  const height = Math.ceil(Math.max(cur, floor) + 16);
  let s = "";
  s += `<text x="${bx}" y="18" style="fill:var(--dim)">higher layer ↑</text>`;
  if (down.length) s += `<text x="8" y="18" style="fill:var(--dim)">uses, downwards</text>`;
  if (up.length) s += `<text x="${right + 14}" y="18" style="fill:var(--red)">reverse: lower uses higher</text>`;
  const maxW = Math.max(1, ...down.map((e) => e.w));
  for (const e of down) {
    const y1 = y.get(e.a), y2 = y.get(e.b), cx = bx - (bulge(e, down, leftW)) * 1.33;
    const sw = opts.counts ? 0.8 + 5 * Math.sqrt(e.w / maxW) : 1;
    s += `<g><title>${esc(e.a)} uses ${esc(e.b)}: ${esc(e.names.join(", "))}</title><path d="M${bx},${y1 + 4} C${cx},${y1 + 4} ${cx},${y2 - 4} ${bx - 6},${y2 - 4}" style="fill:none;stroke:var(--line);stroke-width:${sw.toFixed(1)};opacity:${opts.counts ? 0.75 : 0.7}${e.dashed ? ";stroke-dasharray:4 3" : ""}"/><path d="M${bx},${y2 - 4} l-7,-3.5 v7 z" style="fill:var(--line)"/></g>`;
  }
  for (const l of labels) { // each red arrow goes out to its own label and back: the label sits on its arrow, no leader lines
    const e = l.e, y1 = y.get(e.a) - 4, y2 = y.get(e.b) + 4, X = labelX - 5, c1 = right + rightArc * 0.6, c2 = X - 45;
    s += `<g class="rev"><title>${esc(e.a)} uses ${esc(e.b)}: ${esc(e.names.join(", "))}</title><path d="M${right},${y1} C${c1},${y1} ${c2},${l.y} ${X},${l.y} C${c2},${l.y} ${c1},${y2} ${right + 6},${y2}" style="fill:none;stroke:var(--red);stroke-width:1.2;opacity:.8${e.dashed ? ";stroke-dasharray:5 3" : ""}"/><path d="M${right},${y2} l8,-4 v8 z" style="fill:var(--red)"/><circle cx="${X}" cy="${l.y}" r="2.5" style="fill:var(--red)"/><text x="${labelX + 2}" y="${l.y + 4}" style="fill:var(--red)">${esc(l.text)}</text></g>`;
  }
  for (const it of items) {
    const cy = y.get(it.id), h = rowH - 6;
    s += `<rect x="${bx}" y="${cy - h / 2}" width="${boxW}" height="${h}" rx="3" style="fill:var(--box);stroke:var(--line)${it.external ? ";stroke-dasharray:3 3" : ""}"/>`;
    if (it.sub) s += `<text x="${bx + 9}" y="${cy - 3}" style="fill:var(--ink);font-weight:600">${esc(it.label)}</text><text x="${bx + 9}" y="${cy + 12}" style="fill:var(--dim);font-size:11px">${esc(it.sub)}</text>`;
    else s += `<text x="${bx + 9}" y="${cy + 4}" style="fill:${it.external ? "var(--dim)" : "var(--ink)"}">${esc(it.label)}</text>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(opts.aria || "dependency diagram")}"><style>${SVG_STYLE}</style>${s}</svg>`;
}

// aggregate file edges to boxes; `boxOf(file)` -> box id
function aggregate(boxOf) {
  const m = new Map();
  for (const e of E) {
    const a = boxOf(e.a), b = boxOf(e.b);
    if (a === b) continue;
    const k = a + ">" + b;
    if (!m.has(k)) m.set(k, { a, b, w: 0, items: [] });
    const g = m.get(k); g.w += weight(e); g.items.push(e);
  }
  return [...m.values()];
}
const namesOf = (e) => [...e.names, ...e.page];
const toArcs = (agg, index) => agg.map((g) => {
  const isRev = index.get(g.a) > index.get(g.b);
  const names = [...new Set(g.items.flatMap(namesOf))];
  return { a: g.a, b: g.b, w: g.w, names, dashed: g.items.every((e) => !e.names.size), label: isRev ? `${short(names)} (${g.w})` : null };
});

// view 1: tight folders merged
const TIERS = [
  { id: "app", label: "app", sub: "labelBee.js, layout/", f: ["labelBee", "layout"] },
  { id: "dialogs", label: "dialogs/", sub: "server and file pickers", f: ["dialogs"] },
  { id: "editing", label: "editing views", sub: "form, zoom, overlay, SelectionControl", f: ["form", "zoom", "overlay", "SelectionControl"] },
  { id: "chrono", label: "chrono/", sub: "timeline view", f: ["chrono"] },
  { id: "commands", label: "commands + formats", sub: "commands/, codecs/", f: ["commands", "codecs"] },
  { id: "annotation", label: "annotation/", sub: "store, rules, selection", f: ["annotation"] },
  { id: "video", label: "video/", sub: "player and video list", f: ["video"] },
  { id: "base", label: "base", sub: "core/, io/, session/", f: ["session", "io", "core"] },
];
const tierOf = (f) => TIERS.find((t) => t.f.includes(folder(f))).id;
const tierIdx = new Map(TIERS.map((t, i) => [t.id, i]));
const tierArcs = toArcs(aggregate(tierOf), tierIdx);
const overview = arcDiagram(TIERS.map((t) => ({ ...t, group: 0 })), tierArcs, { rowH: 54, counts: true, boxW: 280, aria: "Merged groups of modules in layer order; red arrows go upwards" });

// view 2: folder matrix
function matrix() {
  const n = ORDER.length, c = 30, lx = 128, ly = 112;
  let s = "";
  const nFiles = (d) => FILES.filter((f) => folder(f) === d).length;
  ORDER.forEach((d, i) => {
    s += `<text x="${lx - 8}" y="${ly + i * c + 19}" text-anchor="end" style="fill:var(--ink)">${d}</text>`;
    s += `<text transform="translate(${lx + i * c + 19},${ly - 8}) rotate(-60)" style="fill:var(--ink)">${d}</text>`;
  });
  ORDER.forEach((a, i) => ORDER.forEach((b, j) => {
    const w = FW(a, b), x = lx + j * c, yy = ly + i * c, rev = i > j;
    s += `<rect x="${x}" y="${yy}" width="${c - 1}" height="${c - 1}" style="fill:${i === j ? "var(--line)" : "var(--box)"}"/>`;
    if (i === j) s += `<text x="${x + 15}" y="${yy + 19}" text-anchor="middle" style="fill:var(--ink);font-size:10px">${nFiles(a)}f</text>`;
    else if (w) {
      const names = [...new Set(E.filter((e) => folder(e.a) === a && folder(e.b) === b).flatMap(namesOf))];
      s += `<g class="cell" data-a="${a}" data-b="${b}"${rev ? " data-rev" : ""} tabindex="0" role="button"><title>${a} uses ${b}: ${esc(names.join(", "))}</title><rect x="${x}" y="${yy}" width="${c - 1}" height="${c - 1}" style="fill:${rev ? "var(--red)" : "var(--ink)"};opacity:${rev ? 0.25 + 0.2 * Math.min(1, w / 5) : 0.08 + 0.3 * Math.sqrt(w / 25)}"/><text x="${x + 15}" y="${yy + 19}" text-anchor="middle" style="fill:var(--ink);font-weight:${rev ? 700 : 400}">${w}</text></g>`;
    }
  }));
  const W = lx + n * c + 70, H = ly + n * c + 40;
  s += `<text x="${lx}" y="${H - 14}" style="fill:var(--dim)">row uses column. Below the diagonal (red) = reverse.</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Folder dependency matrix in layer order"><style>${SVG_STYLE}</style>${s}</svg>`;
}

// the local names under which the file of an edge imports a name of that edge
function localsOf(e, name, viaPage) {
  const from = viaPage ? "core/PageObjects.js" : e.b;
  return facts.imports.filter((i) => i.from === e.a && target(i) === from).flatMap((i) => i.locals.filter((_, k) => i.names[k] === name));
}

// who uses a name in a file: [[calling function, its line, [[mode, expression, [lines]]]]], in file order
function usesOf(file, locals) {
  const callers = new Map();
  for (const u of facts.units) {
    if (u.file !== file) continue;
    for (const local of locals) for (const [line, mode, chain, inner, keys] of (Object.hasOwn(u.refs, local) ? u.refs[local].sites : [])) {
      const own = u.kind === "toplevel" ? "top-level code" : u.kind === "var" ? (u.names && u.names.length > 1 ? "{ " + u.names.join(", ") + " }" : u.name) + " (top-level value)" : u.kind === "class" ? "class " + u.name : u.name + "()";
      const who = [own, ...inner].join(" \u203a ");
      if (!callers.has(who)) callers.set(who, { line: u.line, accesses: new Map() });
      const parts = chain ? chain.split(".") : [];
      const expr = local + parts.map((p) => (p === "[]" ? "[\u2026]" : "." + p)).join("") + (mode === "call" ? "()" : "") + (keys ? " \u2192 unpacks { " + keys.join(", ") + " }" : "");
      const key = mode + " " + expr, acc = callers.get(who).accesses;
      if (!acc.has(key)) acc.set(key, { mode, expr, lines: new Set() });
      acc.get(key).lines.add(line);
    }
  }
  const first = (a) => Math.min(...a[2]);
  return [...callers].map(([who, c]) => [who, c.line, [...c.accesses.values()].map((a) => [a.mode, a.expr, [...a.lines].sort((x, y) => x - y)]).sort((a, b) => first(a) - first(b))])
    .sort((a, b) => first(a[2][0]) - first(b[2][0]));
}

// the lines of the box that a click on a matrix cell opens, and of the details under the matrix (index.html only):
// [using file, name, used file, through PageObjects, uses]
const cellDeps = {};
for (const e of E) {
  if (folder(e.a) === folder(e.b)) continue;
  const list = (cellDeps[folder(e.a) + ">" + folder(e.b)] ||= []);
  for (const [set, viaPage] of [[e.names, 0], [e.page, 1]]) for (const n of set) {
    const locals = localsOf(e, n, viaPage);
    // a whole-module import is shown under its local name, not as "*"
    list.push([e.a, n === "*" ? "* as " + locals.join(", ") : n, e.b, viaPage, usesOf(e.a, locals)]);
  }
}
for (const list of Object.values(cellDeps)) list.sort((p, q) => p[0].localeCompare(q[0]) || p[2].localeCompare(q[2]) || p[1].localeCompare(q[1]));

// view 3: every cross-folder reverse edge, by cause, files only
function reverseView(ids) {
  const list = cross.filter((e) => ids.includes(causeOf(e)));
  const files = FILE_ORDER.filter((f) => list.some((e) => e.a === f || e.b === f));
  return arcDiagram(files.map((f) => ({ id: f, label: f, group: folder(f) })),
    list.map((e) => ({ a: e.a, b: e.b, w: weight(e), names: namesOf(e), dashed: !e.names.size })), { aria: "Reverse edges: " + ids.map((i) => CAUSES[i].title).join("; ") });
}

// views 4+: files of one group; every internal edge, and the files at the other end of a reverse edge that touches it
function fileView(folders, title) {
  const inside = (f) => folders.includes(folder(f));
  const shown = E.filter((e) => (inside(e.a) && inside(e.b)) || (isUp(e) && (inside(e.a) || inside(e.b))));
  const files = FILE_ORDER.filter((f) => inside(f) || shown.some((e) => e.a === f || e.b === f));
  return arcDiagram(files.map((f) => ({ id: f, label: f, group: folder(f), external: !inside(f) })),
    shown.map((e) => ({ a: e.a, b: e.b, w: weight(e), names: namesOf(e), dashed: !e.names.size })), { aria: "Files of " + title });
}
const FILE_VIEWS = [
  { id: "editing", title: "Editing views", folders: ["form", "zoom", "overlay", "SelectionControl"] },
  { id: "chrono", title: "Chronogram", folders: ["chrono"] },
  { id: "commands", title: "Commands, formats, requests", folders: ["commands", "codecs", "io", "session"] },
  { id: "annotation", title: "Annotation data", folders: ["annotation"] },
  { id: "video-dialogs", title: "Video and dialogs", folders: ["video", "dialogs"] },
  { id: "base", title: "App and core", folders: ["labelBee", "layout", "core"] },
];

// ---------------------------------------------------------------- numbers and files
const outside = (f) => new Set(E.filter((e) => e.b === f).map((e) => e.a)).size;
const stats = {
  files: FILES.length, pairs: E.length, names: total, pageOnly: E.filter((e) => !e.names.size).length,
  revPairs: cross.length, revNames: cross.reduce((s, e) => s + weight(e), 0), revInside: reverse.length - cross.length,
  cycleStatic: sizes(E.filter((e) => e.names.size).map((e) => e)), cycleAll: sizes(E),
  cutR: sizes(without("Lay1")), cutRP: sizes(without("Lay1", "Lay2")), cutRPV: sizes(without("Lay1", "Lay2", "Lay3")), cutRPVD: sizes(without("Lay1", "Lay2", "Lay3", "Lay4")),
  cutAll: sizes(without(...Object.keys(CAUSES))), cutEverything: sizes(E.filter((e) => !isUp(e))),
};
const byCause = Object.entries(CAUSES).map(([id, c]) => {
  const list = cross.filter((e) => causeOf(e) === id);
  return { id, ...c, list, pairs: list.length, names: list.reduce((s, e) => s + weight(e), 0), alone: sizes(without(id)) };
});

fs.mkdirSync(OUT, { recursive: true });
const write = (name, text) => fs.writeFileSync(path.join(OUT, name), text.replace(/[ \t]+$/gm, "") + "\n");
const views = { "1-overview": overview, "2-folder-matrix": matrix(), "3a-reverse-refresh-and-panels": reverseView(["Lay1", "Lay2"]), "3b-reverse-video-and-dialogs": reverseView(["Lay3", "Lay4"]), "3c-reverse-selection-and-singles": reverseView(["Lay5", "Lay6"]) };
FILE_VIEWS.forEach((v, i) => (views[`4${"abcdef"[i]}-files-${v.id}`] = fileView(v.folders, v.title)));
for (const [k, svg] of Object.entries(views)) write(k + ".svg", svg);

const row = (e) => `| ${isUp(e) && folder(e.a) !== folder(e.b) ? causeOf(e) : "in-folder"} | \`${e.a}\` | \`${e.b}\` | ${[...e.names].join(", ")} | ${[...e.page].join(", ")} |`;
write("edges.md", ["# Reverse edges (generated by refactor/tools/layer_diagrams.js, do not edit)\n",
  "| Cause | From (lower) | To (higher) | Imported names | Through core/PageObjects.js |", "|---|---|---|---|---|",
  ...reverse.sort((a, b) => (causeOf(a) || "z").localeCompare(causeOf(b) || "z") || a.a.localeCompare(b.a)).map(row)].join("\n"));

const fig = (key, caption) => `<figure><div class="scroll">${views[key]}</div><figcaption>${caption}</figcaption></figure>`;
const tabs = [
  ["overview", "1 Overview"], ["matrix", "2 Folders"], ["reverse", "3 Reverse edges"], ["files", "4 Files"],
];
const html = `<title>LabelBee module layers</title>
<style>
:root{--bg:#fff;--fg:#1c2430;--mut:#5d687a;--rule:#d8dee8;--red:#c22f2f;--panel:#f4f6f9}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#141920;--fg:#e3e8ef;--mut:#9aa4b5;--rule:#333d4d;--red:#ff7b72;--panel:#1c232e;color-scheme:dark}}
:root[data-theme="dark"]{--bg:#141920;--fg:#e3e8ef;--mut:#9aa4b5;--rule:#333d4d;--red:#ff7b72;--panel:#1c232e;color-scheme:dark}
body{background:var(--bg);color:var(--fg);font:15px/1.55 system-ui,sans-serif;padding-inline:20px;padding-block:20px;max-width:1180px;margin:auto}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:28px 0 8px}p{max-width:72ch}
nav{display:flex;flex-wrap:wrap;gap:4px;border-bottom:1px solid var(--rule);margin:18px 0}
nav a{padding:7px 14px;color:var(--mut);text-decoration:none;border-bottom:3px solid transparent}nav a.on{color:var(--fg);border-color:var(--fg)}
.scroll{overflow-x:auto;border:1px solid var(--rule);border-radius:4px}figure{margin:12px 0 26px}figcaption{color:var(--mut);margin-top:6px;max-width:80ch}
.scroll svg{display:block}
:root[data-theme="dark"] .scroll svg{--ink:#e3e8ef;--dim:#8b95a6;--box:#222a36;--line:#56627a;--red:#ff7b72;--bg:#141920}
:root[data-theme="light"] .scroll svg{--ink:#1c2430;--dim:#7a8494;--box:#f4f6f9;--line:#aab4c3;--red:#c22f2f;--bg:#fff}
table{border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}td,th{border-bottom:1px solid var(--rule);padding:5px 10px;text-align:left;vertical-align:top}
b.r{color:var(--red)}
.cell{cursor:pointer}.cell:hover rect,.cell:focus-visible rect,.cell.open rect{stroke:var(--fg);stroke-width:2}.cell:focus{outline:none}
#deps{position:absolute;z-index:5;box-sizing:border-box;max-width:calc(100% - 24px);width:max-content;max-height:60vh;overflow:auto;background:var(--panel);border:1px solid var(--fg);border-radius:4px;box-shadow:0 6px 24px rgba(0,0,0,.3);font:12px/1.7 ui-monospace,Menlo,Consolas,monospace}
#deps header{position:sticky;top:0;left:0;display:flex;justify-content:space-between;gap:16px;align-items:center;padding:6px 10px;background:var(--panel);border-bottom:1px solid var(--rule);font-weight:700}
#deps header.rev{color:var(--red)}#deps header span{display:flex;gap:6px}#deps button,#details button{font:inherit;color:var(--fg);background:none;border:1px solid var(--rule);border-radius:3px;cursor:pointer}
#deps ul{list-style:none;margin:0;padding:6px 10px}#deps li{white-space:nowrap}#deps li span{color:var(--mut)}#deps em{font-style:normal;color:var(--mut);border-bottom:1px dashed var(--mut)}
#details{margin:0 0 30px;scroll-margin-top:12px}#details>header{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:baseline;justify-content:space-between;border-bottom:2px solid var(--fg);padding-bottom:6px}
#details h2{margin:0}#details h2.rev{color:var(--red)}#details>header span{display:flex;gap:6px;font:12px ui-monospace,Menlo,Consolas,monospace}#details button{padding:3px 8px}
#details h3{font:700 13px ui-monospace,Menlo,Consolas,monospace;margin:18px 0 6px;overflow-wrap:anywhere}#details h3 span,#details summary span{font-weight:400;color:var(--mut)}
details.dep{border:1px solid var(--rule);border-radius:4px;margin:0 0 6px 14px}
details.dep summary{display:flex;flex-wrap:wrap;gap:2px 12px;align-items:baseline;padding:6px 10px;cursor:pointer;background:var(--panel);font:13px/1.6 ui-monospace,Menlo,Consolas,monospace;overflow-wrap:anywhere}
details.dep summary::before{content:"\\25B8";color:var(--mut)}details.dep[open] summary::before{content:"\\25BE"}details.dep summary::-webkit-details-marker{display:none}
details.dep summary .count{margin-left:auto;font-size:12px}
details.dep summary .members{order:1;flex-basis:100%;padding-left:20px;font-size:12px;color:var(--fg)}details.dep[open] summary .members{display:none}
.fn{margin:8px 10px 10px 14px;border-left:2px solid var(--rule);padding-left:12px}.fn>div{font:700 13px/1.6 ui-monospace,Menlo,Consolas,monospace;overflow-wrap:anywhere}.fn>div span,.none{font-weight:400;color:var(--mut);font-size:12px}.none{margin:8px 14px}
.fn ul{list-style:none;margin:2px 0 0;padding:0}.fn li{display:grid;grid-template-columns:44px minmax(0,1fr) minmax(0,max-content);gap:0 10px;align-items:baseline;padding:2px 0;font:12.5px/1.6 ui-monospace,Menlo,Consolas,monospace}
.fn li code{font:inherit;overflow-wrap:anywhere}.fn li small{color:var(--mut);font-size:11.5px;text-align:right;max-width:22ch}
.kind{font-size:10.5px;text-align:center;border:1px solid var(--rule);border-radius:3px;color:var(--mut)}.kind.call{background:var(--fg);border-color:var(--fg);color:var(--bg)}.kind.write{border-color:var(--fg);color:var(--fg);font-weight:700}
@media (max-width:560px){details.dep{margin-left:0}.fn{margin-left:4px;padding-left:8px}.fn li{grid-template-columns:44px minmax(0,1fr)}.fn li small{grid-column:2;text-align:left;max-width:none}}
</style>
<h1>LabelBee module layers</h1>
<p>${stats.files} frontend modules, ${stats.pairs} file-to-file dependencies (${stats.names} imported names). In the best layer order found,
<b class="r">${stats.revPairs} dependencies (${stats.revNames} names) go the wrong way between folders</b>, and ${stats.revInside} more inside a folder.
Dashed lines are dependencies that only exist through the page object registry, <code>core/PageObjects.js</code>. Hover an arrow to see all its names.</p>
<nav>${tabs.map(([id, t]) => `<a href="#${id}">${t}</a>`).join("")}</nav>
<section id="v-overview">
${fig("1-overview", "Folders that call each other heavily are merged. Gray width grows with the number of names used. Each red label lists names used upwards, with their count.")}
<h2>Cycles</h2>
<table><tr><th>Graph</th><th>Files caught in dependency cycles (size of each cycle)</th></tr>
<tr><td>Static imports only</td><td>${stats.cycleStatic}</td></tr><tr><td>With page object dependencies</td><td>${stats.cycleAll}</td></tr>
<tr><td>Without cause Lay1</td><td>${stats.cutR}</td></tr><tr><td>Without Lay1, Lay2</td><td>${stats.cutRP}</td></tr><tr><td>Without Lay1 to Lay3</td><td>${stats.cutRPV}</td></tr>
<tr><td>Without Lay1 to Lay4</td><td>${stats.cutRPVD}</td></tr><tr><td>Without all cross-folder reverse edges</td><td>${stats.cutAll}</td></tr></table>
<h2>Causes of the reverse edges</h2>
<table><tr><th>ID</th><th>Cause</th><th>Dependencies</th><th>Names</th></tr>
${byCause.map((c) => `<tr><td>${c.id}</td><td>${c.title}</td><td>${c.pairs}</td><td>${c.names}</td></tr>`).join("\n")}</table>
</section>
<section id="v-matrix">${fig("2-folder-matrix", "All folder-to-folder dependencies. The number is how many names the row uses from the column; the diagonal gives the file count. Click a number to list its dependencies, one per line: using file, name, used file. Details, in that list, shows below the table which function uses what.").replace(/(<g class="cell"[^>]*>)<title>[\s\S]*?<\/title>/g, "$1")}
<div id="deps" role="dialog" aria-label="Dependencies of the cell" hidden></div>\n<div id="details" hidden></div></section>
<section id="v-reverse">
<h2>Lay1 and Lay2: refresh mediator, panel updates</h2>${fig("3a-reverse-refresh-and-panels", "RefreshBridge, in annotation/, reaches every view. Overlay and selection code call form functions.")}
<h2>Lay3 and Lay4: video drives its consumers, low layers reach dialogs</h2>${fig("3b-reverse-video-and-dialogs", "video/ is used by nearly everything, yet calls chrono, commands, overlay and dialogs.")}
<h2>Lay5 and Lay6: selection and views, single calls</h2>${fig("3c-reverse-selection-and-singles", "The selection, overlay and chronogram code call each other.")}
</section>
<section id="v-files">
<p>Each diagram shows all dependencies inside a group. Dashed boxes are outside files at the other end of a red arrow. Normal dependencies that leave the group are left out.</p>
${FILE_VIEWS.map((v, i) => `<h2>${v.title}</h2>${fig(`4${"abcdef"[i]}-files-${v.id}`, v.folders.join(", "))}`).join("\n")}
</section>
<h2>How to read the numbers</h2>
<p>Left out: <code>extern/</code>, the composition roots <code>labelbeeBridge.js</code> and <code>debugModules.js</code>, and the two database files the page does not load.
The layer order has the smallest possible number of names going upwards between folders. Other orders can tie, so a pair with equal traffic both ways could be drawn red on either side.
Not visible to this scan: callbacks passed at run time, event subscriptions, handler names in HTML.</p>
<script>
const names=${JSON.stringify(tabs.map((t) => t[0]))};
function show(){const h=location.hash.slice(1),cur=names.includes(h)?h:names[0];for(const n of names){document.getElementById("v-"+n).hidden=n!==cur;document.querySelector('nav a[href="#'+n+'"]').classList.toggle("on",n===cur)}}
addEventListener("hashchange",show);show();
const DEPS=${JSON.stringify(cellDeps)},box=document.getElementById("deps");let open=null;
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n};
function closeBox(){if(open)open.classList.remove("open");open=null;box.hidden=true}
function openBox(cell){
  if(open===cell)return closeBox();
  closeBox();open=cell;cell.classList.add("open");
  const {a,b}=cell.dataset,list=DEPS[a+">"+b],head=el("header"),close=el("button","close"),ul=el("ul");
  head.className=cell.hasAttribute("data-rev")?"rev":"";close.type="button";close.onclick=closeBox;
  const more=el("button","Details"),buttons=el("span"),rev=!!head.className;more.type="button";more.onclick=()=>{closeBox();showDetails(a,b,rev,list)};buttons.append(more,close);
  head.append(el("div",a+" uses "+b+": "+list.length+(rev?" (reverse)":"")),buttons);
  for(const [from,name,to,viaPage] of list){const li=el("li"),n=el(viaPage?"em":"strong",name);if(viaPage)n.title="through core/PageObjects.js";li.append(from,el("span","  \u2192  "),n,el("span","  \u2192  "),to);ul.append(li)}
  box.replaceChildren(head,ul);
  if(list.some(d=>d[3]))ul.append(Object.assign(el("li"),{innerHTML:"<span>dashed underline: through core/PageObjects.js</span>"}));
  box.hidden=false;box.scrollTop=0;
  const r=cell.getBoundingClientRect(),W=document.documentElement.clientWidth;
  box.style.left=Math.max(12,Math.min(r.left,W-box.offsetWidth-12))+scrollX+"px";
  box.style.top=r.bottom+6+scrollY+"px";
}
const details=document.getElementById("details");
const tag=(name,cls,text)=>{const n=el(name,text);n.className=cls;return n};
const plural=(n,w,many=w+"s")=>n+" "+(n>1?many:w);
function button(text,run){const b=el("button",text);b.type="button";b.onclick=run;return b}
function depSection(name,to,viaPage,uses,single){
  const d=tag("details","dep"),sum=el("summary"),n={call:0,write:0,read:0};d.open=single;
  for(const u of uses)for(const [mode,,lines] of u[2])n[mode]+=lines.length;
  const what=el(viaPage?"em":"strong",name);if(viaPage)what.title="through core/PageObjects.js";
  const counts=Object.entries(n).filter(([,c])=>c).map(([m,c])=>plural(c,m));
  sum.append(what,el("span","from "+to+(viaPage?" (page object)":"")),tag("span","count",uses.length?counts.join(", ")+" \u00b7 in "+plural(uses.length,"function"):"no use found"));
  const members=[...new Set(uses.flatMap(u=>u[2].map(x=>x[1])))],alias=name.startsWith("* as ")?name.slice(5):name;
  if(members.some(m=>m!==alias&&m!==alias+"()"))sum.append(tag("span","members",members.slice(0,6).join("  \u00b7  ")+(members.length>6?"  \u00b7  +"+(members.length-6)+" more":"")));
  d.append(sum);
  if(!uses.length)d.append(tag("p","none","The scan finds no use of this name in a function (imported only, or passed on by an export)."));
  for(const [who,defined,accesses] of uses){
    const fn=tag("div","fn"),title=el("div",who),ul=el("ul");title.append(el("span",(who.includes(" \u203a ")?"  outer function at line ":"  starts at line ")+defined));
    for(const [mode,expr,lines] of accesses){const li=el("li");li.append(tag("span","kind "+mode,mode),el("code",expr),el("small",(lines.length>1?"lines ":"line ")+lines.join(", ")));ul.append(li)}
    fn.append(title,ul);d.append(fn);
  }
  return d;
}
function showDetails(a,b,rev,list){
  const head=el("header"),title=tag("h2",rev?"rev":"",a+" uses "+b+": "+plural(list.length,"dependency","dependencies")+(rev?" (reverse)":"")),tools=el("span");
  const all=(v)=>()=>details.querySelectorAll("details").forEach(d=>d.open=v);
  tools.append(button("Expand all",all(true)),button("Collapse all",all(false)),button("Close details",hideDetails));head.append(title,tools);
  details.replaceChildren(head,el("p","By using file, then dependency, then calling function. Line numbers are in the using file. A member that is only stored or passed on shows as read: what happens to it later is not followed."));
  const files=list.reduce((m,d)=>m.set(d[0],[...(m.get(d[0])||[]),d]),new Map());
  for(const [file,deps] of files){const h=el("h3",file);h.append(el("span","  "+plural(deps.length,"dependency","dependencies")));details.append(h);for(const [,name,to,viaPage,uses] of deps)details.append(depSection(name,to,viaPage,uses,list.length===1))}
  details.hidden=false;details.scrollIntoView({behavior:"smooth",block:"start"});
}
function hideDetails(){details.hidden=true;details.replaceChildren()}
document.addEventListener("click",e=>{const c=e.target.closest(".cell");if(c)openBox(c);else if(!box.contains(e.target))closeBox()});
document.addEventListener("keydown",e=>{if(e.key==="Escape")closeBox();else if((e.key==="Enter"||e.key===" ")&&e.target.classList&&e.target.classList.contains("cell")){e.preventDefault();openBox(e.target)}});
addEventListener("hashchange",closeBox);
</script>`;
write("index.html", html);
console.log(JSON.stringify(stats, null, 1));
console.log(byCause.map((c) => `${c.id} pairs ${c.pairs} names ${c.names} | cycles without it alone: ${c.alone}`).join("\n"));
console.log("tier arcs up:", tierArcs.filter((a) => tierIdx.get(a.a) > tierIdx.get(a.b)).map((a) => `${a.a}>${a.b}:${a.w}`).join(" "));
console.log("most used:", FILES.map((f) => [f, outside(f)]).sort((a, b) => b[1] - a[1]).slice(0, 8).join(" ; "));
for (const c of cycles(E)) console.log("cycle", c.length);
console.log("in-folder reverse:", reverse.filter((e) => folder(e.a) === folder(e.b)).map((e) => `${e.a}>${e.b} [${namesOf(e)}]`).join("\n  "));
