// What-if on the module graph (analysis only, runs no page code): removes or adds file edges, then recounts reverse
// dependencies and cycles. Reuses the graph construction of refactor/tools/layer_diagrams.js.
// Usage (repo root): node refactor/tools/dependency_whatif.js <facts.json>
// OPTIMISTIC: a scenario assumes its rewiring adds no edge other than those listed.
const fs = require("fs"), path = require("path");
const src = fs.readFileSync("refactor/tools/layer_diagrams.js", "utf8");
const head = src.slice(src.indexOf("// top -> bottom"), src.indexOf("const reverse = E.filter"));
const facts = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const G = new Function("facts", "path", head + "; return {E, ORDER, folder, bestOrder};")(facts, path);
const clone = () => new Map(G.E.map((e) => [e.a + ">" + e.b, { a: e.a, b: e.b, n: new Set([...e.names, ...e.page]) }]));
const WIRING = "labelBee/refreshWiring.js"; // new top-layer file (folder `labelBee`)
const layer = (f) => (f === WIRING ? "labelBee" : G.folder(f));

function measure(g) {
  const E = [...g.values()].filter((e) => e.n.size);
  const files = [...new Set(E.flatMap((e) => [e.a, e.b]))];
  const W = new Map();
  for (const e of E) if (layer(e.a) !== layer(e.b)) W.set(layer(e.a) + ">" + layer(e.b), (W.get(layer(e.a) + ">" + layer(e.b)) || 0) + e.n.size);
  const w = (a, b) => W.get(a + ">" + b) || 0;
  const cost = (o) => o.reduce((s, hi, i) => s + o.slice(i + 1).reduce((t, lo) => t + w(lo, hi), 0), 0);
  const up = E.filter((e) => layer(e.a) !== layer(e.b) && G.ORDER.indexOf(layer(e.a)) > G.ORDER.indexOf(layer(e.b)));
  const best = G.bestOrder(G.ORDER, w);
  // strongly connected components (Tarjan)
  let k = 0; const ix = new Map(), low = new Map(), st = [], on = new Set(), sccs = [];
  const next = new Map(files.map((f) => [f, E.filter((e) => e.a === f).map((e) => e.b)]));
  const visit = (v) => { ix.set(v, k); low.set(v, k++); st.push(v); on.add(v);
    for (const u of next.get(v)) if (!ix.has(u)) { visit(u); low.set(v, Math.min(low.get(v), low.get(u))); } else if (on.has(u)) low.set(v, Math.min(low.get(v), ix.get(u)));
    if (low.get(v) === ix.get(v)) { const c = []; let u; do { u = st.pop(); on.delete(u); c.push(u); } while (u !== v); if (c.length > 1) sccs.push(c); } };
  files.forEach((f) => ix.has(f) || visit(f));
  sccs.sort((a, b) => b.length - a.length);
  return { edges: up.length, names: up.reduce((s, e) => s + e.n.size, 0), bestOrderNames: best.cost, cycles: sccs.map((c) => c.length).join("+") || "none", sccs, up, best };
}

const drop = (g, a, b, ...names) => { const e = g.get(a + ">" + b); if (!e) throw new Error("no edge " + a + ">" + b); if (names.length) names.forEach((n) => { if (!e.n.delete(n)) throw new Error("no name " + n + " in " + a + ">" + b); }); else e.n.clear(); };
const add = (g, a, b, n) => { const k = a + ">" + b; if (!g.has(k)) g.set(k, { a, b, n: new Set() }); g.get(k).n.add(n); };

