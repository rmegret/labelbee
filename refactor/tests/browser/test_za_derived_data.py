"""Golden test of the derived data (ADR 0023 step 9b): all of `chronoState` for one fixture, under each filter and option.

Each case records two states: `pass`, what `updateChronoData` computes, and `screen`, what is left after the whole
`refreshChronogram` (empty since step 9e: the drawing step no longer computes `tagIntervals` again). Observations and tags are written as references ("F/id"). The golden file is derived_golden.json; to record it again
after a change that is meant to change it: `UPDATE_DERIVED_GOLDEN=1 pytest refactor/tests/browser/test_za_derived_data.py`
(without -n), then review the diff."""
import json
import os
import pathlib

import pytest

GOLDEN = pathlib.Path(__file__).with_name("derived_golden.json")
UPDATE = os.environ.get("UPDATE_DERIVED_GOLDEN")
MODULES = {"P": "core/PageObjects.js", "D": "chrono/ChronoData.js", "R": "chrono/ChronoRender.js",
           "S": "chrono/ChronoState.js", "A": "annotation/AnnotationStore.js"}


# ---- fixture
def _tag(frame, tag_id, hamming=0, dm=60, cy=120):
    return {"id": tag_id, "frame": frame, "c": [150, cy], "hamming": hamming, "dm": dm,
            "p": [[142, cy - 8], [158, cy - 8], [158, cy + 8], [142, cy + 8]]}


def _fixture():
    data = {}

    def obs(frame, obs_id, labels="", tag=None, x=100, **extra):
        o = {"id": obs_id, "time": frame, "frame": frame, "x": x, "y": 100, "cx": x + 24, "cy": 124,
             "width": 48, "height": 48, "angle": 0, "notes": "", "labels": labels, **extra}
        if tag:
            o["tag"] = tag
        data.setdefault(str(frame), []).append(o)

    for f in (0, 1, 2, 3, 4, 8, 9):                      # two runs of tags, labels in the second one
        obs(f, "1", "entering" if f == 9 else "", _tag(f, "1", hamming=f % 3, dm=30 + f, cy=120 - f))
    for f in range(0, 7):                                # activities mixed, one interpolated tag (hamming 1000)
        obs(f, "2", ["fanning", "pollen", "fanning,pollen", "leaving", "", "expulsion", "pollen"][f],
            _tag(f, "2", hamming=1000 if f == 3 else 1, dm=10 + 5 * f, cy=120 + f), x=200)
    for f in (10, 11, 12):                               # wrong id with the right one: a virtual interval
        obs(f, "3", "wrongid", _tag(f, "3"), newid="7")
    for f in (10, 11, 12, 13):
        obs(f, "4", "falsealarm" if f == 11 else "", _tag(f, "4", hamming=2), x=380)
    obs(4, "5", "pollen", span={"f1": 2, "f2": 20})      # manual span, no tag
    obs(18, "5", "", _tag(18, "5"))
    obs(34, "5", "leaving")                              # far from its tags
    obs(6, "F1", "")                                     # flower
    for f in (6, 7):
        obs(f, "51", "", _tag(f, "51"), x=20)            # id % 50 == 1
    return {"info": {"type": "events-multiframe", "source": "test_za_derived_data"}, "data": data}


LEGACY_TAGS = {"info": {"type": "tags-multiframe", "source": "test_za_derived_data"}, "data": {
    str(f): {"tags": [_tag(f, tag_id) for tag_id, frames in (("1", (0, 1, 2, 3)), ("9", (5, 6, 7, 20))) if f in frames]}
    for f in (0, 1, 2, 3, 5, 6, 7, 20)}}


