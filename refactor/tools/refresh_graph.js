// Refresh dependency graph of the page (analysis/12): sources -> derived data -> sinks (one widget or layer each).
// The nodes and edges below are written by hand from the code; this script checks that they form no cycle, computes what each
// source invalidates, and writes the tables. An edge means "the value or the drawing depends on it", not "calls it".
// Run (repo root): node refactor/tools/refresh_graph.js   -> refactor/analysis/12-refresh-graph-table.md
// layer_diagrams.js also calls build() for the "Refresh" tab of refactor/analysis/module-layers/index.html.
const fs = require("fs"), path = require("path");

// sources: [key, name, family]. family "data": what the user's hypothesis calls rebuild; "view": navigation and display
const SOURCES = [
  ["obs", "Annotations (observations, labels, spans, notes)", "data"],
  ["tags", "Raw tag detections", "data"],
  ["dfilt", "Data filters (IDs, hide invalid, tag filters, ID rows, layers computed)", "data"],
  ["region", "Region of interest, excluded rectangles", "data"],
  ["vid", "Video identity and metadata (frames, fps, start, size)", "data"],
  ["lcfg", "Label list", "data"],
  ["frame", "Current frame number", "view"],
  ["image", "Frame pixels (with the frame, or later)", "view"],
  ["sel", "Selected ID", "view"],
  ["draft", "Gesture or mode in progress (drag, set span, pick frame)", "view"],
  ["twidth", "Track window width", "view"],
  ["cstyle", "Chronogram display options", "view"],
  ["xnav", "Chronogram time pan, zoom, Follow", "view"],
  ["size", "Panel and window sizes", "view"],
  ["rowh", "Chronogram row height", "view"],
  ["cnav", "Video pan, zoom, aspect", "view"],
  ["oopt", "Overlay display options", "view"],
  ["zopt", "Zoom view options", "view"],
  ["cache", "Frame cache status", "view"],
];

// derived values: [key, name, tier, inputs, present code]. An input "x?why" is used only under the condition `why`
const DERIVED = [
  ["list", "Observation lists", "dataset", ["obs", "dfilt"], "updateFlatTracks"],
  ["act", "Activity items and intervals", "dataset", ["obs", "dfilt", "region"], "updateChronogramData, createIntervalList"],
  ["ttags", "Tags by ID and frame", "dataset", ["list", "dfilt", "tags?legacy tag mode"], "getFlatTags, getTTags"],
  ["tint", "Tag intervals with labels", "dataset", ["ttags", "list", "dfilt", "region"], "updateTagIntervals, updateTagsLabels"],
  ["rows", "ID rows (y domain)", "dataset", ["act", "dfilt", "tint?legacy tag mode"], "updateChronoYDomain"],
  ["fobs", "Observations of the frame", "cursor", ["obs", "frame"], "createRectsFromTracks (inside the overlay)"],
  ["cur", "Selection at the frame", "cursor", ["sel", "fobs", "draft"], "selection.changeFrame, overlay.getActiveRect"],
  ["win", "Track window (frames, IDs)", "cursor", ["frame", "twidth", "obs"], "getWindow, getValidIDsForFrames"],
  ["ctag", "Current tag and crop box", "cursor", ["cur", "tags", "frame"], "ZoomOverlay.getCurrentTag, setFrameGeometry"],
  ["clay", "Chronogram height and ID scale", "geometry", ["rows", "size", "rowh"], "ydomain, adjustChronogramHeight, refreshLayout"],
  ["xsc", "Chronogram time scale", "geometry", ["vid", "xnav", "size", "frame?Follow on", "twidth?Follow on"], "xdomain, d3 zoom"],
  ["vtx", "Video to canvas transform", "geometry", ["vid", "cnav", "size"], "Transform.js"],
];

