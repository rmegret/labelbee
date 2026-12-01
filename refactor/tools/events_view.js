// The "Events" tab of refactor/analysis/module-layers/index.html (used by layer_diagrams.js).
// Inputs: the sites of events_scan.js (JSON), the runtime trace of events_probe_test.py and the findings table of 11-events.md.
// What a listener does, and the layer verdicts, are written by hand below; the build stops if they no longer match the scan.
const fs = require("fs"), path = require("path");

const F = { render: "chrono/ChronoRender.js", chrono: "chrono/Chrono.js", nav: "chrono/ChronoControlInteraction.js", cache: "chrono/VideoCacheStatus.js", zoom: "zoom/ZoomView.js" };
const L = (name, file, does, extra = {}) => ({ name, file, does, ...extra });
const span = (does) => L("updateTrackWindowSpan", F.render, does);
const refreshSel = L("zoomOverlay.refreshFromSelection", F.zoom, "re-reads the selection from the model, reloads the tag image, redraws the zoom", { up: true, wiredIn: "labelBee.js" });
const GROUPS = [
  ["cross", "Across folders", "A direct call from the publisher would point up the layers", "one refresh signal; the connected step lists the calls in order"],
  ["chrono", "Inside chrono/", "No layer problem", "one function: draw the span, then focus if “Follow” is on"],
  ["component", "Chronogram axes and drag components", "The components do not know their listeners", "constructor callbacks, one per signal (Q52)"],
];
const EVENTS = [
  { id: "Evt1", group: "cross", obj: "videoControl", ev: "frame:changed", by: "core/FrameViews.js", fn: "showFrame", when: "At the end of every frame change (refresh.frame), after overlay.hardRefresh() has redrawn the overlay.", related: ["Evt12", "Evt13", "Evt15", "Evt19"], listeners: [
    L("updateTimeMark", F.render, "moves the time mark to the current frame", { up: true }),
    L("(inline) fires trackWindow:change", F.chrono, "passes the signal on", { up: true, fires: "Evt3" }),
    { ...span("draws the track window span (second time for this frame)"), up: true }] },
  { id: "Evt2", group: "cross", obj: "videoControl", ev: "video:loaded", by: "video/VideoControl.js", fn: "onVideoLoaded2", when: "When a video has loaded, after scheduling the 500 ms seek or redraw.", related: ["Evt17", "Evt18", "Evt19"], listeners: [
    L("loadKeyframes", F.chrono, "loads the keyframe list of the video and updates its checkbox; also called once when the chronogram starts", { up: true })] },
  { id: "Evt9", group: "cross", obj: "overlay", ev: "object:moving", by: "overlay/Mouse.js", fn: "onObjectMoving", when: "While a rectangle is dragged or resized, after the overlay and form are updated.", related: ["Evt19"], listeners: [refreshSel] },
  { id: "Evt10", group: "cross", obj: "overlay", ev: "object:modified", by: "overlay/Mouse.js", fn: "onObjectModified", when: "When the drag ends, after the model is written and refresh.* has run.", related: ["Evt19"], listeners: [refreshSel] },
  { id: "Evt3", group: "chrono", obj: "chrono", ev: "trackWindow:change", by: "chrono/", fn: "Evt1 listener 2, onTrackWindowChanged", when: "On a frame change, and when the track window setting changes.", related: ["Evt14", "Evt15"], listeners: [
    span("draws the track window span"),
    L("focusTrackWindow", F.nav, "zooms the chronogram on the track window, which fires Evt4", { optional: "only while “Follow” is on", fires: "Evt4" })] },
  { id: "Evt4", group: "component", obj: "chrono.axes", ev: "axes:changed", by: "chrono/ChronoAxes.js", fn: "refreshAxes", when: "After a zoom, a domain change or a resize.", related: ["Evt11"], listeners: [
    L("onAxesChanged", F.nav, "redraws the chronogram (updateChrono)"),
    L("videoCacheStatus.refresh", F.cache, "redraws the cache status strip")] },
  { id: "Evt5", group: "component", obj: "chrono.axes", ev: "axes:clicked", by: "chrono/ChronoAxes.js", fn: "onAxesClick", when: "Click in the plot.", related: ["Evt11"], listeners: [
    L("onAxesClick", F.nav, "goes to the event (id mode) or seeks to the frame")] },
  { id: "Evt6", group: "component", obj: "chrono.axes", ev: "axes:dblclick", by: "chrono/ChronoAxes.js", fn: "onAxesDblClick", when: "Double click in the plot.", related: ["Evt11"], listeners: [
    L("onAxesDblClick", F.nav, "zooms the chronogram around the frame")] },
  { id: "Evt7", group: "component", obj: "chrono.axes", ev: "previewframe:trackmove", by: "chrono/ChronoAxes.js", fn: "emit, driven by ChronoDragControl", when: "The pointer moves during a preview.", related: ["Evt11", "Evt13"], listeners: [
    L("(inline) time bar, onAxesMoved", F.chrono, "sets the pending time bar; seekFrame(f, \"preview\")")] },
  { id: "Evt8", group: "component", obj: "chrono.axes", ev: "previewframe:trackend", by: "chrono/ChronoAxes.js", fn: "emit, driven by ChronoDragControl", when: "A preview ends.", related: ["Evt11", "Evt13"], listeners: [
    L("(inline) end of preview", F.chrono, "resets the time bar; seekFrame(-1, \"end-preview\"); updateTimeMark"),
    span("draws the span, before the old frame is back")] },
];
// scanned sites that only dead code reaches (Evt17)
const DEAD_WHERE = /^(nextSeekFocusWindow|onVideoLoaded|VideoCache\.onVideoLoaded)$|(^| › )(nextSeekFocusWindow|gotoEvent_seekCB)( › |$)/;
const DEAD_ROWS = [
  ["Listened, never fired (Evt16)", [["videoControl previewframe:changed", "3 listeners in chrono/"], ["videoControl videosize:changed", "1 listener, overlay/Overlay.js"]]],
  ["Used only by code nothing calls (Evt17)", [["nextSeekFocusWindow", "would subscribe frame:changed once"], ["VideoCache.onVideoLoaded", "fires videoCache video:loaded, no listener"], ["VideoControl.onVideoLoaded", "holds the only tags load of a video load, so none happens (Evt18)"]]],
];
const CATS = [
  ["listen", "Listeners", (s) => s.kind === "listen" && !/^(observer|library callback)$/.test(s.how)],
  ["slot", "Widget, library and observer callbacks", (s) => s.kind === "slot" || (s.kind === "listen" && /^(observer|library callback)$/.test(s.how))],
  ["defer", "Deferred work", (s) => s.kind === "defer"],
  ["fire", "Native events the app fires", (s) => s.kind === "fire"],
  ["unlisten", "Listeners removed", (s) => s.kind === "unlisten"],
];

