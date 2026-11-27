// Event map, static part: every place the page's modules fire, listen to or stop listening to an event, or defer work.
// Usage (repo root):  node refactor/tools/events_scan.js <dir holding node_modules/acorn> [out.md [sites.json]]
// sites.json: the same sites as data, for layer_diagrams.js.
// Writes (default) refactor/analysis/11-events-table.md. Parsing only, no code of the page is run.
// Not seen: listeners added by the libraries of extern/, calls through promises, dynamic method names.
const fs = require("fs"), path = require("path");
const acorn = require(path.join(path.resolve(process.argv[2]), "node_modules", "acorn"));
const ROOT = path.resolve(__dirname, "..", ".."), JS = path.join(ROOT, "labelbee/static/labelbee/js");
const OUT = process.argv[3] || path.join(ROOT, "refactor/analysis/11-events-table.md");
const SKIP = /^(extern\/|SQLiteDB\.js|DuckDB\.js|debugModules\.js)/;
const list = (d) => fs.readdirSync(path.join(JS, d), { withFileTypes: true }).flatMap((e) => {
  const f = path.posix.join(d, e.name);
  return e.isDirectory() ? list(f) : f.endsWith(".js") && !SKIP.test(f) ? [f] : [];
});
const SHORT = new Set("click change keydown keyup keypress resize submit input focus blur select dblclick mousedown mouseup mousemove mouseenter mouseleave mouseover mouseout contextmenu scroll load".split(" "));
const WIDGETS = new Set("accordion sortable draggable resizable dialog slider DataTable jsGrid modal tabs spinner".split(" "));
const DEFER = new Set("setTimeout setInterval requestAnimationFrame requestVideoFrameCallback debouncer".split(" "));
const sites = []; // {kind: listen|unlisten|fire|defer|slot, how, target, event, handler, file, where}

