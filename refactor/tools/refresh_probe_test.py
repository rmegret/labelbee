"""Refresh graph, runtime part (analysis/12): for one trigger of each kind, the redraws that `refreshLog` records
(nested) and how often each ran; then a check of what a chronogram refresh leaves in `chronoState.tagIntervals`.
Only entry points wrapped with `instrument` are logged (the parts of `updateChrono` are not, nor `refreshFromSelection`).
Run (repo root): copy into refactor/tests/browser/, run pytest on it with PROBE_OUT=$PWD/refactor/analysis/12-refresh-trace.txt,
remove the copy. It reads the page; the last part adds a tag and a label to one observation.
(`falsealarm` stays False there: `updateTagsLabels` keeps the flags of the last observation of that ID within 20 frames.)"""
import collections
import os

# [ID of the trigger in analysis/12, title, JS that fires it, wait in ms]
SCENARIOS = [
    ("T1", "frame: seekFrame(3)", "videoControl.seekFrame(3)", 1500),
    ("T2", "selection: refresh.selection() after selection.select", "selection.select(videoControl.getCurrentFrame(), '2'); refresh.selection()", 900),
    ("T3", "annotation, field: refresh.update()", "refresh.update()", 900),
    ("T4", "annotation, set: refresh.rebuild()", "refresh.rebuild()", 900),
    ("T5", "chronogram filter: hide-invalid button, second click logged", "chrono.idFilter.toggleHideInvalid(); refreshLog.clear(); chrono.idFilter.toggleHideInvalid()", 900),
    ("T6", "tag filter: chrono.tags.onParamsChanged()", "chrono.tags.onParamsChanged()", 900),
    ("T7", "overlay option: onShowTagsChanged()", "overlay.opts.onShowTagsChanged()", 900),
    ("T8", "overlay pan: canvasTransformPan(5, 5)", "overlay.canvasTransformPan(5, 5)", 900),
    ("T9", "chronogram view: zoom x2", "chrono.axes.zoom.scaleBy(chrono.axes.chronoGroup, 2)", 900),
    ("T10", "layout: row height refresh.chronoHeight()", "refresh.chronoHeight()", 900),
]

IMAGES = """() => { const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  videoControl.videoCache.decoder.decode = async () => { const i = new Image(); i.src = png; await i.decode(); return i; }; }"""


def test_refresh_graph(ui, sample_dir):
    ui.open(hash="#video_id=1")
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.open_panel("Annotations")
    ui.open_subpanel("Labels")
    ui.settle()
    ui.js(IMAGES)  # headless Chromium never decodes from the detached video of the cache
    out = ["# Redraws per trigger, from `refreshLog` (`a(b)`: a called b; `xN`: N identical siblings)"]

    def run(title, js, wait):
        ui.js("() => { refreshLog.clear() }")
        ui.js("() => { " + js + " }")
        ui.page.wait_for_timeout(wait)
        names = collections.Counter(ui.js("() => refreshLog.filter(e => e.phase !== 'store').map(e => e.what)"))
        twice = ", ".join(f"{n} x{c}" for n, c in sorted(names.items()) if c > 1 and n)
        out.extend(["", "## " + title, "", ui.js("() => refreshLog.tree()"), "ran more than once: " + (twice or "none")])

    for ident, title, js, wait in SCENARIOS:
        run(f"{ident} {title}", js, wait)
    ui.js("() => { refreshLog.clear() }")
    ui.load_events(sample_dir / "events_v2.json")
    ui.page.wait_for_timeout(1500)
    names = collections.Counter(ui.js("() => refreshLog.filter(e => e.phase !== 'store').map(e => e.what)"))
    out.extend(["", "## T11 events file loaded", "", ui.js("() => refreshLog.tree()"),
                "ran more than once: " + ", ".join(f"{n} x{c}" for n, c in sorted(names.items()) if c > 1 and n)])

    ui.js("() => { refreshLog.clear() }")
    ui.mod("chrono/ChronoData.js", "M.ROIChanged()")
    ui.page.wait_for_timeout(900)
    names = collections.Counter(ui.js("() => refreshLog.filter(e => e.phase !== 'store').map(e => e.what)"))
    out.extend(["", "## T12 region of interest changed: ROIChanged()", "", ui.js("() => refreshLog.tree()"),
                "ran more than once: " + ", ".join(f"{n} x{c}" for n, c in sorted(names.items()) if c > 1 and n)])

    # What stays in tagIntervals: one observation gets a tag and the label falsealarm
    ui.js("() => { videoControl.seekFrame(0) }")
    ui.page.wait_for_timeout(1500)
    ui.js("""() => { events.update(0, '1', {labels: 'falsealarm', tag: {id: 1, frame: 0, c: [84, 104], hamming: 0, dm: 50,
            p: [[74, 94], [94, 94], [94, 114], [74, 114]]}}); }""")
    show = "M.chronoState.tagIntervals.map(i => ({id: i.id, begin: i.begin, labeled: i.labeling.labeled, falsealarm: i.labeling.falsealarm}))"
    out.extend(["", "## tagIntervals after a chronogram refresh (observation 1 of frame 0: tagged, labelled falsealarm)"])
    for hide in (False, True):
        ui.js("() => { refresh.chrono() }" if not hide else "() => { chrono.idFilter.toggleHideInvalid() }")
        ui.page.wait_for_timeout(900)
        out.append(f"after refreshChronogram, hide invalid {hide}: " + str(ui.mod("chrono/ChronoState.js", show)))
    ui.js("() => { refreshLog.clear() }")
    after = ui.mods({"S": "chrono/ChronoState.js", "D": "chrono/ChronoData.js"},
                    "(D.updateChronoData(), S.chronoState.tagIntervals.map(i => ({id: i.id, labeled: i.labeling.labeled, falsealarm: i.labeling.falsealarm})))")
    out.append("right after updateChronoData alone, hide invalid True: " + str(after))

    with open(os.environ["PROBE_OUT"], "w") as fh:
        fh.write("\n".join(out) + "\n")
