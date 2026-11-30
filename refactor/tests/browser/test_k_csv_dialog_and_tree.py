"""The "from /data" loader dialog with CSV schema detection (codecs/CsvSchemas.js: category badge, filter by type, header validation
before loading) and the collapsible tree of the selected event in the "Events info" tab (form/EventTree.js)."""
import pytest


def open_picker_in_sample(ui, folder="sample"):
    ui.open_subpanel("Server storage")
    ui.page.click("a[onclick*='pickEventsCSVDialog']")
    ui.page.wait_for_selector(".modal.in")
    ui.page.click(".modal.in button:has-text('%s/')" % folder)
    ui.page.wait_for_selector(".modal.in .file-row")


def test_k1_dialog_shows_the_schema_of_each_csv(ui):
    ui.open()
    open_picker_in_sample(ui)
    badge = lambda name: ui.page.locator(".modal.in .file-row", has_text=name).locator(".file-schema-badge").inner_text()
    assert badge("tracks.csv [data]") == "Tracks"
    assert badge("tags.csv [data]") == "Tags (LabelBee)"


def test_k2_filter_by_type(ui):
    ui.open()
    open_picker_in_sample(ui)
    rows = lambda: ui.page.locator(".modal.in .file-row:visible").count()
    total = rows()
    ui.page.select_option(".modal.in .file-filter-type", "tracks")
    assert rows() == 1
    ui.page.select_option(".modal.in .file-filter-type", "*loadable")
    assert 1 < rows() < total          # the csv files with a loader, not the json files
    ui.page.select_option(".modal.in .file-filter-type", "")
    assert rows() == total


def test_k3_clicking_a_file_validates_its_header(ui):
    ui.open()
    open_picker_in_sample(ui)
    ui.page.click(".modal.in button:has-text('tracks.csv [data]')")
    ui.page.wait_for_selector(".modal.in .file-schema-validation .ok")
    text = ui.page.inner_text(".modal.in .modal-message")
    assert "Valid." in text and "Schema: Tracks (tracks)" in text


def test_k4_load_goes_through_the_detected_loader(ui):
    ui.open()
    open_picker_in_sample(ui)
    ui.page.click(".modal.in button:has-text('tags.csv [data]')")
    ui.page.wait_for_selector(".modal.in .file-schema-validation .ok")
    ui.page.click(".modal.in .modal-footer button:has-text('Load')")
    ui.wait_js("Object.keys(events.toObject()).length > 0")
    ui.page.wait_for_selector("#dialog-filepicker-from-server", state="hidden")     # the picker closes itself
    ui.close_load_success("loaded as ")
    assert ui.tracks_info()["source"].startswith('Converted from CSV')
    assert len(ui.tags()) > 0          # the tags loader also fills the Tags


def test_k4b_mapping_table_and_loading_of_events_and_detections(ui):
    ui.open()
    for suffix, field_cell, expected in [(".events.csv", "position", "track_startx/y"), (".detections.csv", "id", "detection_id")]:
        open_picker_in_sample(ui, "sample_gurabo")
        ui.page.click(".modal.in button:has-text('%s [data]')" % suffix)
        ui.page.wait_for_selector(".modal.in .file-schema-mapping")
        rows = ui.page.locator(".modal.in .file-schema-mapping tr", has_text=field_cell)
        assert expected in rows.first.inner_text()
        assert ui.page.locator(".modal.in .file-schema-mapping tr.map-ignored").count() == 1
        ui.page.click(".modal.in .modal-footer button:has-text('Load')")
        ui.wait_js("Object.keys(events.toObject()).length > 0 && /%s/.test(events.info.source)" % suffix.replace(".", "\\."))
        ui.close_load_success("loaded as ")


def test_k5_event_tree_of_the_selected_event(ui, sample_dir):
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.open_panel("Annotations")
    ui.open_subpanel("Events info")
    assert ui.page.inner_text("#event-tree") == "No event selected"
    ui.click_box("1")
    assert ui.page.locator("#event-tree > details > summary").inner_text().startswith("event (frame 0, id 1)")
    assert "cx: 84" in ui.page.inner_text("#event-tree")


def test_k6_event_tree_nesting_and_remembered_state(ui):
    ui.open()
    ui.open_panel("Annotations")
    ui.open_subpanel("Events info")
    obs = "{id: '1', frame: 0, parts: [{label: 'head', posFrame: {x: 1, y: 2}}], tag: {id: 7, p: [[0, 1], [2, 3]]}}"
    ui.mod("form/Form.js", "M.updateEventTree(%s)" % obs)
    parts = ui.page.locator("#event-tree details details > summary", has_text="parts [")
    assert parts.count() == 1
    assert not parts.evaluate("s => s.parentElement.open")             # nested levels start closed
    parts.click()
    assert parts.evaluate("s => s.parentElement.open")
    assert "0 {2}" in ui.page.inner_text("#event-tree")                # its first item is shown, closed
    ui.mod("form/Form.js", "M.updateEventTree(%s)" % obs)                      # re-render (new selection or edit): the state is kept
    assert ui.page.locator("#event-tree details details > summary", has_text="parts [").evaluate("s => s.parentElement.open")
    assert not ui.page.locator("#event-tree details details > summary", has_text="tag {").evaluate("s => s.parentElement.open")
    ui.mod("form/Form.js", "M.updateEventTree(null)")
    assert ui.page.inner_text("#event-tree") == "No event selected"