for (const file of list("").sort()) {
  const src = fs.readFileSync(path.join(JS, file), "utf8");
  const ast = acorn.parse(src, { ecmaVersion: "latest", sourceType: "module", allowReturnOutsideFunction: true, allowHashBang: true });
  const text = (n, max = 60) => { if (!n) return ""; const s = src.slice(n.start, n.end).replace(/\s+/g, " "); return s.length > max ? s.slice(0, max - 1) + "…" : s; };
  const isFn = (n) => n && /FunctionExpression|ArrowFunctionExpression/.test(n.type);
  const handler = (n) => (!n ? "" : isFn(n) ? "(inline)" : text(n, 50));
  const str = (n) => (n && n.type === "Literal" && typeof n.value === "string" ? n.value : n && n.type === "TemplateLiteral" && !n.expressions.length ? n.quasis[0].value.raw : null);
  const key = (k) => (k.type === "Identifier" || k.type === "PrivateIdentifier" ? k.name : String(k.value));
  // name of the function a node sits in: outermost to innermost named parts
  const nameOf = (n, parent) => {
    if (n.type === "FunctionDeclaration" || n.type === "ClassDeclaration") return n.id && n.id.name;
    if (!isFn(n) && n.type !== "ClassExpression") return null;
    if (parent.type === "VariableDeclarator") return parent.id.name;
    if (parent.type === "AssignmentExpression") return text(parent.left).replace(".prototype.", ".");
    if (parent.type === "MethodDefinition" || parent.type === "Property") return key(parent.key);
    return n.id ? n.id.name : null;
  };
  const rootOf = (n) => { while (n && (n.type === "MemberExpression" || n.type === "CallExpression")) { if (n.type === "CallExpression" && n.callee.type === "Identifier") return n.callee.name; n = n.type === "CallExpression" ? n.callee : n.object; } return n && n.name; };
  const jqTarget = (n) => { // the first $(x) of a chain, else the receiver as written
    for (let m = n; m; m = m.type === "CallExpression" ? m.callee : m.object) if (m.type === "CallExpression" && m.callee.type === "Identifier" && m.callee.name === "$") return text(m, 45);
    return text(n, 45);
  };
  const eventType = (a) => { // the event name of a trigger argument
    if (str(a) !== null) return str(a);
    if (a && a.type === "ObjectExpression") { const p = a.properties.find((q) => q.key && key(q.key) === "type"); if (p) return eventType(p.value); }
    if (a && a.type === "CallExpression" && /\.extend$/.test(text(a.callee))) return a.arguments.map(eventType).find((t) => t && !t.startsWith("<")) || "<" + text(a, 40) + ">";
    if (a && a.type === "BinaryExpression" && str(a.left) !== null) return str(a.left) + "*";
    if (a && a.type === "NewExpression") return eventType(a.arguments[0]);
    return "<" + text(a, 30) + ">";
  };

  const walk = (n, stack, parent) => {
    const nm = parent && nameOf(n, parent);
    if (nm) stack = [...stack, nm];
    const where = stack.join(" › ") || "(module top level)";
    const add = (kind, how, target, event, h) => sites.push({ kind, how, target, event, handler: h, file, where });
    if (n.type === "AssignmentExpression" && n.left.type === "MemberExpression" && !n.left.computed && /^on[a-z]+$/.test(n.left.property.name) && !(n.right.type === "Literal"))
      add("listen", "property", text(n.left.object, 45), n.left.property.name.slice(2), handler(n.right));
    if (n.type === "NewExpression" && /(Resize|Mutation|Intersection)Observer$/.test(text(n.callee))) add("listen", "observer", text(n.callee), "(observed change)", handler(n.arguments[0]));
    if (n.type === "NewExpression" && text(n.callee) === "VideoFrame")
      for (const p of (n.arguments[0] || {}).properties || []) if (key(p.key) === "callback") add("listen", "library callback", "VideoFrame", "frame changed", handler(p.value));
    if (n.type === "CallExpression") {
      const c = n.callee, a = n.arguments;
      const m = c.type === "MemberExpression" && !c.computed ? c.property.name : c.type === "Identifier" ? c.name : null;
      const recv = c.type === "MemberExpression" ? c.object : null;
      if (DEFER.has(m)) add("defer", m, "", "", handler(a[0]) + (a[1] && m.startsWith("set") ? " after " + text(a[1], 15) + " ms" : ""));
      else if (!recv) { if (m === "addEventListener" || m === "removeEventListener") add(m[0] === "a" ? "listen" : "unlisten", "DOM", "window", eventType(a[0]), handler(a[1])); }
      else if (m === "addEventListener" || m === "removeEventListener") add(m[0] === "a" ? "listen" : "unlisten", "DOM", text(recv, 45), eventType(a[0]), handler(a[1]));
      else if (m === "add" && /bag$/i.test(text(recv)) && a.length >= 3) add("listen", "ListenerBag", text(a[0], 45), eventType(a[1]), handler(a[2]));
      else if (m === "on" || m === "one" || m === "bind" || m === "off") {
        const kind = m === "off" ? "unlisten" : "listen";
        if (a[0] && a[0].type === "ObjectExpression") for (const p of a[0].properties) add(kind, m, jqTarget(recv), key(p.key), handler(p.value));
        else if (str(a[0]) !== null) { // d3 getter `x.on(type)` has one argument and no `$`
          const h = a.length > 1 ? a[a.length - 1] : null;
          if (m === "off" || h) add(kind, m, jqTarget(recv), str(a[0]) + (a.length > 2 && str(a[1]) !== null ? " [" + str(a[1]) + "]" : ""), handler(h));
        } else if (a.length === 2 && a[0].type === "Identifier") add(kind, m, jqTarget(recv), "<" + a[0].name + ">", handler(a[1]));
      } else if (m === "trigger" || m === "triggerHandler" || m === "dispatchEvent" || m === "fire") add("fire", m, jqTarget(recv), eventType(a[0]), "");
      else if (SHORT.has(m) && a.length && (isFn(a[a.length - 1]) || (rootOf(recv) === "$" && /Identifier|Member|Call/.test(a[0].type)))) add("listen", "jQuery shorthand", jqTarget(recv), m, handler(a[a.length - 1]));
      else if (SHORT.has(m) && !a.length && (/^(click|focus|blur|select|submit)$/.test(m) || rootOf(recv) === "$")) add("fire", "method ." + m + "()", jqTarget(recv), m, "");
      else if (m === "modal" && str(a[0]) !== null) add("fire", "bootstrap .modal()", jqTarget(recv), str(a[0]), "");
      if (WIDGETS.has(m) && a[0] && a[0].type === "ObjectExpression") {
        const slots = (o, pre) => { for (const p of o.properties) { if (!p.key) continue; const k = pre + key(p.key);
          if (isFn(p.value) || (p.value.type === "CallExpression" && /\.bind$/.test(text(p.value.callee, 200)))) add("slot", "widget " + m, jqTarget(recv), k, handler(p.value));
          else if (p.value.type === "ObjectExpression") slots(p.value, k + "."); } };
        slots(a[0], "");
      }
    }
    for (const k of Object.keys(n)) {
      const v = n[k];
      for (const ch of Array.isArray(v) ? v : [v]) if (ch && typeof ch.type === "string") walk(ch, stack, n);
    }
  };
  walk(ast, [], null);
}