// sinks: [key, name, widget group, inputs, present code]
const SINKS = [
  ["c.act", "Activity layers (intervals, spans)", "Chronogram", ["act", "list", "cstyle", "clay", "xsc"], "renderActivities"],
  ["c.axes", "Axes", "Chronogram", ["clay", "xsc"], "refreshAxes"],
  ["c.row", "Selected ID row", "Chronogram", ["sel", "clay"], "highlightId"],
  ["c.time", "Time cursor", "Chronogram", ["frame", "clay", "xsc"], "updateTimeMark"],
  ["c.spans", "Video and track window spans", "Chronogram", ["vid", "win", "clay", "xsc"], "updateVideoSpan, updateTrackWindowSpan"],
  ["c.cache", "Cache status strip", "Chronogram", ["cache", "xsc"], "videoCacheStatus.refresh"],
  ["c.table", "Observation table (if open)", "Chronogram", ["list"], "renderObsTable"],
  ["c.dm", "Buttons that need tag margins", "Chronogram", ["tags"], "updateTagsPanel"],
  ["o.bg", "Background canvas (image, tracks, tags, regions)", "Video", ["image", "vtx", "oopt", "sel", "obs", "tags", "ttags", "win", "region", "dfilt", "frame"], "redrawVideoFrame, plot*"],
  ["o.rects", "Rectangle layer", "Video", ["fobs", "cur", "vtx", "oopt", "zopt"], "createRectsFromTracks, refreshRectFromObs"],
  ["o.tagtxt", "Tag details text", "Video", ["tags", "frame"], "inside plotTags"],
  ["o.info", "Frame and time fields", "Video", ["vid", "frame"], "updateVideoControlForm"],
  ["p.form", "Annotation form", "Panels", ["cur", "lcfg"], "updateForm, updateEventTree"],
  ["p.btns", "Selection buttons, ID field", "Panels", ["cur"], "updateDeleteButton, updateFormButtons, updateSelectID"],
  ["p.labels", "Label toggle panel", "Panels", ["lcfg"], "hardRefreshLabelTogglePanel"],
  ["p.notes", "Events notes", "Panels", ["obs"], "updateEventsNotes"],
  ["p.vform", "Video info form", "Panels", ["vid"], "updateVideoInfoForm"],
  ["z.view", "Zoom canvas", "Zoom", ["image", "ctag", "cur", "tags", "zopt"], "refreshZoom"],
  ["z.info", "Tag image and zoom text", "Zoom", ["cur", "ctag", "zopt"], "loadTagImage, refreshInfo"],
  ["k.nav", "Tag and event navigation (read on demand, draws nothing)", "Commands", ["tint", "list"], "findNext*, findPrevious*"],
];

const TIERS = [["dataset", "Whole dataset"], ["cursor", "Current frame and selection"], ["geometry", "View geometry"]];

function analyse() {
  const nodes = new Map();
  const add = (key, kind, name, extra, inputs) => {
    if (nodes.has(key)) throw new Error("node twice: " + key);
    nodes.set(key, { key, kind, name, ...extra, inputs: inputs.map((s) => { const [from, when] = s.split("?"); return { from, when }; }), outputs: [] });
  };
  for (const [key, name, family] of SOURCES) add(key, "source", name, { family }, []);
  for (const [key, name, tier, inputs, code] of DERIVED) add(key, "derived", name, { tier, code }, inputs);
  for (const [key, name, group, inputs, code] of SINKS) add(key, "sink", name, { group, code }, inputs);
  for (const n of nodes.values()) for (const e of n.inputs) {
    const from = nodes.get(e.from);
    if (!from) throw new Error(n.key + ": unknown input " + e.from);
    if (from.kind === "sink") throw new Error(n.key + ": reads a sink " + e.from);
    from.outputs.push(n.key);
  }
  for (const n of nodes.values()) if (n.kind !== "sink" && !n.outputs.length) throw new Error("nothing reads " + n.key);
  // a topological order (throws on a cycle): the list a synchronous refresh could filter
  const order = [], state = new Map();
  const visit = (k) => {
    if (state.get(k) === 2) return;
    if (state.get(k) === 1) throw new Error("cycle through " + k);
    state.set(k, 1);
    for (const e of nodes.get(k).inputs) visit(e.from);
    state.set(k, 2); order.push(k);
  };
  for (const k of nodes.keys()) visit(k);
  const closure = (keys, withConditional = true) => {
    const seen = new Set();
    const walk = (k) => { for (const o of nodes.get(k).outputs) if (!seen.has(o) && (withConditional || !nodes.get(o).inputs.find((e) => e.from === k).when)) { seen.add(o); walk(o); } };
    keys.forEach(walk);
    return order.filter((k) => seen.has(k));
  };
  const of = (list, kind, tier) => list.filter((k) => nodes.get(k).kind === kind && (!tier || nodes.get(k).tier === tier));
  const families = ["data", "view"].map((family) => {
    const keys = SOURCES.filter((s) => s[2] === family).map((s) => s[0]);
    const reached = closure(keys, false);
    return { family, keys, reached, sinks: of(reached, "sink"), byTier: TIERS.map(([t]) => of(reached, "derived", t)) };
  });
  const sinkShared = families[0].sinks.filter((k) => families[1].sinks.includes(k));
  return { nodes, order, closure, of, families, sinkShared };
}