const bare = (e) => e.replace(/\*$/, "").split(".")[0];
const matches = (s, e) => s.object === e.obj && (s.event.endsWith("*") ? e.ev.startsWith(s.event.slice(0, -1)) : bare(s.event) === e.ev);

function check(sites) {
  const app = sites.filter((s) => s.object && !DEAD_WHERE.test(s.where));
  const never = new Set(["videoControl previewframe:changed", "videoControl videosize:changed"]);
  for (const s of app) {
    if (never.has(s.object + " " + bare(s.event))) { if (s.kind === "fire") throw new Error("event listed as never fired is fired: " + s.event); continue; }
    if (!EVENTS.some((e) => matches(s, e))) throw new Error(`app event without a description in events_view.js: ${s.object} ${s.event} (${s.file} ${s.where})`);
  }
  for (const e of EVENTS) {
    const listens = app.filter((s) => s.kind === "listen" && matches(s, e));
    if (!app.some((s) => s.kind === "fire" && matches(s, e))) throw new Error(e.id + ": no site fires it any more");
    if (listens.length !== e.listeners.length) throw new Error(`${e.id}: ${listens.length} listener sites scanned, ${e.listeners.length} described`);
  }
}

// the probe's lines, with its source-text labels replaced by the names used here
function parseTrace(text) {
  const out = []; let cur = null;
  for (const line of text.split("\n")) {
    if (line.startsWith("## ")) { const title = line.slice(3).replace(/ \(the probe.*\)$/, ""); cur = title.startsWith("Listeners held") ? null : { title, lines: [] }; if (cur) out.push(cur); continue; }
    if (!cur || !line.trim()) continue;
    const depth = (line.length - line.trimStart().length) / 2, t = line.trim();
    let m, row;
    if ((m = t.match(/^listener (\d+) of (\S+) (\S+?): /))) {
      const e = EVENTS.find((x) => x.obj === m[2] && x.ev === m[3]), l = e && e.listeners[m[1] - 1];
      if (!l) throw new Error("trace listener not described: " + t.slice(0, 90));
      row = [depth, "listener", m[1] + ". " + l.name, e.id];
    } else if ((m = t.match(/^fire (\S+) (\S+)$/))) {
      const e = EVENTS.find((x) => x.obj === m[1] && x.ev === m[2]);
      row = [depth, "fire", "fire " + m[1] + " " + m[2], e ? e.id : ""];
    } else row = [depth, t.startsWith("--") ? "step" : t.startsWith("refresh.") ? "refresh" : "call", t.replace(/^-- /, "input: "), ""];
    cur.lines.push(row);
  }
  return out;
}