# ---- cases: JavaScript run on the page (`c` = chrono.config) after the configuration is back to its first value
CASES = {
    "default": "",
    "hideInvalid": "c.filter.flag_hideInvalid = true",
    "restrictID": "c.filter.flag_restrictID = true; c.filter.restrictIDArray = ['1', '3', '7']",
    "excludeID": "c.filter.flag_excludeID = true; c.filter.excludeIDArray = ['1', '3']",
    "frameFilter": "c.filter.frameFilter.active = true; c.filter.frameFilter.frameMin = 3; c.filter.frameFilter.frameMax = 11",
    "hideFlowers": "c.filter.flag_hideFlowers = true",
    "useROI": "c.region.useROI = true; c.region.ROI = {left: 0, top: 0, right: 150, bottom: 300}",
    "noObsChrono": "c.chronoDisplay.showObsChrono = false",
    "noTagsChrono": "c.chronoDisplay.showTagsChrono = false",
    "idAxisModulo": "c.idMap.idAxisMap = (id) => String(Number(id) % 2)",
}

# cases that set the fields of the Tags panel (read by `refreshTagsParameters`)
FIELD_CASES = {
    "tagsMinLength2": {"#tagsIntervalFilterMinLength": "2"},
    "tagsMinDM30": {"#tagsMinDM": "30"},
    "tagsSampleCustom": {"#tagsSampleFilter": "return tag.hamming < 2"},
    "tagsIntervalCustom": {"#tagsIntervalFilter": "return interval.begin > 5"},
}

DUMP_JS = r"""
  const S_ = S.chronoState;
  const obsRef = new Map();
  for (const [obs, F, id] of A.events.observations()) obsRef.set(obs, F + '/' + id);
  const ref = (v) => {
    if (v === undefined) return '(undefined)';
    if (typeof v === 'number' && !isFinite(v)) return String(v);
    if (v === null || typeof v !== 'object') return v;
    if (obsRef.has(v)) return 'obs ' + obsRef.get(v);
    if (v.p && v.c && v.id !== undefined) return 'tag ' + v.frame + '/' + v.id;
    if (Array.isArray(v)) return v.map(ref);
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, ref(v[k])]));
  };
  const row = (v) => JSON.stringify(ref(v));
  const out = {};
  for (const k of Object.keys(S_)) {
    const v = S_[k];
    if (k === 'tagMode') out[k] = [v];
    else if (k === 'ttags') out[k] = Object.keys(v).map((id) => id + ': ' + Object.keys(v[id]).join(' '));
    else if (k === 'allTagsID') out[k] = [row(v)];
    else if (k.endsWith('GroupById')) out[k] = Object.keys(v).map((id) => id + ': ' + v[id].map((o) => o.frame).join(' '));
    else out[k] = Array.from(v, row);
  }
  return out;
"""


def _dump(ui):
    return ui.mods(MODULES, "(() => {" + DUMP_JS + "})()")


def _open(ui, tmp_name="derived_events.json"):
    ui.open()
    ui.load_events(ui.write(tmp_name, _fixture()))
    ui.wait_tracks()
    ui.settle()


def _state(ui, setup):
    """`setup` applied to the first configuration, then the two states."""
    ui.mods(MODULES, """(() => {
      const c = P.chrono.config;
      if (!window.__config) window.__config = {filter: structuredClone(c.filter), region: structuredClone(c.region),
                                              display: structuredClone(c.chronoDisplay), axis: c.idMap.idAxisMap};
      const first = window.__config;
      c.filter = structuredClone(first.filter); c.region = structuredClone(first.region);
      c.chronoDisplay = structuredClone(first.display); c.idMap.idAxisMap = first.axis;
      new Function('c', arg)(c);
      D.refreshTagsParameters();
      D.updateChronoData();
    })()""", setup)
    computed = _dump(ui)
    ui.mod("chrono/ChronoRender.js", "M.refreshChronogram()")
    drawn = _dump(ui)
    return {"pass": computed, "screen": {k: v for k, v in drawn.items() if v != computed[k]}}


def _check(name, got):
    golden = json.loads(GOLDEN.read_text()) if GOLDEN.exists() else {}
    if UPDATE:
        golden[name] = got
        GOLDEN.write_text(json.dumps(golden, indent=1, sort_keys=True) + "\n")
        return
    want = golden[name]
    for state in ("pass", "screen"):
        assert sorted(got[state]) == sorted(want[state]), f"{name} / {state}: lists that differ from the pass"
        for key in want[state]:
            assert got[state][key] == want[state][key], f"{name} / {state} / {key}"


