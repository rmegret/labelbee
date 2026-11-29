"""Items A10 to A12 of tests/CHECKLIST.md: zoom view, tags, parts and the notes box."""
import json

import pytest


ZOOM_SIGNATURE = """() => { const c = document.getElementById('zoom'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let h = 0; for (let i = 0; i < d.length; i += 4 * 13) h = (h * 31 + d[i] + 7 * d[i + 1] + 13 * d[i + 2]) % 1000003;
  const s = new Set(); for (let i = 0; i < d.length; i += 4 * 97) s.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]);
  return {hash: h, colours: s.size}; }"""


def test_a10_zoom_view_shows_the_video_and_follows_the_selection(ui, sample_dir):
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.open_panel("Zoom")
    assert ui.page.is_checked("#checkboxShowZoom")
    first = ui.js(ZOOM_SIGNATURE)
    assert first["colours"] > 5                                       # not blank
    ui.open_panel("Annotations")
    ui.click_box("1")                                                 # the zoom view centres on the selected observation
    ui.wait_js("(h) => { const c = document.getElementById('zoom'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; "
                              "let x = 0; for (let i = 0; i < d.length; i += 4 * 13) x = (x * 31 + d[i] + 7 * d[i + 1] + 13 * d[i + 2]) % 1000003; return x !== h; }",
                              arg=first["hash"])


def test_a10_a_tags_file_attaches_its_tags_to_the_observations_with_the_same_id(ui, sample_dir):
    """The separate tag file is obsolescent (DEC-006) but still works in the default 'Tracks' mode: at every refresh
    `augmentTrackWithTag` (ChronoControl.js) copies each tag of the file onto the observation with the same id and
    frame, and the chronogram counts it. Since ADR 0009 (Q34) the refresh no longer calls it: loading the file attaches
    nothing by itself, the function is a console one-shot. A tag whose id matches no observation attaches to nothing."""
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")                       # observation ids 1 and 2, id 1 at frame 0
    ui.wait_tracks()
    tag = {"id": 1, "dm": 60, "c": [84, 104], "hamming": 0, "goodness": 45.5, "p": [[70, 90], [98, 90], [98, 118], [70, 118]]}
    ui.load_tags(ui.write("tags_same_id.json", {"0": {"tags": [tag]}}))
    ui.wait_js("Object.keys(AnnotationStore.getTags()).length > 0")
    ui.page.wait_for_timeout(300)
    assert "tag" not in ui.tracks()["0"]["1"]                          # the refresh does not write the store
    ui.mod("chrono/ChronoData.js", "M.augmentTrackWithTag()"); ui.js("chrono.refresh()")
    assert ui.tracks()["0"]["1"]["tag"]["dm"] == 60
    assert ui.mod("chrono/ChronoState.js", "M.chronoState.tagMode") == "Tracks"
    ui.wait_js("/\\b1 tags/.test(document.body.innerText)")
    assert ui.mod("chrono/ChronoState.js", "Object.keys(M.chronoState.ttags)") == ["1"]


def test_a10_current_tag_reads_the_tag_of_the_observation_or_the_raw_tags_by_tag_mode(ui, sample_dir):
    """`getCurrentTag()` (SelectionControl.js, through `getTag(frame, id)`): the tag stored in the observation in the 'Tracks'
    mode, the raw tag of the video in the 'Tags' mode."""
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    tag = {"id": 1, "dm": 60, "c": [84, 104], "hamming": 0, "goodness": 45.5, "p": [[70, 90], [98, 90], [98, 118], [70, 118]]}
    ui.load_tags(ui.write("tags_get_tag.json", {"0": {"tags": [tag]}}))
    ui.wait_js("Object.keys(AnnotationStore.getTags()).length > 0")
    ui.mod("chrono/ChronoData.js", "M.augmentTrackWithTag()")
    ui.js("selection.select(0, 1)")
    assert ui.mod("SelectionControl.js", "M.getCurrentTag().dm") == 60
    ui.js("selection.select(0, 99)")
    assert ui.mod("SelectionControl.js", "M.getCurrentTag()") is None
    ui.js("selection.select(0, 1)")
    ui.mod("chrono/ChronoState.js", "M.chronoState.tagMode = 'Tags'")
    assert ui.mod("SelectionControl.js", "M.getCurrentTag().c") == [84, 104]
    ui.js("selection.select(0, 99)")
    assert ui.mod("SelectionControl.js", "M.getCurrentTag()") is None