def test_k7_event_tree_is_not_rendered_while_the_tab_is_closed(ui):
    ui.open()
    ui.mod("form/Form.js", "M.updateEventTree({id: '1', frame: 3, parts: []})")
    assert ui.page.evaluate("document.getElementById('event-tree').textContent") == "No event selected"   # hidden: untouched
    ui.open_panel("Annotations")
    ui.open_subpanel("Events info")
    ui.wait_js("document.getElementById('event-tree').textContent.includes('frame 3')")


def test_k8_show_spans_in_the_chronogram(ui):
    ui.open()
    open_picker_in_sample(ui, "sample_gurabo")
    ui.page.click(".modal.in button:has-text('.events.csv [data]')")
    ui.page.wait_for_selector(".modal.in .file-schema-mapping")
    ui.page.click(".modal.in .modal-footer button:has-text('Load')")
    ui.wait_js("Object.keys(events.toObject()).length > 0")
    bars = lambda: ui.page.locator("#svgVisualize .spanbar").count()
    assert bars() == 0                                                  # off by default
    ui.js("chrono.config.chronoDisplay.flag_showSpans = true; chrono.refresh()")
    assert bars() > 0
    n_tracks = ui.mod("chrono/ChronoState.js", "new Set(M.chronoState.flatTracksAll.map(a => a.id)).size")
    assert bars() <= n_tracks                                           # start and end event of a track give one bar
    ui.js("chrono.config.chronoDisplay.flag_showSpans = false; chrono.refresh()")
    assert bars() == 0


def test_k10_up_and_refresh_work_on_the_path_of_the_picker(ui, sample_dir):
    ui.open()
    ui.open_subpanel("Server storage")
    ui.page.click("a[onclick*='pickEventsCSVDialog']")
    dialog = "#dialog-filepicker-from-server"
    up, refresh, path = dialog + " .dir-uri-btn-up", dialog + " .dir-uri-btn-refresh", dialog + " .dir-uri-text"
    entry = lambda text: dialog + " .modal-body button:has-text('%s')" % text
    same = lambda a, b: a.strip("/") == b.strip("/")
    ui.page.wait_for_selector(entry("sample/"))
    assert ui.page.is_disabled(up)                                     # the top folder
    top = ui.page.input_value(path)
    ui.page.click(entry("sample/"))
    ui.page.wait_for_selector(dialog + " .file-row")
    folder = ui.page.input_value(path)
    assert not same(folder, top) and ui.page.is_enabled(up)
    added = sample_dir / "zz_added.csv"
    ui.page.click(entry("tracks.csv [data]"))                          # the path field now names a file
    added.write_text("a,b\n1,2\n")
    try:
        ui.page.click(refresh)                                         # reads the folder of that file again
        ui.page.wait_for_selector(entry("zz_added.csv"))
        assert ui.page.input_value(path) == folder
    finally:
        added.unlink()
    ui.page.click(refresh)
    ui.page.wait_for_selector(entry("zz_added.csv"), state="detached")
    ui.page.click(entry("tracks.csv [data]"))
    ui.page.click(up)                                                  # cuts the file name
    ui.page.wait_for_function("([s, v]) => document.querySelector(s).value === v", arg=[path, folder])
    ui.page.click(up)                                                  # cuts the folder name
    ui.page.wait_for_selector(entry("sample/"))
    assert same(ui.page.input_value(path), top) and ui.page.is_disabled(up)
    ui.page.fill(path, folder)                                         # a typed path: Refresh reads it
    assert ui.page.is_enabled(up)
    ui.page.click(refresh)
    ui.page.wait_for_selector(entry("tracks.csv [data]"))


