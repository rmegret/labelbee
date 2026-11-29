// Layered dependency diagrams of the page modules (refactor/analysis/10-module-layers.md).
// Usage (repo root):
//   node refactor/tools/modularity_scan.js <dir holding node_modules/acorn> $TMPDIR/facts.json
//   node refactor/tools/events_scan.js <same dir> refactor/analysis/11-events-table.md $TMPDIR/events.json
//   node refactor/tools/layer_diagrams.js $TMPDIR/facts.json $TMPDIR/events.json
// The Refresh tab is built by refresh_graph.js (hand-written graph).
// The Events tab (events_view.js) also reads refactor/analysis/11-events-trace.txt (events_probe_test.py) and 11-events.md.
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
  "commands/Load.js>form/EventsNotes.js": "Lay6", "video/VideoList.js>annotation/RefreshBridge.js": "Lay6",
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

// where a call really lands, for the stand-ins of the page: page objects, instances built by a bridge, aliases
const SRC = new Map(FILES.map((f) => [f, fs.readFileSync(path.join(ROOT, "labelbee/static/labelbee/js", f), "utf8")]));
const allSources = [...SRC.values()].join("\n");
const classUnit = (cls) => facts.units.find((u) => u.name === cls && !u.owner && (u.kind === "class" || facts.units.some((m) => m.owner === cls && m.file === u.file)));
// member chain `rest` of an instance of class `cls`: {file, name} of its definition, or null when it cannot be followed
function inClass(cls, rest) {
  const c = classUnit(cls);
  if (!c) return null;
  if (!rest.length) return { file: c.file, name: cls };
  const [m, ...more] = rest;
  const own = facts.units.filter((u) => u.owner === cls);
  const fieldClass = own.concat(c).flatMap((u) => u.news).find((n) => n.startsWith("this." + m + "="))?.split("=")[1];
  if (more.length) { const r = fieldClass && inClass(fieldClass, more); return r || null; }
  const method = facts.units.find((u) => u.name === cls + "." + m);
  if (method) return { file: method.file, name: cls + "." + m };
  const writer = own.concat(c).find((u) => u.thisWrites?.[m]);
  if (writer) return { file: writer.file, name: cls + "." + m };
  // methods added to the class: Object.assign(Class.prototype, methods) with `methods.name = function`
  for (const [, mixin] of allSources.matchAll(new RegExp("Object\\.assign\\(" + cls + "\\.prototype, (\\w+)\\)", "g"))) {
    const found = FILES.find((f) => new RegExp("^" + mixin + "\\." + m + " =", "m").test(SRC.get(f)));
    if (found) return { file: found, name: mixin + "." + m };
  }
  return c.extends ? inClass(c.extends, rest) : null;
}
// the same for a name of a file: parts = [name, member, ...]
function definition(file, parts) {
  const [name, ...rest] = parts;
  const pageClass = allSources.match(new RegExp("setPageObject\\([\"']" + name + "[\"'], new (\\w+)"))?.[1];
  if (pageClass) return inClass(pageClass, rest);
  const unit = facts.units.find((u) => u.file === file && !u.owner && (u.name === name || u.names?.includes(name)));
  if (!unit) {
    const i = facts.imports.find((x) => x.from === file && x.locals.includes(name));
    return i ? definition(target(i), [i.names[i.locals.indexOf(name)], ...rest]) : null;
  }
  if (unit.instanceOf) return inClass(unit.instanceOf, rest);
  const alias = SRC.get(file).match(new RegExp("^(?:export )?const " + name + " = ([A-Za-z_]\\w*(?:\\.\\w+)+);", "m"))?.[1];
  if (alias) return definition(file, [...alias.split("."), ...rest]);
  const bodyOf = (u) => SRC.get(file).split("\n").slice(u.line - 1, u.end).join("\n");
  // a property of an object literal that only forwards to a function: `key: (a) => fn(a)`, `key: fn` or `{ fn }`
  if (rest.length === 1 && !unit.initCall && new RegExp("const " + name + " = \\{").test(bodyOf(unit))) {
    const body = bodyOf(unit).replace(/\/\/.*$/gm, ""), key = rest[0];
    const to = body.match(new RegExp("[{,]\\s*" + key + "\\s*:\\s*(?:(?:\\([^()]*\\)|\\w+)\\s*=>\\s*(\\w+)\\(|(\\w+)\\s*[,}])"));
    const shorthand = new RegExp("[{,]\\s*" + key + "\\s*[,}]").test(body);
    const fn = to ? to[1] || to[2] : shorthand && key;
    const real = fn && definition(file, [fn]);
    if (real) return { ...real, forwarded: true };
  }
  // a member of what a factory returns, built inside the factory with `const member = new Class()`
  const factory = unit.initCall && facts.units.find((u) => u.file === file && u.name === unit.initCall);
  if (factory && rest.length) {
    const built = bodyOf(factory).match(new RegExp("const " + rest[0] + " = new (\\w+)\\("))?.[1];
    return built ? inClass(built, rest.slice(1)) : { file, name: parts.join(".") };
  }
  return rest.length ? null : { file, name };
}
// the steps of a use after its caller: [[file, name]], with a middle step when the call goes through a stand-in;
// a third element false: the definition could not be followed
function route(e, what, parts, viaPage) {
  const through = viaPage ? "core/PageObjects.js" : e.b;
  const def = parts.length && definition(e.b, parts);
  if (viaPage) return [[through, what], def ? [def.file, def.name] : [e.b, what, false]];
  return def && (def.file !== e.b || def.forwarded) ? [[through, what], [def.file, def.name]] : [[through, what]];
}