def test_a10_a_tag_with_no_matching_observation_is_stored_but_attaches_to_nothing(ui, sample_dir):
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.load_tags(sample_dir / "tags_v2.json")                           # tag ids 5 and 6: no observation has them
    ui.wait_js("Object.keys(AnnotationStore.getTags()).length > 0")
    ui.page.wait_for_timeout(300)
    assert list(ui.tags()) == ["0", "4"]
    assert all("tag" not in o for frame in ui.tracks().values() for o in frame.values())
    assert ui.mod("chrono/ChronoState.js", "Object.keys(M.chronoState.ttags).length") == 0


def test_a10_the_standalone_tags_display_is_only_reachable_from_the_console(ui, sample_dir):
    """`tagMode` is 'Tracks' in chrono/ChronoData.js and nothing in the page changes it: the display of the Tags structure
    itself (tagMode == 'Tags', legacy) is reachable only by switching the mode in the console, which is what this does."""
    ui.open()
    ui.load_tags(sample_dir / "tags_v2.json")
    ui.wait_js("Object.keys(AnnotationStore.getTags()).length > 0")
    assert ui.mod("chrono/ChronoState.js", "M.chronoState.tagMode") == "Tracks"
    ui.mod("chrono/ChronoState.js", "M.chronoState.tagMode = 'Tags'")
    ui.js("chrono.refresh()")
    ui.wait_mod("chrono/ChronoState.js", "Object.keys(M.chronoState.ttags).sort().join() === '5,6'")
    ui.wait_js("/\\b3 tags/.test(document.body.innerText)")   # the 3 tag detections of the file


def test_a10_tag_filters_are_rebuilt_from_the_buttons_and_the_inputs_of_the_tags_panel(ui, sample_dir):
    """`chronoFilter` (Hamming buttons) and `refreshTagsParameters` (interval length) rebuild the filters
    `chrono.filters.sample` and `chrono.filters.interval` that the chronogram data and the overlay call (chrono/ChronoData.js)."""
    ui.open()
    ui.js("window.t0 = {c: [1, 1], hamming: 0, dm: 60}; window.t2 = {c: [1, 1], hamming: 2, dm: 30}")
    assert ui.js("chrono.filters.sample(t0) && chrono.filters.sample(t2)") is True
    ui.js("chrono.tags.setHammingFilter('H0')")
    assert ui.js("[chrono.filters.sample(t0), chrono.filters.sample(t2)]") == [True, False]
    ui.js("chrono.tags.setHammingFilter('H2')")
    assert ui.js("[chrono.filters.sample(t0), chrono.filters.sample(t2)]") == [True, True]
    ui.js("chrono.tags.setHammingFilter('Hall'); $('#tagsIntervalFilterMinLength').val(5); chrono.tags.onParamsChanged()")
    assert ui.js("[chrono.filters.interval({begin: 0, end: 3}), chrono.filters.interval({begin: 0, end: 9})]") == [False, True]


