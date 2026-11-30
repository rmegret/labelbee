"""The names the labelbee page holds on `window` (ADR 0017, slice 8 step 16k; refactor/analysis/09-globals.md).

A new global fails this test: an explicit `window.x = ...`, or an assignment to an undeclared name (in code that runs here:
page load, then events and tags loaded; the modules are strict, so such a write throws there, but not in a classic script
or an inline handler). Add a name below only for a singleton, a handler namespace or a debug global (the ADR's policy).
"""
import re

# singletons and namespaces the inline handlers of the page name
HANDLER = {
    "chrono", "editor", "fileIO", "fromServerDialog", "labelForm", "labelListDialog", "labelListFromServerDialog",
    "overlay", "page", "pickEventsCSVDialog", "refresh", "videoCacheStatus", "videoControl", "videoManager",
    "videoToolbar", "zoomOverlay",
}
DEBUG = {"debug_modules", "installDebugGlobals", "logging", "refreshLog"}
# set by the third-party scripts of js/extern/ (an upgrade of one of them may change this list)
LIBRARY = {"$", "$jscomp", "$jscomp$lookupPolyfilledValue", "DataTable", "FrameRates", "LRUCache", "PerspT",
           "ResizeSensor", "d3", "fabric", "jQuery", "jsGrid", "numeric"}
LIBRARY_RANDOM = re.compile(r"^jQuery\d+$")  # jQuery's expando, a new name at each load

OWN_NAMES_JS = """(() => {
  const frame = document.createElement('iframe'); document.body.appendChild(frame);
  const blank = new Set(Object.getOwnPropertyNames(frame.contentWindow)); frame.remove();
  return Object.getOwnPropertyNames(window).filter((n) => !blank.has(n)) })()"""


def test_y1_no_unexpected_global(ui, sample_dir):
    ui.open(hash="#video_id=1")
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.load_tags(sample_dir / "tags_v2.json")
    ui.page.wait_for_timeout(300)
    names = {n for n in ui.page.evaluate(OWN_NAMES_JS)
             if not n.startswith("__dirty") and not LIBRARY_RANDOM.match(n)}  # `__dirty*`: the test harness
    assert sorted(names - HANDLER - DEBUG - LIBRARY) == [], "new global(s) on window"
    assert sorted((HANDLER | DEBUG) - names) == [], "gone: remove from the lists above"