function diagram(esc, SVG_STYLE) {
  const rowH = 30, pubW = 190, evX = 252, evW = 250, lsX = 564, lsW = 470, W = lsX + lsW + 12;
  let y = 8, s = "";
  const text = (x, ty, str, style = "") => `<text x="${x}" y="${ty}" style="fill:var(--ink)${style}">${esc(str)}</text>`;
  const head = (x, ty, str, colour = "var(--ink)", extra = "") => `<text x="${x}" y="${ty}" style="fill:${colour}${extra}">${esc(str)}</text>`;
  const box = (x, by, w, h, extra = "") => `<rect x="${x}" y="${by}" width="${w}" height="${h}" rx="3" style="fill:var(--box);stroke:var(--line)${extra}"/>`;
  const arrow = (x1, y1, x2, y2, colour, extra = "") => `<path d="M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2 - 6},${y2}" style="fill:none;stroke:${colour};stroke-width:1.2${extra}"/><path d="M${x2},${y2} l-7,-3.5 v7 z" style="fill:${colour}"/>`;
  s += head(8, 18, "publisher", "var(--dim)") + head(evX, 18, "event (click for detail)", "var(--dim)") + head(lsX, 18, "listeners, in run order", "var(--dim)");
  y = 28;
  for (const [gid, title, note] of GROUPS) {
    y += 14; s += head(8, y, title, "var(--ink)", ";font-weight:700;font-size:13px") + head(lsX, y, note, "var(--dim)"); y += 8;
    for (const e of EVENTS.filter((x) => x.group === gid)) {
      const h = e.listeners.length * rowH, mid = y + h / 2;
      s += box(8, mid - 12, pubW, 24) + text(16, mid + 4, e.by);
      s += arrow(8 + pubW, mid, evX, mid, "var(--line)");
      s += `<g class="evlink" data-ev="${e.id}" tabindex="0" role="button" aria-label="${e.id} ${e.obj} ${e.ev}: show detail">${box(evX, mid - 18, evW, 36, ";stroke:var(--ink)")}${text(evX + 8, mid - 3, e.id + "  " + e.ev, ";font-weight:700")}${head(evX + 8, mid + 12, "on " + e.obj, "var(--dim)", ";font-size:11px")}</g>`;
      e.listeners.forEach((l, i) => {
        const cy = y + rowH * i + rowH / 2, colour = l.up ? "var(--red)" : "var(--line)", dash = l.optional ? ";stroke-dasharray:5 3" : "";
        s += arrow(evX + evW, mid, lsX, cy, colour, dash) + box(lsX, cy - 12, lsW, 24, (l.up ? ";stroke:var(--red)" : "") + dash);
        s += text(lsX + 8, cy + 4, `${i + 1}. ${l.name}${l.fires ? "  → " + l.fires : ""}`);
        s += `<text x="${lsX + lsW - 8}" y="${cy + 4}" text-anchor="end" style="fill:var(--dim);font-size:11px">${esc(l.optional ? "Follow on only" : l.file)}</text>`;
      });
      y += h + 8;
    }
  }
  y += 16; s += head(8, y, "Dead: remove before any rewiring (Q53)", "var(--dim)", ";font-weight:700;font-size:13px"); y += 10;
  for (const [title, rows] of DEAD_ROWS) {
    s += head(16, y + rows.length * 13 + 4, title.replace(/ \(Evt\d+\)/, ""), "var(--dim)");
    for (const [what, note] of rows) {
      s += box(evX, y + 2, W - evX - 12, 22, ";stroke-dasharray:3 3") + head(evX + 8, y + 17, what, "var(--dim)") + head(lsX + 8, y + 17, note, "var(--dim)", ";font-size:11px"); y += 26;
    }
    y += 10;
  }
  const height = y + 6;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${height}" width="${W}" height="${height}" role="group" aria-label="Application events: publisher, event and listeners in run order"><style>${SVG_STYLE}.evlink{cursor:pointer}.evlink:hover rect,.evlink:focus-visible rect{stroke-width:2.5}.evlink:focus{outline:none}</style>${s}</svg>`;
}