const RB = "annotation/RefreshBridge.js";
const TOPICS = {
  // the steps of refresh move to a top-layer wiring file; RefreshBridge (or Refresh.js) keeps only the instance, which callers import
  A_refresh(g) {
    for (const b of ["overlay/Overlay.js", "zoom/ZoomView.js", "chrono/Chrono.js", "form/Form.js", "SelectionControl.js", "video/VideoControl.js"]) {
      const e = g.get(RB + ">" + b); if (!e) continue; for (const n of e.n) add(g, WIRING, b, n); e.n.clear();
    }
    add(g, WIRING, RB, "refresh");
  },
  // commands and core report through a target they are given; the dialog is one such target
  B_feedback(g) { drop(g, "core/Alerts.js", "dialogs/FromServerDialog.js"); drop(g, "commands/LoadFromServer.js", "dialogs/FromServerDialog.js"); },
  // video only states what happened; chrono, overlay, selection, tags load and the dialog react (through refresh or video events)
  C_video(g) {
    drop(g, "video/VideoControl.js", "overlay/Overlay.js"); drop(g, "video/VideoControl.js", "chrono/ChronoRender.js"); drop(g, "video/VideoList.js", "chrono/ChronoRender.js");
    drop(g, "video/VideoControl.js", "commands/LoadFromServer.js"); drop(g, "video/VideoControl.js", "dialogs/FromServerDialog.js"); drop(g, "video/VideoControl.js", "annotation/SelectionModelBridge.js");
    add(g, "video/VideoControl.js", RB, "refresh"); add(g, "video/VideoList.js", RB, "refresh");
  },
  // the video list browser (dialog content) leaves video/; getTimestampNow moves down to core/
  D_videoList(g) { drop(g, "video/VideoList.js", "dialogs/FromServerDialog.js"); drop(g, "video/VideoList.js", "dialogs/FilePickerFromServerDialog.js"); drop(g, "video/VideoList.js", "commands/SaveToFile.js"); },
  // views ask for the panels through refresh; the visit widget is registered into the overlay from above; notes follow the load
  E_panels(g) {
    for (const a of ["overlay/Mouse.js", "overlay/Overlay.js", "overlay/TimelinePicker.js", "SelectionControl.js"]) drop(g, a, "form/Form.js");
    drop(g, "overlay/Overlay.js", "form/VisitControl.js"); drop(g, "commands/Load.js", "form/EventsNotes.js");
    add(g, WIRING, "form/Form.js", "updateSelectionPanels"); add(g, WIRING, "form/VisitControl.js", "VisitWidget"); add(g, WIRING, "form/EventsNotes.js", "updateEventsNotes");
  },
  // selection and the views: what is left (needs its own design)
  F_selection(g) {
    for (const [a, b] of [["SelectionControl.js", "overlay/Overlay.js"], ["SelectionControl.js", "overlay/BeeRect.js"], ["chrono/ChronoControlInteraction.js", "SelectionControl.js"],
      ["chrono/ChronoControlInteraction.js", "overlay/Overlay.js"], ["chrono/ChronoControlInteraction.js", "overlay/Mouse.js"], ["overlay/BeeRect.js", "zoom/ZoomView.js"]]) drop(g, a, b);
  },
  // inside a folder: files stop importing the folder's main object back (it is passed in, or the shared state gets its own file)
  G_inFolder(g) {
    const E = [...g.values()];
    for (const [a, b] of [["chrono/ChronoControlInteraction.js", "chrono/Chrono.js"], ["chrono/ChronoControlInteraction.js", "chrono/ChronoControls.js"], ["chrono/ChronoControls.js", "chrono/Chrono.js"],
      ["chrono/ChronoData.js", "chrono/Chrono.js"], ["chrono/ChronoData.js", "chrono/ChronoRender.js"], ["chrono/ChronoRender.js", "chrono/Chrono.js"], ["chrono/ChronoRender.js", "chrono/ChronoControlInteraction.js"],
      ["overlay/BeeRect.js", "overlay/Overlay.js"], ["overlay/Drawing.js", "overlay/Overlay.js"], ["overlay/Mouse.js", "overlay/Overlay.js"], ["overlay/Overlay.js", "overlay/TimelinePicker.js"], ["video/VideoControl.js", "video/VideoList.js"]]) drop(g, a, b);
  },
};
// variant of A: the instance that callers import lives in core/ (Refresh.js imports only core/), so every layer may signal it
const PORT = "core/refresh.js";
function portInCore(g) {
  for (const [k, e] of [...g]) {
    if (e.a !== RB && e.b !== RB) continue;
    const a = e.a === RB ? WIRING : e.a, b = e.b === RB ? PORT : e.b;
    if (a !== b) for (const n of e.n) add(g, a, b, n);
    g.delete(k);
  }
}
const run = (keys, inCore) => { const g = clone(); keys.forEach((k) => TOPICS[k](g)); if (inCore) portInCore(g); return measure(g); };
const row = (label, m) => console.log(label.padEnd(34), `reverse files=${m.edges} names=${m.names} (best order ${m.bestOrderNames})  cycles=${m.cycles}`);
row("baseline", run([]));
console.log("\n-- each topic alone"); for (const k in TOPICS) row(k, run([k]));
console.log("\n-- cumulative"); const keys = Object.keys(TOPICS); keys.forEach((k, i) => row("+" + k, run(keys.slice(0, i + 1))));
const last = run(["A_refresh", "B_feedback", "C_video", "D_videoList", "E_panels"]);
console.log("\n-- after A..E: reverse edges left"); last.up.forEach((e) => console.log("  ", e.a, ">", e.b, [...e.n].join(",")));
console.log("-- after A..E: largest cycle"); console.log("  ", (last.sccs[0] || []).sort().join(" "));
console.log("-- after A..E: best order", last.best.order.join(" > "));
const all = run(keys); console.log("\n-- after all: cycles"); all.sccs.forEach((c) => console.log("  ", c.sort().join(" ")));
console.log("\n-- with the refresh instance in core/");
row("A (port in core)", run(["A_refresh"], true)); row("A..E (port in core)", run(["A_refresh", "B_feedback", "C_video", "D_videoList", "E_panels"], true));
row("A..F (port in core)", run(keys.slice(0, 6), true)); row("all (port in core)", run(keys, true));