def test_a10_track_window_follows_its_inputs_triggers_its_event_and_the_follow_lock(ui, sample_dir):
    """The track window (`chrono.config.trackWindow`, chrono/ChronoControlInteraction.js): the inputs set the range and the direction,
    `scaleTrackWindow` rescales it, each change triggers `trackWindow:change` on `$(chrono)`, and "Follow" focuses the chronogram."""
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    assert ui.js("({...chrono.config.trackWindow})") == {"trackWindowRange": 10, "trackWindowDirection": "Backward", "trackWindowForward": 0, "trackWindowBackward": 10}
    ui.js("window.nChange = 0; $(chrono).on('trackWindow:change', () => window.nChange++)")
    ui.js("$('#selectboxTrackDir').val('Bidirectional'); $('#trackWindow').val(20); chrono.trackWindow.onChanged()")
    assert ui.js("({...chrono.config.trackWindow})") == {"trackWindowRange": 20, "trackWindowDirection": "Bidirectional", "trackWindowForward": 20, "trackWindowBackward": 20}
    assert ui.js("nChange") >= 1
    ui.js("chrono.trackWindow.scale(0.5)")
    assert ui.js("[chrono.config.trackWindow.trackWindowRange, $('#trackWindow').val()]") == [10, "10"]
    ui.js("chrono.trackWindow.toggleFollow()")
    assert ui.js("$('#focusTrackWindow').hasClass('active')") is True
    f = ui.js("videoControl.currentFrame")
    lo, hi = ui.js("chrono.axes.xScale.domain()")                          # the window plus a margin
    assert f - 12 <= lo <= f - 10 and f + 10 <= hi <= f + 12
    ui.js("chrono.view.focusVideo()")
    assert ui.js("$('#focusTrackWindow').hasClass('active')") is False


def test_a10_roi_and_exclude_rects_switch_the_tag_filters_and_the_exclude_rects_are_edited_by_the_buttons(ui, sample_dir):
    """The region filters (`chrono.config.region`, buttons in chrono/ChronoControlInteraction.js, filters
    in chrono/ChronoData.js): "Apply" of the ROI switches `chrono.filters.roi`, the text input sets the ROI, and the exclude-rect
    buttons select and delete rects that `chrono.filters.excludeRects` rejects."""
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.js("window.tIn = {c: [50, 50]}; window.tOut = {c: [500, 500]}")
    assert ui.js("$('#ROI').val()") == "175,250,2305,1240"
    assert ui.js("chrono.filters.roi(tOut)") is True                      # off: everything passes
    ui.js("$('#ROI').val('0,0,100,100'); chrono.roi.onTextChanged()")
    ui.js("$('#useROI').click()")
    assert ui.js("chrono.config.region.useROI") is True
    assert ui.js("[chrono.filters.roi(tIn), chrono.filters.roi(tOut)]") == [True, False]
    ui.js("$('#useROI').click()")
    assert ui.js("chrono.filters.roi(tOut)") is True
    ui.js("chrono.config.region.excludeRects = [{cx: 500, cy: 500, w: 20, h: 20}]")
    ui.js("$('#useExcludeRects').click()")
    assert ui.js("[chrono.filters.excludeRects(tIn), chrono.filters.excludeRects(tOut)]") == [True, False]
    ui.js("chrono.excludeRects.selectNext()")
    assert ui.js("chrono.config.region.excludeRectSelection") == 0
    ui.js("$('#excludeRectDeleteButton').click()")
    assert ui.js("[chrono.config.region.excludeRects.length, chrono.config.region.excludeRectSelection]") == [0, -1]