function build(sitesFile, traceFile, findingsFile, { esc, SVG_STYLE }) {
  const sites = JSON.parse(fs.readFileSync(sitesFile, "utf8"));
  check(sites);
  const traces = parseTrace(fs.readFileSync(traceFile, "utf8"));
  const md = (s) => esc(s).replace(/\[(\d+)\]\([^)]*\)/g, "analysis/$1").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/`([^`]*)`/g, "<code>$1</code>");
  const findings = fs.readFileSync(findingsFile, "utf8").split("\n").map((l) => l.match(/^\| (Evt\d+) \| ([HM]?) *\| (.*) \| (.*) \|$/)).filter((m) => m && m[3].length > 60)
    .map(([, id, sev, text, ev]) => ({ id, sev, text, ev }));
  for (const e of EVENTS) for (const r of e.related) if (!findings.some((f) => f.id === r)) throw new Error(e.id + " refers to a finding not in 11-events.md: " + r);

  const code = (s) => `<code>${esc(s)}</code>`;
  const siteList = (e) => [["fire", "Fired at"], ["listen", "Subscribed at"], ["unlisten", "Unsubscribed at"]].map(([kind, title]) => {
    const rows = [...new Set(sites.filter((s) => s.kind === kind && s.object && matches(s, e)).map((s) => `${s.file} ${s.where}${DEAD_WHERE.test(s.where) ? "  (dead)" : ""}`))];
    return rows.length ? `<p class="sites"><b>${title}</b> ${rows.map(code).join(" · ")}</p>` : "";
  }).join("");
  const cards = GROUPS.map(([gid, title, , proposal]) => `<h3>${title}</h3>` + EVENTS.filter((e) => e.group === gid).map((e) => `<details class="card" id="card-${e.id}">
<summary><b>${e.id}</b> ${code(e.ev)} <span class="dim">on ${e.obj} · ${e.listeners.length} listener${e.listeners.length > 1 ? "s" : ""}</span>${e.listeners.some((l) => l.up) ? ' <b class="r">calls upwards</b>' : ""}</summary>
<div><p>${esc(e.when)} <span class="dim">Fired by ${esc(e.by)} (${esc(e.fn)}).</span></p>
<div class="wide"><table><tr><th>Order</th><th>Listener</th><th>File</th><th>What it does</th></tr>${e.listeners.map((l, i) => `<tr><td>${i + 1}</td><td${l.up ? ' class="r"' : ""}>${esc(l.name)}</td><td>${code(l.file)}${l.wiredIn ? ` <span class="dim">subscribed in ${l.wiredIn}</span>` : ""}</td><td>${esc(l.does)}${l.optional ? ` (${esc(l.optional)})` : ""}${l.fires ? ` → <a href="#events" data-ev="${l.fires}">${l.fires}</a>` : ""}</td></tr>`).join("")}</table></div>
<p><b>Proposed, not decided (ADR 0018 topic I):</b> ${esc(proposal)}.</p>
<ul>${e.related.map((r) => { const f = findings.find((x) => x.id === r); return `<li><b>${r}</b>${f.sev ? " (" + f.sev + ")" : ""} ${md(f.text)}</li>`; }).join("")}</ul>
${siteList(e)}</div></details>`).join("\n")).join("\n");

  const chains = traces.map((t) => `<details class="card chain"><summary>${esc(t.title)} <span class="dim">${t.lines.length ? t.lines.length + " steps" : "nothing runs"}</span></summary><div class="wide">${t.lines.map(([d, kind, label, id]) =>
    `<p class="k-${kind}" style="padding-left:${d * 22}px">${esc(label)}${id && kind === "fire" ? ` <a href="#events" data-ev="${id}">${id}</a>` : ""}</p>`).join("")}</div></details>`).join("\n");

  const rest = sites.filter((s) => !s.object).map((s) => ({ ...s, cat: CATS.find((c) => c[2](s))[0], folder: s.file.includes("/") ? s.file.split("/")[0] + "/" : s.file }));
  const folders = [...new Set(rest.map((s) => s.folder))].map((f) => [f, rest.filter((s) => s.folder === f)]).sort((a, b) => b[1].length - a[1].length);
  const max = Math.max(...folders.map(([, list]) => Math.max(...CATS.map(([c]) => list.filter((s) => s.cat === c).length))));
  const cell = (folder, cat, n, heat) => `<td>${n ? `<button type="button" data-f="${esc(folder)}" data-c="${cat}"${heat ? ` style="--heat:${Math.round(8 + 55 * Math.sqrt(n / max))}%"` : ""}>${n}</button>` : '<span class="dim">·</span>'}</td>`;
  const counts = `<div class="wide"><table class="heat"><tr><th>Folder or file</th>${CATS.map(([, t]) => `<th>${t}</th>`).join("")}<th>All</th></tr>${folders.map(([f, list]) => `<tr><th>${esc(f)}</th>${CATS.map(([c]) => cell(f, c, list.filter((s) => s.cat === c).length, true)).join("")}${cell(f, "", list.length)}</tr>`).join("")}<tr><th>All</th>${CATS.map(([c]) => cell("", c, rest.filter((s) => s.cat === c).length)).join("")}${cell("", "", rest.length)}</tr></table></div>`;

  const n = { events: EVENTS.length, listeners: EVENTS.reduce((a, e) => a + e.listeners.length, 0), up: EVENTS.filter((e) => e.listeners.some((l) => l.up)).length, other: rest.length };
  const high = findings.filter((f) => f.sev === "H");
  const svg = diagram(esc, SVG_STYLE);
  const html = `<p><b>${n.events} application events with ${n.listeners} listeners</b>; <b class="r">${n.up} of them call upwards</b> through the event, which the layer figures do not count.