// who uses an imported name: [calling function, kind of use, number of occurrences, route]
function usesOf(e, imported, local, viaPage) {
  const found = new Map();
  for (const u of facts.units) {
    if (u.file !== e.a || !Object.hasOwn(u.refs, local)) continue;
    for (const [, mode, chain, inner, keys] of u.refs[local].sites) { // in source order
      const own = u.kind === "toplevel" ? "top-level code" : u.kind === "var" ? (u.names && u.names.length > 1 ? "{ " + u.names.join(", ") + " }" : u.name) + " (top-level value)" : u.kind === "class" ? "class " + u.name : u.name + "()";
      const who = [own, ...inner].join(" › ");
      // as the used file names it: no local alias, no module prefix of a whole-module import
      const parts = [...(imported === "*" ? [] : [imported]), ...(chain ? chain.split(".") : [])];
      const what = keys ? "{ " + keys.join(", ") + " }" : parts.join(".").replace(/\.?\[\]/g, "[…]") || "(the whole module)";
      const key = who + " " + what + " " + mode;
      if (!found.has(key)) found.set(key, [who, mode, 0, route(e, what, keys ? [] : parts, viaPage)]);
      found.get(key)[2]++;
    }
  }
  return [...found.values()];
}

// the box that a click on a matrix cell opens, and the details under the matrix (index.html only):
// one [using file, name, used file, through PageObjects, uses] per dependency
const cellDeps = {};
for (const e of E) {
  if (folder(e.a) === folder(e.b)) continue;
  const list = (cellDeps[folder(e.a) + ">" + folder(e.b)] ||= []);
  for (const [set, viaPage] of [[e.names, 0], [e.page, 1]]) for (const n of set) {
    const from = viaPage ? "core/PageObjects.js" : e.b;
    const locals = facts.imports.filter((i) => i.from === e.a && target(i) === from).flatMap((i) => i.locals.filter((_, k) => i.names[k] === n));
    // a whole-module import is shown under its local name, not as "*"
    list.push([e.a, n === "*" ? "* as " + locals.join(", ") : n, e.b, viaPage, locals.flatMap((local) => usesOf(e, n, local, viaPage))]);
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
const A = path.join(ROOT, "refactor/analysis");
const events = require("./events_view.js").build(process.argv[3], path.join(A, "11-events-trace.txt"), path.join(A, "11-events.md"), { esc, SVG_STYLE });
write("5-events.svg", events.svg);
const refresh = require("./refresh_graph.js").build(esc, SVG_STYLE);
write("6-refresh.svg", refresh.svg);
fs.writeFileSync(path.join(A, "12-refresh-graph-table.md"), refresh.table);
const tabs = [
  ["overview", "1 Overview"], ["matrix", "2 Folders"], ["reverse", "3 Reverse edges"], ["files", "4 Files"], ["events", "5 Events"], ["refresh", "6 Refresh"],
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
#deps ul{list-style:none;margin:0;padding:6px 10px}#deps li{white-space:nowrap}#deps li span,.dim{color:var(--mut)}#deps em{font-style:normal;text-decoration:underline dashed var(--mut);text-underline-offset:3px}
#details{margin:0 0 30px;scroll-margin-top:12px}#details>header{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:baseline;justify-content:space-between;border-bottom:2px solid var(--fg);padding-bottom:6px;margin-bottom:10px}
#details h2{margin:0}#details h2.rev{color:var(--red)}#details>header span{display:flex;gap:6px;font:12px ui-monospace,Menlo,Consolas,monospace}#details button{padding:3px 8px}
#details details{border:1px solid var(--rule);border-radius:4px;margin:0 0 6px;font:13px/1.65 ui-monospace,Menlo,Consolas,monospace;overflow-wrap:anywhere}
#details summary{padding:6px 10px;cursor:pointer;background:var(--panel);font-weight:700}
#details ul{list-style:none;margin:0;padding:0}#details li{padding:7px 10px 7px 24px;border-top:1px solid var(--rule)}
#details li>div{padding-left:3ch;text-indent:-3ch}#details li>div+div{padding-left:6ch}#details .dim{font-weight:400}
@media (max-width:560px){#details li{padding-left:8px;font-size:12px}#details li>div+div{padding-left:4ch}}
${events.css}
${refresh.css}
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
<section id="v-matrix">${fig("2-folder-matrix", "All folder-to-folder dependencies. The number is how many names the row uses from the column; the diagonal gives the file count. Click a number to list its dependencies, one per line: using file, name, used file. Details, in that list, shows below the table who calls what, by file pair, with a middle line when the call goes through a stand-in (page object, bridge, alias); \u00d7N is the number of places in that caller.").replace(/(<g class="cell"[^>]*>)<title>[\s\S]*?<\/title>/g, "$1")}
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
<section id="v-events">
${events.html}
</section>
<section id="v-refresh">
${refresh.html}
</section>
<div id="numbers">
<h2>How to read the numbers</h2>
<p>Left out: <code>extern/</code>, the composition roots <code>labelbeeBridge.js</code> and <code>debugModules.js</code>, and the two database files the page does not load.
The layer order has the smallest possible number of names going upwards between folders. Other orders can tie, so a pair with equal traffic both ways could be drawn red on either side.
Not visible to this scan: callbacks passed at run time, event subscriptions, handler names in HTML.</p>
</div>
<script>
const names=${JSON.stringify(tabs.map((t) => t[0]))};
function show(){const h=location.hash.slice(1),cur=names.includes(h)?h:names[0];document.getElementById("numbers").hidden=cur==="events"||cur==="refresh";for(const n of names){document.getElementById("v-"+n).hidden=n!==cur;document.querySelector('nav a[href="#'+n+'"]').classList.toggle("on",n===cur)}}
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
  for(const [from,name,to,viaPage] of list){const li=el("li");li.append(from,el("span","  \u2192  "),to+":",named(name,viaPage));ul.append(li)}
  box.replaceChildren(head,ul);
  if(list.some(d=>d[3]))ul.append(Object.assign(el("li"),{innerHTML:"<span>dashed underline: through core/PageObjects.js</span>"}));
  box.hidden=false;box.scrollTop=0;
  const r=cell.getBoundingClientRect(),W=document.documentElement.clientWidth;
  box.style.left=Math.max(12,Math.min(r.left,W-box.offsetWidth-12))+scrollX+"px";
  box.style.top=r.bottom+6+scrollY+"px";
}
const details=document.getElementById("details");
const tag=(name,cls,text)=>{const n=el(name,text);n.className=cls;return n};
function named(text,viaPage){const n=el(viaPage?"em":"strong",text);if(viaPage)n.title="through core/PageObjects.js";return n}
function button(text,run){const b=el("button",text);b.type="button";b.onclick=run;return b}
// file pair, then one entry per use: the caller on the first line, what it calls on the second
function fileSection(from,to,deps,single){
  const d=el("details"),ul=el("ul"),rows=[];d.open=single;
  for(const [,name,,viaPage,uses] of deps){
    if(!uses.length)rows.push([name,viaPage,null]);
    for(const u of uses)rows.push([name,viaPage,u]);
  }
  rows.sort((p,q)=>String(p[2]&&p[2][0]).localeCompare(String(q[2]&&q[2][0])));
  for(const [name,,u] of rows){
    const li=el("li"),caller=el("div");
    li.append(caller);
    // one line per step: caller, the stand-in if any, then what is reached
    const step=(file,...what)=>{const d=el("div");d.append("→ "+file+":",...what);li.append(d);return d};
    if(u){const [who,mode,times,route]=u;
      caller.append(from+":",el("strong",who));
      route.forEach(([file,what,traced],k)=>{
        const last=k===route.length-1,text=what+(mode==="call"?"()":""),d=step(file,last?el("strong",text):text);
        if(traced===false)d.append(tag("span","dim","  (definition not traced)"));
        if(last)d.append(mode==="call"?"":tag("span","dim","  ("+mode+")"),tag("span","dim","  ×"+times));
      });
    }else{caller.append(from+":",tag("span","dim","no use found"));step(to,el("strong",name))}
    ul.append(li);
  }
  const sum=el("summary",from+" → "+to);sum.append(tag("span","dim","  ("+rows.length+")"));
  d.append(sum,ul);return d;
}
function showDetails(a,b,rev,list){
  const head=el("header"),title=tag("h2",rev?"rev":"",a+" → "+b+(rev?" (reverse)":"")),tools=el("span");
  const all=(v)=>()=>details.querySelectorAll("details").forEach(d=>d.open=v);
  tools.append(button("Expand all",all(true)),button("Collapse all",all(false)),button("Close details",hideDetails));head.append(title,tools);
  const pairs=new Map();for(const d of list){const k=d[0]+">"+d[2];if(!pairs.has(k))pairs.set(k,[]);pairs.get(k).push(d)}
  details.replaceChildren(head,...[...pairs.values()].map(deps=>fileSection(deps[0][0],deps[0][2],deps,pairs.size===1)));
  details.hidden=false;details.scrollIntoView({behavior:"smooth",block:"start"});
}
function hideDetails(){details.hidden=true;details.replaceChildren()}
document.addEventListener("click",e=>{const c=e.target.closest(".cell");if(c)openBox(c);else if(!box.contains(e.target))closeBox()});
document.addEventListener("keydown",e=>{if(e.key==="Escape")closeBox();else if((e.key==="Enter"||e.key===" ")&&e.target.classList&&e.target.classList.contains("cell")){e.preventDefault();openBox(e.target)}});
addEventListener("hashchange",closeBox);
${events.script}
${refresh.script}
</script>`;
write("index.html", html);
console.log(JSON.stringify(stats, null, 1));
console.log(byCause.map((c) => `${c.id} pairs ${c.pairs} names ${c.names} | cycles without it alone: ${c.alone}`).join("\n"));
console.log("tier arcs up:", tierArcs.filter((a) => tierIdx.get(a.a) > tierIdx.get(a.b)).map((a) => `${a.a}>${a.b}:${a.w}`).join(" "));
console.log("most used:", FILES.map((f) => [f, outside(f)]).sort((a, b) => b[1] - a[1]).slice(0, 8).join(" ; "));
for (const c of cycles(E)) console.log("cycle", c.length);
console.log("in-folder reverse:", reverse.filter((e) => folder(e.a) === folder(e.b)).map((e) => `${e.a}>${e.b} [${namesOf(e)}]`).join("\n  "));