def test_a10_overlay_options_toggle_and_sync_their_buttons_and_the_display_flags(ui, sample_dir):
    """`overlay.opts` is an `OverlayOptions` (overlay/OverlayOptions.js): the buttons flip the option and its `active` class, the
    angle switch and the show checkboxes are fields (no page global), the tag marker select follows `opts.tagMarker`."""
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    assert ui.js("overlay.opts.constructor.name") == "OverlayOptions"
    assert ui.js("[typeof onShowObsChanged, typeof onOverlayParamsChanged, typeof overlay.optsClick]") == ["undefined"] * 3
    assert ui.js("[overlay.opts.showSpan, $('.overlayOpts-showSpan').hasClass('active')]") == [False, False]
    ui.js("overlay.opts.toggle('showSpan')")
    assert ui.js("[overlay.opts.showSpan, $('.overlayOpts-showSpan').hasClass('active')]") == [True, True]
    ui.js("""$('#overlayOpts-ID_dotRadius').val('7'); $('#overlayOpts-ID_fontSize').val('33'); $('#overlayOpts-ID_color').val('red')
             $('#overlayOpts-ID_offsetType').val('top'); $('#overlayOpts-label_offsetType').val('center'); overlay.opts.onParamsChanged()""")
    assert ui.js("[7, 33, 'red', 'top', 'center'].join() == [overlay.opts.ID_dotRadius, overlay.opts.ID_fontSize, overlay.opts.ID_color, overlay.opts.ID_offsetType, overlay.opts.label_offsetType].join()") is True
    assert ui.js("$('#showSelectedTagsTracks').prop('checked') === overlay.opts.showSelectedTagsTracks") is True
    ui.js("overlay.opts.onClickDisableAngle()")
    assert ui.js("[overlay.opts.angleEnabled, $('.guiAngle-disableAngle').hasClass('active')]") == [False, True]
    ui.js("$('#showTags').prop('checked', false); overlay.opts.onShowTagsChanged()")
    assert ui.js("overlay.opts.showTags") is False
    ui.js("$('#showObsTracks').prop('checked', false); overlay.opts.onShowObsChanged()")
    assert ui.js("[overlay.opts.showObs, overlay.opts.showObsTracks]") == [True, False]
    ui.js("$('#selectboxTagMarker').val('cross'); overlay.opts.selectboxTagMarkerChanged()")
    assert ui.js("overlay.opts.tagMarker") == "cross"
    assert ui.js("$('#selectboxTagMarker option').length") == 3


def test_a11_parts_of_a_tracks_csv_and_the_show_on_video_toggle(ui):
    ui.open()
    ui.open_subpanel("Server storage")
    ui.prompt_answers.append("/data/sample/tracks.csv")
    ui.page.click("a[onclick*='fileIO.loadTracksFromURI']")
    ui.close_load_success("Tracks loaded from /data/sample/tracks.csv")
    assert [p["label"] for p in ui.tracks()["0"]["1"]["parts"]] == ["head", "neck", "thorax", "tail"]
    ui.open_subpanel("Parts labeling")
    before = ui.js("zoomOverlay.flagShowParts")
    ui.page.click("#buttonShowParts")
    assert ui.js("zoomOverlay.flagShowParts") is (not before)
    ui.page.click("#buttonShowParts")
    assert ui.js("zoomOverlay.flagShowParts") is before


def test_a12_notes_typed_in_the_page_are_saved_in_the_file(ui, sample_dir):
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.open_panel("I/O")
    ui.open_subpanel("Events info")
    ui.page.fill("#events-notes", "checked by the browser tests")
    assert ui.tracks_info()["notes"] == "checked by the browser tests"
    assert ui.save_events_v2()["info"]["notes"] == "checked by the browser tests"


def test_a12_notes_field_follows_a_load_and_an_erase(ui, sample_dir):
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.open_panel("I/O")
    ui.open_subpanel("Events info")
    assert ui.page.input_value("#events-notes") == "two synthetic bees"
    ui.js("() => { refreshLog.clear() }")
    ui.mod("commands/Load.js", "M.loadTracks([])")                          # what the erase button does once confirmed
    assert ui.page.input_value("#events-notes") == ""
    assert "refresh.notes" in ui.js("() => refreshLog.map(e => e.what)")



PANELS = """() => ({box: overlay.getActiveRect() ? String(overlay.getActiveRect().id) : null, key: selection.getKey(),
  delete_on: !$('#deleteButton').hasClass('disabled'), annotate_on: !$('#newRectForCurrentTag').hasClass('disabled'),
  selectID: $('#selectID').val(), I: $('#I').val()})"""


def _background_click(ui, key=None, move=0):
    ui.settle()
    r = ui.canvas_rect()
    x, y = r["x"] + 0.1 * r["w"], r["y"] + 0.9 * r["h"]
    if key:
        ui.page.keyboard.down(key)
    ui.page.mouse.move(x, y)
    ui.page.mouse.down()
    if move:
        ui.page.mouse.move(x + move, y, steps=3)
    ui.page.mouse.up()
    if key:
        ui.page.keyboard.up(key)
    ui.settle(500)


