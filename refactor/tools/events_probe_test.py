"""Event map, runtime part: the listeners jQuery holds on the app's objects, in run order, and for a few user actions
the nesting of event fires, listener runs, `refresh` calls and `onFrameChanged`.
Run (repo root): copy into refactor/tests/browser/, run pytest on it with PROBE_OUT=$PWD/refactor/analysis/11-events-trace.txt,
remove the copy.
The trace wraps functions in the page; it does not change what they do."""
import os

INSTALL = """() => {
  const objs = {videoControl, chrono, 'chrono.axes': chrono.axes, overlay, 'videoControl.videoCache': videoControl.videoCache};
  const nameOf = (o) => Object.keys(objs).find((k) => objs[k] === o);
  const short = (f) => String(f).replace(/\\/\\*[\\s\\S]*?\\*\\/|\\/\\/[^\\n]*/g, '').replace(/\\s+/g, ' ').slice(0, 90);
  const listeners = [];
  window.__trace = []; let depth = 0;
  const log = (s) => window.__trace.push('  '.repeat(depth) + s);
  const around = (label, f, self, args) => { log(label); depth++; try { return f.apply(self, args); } finally { depth--; } };
  for (const [name, o] of Object.entries(objs)) {
    const ev = jQuery._data(o, 'events') || {};
    for (const [type, list] of Object.entries(ev)) list.forEach((h, i) => {
      const f = h.handler, label = (f.name ? f.name + ': ' : '') + short(f);
      listeners.push(`${name} | ${type}${h.namespace ? '.' + h.namespace : ''} | ${i + 1} | ${label}`);
      const w = function (...a) { return around(`listener ${i + 1} of ${name} ${type}: ${label.slice(0, 60)}`, f, this, a); };
      w.guid = f.guid; h.handler = w;
    });
  }
  const trigger = jQuery.fn.trigger;
  jQuery.fn.trigger = function (e, ...a) {
    const name = this[0] && nameOf(this[0]), type = typeof e === 'string' ? e : e.type;
    if (!name || !type.includes(':')) return trigger.call(this, e, ...a);
    return around(`fire ${name} ${type}`, trigger, this, [e, ...a]);
  };
  const wrap = (o, label, m) => { const f = o[m]; o[m] = function (...a) { return around(label + m + '()', f, this, a); }; };
  for (const m of ['update', 'rebuild', 'chrono', 'chronoHeight', 'overlayRebuild', 'overlayUpdate', 'form', 'zoom', 'frame', 'selection']) wrap(refresh, 'refresh.', m);
  for (const m of ['seekFrame', 'onFrameChanged', 'hardRefresh', 'refresh']) wrap(videoControl, 'videoControl.', m);
  wrap(overlay, 'overlay.', 'hardRefresh');
  return listeners.sort();
}"""

IMAGES = """() => { const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  videoControl.videoCache.decoder.decode = async () => { const i = new Image(); i.src = png; await i.decode(); return i; }; }"""

PLOT = """() => { const m = chrono.axes.chronoGroup.node().getScreenCTM(); const r = chrono.axes.xScale.range();
  const p = new DOMPoint((r[0] + r[1]) / 2, chrono.axes.yScale.range()[1] / 2).matrixTransform(m); return [p.x, p.y]; }"""


def test_trace(ui, sample_dir):
    ui.open(hash="#video_id=1")
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.settle()
    ui.js(IMAGES)                       # headless Chromium never decodes from the detached video of the cache
    out = ["## Listeners held by jQuery (object | type | run order | handler)", ""] + ui.js(INSTALL)

    def scenario(title, action, wait=900):
        ui.js("() => { window.__trace.length = 0 }")
        action()
        ui.page.wait_for_timeout(wait)
        out.extend(["", "## " + title, ""] + ui.js("window.__trace"))

    run = lambda js: (lambda: ui.js(js))
    scenario("video loaded (the probe calls onVideoLoaded2)", run("() => { videoControl.onVideoLoaded2({}) }"), 1500)
    scenario("seekFrame(3)", run("() => { videoControl.seekFrame(3) }"), 1500)
    scenario("preview: pointer on frame 5 of the chronogram", run("() => { chrono.axes.dragTarget.emit('trackmove', {frame: 5, id: 0}) }"))
    scenario("preview: end", run("() => { chrono.axes.dragTarget.emit('trackend') }"), 1500)
    scenario("Follow button on", run("() => { $('#focusTrackWindow').trigger('click') }"))
    scenario("seekFrame(8) with Follow on", run("() => { videoControl.seekFrame(8) }"), 1500)
    scenario("Follow button off", run("() => { $('#focusTrackWindow').trigger('click') }"))
    scenario("chronogram zoom", run("() => { chrono.axes.zoom.scaleBy(chrono.axes.chronoGroup, 2) }"))
    scenario("click in the chronogram plot", lambda: ui.page.mouse.click(*ui.js(PLOT)), 1500)
    scenario("events file loaded", lambda: ui.load_events(sample_dir / "events_v2.json"), 1500)
    ui.js("() => { videoControl.seekFrame(0) }")
    ui.page.wait_for_timeout(1500)
    scenario("rectangle moving, then modified (the probe fires the fabric events)", run(
        """() => { const c = overlay.canvas1; const o = c.getObjects().find((x) => x.obs); if (!o) { window.__trace.push('no rectangle on the frame'); return; }
        c.setActiveObject(o); window.__trace.push('-- object:moving'); c.fire('object:moving', {target: o}); window.__trace.push('-- object:modified'); c.fire('object:modified', {target: o}); }"""))
    with open(os.environ["PROBE_OUT"], "w") as fh:
        fh.write("\n".join(out) + "\n")