They fit in one picture. The other ${n.other} sites (user input, libraries, timers) are too many to draw and stay as counts that open into lists.</p>
<nav class="sub">${[["ev-map", "Map"], ["ev-detail", "Event detail"], ["ev-chains", "Chains by action"], ["ev-findings", "Findings"], ["ev-entry", "Entry points and other sites"]].map(([id, t]) => `<button type="button" data-go="${id}">${t}</button>`).join("")}</nav>
<h2 id="ev-map">Map</h2>
<figure><div class="scroll">${svg}</div><figcaption>Each event runs its listeners one after the other, inside the call that fires it. Red: the publisher reaches a higher layer. Dashed: subscribed only at times, or dead.</figcaption></figure>
<p><b>Before replacing any of them</b> (${high.map((f) => f.id).join(", ")}):</p><ul>${high.map((f) => `<li><b>${f.id}</b> ${md(f.text)}</li>`).join("")}</ul>
<h2 id="ev-detail">Event detail</h2>
${cards}
<h2 id="ev-chains">Chains by user action</h2>
<p>Recorded in the browser. Indentation: called or fired by the line above. A line back at the left margin was started later, from outside the app (video or timer). <code>showFrame()</code> and <code>rebuildOverlay()</code> are in <code>core/FrameViews.js</code> (<code>refresh.frame</code> and <code>refresh.overlayRebuild</code>). Video mode only. <code>focusTrackWindow</code> was subscribed during the recording and has no line of its own: it is what fires <code>axes:changed</code> inside <code>trackWindow:change</code>.</p>
${chains}
<h2 id="ev-findings">Findings</h2>
<div class="wide"><table><tr><th>ID</th><th>Severity</th><th>Finding</th><th>Evidence</th></tr>${findings.map((f) => `<tr><td>${f.id}</td><td>${f.sev}</td><td>${md(f.text)}</td><td>${md(f.ev)}</td></tr>`).join("")}</table></div>
<h2 id="ev-entry">Entry points and other sites</h2>
<p>These start call chains, or are not application events. Click a count to list its sites; the box filters by file, function, target, event or handler.</p>
${counts}
<p class="find"><label>Filter <input type="search" id="ev-q" placeholder="e.g. keydown, resize, Mouse.js"></label> <button type="button" id="ev-clear">Clear</button> <span id="ev-n" class="dim" aria-live="polite"></span></p>
<div id="ev-list"></div>`;

  const css = `nav.sub{border:0;gap:6px;margin:12px 0}nav.sub button,.find button{font:inherit;font-size:13px;color:var(--fg);background:var(--panel);border:1px solid var(--rule);border-radius:3px;padding:3px 10px;cursor:pointer}