def test_a13_buttons_and_id_fields_follow_the_selected_annotation(ui, sample_dir):
    """ADR 0019 Ez2: Delete and Annotate and the two ID fields after each way to select and deselect."""
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.open_panel("Annotations")
    selected = {"box": "1", "key": {"frame": 0, "id": "1"}, "delete_on": True, "annotate_on": False, "selectID": "1", "I": "1"}
    nothing = {"box": None, "key": None, "delete_on": False, "annotate_on": False, "selectID": "", "I": ""}
    assert ui.js(PANELS) == nothing
    ui.click_box("1")
    ui.settle(300)
    assert ui.js(PANELS) == selected
    _background_click(ui)                                 # a plain click on the background deselects
    assert ui.js(PANELS) == nothing
    ui.click_box("1")                                     # the same box again: the buttons come back
    ui.settle(300)
    assert ui.js(PANELS) == selected
    _background_click(ui, "Alt", move=15)                 # a pan keeps the selection and its box
    assert ui.js(PANELS) == selected
    ui.goto_frame(2)                                      # no box of that ID on the frame: the ID stays, currID empties
    ui.settle(500)
    assert ui.js(PANELS) == {"box": None, "key": None, "delete_on": False, "annotate_on": True, "selectID": "1", "I": ""}
    ui.goto_frame(0)
    ui.settle(500)
    assert ui.js(PANELS) == selected
    ui.js("$('#selectID').val('no-such-id').trigger('change')")      # the field is in a closed panel
    ui.settle(500)
    assert ui.js(PANELS) == {"box": None, "key": None, "delete_on": False, "annotate_on": True, "selectID": "no-such-id", "I": ""}
    ui.js("$('#selectID').val('1').trigger('change')")      # the field is in a closed panel
    ui.settle(500)
    assert ui.js(PANELS) == selected
    ui.page.click("#deleteButton")
    ui.wait_js("!(events.toObject()['0'] || {})['1']")
    ui.settle(500)
    assert ui.js(PANELS) == {"box": None, "key": None, "delete_on": False, "annotate_on": True, "selectID": "1", "I": ""}


def test_a14_form_and_delete_while_a_box_is_drawn_or_dragged(ui, sample_dir):
    """ADR 0019 Ez2: the box being drawn or dragged is the selected annotation, with its live geometry; Delete needs a stored one."""
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.open_panel("Annotations")
    width = "Number($('#W').text().split(': ')[1])"
    r = ui.canvas_rect()
    n = ui.n_observations()
    ui.settle()
    ui.page.keyboard.down("Control")
    ui.page.mouse.move(r["x"] + 0.65 * r["w"], r["y"] + 0.65 * r["h"])
    ui.page.mouse.down()
    ui.page.mouse.move(r["x"] + 0.75 * r["w"], r["y"] + 0.75 * r["h"], steps=4)
    ui.settle(300)
    first = ui.js(width)
    assert ui.js(PANELS)["delete_on"] is False and ui.js(PANELS)["I"] != ""
    ui.page.keyboard.press("Delete")                      # nothing stored to delete
    ui.page.mouse.move(r["x"] + 0.85 * r["w"], r["y"] + 0.85 * r["h"], steps=4)
    ui.settle(300)
    assert ui.js(width) > first                           # the form follows the draft
    assert ui.n_observations() == n
    ui.page.mouse.up()
    ui.page.keyboard.up("Control")
    ui.wait_js("(n) => Object.values(events.toObject()).reduce((a, f) => a + Object.keys(f || {}).length, 0) === n + 1", arg=n)
    ui.settle(500)
    assert ui.js(PANELS)["delete_on"] is True
    obs = ui.tracks()["0"][str(ui.selected_id())]
    assert ui.js(width) == pytest.approx(obs["width"], abs=1.0)
    x_text = ui.js("$('#X').text()")
    p = ui.box_center(str(ui.selected_id()))
    ui.page.mouse.move(p["x"], p["y"])
    ui.page.mouse.down()
    ui.page.mouse.move(p["x"] + 30, p["y"], steps=5)
    ui.settle(300)
    assert ui.js("$('#X').text()") != x_text              # live while dragged
    assert ui.tracks()["0"][str(ui.selected_id())]["x"] == obs["x"]
    ui.page.mouse.up()