// An app event is a "name:with-colon" event of one of the app's own objects, matched by object and name.
// Names fired with DOM or fabric meaning (the app firing `change`, `resize`) are listed apart.
const bare = (e) => e.replace(/\*$/, "").split(".")[0];
const objectOf = (s) => { // the same object under the names the sources use for it
  const t = s.target.replace(/^\$\((.*)\)$/, "$1");
  if (t === "this") return /\/VideoControl\.js$/.test(s.file) ? "videoControl" : /\/VideoCache\.js$/.test(s.file) ? "videoControl.videoCache" : "this (" + s.file + ")";
  return /^(this\.)?axes$|^chrono\.axes$/.test(t) ? "chrono.axes" : t;
};
const COLON = /^[\w-]+:[\w-]*\*?(\.[\w-]+)?$/;
const isApp = (s) => /^(trigger|on|off|one|bind)$/.test(s.how) && COLON.test(bare(s.event)) && !/canvas/.test(s.target); // fabric canvases share the object:* names
for (const s of sites) if (isApp(s)) s.object = objectOf(s);
const fired = [...new Map(sites.filter((s) => s.object && s.kind === "fire").map((s) => [s.object + " " + s.event, { object: s.object, event: s.event }])).values()]
  .sort((a, b) => (a.object + " " + a.event).localeCompare(b.object + " " + b.event));
const same = (s, f) => s.object === f.object && (f.event.endsWith("*") ? s.event.startsWith(f.event.slice(0, -1)) : bare(s.event) === f.event);
const group = (rows, cols) => { const m = new Map(); for (const r of rows) { const k = cols.map((c) => String(r[c]).replace(/\|/g, "\\|")).join(" | "); m.set(k, (m.get(k) || 0) + 1); } return [...m].map(([k, n]) => "| " + k + " | " + (n > 1 ? "×" + n : "") + " |"); };
const table = (head, rows, cols) => ["| " + head.join(" | ") + " | × |", "|" + "---|".repeat(head.length + 1), ...group(rows, cols), ""];
const code = (s) => (s ? "`" + s + "`" : "");
const fmt = sites.map((s) => ({ ...s, at: code(s.file) + " " + s.where, t: code(s.target), e: code(s.event), h: s.handler === "(inline)" ? "(inline)" : code(s.handler) }));
const out = ["# 11 Events: generated table", "", "Generated by `node refactor/tools/events_scan.js <acorn dir>`; do not edit. Reading and findings: [11-events.md](11-events.md).",
  "A `where` is the file and the chain of named functions around the site. No line numbers; ×N counts identical sites.", "", "## App events (`name:with-colon` events on the app's own objects)", ""];
const COLS = ["Where", "Written as", "Event", "Handler"], KEYS = ["at", "t", "e", "h"];
for (const f of fired) {
  out.push("### `" + f.event.replace(/\*$/, "<name>") + "` on `" + f.object + "`", "");
  const of = fmt.filter((s) => s.object && same(s, f));
  for (const [kind, title] of [["fire", "Fired by"], ["listen", "Listened by"], ["unlisten", "Removed by"]]) {
    const rows = of.filter((s) => s.kind === kind);
    if (!rows.length) { if (kind !== "unlisten") out.push(title + ": none found.", ""); continue; }
    out.push(title + ":", "", ...table(COLS, rows, KEYS));
  }
}
const orphans = fmt.filter((s) => s.object && s.kind !== "fire" && !fired.some((f) => same(s, f)));
out.push("### Listened to, but no site fires it", "", "No `trigger` of this name on this object in the scanned modules.", "", ...table(["Object", ...COLS], orphans.map((s) => ({ ...s, o: code(s.object) })), ["o", ...KEYS]));
const rest = fmt.filter((s) => !s.object);
const section = (title, note, rows) => out.push("## " + title, "", note, "", ...table(["File and function", "Mechanism", "Target", "Event", "Handler"], rows, ["at", "how", "t", "e", "h"]));
section("Events and native actions the app fires itself, other than app events", "Calls that make other listeners run.", rest.filter((s) => s.kind === "fire"));
section("Listeners on library, DOM and browser events", "Entry points: user input, media, widgets.", rest.filter((s) => s.kind === "listen"));
section("Listeners removed", "Subscriptions that change while the page runs.", rest.filter((s) => s.kind === "unlisten"));
section("Widget option callbacks", "Functions handed to a widget in its options.", rest.filter((s) => s.kind === "slot"));
out.push("## Deferred work", "", "Runs later than the code that schedules it.", "", ...table(["File and function", "Mechanism", "Runs"], fmt.filter((s) => s.kind === "defer"), ["at", "how", "h"]));
fs.writeFileSync(OUT, out.join("\n"));
if (process.argv[4]) fs.writeFileSync(process.argv[4], JSON.stringify(sites));
const count = {}; for (const s of fmt) { const k = (s.object ? "app " : "") + s.kind; count[k] = (count[k] || 0) + 1; }
console.log(count, "app events:", fired.map((f) => f.object + " " + f.event).join(", "), "| never fired:", orphans.length);