function table(a) {
  const c = (k) => "`" + k + "`";
  const list = (keys) => keys.map(c).join(" ") || "none";
  const inputs = (n) => n.inputs.map((e) => c(e.from) + (e.when ? ` (${e.when})` : "")).join(" ");
  const { nodes, of, closure } = a;
  const nSinks = SINKS.length;
  return ["# Refresh graph, tables (generated by refactor/tools/refresh_graph.js, do not edit)", "",
    "Explained in [12-refresh-graph.md](12-refresh-graph.md).", "",
    "## Derived values", "", "| Key | Value | Tier | Inputs | Present code |", "|---|---|---|---|---|",
    ...DERIVED.map(([k, name, tier, , code]) => `| ${c(k)} | ${name} | ${tier} | ${inputs(nodes.get(k))} | ${code} |`), "",
    "## Sinks", "", "| Key | Sink | Where | Inputs | Present code |", "|---|---|---|---|---|",
    ...SINKS.map(([k, name, group, , code]) => `| ${c(k)} | ${name} | ${group} | ${inputs(nodes.get(k))} | ${code} |`), "",
    "## What each source invalidates", "", `Conditional inputs are left out here. ${nSinks} sinks in all.`, "",
    "| Source | Meaning | Family | Whole dataset | Frame and selection | View geometry | Sinks |", "|---|---|---|---|---|---|---|",
    ...SOURCES.map(([k, name, family]) => {
      const r = closure([k], false);
      return `| ${c(k)} | ${name} | ${family} | ${TIERS.map(([t]) => list(of(r, "derived", t))).join(" | ")} | ${list(of(r, "sink"))} |`;
    }), "",
    "## The two families", "", "| Family | Sources | Whole dataset | Frame and selection | View geometry | Sinks reached |", "|---|---|---|---|---|---|",
    ...a.families.map((f) => `| ${f.family} | ${f.keys.length} | ${f.byTier.map(list).join(" | ")} | ${f.sinks.length} of ${nSinks} |`), "",
    `Sinks reached by both: ${a.sinkShared.length} of ${nSinks}: ${list(a.sinkShared)}.`, "",
    "## One topological order (any other that respects the inputs is as good)", "",
    a.order.filter((k) => nodes.get(k).kind !== "source").map(c).join(" → "), ""].join("\n");
}