def test_a15_a_region_change_redraws_once(ui, sample_dir):
    ui.open(hash="#video_id=1")
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.settle()
    for change in ("ROIChanged", "excludeRectsChanged"):
        ui.js("() => { refreshLog.clear() }")
        ui.mod("chrono/ChronoData.js", f"M.{change}()")
        ui.settle()
        names = ui.js("() => refreshLog.map(e => e.what)")
        assert names.count("refreshChronogram") == 1 and names.count("VideoControl.refresh") == 1, names


REGION = """() => { const r = chrono.config.region; const on = id => $('#' + id).hasClass('active');
  return {roi: [r.useROI, on('useROI')], exclude: [r.useExcludeRects, on('useExcludeRects')],
          remove: [r.excludeRectSelection, !$('#excludeRectDeleteButton').hasClass('disabled')]}; }"""


def test_a16_region_controls_show_the_region_state(ui, sample_dir):
    ui.open(hash="#video_id=1")
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.settle()
    state = lambda: ui.js(REGION)
    assert state() == {"roi": [False, False], "exclude": [False, False], "remove": [-1, False]}
    for js, want in [("chrono.roi.toggle()", {"roi": [True, True]}),
                     ("chrono.excludeRects.toggle()", {"exclude": [True, True]}),
                     ("chrono.excludeRects.selectNext()", {"remove": [0, True]}),
                     ("chrono.excludeRects.remove()", {"remove": [-1, False]}),
                     ("chrono.roi.toggle()", {"roi": [False, False]})]:
        before = state()
        ui.js(f"() => {{ {js} }}")
        ui.settle()
        assert state() == {**before, **want}, js
    # the state is the owner: a changed class is not read back
    ui.js("() => { $('#useExcludeRects').toggleClass('active'); chrono.excludeRects.toggle() }")
    assert state()["exclude"] == [False, False]


def test_a17_chronogram_toggles_flip_the_stored_value(ui, sample_dir):
    ui.open(hash="#video_id=1")
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.settle()
    toggles = [("chrono.idFilter.toggleExclude()", "chrono.config.filter.flag_excludeID", "#excludeIDButton"),
               ("chrono.idFilter.toggleHideInvalid()", "chrono.config.filter.flag_hideInvalid", "#hideInvalidButton"),
               ("chrono.idFilter.toggleHideFlowers()", "chrono.config.filter.flag_hideFlowers", "#hideFlowersButton"),
               ("chrono.tags.setHammingFilter('RGB')", "chrono.config.filter.flag_noBlue", "#tagsUseRgbFilter")]
    for js, state, button in toggles:
        get = lambda: ui.js(f"() => [{state}, $('{button}').hasClass('active')]")
        assert get() == [False, False], js
        ui.js(f"() => {{ {js} }}")
        assert get() == [True, True], js
        ui.js(f"() => {{ $('{button}').removeClass('active'); {js} }}")      # the class is not read back
        assert get() == [False, False], js
    # the track window buttons start from the stored range, not from the text of the field
    ui.js("() => { chrono.trackWindow.set(10); $('#trackWindow').val(999); chrono.trackWindow.scale(2) }")
    assert ui.js("() => [chrono.config.trackWindow.trackWindowRange, $('#trackWindow').val()]") == [20, "20"]