@pytest.mark.parametrize("height", [900, 500])
def test_k11_picker_fits_the_window_and_scrolls_list_and_preview_apart(ui, sample_dir, height, request):
    for i in range(40):                                                    # a list longer than the window
        extra = sample_dir.parent / "sample_gurabo" / ("zz_long_%02d.csv" % i)
        extra.write_text("a,b\n1,2\n")
        request.addfinalizer(extra.unlink)
    ui.page.set_viewport_size({"width": 1100, "height": height})
    ui.open()
    open_picker_in_sample(ui, "sample_gurabo")
    dialog = "#dialog-filepicker-from-server"
    ui.page.wait_for_function("s => document.querySelector(s).getBoundingClientRect().top >= 29",
                              arg=dialog + " .modal-content")              # the slide-in has ended
    ui.page.click(dialog + " .file-row button:has-text('.events.csv [data]')")
    ui.page.wait_for_selector(dialog + " .file-schema-mapping")
    ui.page.click(dialog + " .modal-footer .dir-uri-btn-preview")
    ui.page.wait_for_selector(dialog + " .modal-message pre")
    box = lambda part: ui.page.eval_on_selector(dialog + " " + part, """e => {
        const r = e.getBoundingClientRect();
        return {top: r.top, bottom: r.bottom, height: r.height, scrolls: e.scrollHeight > e.clientHeight} }""")
    parts = (".modal-content", ".modal-body", ".modal-message", ".modal-footer")
    content, body, message, footer = [box(p) for p in parts]
    assert content["bottom"] <= height and not content["scrolls"]
    assert footer["bottom"] <= content["bottom"]
    assert body["scrolls"] and message["scrolls"]
    assert abs(box(".file-preview-pane")["height"] - body["height"]) <= 2    # the split starts at 50%
    assert body["height"] >= 70 and message["height"] >= 40
    assert body["bottom"] <= message["top"] + 1 and message["bottom"] <= footer["top"] + 1
    grip = ui.page.locator(dialog + " .modal-content > .ui-resizable-s").bounding_box()
    x, y = grip["x"] + grip["width"] / 2, grip["y"] + grip["height"] / 2
    ui.page.mouse.move(x, y)                                               # resized by hand to a smaller height
    ui.page.mouse.down()
    ui.page.mouse.move(x, y - 80, steps=5)
    ui.page.mouse.up()
    smaller, body, message, footer = [box(p) for p in parts]
    assert smaller["height"] < content["height"] - 40
    assert footer["bottom"] <= smaller["bottom"]
    assert body["height"] >= 50 and message["height"] >= 30


def test_k12_preview_pane_closes_and_the_split_can_be_dragged(ui):
    ui.open()
    open_picker_in_sample(ui)
    dialog = "#dialog-filepicker-from-server"
    pane = ui.page.locator(dialog + " .file-preview-pane")
    height = lambda part: ui.page.eval_on_selector(dialog + " " + part, "e => e.getBoundingClientRect().height")
    assert not pane.is_visible()                                           # nothing chosen: the list has all the room
    whole = height(".modal-body")
    ui.page.click(dialog + " button:has-text('tracks.csv [data]')")
    ui.page.wait_for_selector(dialog + " .file-schema-validation .ok")
    assert abs(height(".file-preview-pane") - whole / 2) <= 2
    grip = ui.page.locator(dialog + " .file-preview-header span").bounding_box()
    x, y = grip["x"] + grip["width"] / 2, grip["y"] + grip["height"] / 2
    ui.page.mouse.move(x, y)
    ui.page.mouse.down()
    ui.page.mouse.move(x, y - 60, steps=5)
    ui.page.mouse.up()
    assert abs(height(".file-preview-pane") - (whole / 2 + 60)) <= 3
    ui.page.click(dialog + " .file-preview-close")
    assert not pane.is_visible() and ui.page.locator(dialog).is_visible()   # closes the pane, not the dialog
    assert height(".modal-body") == whole
    ui.page.click(dialog + " .modal-footer .dir-uri-btn-preview")          # opens it again
    ui.page.wait_for_selector(dialog + " .modal-message pre")
    assert pane.is_visible()