#v-events h2,#v-events .card{scroll-margin-top:12px}#v-events h3{font-size:14px;margin:16px 0 6px;color:var(--mut)}#v-events code{font-size:.9em;overflow-wrap:anywhere}
.card{border:1px solid var(--rule);border-radius:4px;margin:0 0 6px}.card>summary{padding:6px 10px;cursor:pointer;background:var(--panel)}.card>div{padding:2px 12px 8px}.card ul{padding-left:20px;max-width:90ch}
.wide{overflow-x:auto}td.r{color:var(--red)}.sites{font-size:13px;max-width:none}.dim{color:var(--mut);font-weight:400}
.chain p{margin:0;max-width:none;white-space:nowrap;font:13px/1.75 ui-monospace,Menlo,Consolas,monospace}.k-fire{font-weight:700}.k-refresh{text-decoration:underline;text-underline-offset:3px}.k-step{color:var(--mut)}.k-listener::before{content:"\\21B3  ";color:var(--mut)}
table.heat td{text-align:center;padding:2px}table.heat button{width:100%;min-width:56px;padding:4px;font:inherit;color:var(--fg);cursor:pointer;border:1px solid transparent;border-radius:3px;background:color-mix(in srgb,var(--mut) var(--heat,0%),transparent)}table.heat button:hover,table.heat button.on{border-color:var(--fg)}
#ev-list li{font:12px/1.7 ui-monospace,Menlo,Consolas,monospace;overflow-wrap:anywhere}#ev-list ul{list-style:none;padding-left:12px;margin:4px 0}#ev-q{font:inherit;color:var(--fg);background:var(--bg);border:1px solid var(--rule);border-radius:3px;padding:3px 8px;max-width:60vw}`;

  const rows = rest.map((s) => [s.folder, s.cat, s.file, s.where, s.how, s.target, s.event, s.handler]);
  // runs in the page; `el` is the helper of the main script
  const script = `
const SITES=${JSON.stringify(rows).replace(/</g, "\\u003c")};
const q=document.getElementById("ev-q"),list=document.getElementById("ev-list"),count=document.getElementById("ev-n");let pick=null;
function listSites(){
  const words=q.value.toLowerCase().split(/\\s+/).filter(Boolean);list.replaceChildren();count.textContent="";
  if(!pick&&!words.length)return;
  const hits=SITES.filter(r=>(!pick||((!pick.f||r[0]===pick.f)&&(!pick.c||r[1]===pick.c)))&&words.every(w=>r.slice(2).join(" ").toLowerCase().includes(w)));
  const files=new Map();for(const r of hits){if(!files.has(r[2]))files.set(r[2],new Map());const m=files.get(r[2]),k=[r[3],r[4]+(r[6]?" "+r[6]:"")+(r[5]?" on "+r[5]:"")+(r[7]?"  \\u2192  "+r[7]:"")].join("\\u0000");m.set(k,(m.get(k)||0)+1)}
  count.textContent=hits.length+" sites in "+files.size+" files"+(pick?" (table selection"+(words.length?" and filter":"")+")":"");
  for(const [file,m] of files){const d=el("details"),ul=el("ul");d.className="card";d.open=files.size<=3||hits.length<=30;d.append(el("summary",file+"  ("+[...m.values()].reduce((a,b)=>a+b,0)+")"),ul);
    for(const [k,n] of m){const [where,what]=k.split("\\u0000"),li=el("li");li.append(el("strong",where),": "+what+(n>1?"  \\u00d7"+n:""));ul.append(li)}list.append(d)}
}
q.addEventListener("input",listSites);
document.getElementById("ev-clear").onclick=()=>{pick=null;q.value="";document.querySelectorAll("table.heat button.on").forEach(b=>b.classList.remove("on"));listSites()};
function openEvent(id){const c=document.getElementById("card-"+id);c.open=true;c.scrollIntoView({behavior:"smooth",block:"start"});c.querySelector("summary").focus({preventScroll:true})}
document.getElementById("v-events").addEventListener("click",e=>{
  const ev=e.target.closest("[data-ev]"),go=e.target.closest("[data-go]"),n=e.target.closest("table.heat button");
  if(ev){e.preventDefault();openEvent(ev.dataset.ev)}
  else if(go)document.getElementById(go.dataset.go).scrollIntoView({behavior:"smooth",block:"start"});
  else if(n){document.querySelectorAll("table.heat button.on").forEach(b=>b.classList.remove("on"));n.classList.add("on");pick={f:n.dataset.f,c:n.dataset.c};listSites();count.scrollIntoView({behavior:"smooth",block:"nearest"})}
});
document.getElementById("v-events").addEventListener("keydown",e=>{const ev=e.target.closest(".evlink");if(ev&&(e.key==="Enter"||e.key===" ")){e.preventDefault();openEvent(ev.dataset.ev)}});`;
  return { svg, html, css, script, stats: n };
}
module.exports = { build };