def test_a18_start_time_and_real_fps_redraw_the_time_fields_and_axis(ui, sample_dir):
    ui.open(hash="#video_id=1")
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.goto_frame(20)
    ui.settle()
    read = lambda: ui.js("() => [$('#realTime').text(), chrono.axes._starttime ?? null, $('#vidTime').text()]")
    for field, value in [("#startTime", "2020-03-04T05:06:07"), ("#realfps", "2")]:
        before = read()[0]
        ui.js("() => { refreshLog.clear() }")
        ui.js(f"() => {{ $('{field}').val('{value}')[0].onchange({{ target: $('{field}')[0] }}) }}")
        ui.settle()
        names = ui.js("() => refreshLog.map(e => e.what)")
        assert "refresh.timeBase" in names and "updateChronoXDomainFromVideo" in names, names
        assert "updateChronoData" not in names, names
        assert read()[0] != before and read()[2].startswith("Video Time: "), (field, before, read())
    assert "2020-03-04T05:06:" in read()[0]


def test_a19_a_missing_angle_is_drawn_as_0_and_not_written(ui, sample_dir):
    data = json.loads((sample_dir / "events_v2.json").read_text())
    for frame in data["data"].values():
        for obs in frame:
            del obs["angle"]
    ui.open(hash="#video_id=1")
    ui.load_events(ui.write("no_angle.json", data))
    ui.wait_tracks()
    ui.goto_frame(0)
    ui.settle()
    assert ui.js("() => overlay.canvas1.getObjects().filter(o => o.obs).map(o => o.angle)") == [0] * len(data["data"]["0"])
    saved = ui.mod("annotation/AnnotationStore.js", "M.events.toObject()")
    assert all("angle" not in o for frame in saved.values() for o in frame.values())
    rows = ui.mods({"C": "codecs/AnnotationCodec.js", "S": "annotation/AnnotationStore.js"}, "C.tracksToBBoxes2(S.events.toObject())").strip().split("\n")
    assert [r.split(",")[4] for r in rows[1:]] == ["0"] * (len(rows) - 1)


def test_a20_tag_seek_mode_walks_the_tags_stored_on_events(ui, sample_dir):
    """Next/Previous in Tag mode stop on every observation that carries a tag, consecutive frames included."""
    data = json.loads((sample_dir / "events_v2.json").read_text())
    template = next(o for o in data["data"]["5"] if o["id"] == "1")

    def tagged_obs(obs, frame, number):
        x, y = obs["cx"], obs["cy"]
        obs["tag"] = {"id": number, "frame": frame, "c": [x, y], "hamming": 0, "dm": 50,
                      "p": [[x - 10, y - 10], [x + 10, y - 10], [x + 10, y + 10], [x - 10, y + 10]]}

    for frame in (6, 7):
        data["data"].setdefault(str(frame), []).append(dict(template))
    for frame in (5, 6, 7, 15):  # ID 1 keeps untagged observations at 0, 10, 20...
        tagged_obs(next(o for o in data["data"][str(frame)] if o["id"] == "1"), frame, 1)
    tagged_obs(next(o for o in data["data"]["10"] if o["id"] == "2"), 10, 2)
    ui.open(hash="#video_id=1")
    ui.load_events(ui.write("tagged.json", data))
    ui.wait_tracks()
    ui.open_panel("Annotations")
    ui.goto_frame(5)
    ui.js("() => { selection.select(5, '1'); refresh.selection() }")
    ui.settle()
    assert ui.page.locator(".eventSeekMode-freetag").count() == 0
    ui.page.locator(".eventSeekMode-tag").dispatch_event("click")
    assert ui.js("() => chrono.config.seek.eventSeekMode") == "tag"

    def press(button, frame, obs_id):
        ui.page.locator(f"button[onclick='chrono.nav.{button}()']").first.dispatch_event("click")
        ui.page.wait_for_function(f"() => videoControl.getCurrentFrame() === {frame}", timeout=5000)
        ui.settle()
        assert str(ui.selected_id()) == obs_id

    if ui.js("() => chrono.config.seek.flag_autoEventMode"):
        ui.js("() => chrono.nav.toggleAutoEvent()")
    for frame in (6, 7, 15):
        press("gotoNextEvent", frame, "1")
    for frame in (7, 6, 5):
        press("gotoPreviousEvent", frame, "1")
    press("gotoLastEvent", 15, "1")
    press("gotoFirstEvent", 5, "1")
    ui.js("() => chrono.nav.toggleAutoEvent()")  # AutoSeek: after the last tag of one ID, the next ID
    press("gotoLastEvent", 10, "2")
    press("gotoPreviousEvent", 15, "1")
    press("gotoNextEvent", 10, "2")