@pytest.mark.parametrize("name", list(CASES))
def test_za_config_case(ui, name):
    _open(ui)
    _check(name, _state(ui, CASES[name]))


@pytest.mark.parametrize("name", list(FIELD_CASES))
def test_za_tag_field_case(ui, name):
    _open(ui)
    if name == "tagsMinDM30":                             # the DM filter acts only when the loaded Tags have a DM
        ui.load_tags(ui.write("derived_tags.json", LEGACY_TAGS))
    for selector, value in FIELD_CASES[name].items():
        ui.js("([s, v]) => { $(s).val(v); }", [selector, value])
    _check(name, _state(ui, ""))


# filters that are not read from `chrono.config` or a field at each pass: a function replaces them
FUNCTION_CASES = {
    "tagsHamming0": "D.chronoFilter('H0')",
    "tagsROI": "P.chrono.config.region.useROI = true; P.chrono.config.region.ROI = {left: 0, top: 0, right: 300, bottom: 118}; D.ROIChanged()",
    "tagsExcludeRects": "P.chrono.config.region.useExcludeRects = true; "
                        "P.chrono.config.region.excludeRects = [{cx: 150, cy: 120, w: 10, h: 3}]; D.excludeRectsChanged()",
}


@pytest.mark.parametrize("name", list(FUNCTION_CASES))
def test_za_filter_function_case(ui, name):
    _open(ui)
    ui.mods(MODULES, "(() => { " + FUNCTION_CASES[name] + " })()")
    _check(name, _state(ui, ""))


def test_za_legacy_tag_mode(ui):
    """`tagMode` 'Tags' reads the raw tags of the video (set from the console and the tests only)."""
    _open(ui)
    ui.load_tags(ui.write("derived_tags.json", LEGACY_TAGS))
    ui.mod("chrono/ChronoState.js", "M.chronoState.tagMode = 'Tags'")
    _check("legacyTags", _state(ui, ""))


def test_za_redraw_keeps_the_derived_data(ui):
    """The screen holds the result of the pass: a refresh then a zoom keep the labels, the virtual interval of the wrong ID
    and the hidden invalid intervals (Drv1), so "next unlabeled tag" (console only, DEBT-843) skips the labelled ones."""
    _open(ui)
    show = """S.chronoState.tagIntervals.map((i) => [i.id, i.begin, !!i.labeling.labeled, !!i.virtual])"""
    ui.mods(MODULES, "(() => { R.refreshChronogram(); P.chrono.axes.xdomain([0, 15]) })()")
    shown = ui.mods(MODULES, show)
    assert ["7", 10, True, True] in shown                  # virtual interval of the wrong ID 3 (newid 7)
    assert ["3", 10, True, False] in shown
    assert ["2", 0, True, False] in shown
    assert ["51", 6, True, False] in shown

    assert all(i[2] for i in shown)                        # every tag of the fixture has an observation near it
    ui.js("() => { chrono.nav.setSeekMode('freetag'); if (!chrono.config.seek.flag_autoEventMode) chrono.nav.toggleAutoEvent() }")
    ui.goto_frame(0)
    ui.js("() => { selection.select(0, '1'); refresh.selection() }")
    ui.settle()
    ui.js("() => chrono.nav.gotoNextEvent()")
    ui.settle()
    assert ui.js("() => videoControl.getCurrentFrame()") == 0    # so there is no unlabelled tag to go to

    ui.mods(MODULES, "(() => { P.chrono.config.filter.flag_hideInvalid = true; R.refreshChronogram() })()")
    hidden = ui.mods(MODULES, show)
    assert not [i for i in hidden if i[0] in ("3", "7")]   # the wrong ID and its virtual interval
    assert [i for i in hidden if i[0] == "2"]