// ---- the "Refresh" tab
function diagram(a, esc, SVG_STYLE) {
  const W = 1180, row = 27, h = 21, top = 30;
  const cols = [
    { title: "Sources", x: 4, w: 322, keys: SOURCES.map((s) => s[0]) },
    { title: "Derived: whole dataset", x: 402, w: 196, keys: DERIVED.filter((d) => d[2] === "dataset").map((d) => d[0]) },
    { title: "Derived: frame, geometry", x: 650, w: 200, keys: DERIVED.filter((d) => d[2] !== "dataset").map((d) => d[0]) },
    { title: "Sinks", x: 906, w: 270, keys: SINKS.map((s) => s[0]) },
  ];
  const H = top + Math.max(...cols.map((c) => c.keys.length)) * row + 8;
  const pos = new Map(), short = (s) => s.replace(/ \(.*\)$/, "");
  for (const c of cols) {
    const step = (H - top - 8) / c.keys.length;
    c.keys.forEach((k, i) => pos.set(k, { x: c.x, w: c.w, y: top + i * step + (step - h) / 2 }));
  }
  const edges = [], boxes = [];
  for (const n of a.nodes.values()) for (const e of n.inputs) {
    const p = pos.get(e.from), q = pos.get(n.key), same = p.x === q.x;
    const x1 = p.x + p.w, y1 = p.y + h / 2, y2 = q.y + h / 2, x2 = same ? q.x + q.w : q.x, bend = same ? 34 : (x2 - x1) / 2;
    edges.push(`<path class="re${e.when ? " when" : ""}" data-a="${e.from}" data-b="${n.key}" d="M${x1} ${y1}C${x1 + bend} ${y1} ${same ? x2 + bend : x2 - bend} ${y2} ${x2} ${y2}"/>`);
  }
  for (const [k, p] of pos) {
    const n = a.nodes.get(k);
    boxes.push(`<g class="rn ${n.kind}" data-k="${k}" tabindex="0" role="button" aria-label="${esc(n.name)}"><title>${esc(n.name)}</title><rect x="${p.x}" y="${p.y}" width="${p.w}" height="${h}" rx="3"/><text x="${p.x + 7}" y="${p.y + 14.5}">${esc(short(n.name))}</text></g>`);
  }
  const heads = cols.map((c) => `<text class="head" x="${c.x}" y="16">${c.title}</text>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="rg">${SVG_STYLE || ""}<style>
.rg text{font:11.5px system-ui,sans-serif;fill:var(--ink,#1c2430)}.rg .head{font-weight:700;font-size:12px}
.rg .re{fill:none;stroke:var(--line,#aab4c3);stroke-width:1;opacity:.4}.rg .re.when{stroke-dasharray:4 3}
.rg .rn{cursor:pointer;outline:none}.rg .rn rect{fill:var(--box,#f4f6f9);stroke:var(--line,#aab4c3)}.rg .rn:focus-visible rect{stroke:var(--ink,#1c2430);stroke-width:2.5}
.rg.picked .re{opacity:.05}.rg.picked .re.lit{opacity:1;stroke:var(--ink,#1c2430);stroke-width:1.4}.rg.picked .rn{opacity:.28}.rg.picked .rn.lit{opacity:1}.rg.picked .rn.root rect{stroke:var(--ink,#1c2430);stroke-width:2.5}
</style>${heads}${edges.join("")}${boxes.join("")}</svg>`;
}

function build(esc, SVG_STYLE) {
  const a = analyse();
  const svg = diagram(a, esc, SVG_STYLE);
  const [data, view] = a.families;
  const nd = (f, i) => f.byTier[i].length, total = (i) => DERIVED.filter((d) => d[2] === TIERS[i][0]).length;
  const html = `<p>What has to be recomputed and redrawn after a change. An arrow means “depends on”. There is no order beyond the arrows: any order that follows them gives the same screen, and unconnected boxes could run in parallel. This is the graph of the real data dependencies, not of the calls the code makes today.</p>
<p><b>Click a source</b> to light up everything it invalidates. Click a sink or a derived value to light up everything it depends on. Dashed arrows apply only under a condition. Hover a box for its full name.</p>
<p class="find"><button type="button" data-fam="data">All data sources</button> <button type="button" data-fam="view">All navigation and display sources</button> <button type="button" data-fam="">Clear</button></p>
<p id="rg-text" aria-live="polite" class="dim">Nothing selected.</p>
<figure><div class="scroll">${svg}</div><figcaption>Conditional arrows (dashed) are not counted in the numbers below.</figcaption></figure>
<h2>Are there two independent kinds of refresh?</h2>
<div class="wide"><table><tr><th>Sources</th>${TIERS.map(([, t]) => `<th>${t} values invalidated</th>`).join("")}<th>Sinks reached</th></tr>
${a.families.map((f) => `<tr><td>${f.family === "data" ? "Data" : "Navigation and display"} (${f.keys.length})</td>${[0, 1, 2].map((i) => `<td>${nd(f, i)} of ${total(i)}</td>`).join("")}<td>${f.sinks.length} of ${SINKS.length}</td></tr>`).join("")}</table></div>
<p><b>One direction only.</b> Navigation and display changes never invalidate a whole-dataset value (${nd(view, 0)} of ${total(0)}), so they never need a rebuild. Data changes invalidate those (${nd(data, 0)} of ${total(0)}) and then go through the same frame values, geometry and sinks: ${a.sinkShared.length} of ${SINKS.length} sinks are reached by both.</p>`;
  const css = `.rg{max-width:none}#rg-text{max-width:none;min-height:4.8em;font-size:13px}#v-refresh .find button{font:inherit;font-size:13px;color:var(--fg);background:var(--panel);border:1px solid var(--rule);border-radius:3px;padding:3px 10px;cursor:pointer}`;
  const info = [...a.nodes.values()].map((n) => [n.key, { kind: n.kind, name: n.name, code: n.code || "", in: n.inputs.map((e) => [e.from, e.when ? 1 : 0]), out: n.outputs }]);
  const script = `
const RG=new Map(${JSON.stringify(info)}),rg=document.querySelector("#v-refresh svg.rg"),rgText=document.getElementById("rg-text");let rgPick="";
function rgShow(roots,label){
  const nodes=new Set(roots),edges=new Set(),down=roots.every(k=>RG.get(k).kind==="source");
  const todo=[...roots];
  while(todo.length){const k=todo.pop(),n=RG.get(k);
    for(const o of (down?n.out:n.in.map(e=>e[0]))){const a=down?k:o,b=down?o:k;
      if(RG.get(b).in.find(e=>e[0]===a)[1]&&roots.length>1)continue;
      edges.add(a+">"+b);if(!nodes.has(o)){nodes.add(o);todo.push(o)}}}
  rg.classList.toggle("picked",roots.length>0);
  rg.querySelectorAll(".rn").forEach(g=>{g.classList.toggle("lit",nodes.has(g.dataset.k));g.classList.toggle("root",roots.includes(g.dataset.k))});
  rg.querySelectorAll(".re").forEach(p=>p.classList.toggle("lit",edges.has(p.dataset.a+">"+p.dataset.b)));
  rg.querySelectorAll(".re.lit").forEach(p=>p.parentNode.insertBefore(p,rg.querySelector(".rn")));
  rgText.replaceChildren();rgText.className=roots.length?"":"dim";
  if(!roots.length){rgText.textContent="Nothing selected.";return}
  const names=kind=>[...nodes].filter(k=>RG.get(k).kind===kind&&!roots.includes(k)).map(k=>RG.get(k).name.replace(/ \\(.*\\)$/,""));
  const line=(title,list)=>{const d=el("div");d.append(el("strong",title+": "),list.length?list.join(" · "):"none");rgText.append(d)};
  line("Selected",[label]);
  if(down){line("Recompute",names("derived"));line("Redraw",names("sink"))}else{line("Depends on sources",names("source"));line("Through",names("derived"))}
  if(roots.length===1&&RG.get(roots[0]).code)line("Present code",[RG.get(roots[0]).code]);
}
function rgNode(k){if(rgPick===k){rgPick="";rgShow([])}else{rgPick=k;rgShow([k],RG.get(k).name)}}
const FAM=${JSON.stringify(Object.fromEntries(a.families.map((f) => [f.family, f.keys])))};
document.getElementById("v-refresh").addEventListener("click",e=>{const g=e.target.closest(".rn"),b=e.target.closest("[data-fam]");
  if(g)rgNode(g.dataset.k);else if(b){rgPick="";const f=b.dataset.fam;rgShow(f?FAM[f]:[],b.textContent)}});
document.getElementById("v-refresh").addEventListener("keydown",e=>{const g=e.target.closest(".rn");if(g&&(e.key==="Enter"||e.key===" ")){e.preventDefault();rgNode(g.dataset.k)}});`;
  return { svg, html, css, script, table: table(a), analysis: a };
}
module.exports = { build };

if (require.main === module) {
  const a = analyse();
  const out = path.join(__dirname, "../analysis/12-refresh-graph-table.md");
  fs.writeFileSync(out, table(a));
  console.log(`${SOURCES.length} sources, ${DERIVED.length} derived, ${SINKS.length} sinks, ${[...a.nodes.values()].reduce((s, n) => s + n.inputs.length, 0)} edges, no cycle`);
  for (const f of a.families) console.log(f.family, "derived by tier", f.byTier.map((t) => t.length + " [" + t + "]").join(", "), "sinks", f.sinks.length);
  console.log("shared sinks", a.sinkShared.length);
  console.log("only data:", a.families[0].sinks.filter((k) => !a.sinkShared.includes(k)).join(" "), "| only view:", a.families[1].sinks.filter((k) => !a.sinkShared.includes(k)).join(" "));
}