def test_a21_shortcuts_work_from_both_panes_of_the_two_column_layout(ui, sample_dir):
    ui.open(hash="#video_id=1")
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.goto_frame(5)
    ui.settle()
    page = ui.page
    page.set_viewport_size({"width": 1700, "height": 900})
    page.click("#layout-toggle")
    page.wait_for_function("() => document.querySelector('#pane-chrono #chronoTab')")

    def focused():
        return page.evaluate("() => document.activeElement.id")

    def outline():
        return page.evaluate("() => getComputedStyle(document.querySelector('#pane-main')).outlineStyle")

    def arrow_steps_one_frame():
        frame = ui.frame()
        page.keyboard.press("ArrowRight")
        page.wait_for_function(f"() => videoControl.getCurrentFrame() === {frame + 1}")

    page.evaluate("() => document.activeElement.blur()")
    assert outline() == "none"
    plot = page.locator("#svgVisualize").bounding_box()
    page.mouse.click(plot["x"] + plot["width"] * 0.6, plot["y"] + 20)
    assert focused() == "pane-chrono" and outline() == "solid"
    page.wait_for_timeout(500)  # the click seeks
    arrow_steps_one_frame()
    ui.open_panel("Annotations")  # the sidebar is outside the shortcut area
    page.locator("#pane-side").click(position={"x": 5, "y": 5})
    assert outline() == "none"
    # A field of a panel in the chronogram pane: no shortcuts, no outline; Escape returns to that pane
    assert page.evaluate("() => Boolean(document.querySelector('#pane-chrono #selectID'))")
    if not page.is_visible("#selectID"):  # the "Selected" panel is off by default (Options)
        page.locator("#showSelected").dispatch_event("click")
    page.focus("#selectID")
    assert outline() == "none"
    page.keyboard.press("Escape")
    assert focused() == "pane-chrono" and outline() == "solid"
    page.focus("#left-side")
    assert outline() == "solid"
    arrow_steps_one_frame()


def test_a22_center_button_centers_the_chronogram_on_the_current_frame(ui, sample_dir):
    ui.open(hash="#video_id=1")
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.goto_frame(30)
    ui.settle()

    def domain():
        return ui.js("() => chrono.axes.xdomain()")

    ui.js("() => { chrono.view.scale(4); chrono.view.shift(-0.75) }")
    ui.settle()
    before = domain()
    width = before[1] - before[0]
    assert abs(sum(before) / 2 - 30) > 1, before
    ui.page.locator("input[onclick='chrono.view.center()']").dispatch_event("click")
    ui.settle()
    after = domain()
    assert sum(after) / 2 == pytest.approx(30, abs=0.01)
    assert after[1] - after[0] == pytest.approx(width)
    assert ui.frame() == 30


def test_a23_the_overlaid_sidebar_covers_the_resize_handles_of_the_main_pane(ui):
    ui.page.set_viewport_size({"width": 420, "height": 800})            # narrow: the sidebar overlays the video and the chronogram
    ui.open()
    ui.page.click("#sidebar-toggle")
    ui.wait_js("!document.getElementById('main-split').classList.contains('collapsed')")
    ui.settle()
    under = ui.page.evaluate("""() => {
      const side = document.getElementById('pane-side'), s = side.getBoundingClientRect();
      return [...document.querySelectorAll('#pane-main .ui-resizable-handle')].filter((h) => h.getClientRects().length).map((h) => {
        const r = h.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
        if (!(x > s.left && x < s.right && y > s.top && y < s.bottom)) return null;
        return [h.parentElement.id, side.contains(document.elementFromPoint(x, y))]; }).filter(Boolean); }""")
    assert {owner for owner, _ in under} == {"canvasresize", "chronoDiv"}
    assert all(covered for _, covered in under), under