def test_k13_name_filter_with_clear_and_from_video(ui):
    ui.open()
    ui.open_subpanel("Server storage")
    ui.page.click("a[onclick*='pickEventsCSVDialog']")
    dialog = "#dialog-filepicker-from-server"
    text, from_video = dialog + " .file-filter-text", dialog + " .file-filter-video"
    ui.page.wait_for_selector(dialog + " .modal-body button:has-text('sample/')")
    ui.page.fill(text, "no such name")
    ui.page.click(dialog + " button:has-text('sample/')")                  # the folders are never filtered out
    ui.page.wait_for_selector(dialog + " .file-row", state="attached")
    shown = lambda: ui.page.locator(dialog + " .file-row:visible").evaluate_all("rows => rows.map(r => r.dataset.name)")
    assert shown() == []                                                   # the filter stays in the next folder
    ui.page.click(dialog + " .file-filter-clear")
    everything = shown()
    assert ui.page.input_value(text) == "" and "tracks.csv" in everything
    ui.page.fill(text, "ta")
    assert shown() == [n for n in everything if "ta" in n] and 0 < len(shown()) < len(everything)
    ui.page.fill(text, "TA")                                               # exact: the case counts
    assert shown() == [n for n in everything if "TA" in n]
    ui.page.fill(text, "t.*s")                                             # and no pattern syntax
    assert shown() == []
    ui.page.fill(text, "ta")
    ui.page.select_option(dialog + " .file-filter-type", "tags")           # both filters apply
    assert shown() and all("ta" in n for n in shown()) and "tracks.csv" not in shown()
    video = ui.mod("video/VideoInfo.js", "M.getVideoInfo()")               # the video the page loaded
    assert video["videoPath"] and video["name"].endswith(".mp4"), video
    ui.page.click(from_video)
    assert ui.page.input_value(text) == video["name"]
    ui.page.click(dialog + " .modal-footer button:has-text('Close')")
    ui.page.wait_for_selector(dialog, state="hidden")
    ui.mod("video/VideoInfo.js", "M.setVideoInfoObject({name: 'No video loaded', videoPath: ''})")
    ui.page.click("a[onclick*='pickEventsCSVDialog']")
    ui.page.wait_for_selector(from_video)
    assert ui.page.is_disabled(from_video) and ui.page.input_value(text) == ""


def test_k14_from_video_prefills_the_name_filter(ui):
    ui.open()
    ui.mod("video/VideoInfo.js", "Object.assign(M.getVideoInfo(), {name: 'sample_gurabo.cfr.mp4', videoPath: '/data/x.mp4'})")
    open_picker_in_sample(ui, "sample_gurabo")
    dialog = "#dialog-filepicker-from-server"
    ui.page.click(dialog + " .file-filter-video")
    assert ui.page.input_value(dialog + " .file-filter-text") == "sample_gurabo.cfr.mp4"
    names = ui.page.locator(dialog + " .file-row:visible").evaluate_all("rows => rows.map(r => r.dataset.name)")
    assert names and all("sample_gurabo.cfr.mp4" in n for n in names)
    ui.page.click(dialog + " .file-row button:has-text('.events.csv [data]')")
    ui.page.wait_for_selector(dialog + " .file-schema-mapping")


def test_k15_video_picker_has_the_name_filter_only(ui):
    ui.open()
    open_picker_in_sample(ui)                                              # the CSV picker first: they share the dialog
    dialog = "#dialog-filepicker-from-server"
    ui.page.click(dialog + " .modal-footer button:has-text('Close')")
    ui.page.wait_for_selector(dialog, state="hidden")
    ui.page.wait_for_selector(".modal-backdrop", state="detached")         # Bootstrap has finished closing it
    ui.js("$('#loadVideoFromData').trigger('click')")
    ui.page.click(dialog + " .modal-body button:has-text('sample/')")
    ui.page.wait_for_selector(dialog + " .file-row")
    for part, visible in [(".file-filter-text", True), (".file-filter-clear", True), (".file-filter-video", False),
                          (".file-filter-type", False)]:
        assert ui.page.is_visible(dialog + " " + part) == visible, part
    rows = ui.page.locator(dialog + " .file-row:visible")
    total = rows.count()
    ui.page.fill(dialog + " .file-filter-text", "tracks.csv")
    assert 0 < rows.count() < total
    rows.first.locator("button").click()
    assert not ui.page.is_visible(dialog + " .file-preview-pane")          # no validation here: opens on Preview only
    ui.page.click(dialog + " .modal-footer .dir-uri-btn-preview")
    ui.page.wait_for_selector(dialog + " .modal-message pre")


def test_k22_resizing_a_dialog_leaves_the_other_dialogs_alone(ui, sample_dir):
    (sample_dir / "zz_bad.csv").write_text("a,b\n1,2\n")
    ui.open()
    ui.page.set_viewport_size({"width": 390, "height": 740})
    ui.js("pickEventsCSVDialog.open()")
    dialog = "#dialog-filepicker-from-server"
    ui.page.click(dialog + " .modal-body button:has-text('sample/')")
    ui.page.click(dialog + " .file-row button:has-text('zz_bad.csv [data]')")
    ui.page.wait_for_selector(dialog + " .file-schema-validation")
    handle = ui.page.locator(dialog + " .modal-content > .ui-resizable-se").bounding_box()
    x, y = handle["x"] + handle["width"] / 2, handle["y"] + handle["height"] / 2
    ui.page.mouse.move(x, y)
    ui.page.mouse.down()
    ui.page.mouse.move(x + 15, y + 30, steps=5)                             # outwards
    ui.page.mouse.up()
    ui.page.click(dialog + " .modal-footer .dir-uri-btn")
    ui.page.wait_for_selector("#mainAlertDialog .notification")
    content = ui.page.locator("#mainAlertDialog .modal-content")
    assert content.get_attribute("style") is None
    assert content.bounding_box()["width"] >= 350
