"""The "from /data" loader dialog with CSV schema detection (codecs/CsvSchemas.js: category badge, filter by type, header validation
before loading) and the collapsible tree of the selected event in the "Events info" tab (form/EventTree.js)."""
import json
import re

import pytest


def open_picker_in_sample(ui, folder="sample"):
    ui.open_subpanel("Server storage")
    ui.page.click("a[onclick*='pickEventsCSVDialog']")
    ui.page.wait_for_selector(".modal.in")
    ui.page.click(".modal.in button:has-text('%s/')" % folder)
    ui.page.wait_for_selector(".modal.in .file-row")


def file_info(ui):
    """The info table of the preview pane, as {label: value}"""
    return dict(ui.page.locator("#dialog-filepicker-from-server table.file-info tr").evaluate_all(
        "rows => rows.map(r => [r.cells[0].textContent, r.cells[1].textContent])"))


def test_k1_dialog_shows_the_schema_of_each_csv(ui):
    ui.open()
    open_picker_in_sample(ui)
    badge = lambda name: ui.page.locator(".modal.in .file-row", has_text=name).locator(".file-schema-badge").inner_text()
    assert badge("tracks.csv") == "Tracks"
    assert badge("tags.csv") == "Tags (LabelBee)"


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
    ui.page.click(".modal.in button:has-text('tracks.csv')")
    ui.page.wait_for_selector(".modal.in .file-schema-validation .ok")
    text = ui.page.inner_text(".modal.in .modal-message")
    assert "Valid." in text and "Schema: Tracks (tracks)" in text


def test_k4_load_goes_through_the_detected_loader(ui):
    ui.open()
    open_picker_in_sample(ui)
    ui.page.click(".modal.in button:has-text('tags.csv')")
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
        ui.page.click(".modal.in button:has-text('%s')" % suffix)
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
    ui.page.click(".modal.in button:has-text('.events.csv')")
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
    ui.page.click(entry("tracks.csv"))                          # the path field now names a file
    added.write_text("a,b\n1,2\n")
    try:
        ui.page.click(refresh)                                         # reads the folder of that file again
        ui.page.wait_for_selector(entry("zz_added.csv"))
        assert ui.page.input_value(path) == folder
    finally:
        added.unlink()
    ui.page.click(refresh)
    ui.page.wait_for_selector(entry("zz_added.csv"), state="detached")
    ui.page.click(entry("tracks.csv"))
    ui.page.click(up)                                                  # cuts the file name
    ui.page.wait_for_function("([s, v]) => document.querySelector(s).value === v", arg=[path, folder])
    ui.page.click(up)                                                  # cuts the folder name
    ui.page.wait_for_selector(entry("sample/"))
    assert same(ui.page.input_value(path), top) and ui.page.is_disabled(up)
    ui.page.fill(path, folder)                                         # a typed path: Refresh reads it
    assert ui.page.is_enabled(up)
    ui.page.click(refresh)
    ui.page.wait_for_selector(entry("tracks.csv"))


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
    ui.page.click(dialog + " .file-row button:has-text('.events.csv')")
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
    ui.page.click(dialog + " button:has-text('tracks.csv')")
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
    ui.page.click(dialog + " .file-row button:has-text('.events.csv')")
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
    ui.page.wait_for_selector(dialog + " .file-row", state="attached")     # the first files are hidden: not videos
    for part, visible in [(".file-filter-text", True), (".file-filter-clear", True), (".file-filter-video", False),
                          (".file-filter-type", False)]:
        assert ui.page.is_visible(dialog + " " + part) == visible, part
    ui.page.uncheck(dialog + " .file-filter-videos-only")                  # to reach a file that is not a video
    rows = ui.page.locator(dialog + " .file-row:visible")
    total = rows.count()
    ui.page.fill(dialog + " .file-filter-text", "tracks.csv")
    assert 0 < rows.count() < total
    rows.first.locator("button").click()
    assert not ui.page.is_visible(dialog + " .file-preview-pane")          # no validation here: opens on Preview only
    assert not ui.page.is_visible(dialog + " .dir-uri-btn-headers")
    ui.page.click(dialog + " .modal-footer .dir-uri-btn-preview")
    ui.page.wait_for_selector(dialog + " .modal-message pre")


def test_k16_headers_button_brings_the_validation_back(ui):
    ui.open()
    open_picker_in_sample(ui)
    dialog = "#dialog-filepicker-from-server"
    headers = dialog + " .modal-footer .dir-uri-btn-headers"
    ui.page.click(dialog + " button:has-text('tracks.csv')")
    ui.page.wait_for_selector(dialog + " .file-schema-validation .ok")     # a click on a file still checks it
    ui.page.click(dialog + " .modal-footer .dir-uri-btn-preview")
    ui.page.wait_for_selector(dialog + " .modal-message pre")
    assert ui.page.locator(dialog + " .file-schema-validation").count() == 0
    ui.page.click(headers)
    ui.page.wait_for_selector(dialog + " .file-schema-validation .ok")
    assert ui.page.locator(dialog + " .modal-message pre").count() == 0
    ui.page.click(dialog + " .file-preview-close")
    ui.page.click(headers)                                                 # also opens a closed pane
    ui.page.wait_for_selector(dialog + " .file-schema-validation .ok")


def test_k17_preview_reads_and_shows_only_the_start_of_a_file(ui, sample_dir):
    big = "id,text\n" + "".join("%d,<b>  spaced  </b>\n" % i for i in range(20000))
    (sample_dir / "zz_big.csv").write_text(big)
    ui.open()
    open_picker_in_sample(ui)
    dialog = "#dialog-filepicker-from-server"
    preview, pre = dialog + " .modal-footer .dir-uri-btn-preview", dialog + " .modal-message pre"
    ui.page.click(dialog + " button:has-text('zz_big.csv')")
    ui.page.wait_for_selector(dialog + " .file-schema-validation")
    with ui.page.expect_response(lambda r: r.url.endswith("zz_big.csv") and r.status == 206) as answer:
        ui.page.click(preview)
    assert answer.value.request.headers["range"] == "bytes=0-8191"
    ui.page.wait_for_selector(pre)
    assert ui.page.text_content(pre) == big[:8192]                         # raw
    info = ui.page.inner_text(dialog + " .file-preview-info")
    assert info == "Start of the file: first 8.0 KB (file size: %.1f KB)" % (len(big) / 1024), info
    ui.page.click(dialog + " button:has-text('tracks.csv')")
    ui.page.wait_for_selector(dialog + " .file-schema-validation .ok")
    ui.page.click(preview)
    ui.page.wait_for_selector(pre)
    small = (sample_dir / "tracks.csv").read_bytes()
    assert 1024 < len(small) < 8192
    assert ui.page.inner_text(dialog + " .file-preview-info") == "Whole file (%.1f KB)" % (len(small) / 1024)


def test_k18_head_of_a_file_when_empty_or_from_a_server_without_ranges(ui, sample_dir):
    (sample_dir / "zz_empty.csv").write_text("")
    ui.allow(r"416")                                                       # no range of an empty file can be served
    ui.open()
    head = lambda uri: ui.mod("core/FileHead.js", "M.fetchTextHead(arg, 100)", uri)
    assert head("/data/sample/zz_empty.csv") == {"text": "", "bytes": 0, "size": 0, "truncated": False}
    ui.page.route("**/zz_norange.txt", lambda route: route.fulfill(status=200, body="x" * 5000))
    assert head("/zz_norange.txt") == {"text": "x" * 100, "bytes": 100, "size": 5000, "truncated": True}
    ui.page.route("**/zz_accent.txt", lambda route: route.fulfill(status=200, body=("a" * 99 + "é" + "b").encode()))
    assert head("/zz_accent.txt")["text"] == "a" * 99                      # a character cut in two is left out


def test_k19_preview_of_a_video_is_its_first_frame(ui):
    ui.open()
    ui.js("$('#loadVideoFromData').trigger('click')")                       # the video picker
    dialog = "#dialog-filepicker-from-server"
    ui.page.click(dialog + " .modal-body button:has-text('sample/')")
    ui.page.click(dialog + " .file-row button:text-is('sample.mp4')")
    ui.page.click(dialog + " .modal-footer .dir-uri-btn-preview")
    ui.page.wait_for_selector(dialog + " img.file-preview-frame")
    size = ui.page.eval_on_selector(dialog + " img.file-preview-frame",
                                    "i => [i.naturalWidth, i.naturalHeight, i.getBoundingClientRect().width]")
    assert size[0] > 0 and size[1] > 0 and size[2] <= 600, size
    assert ui.page.inner_text(dialog + " .file-preview-caption") == "First frame, %d × %d" % tuple(size[:2])
    assert ui.page.locator(dialog + " .modal-message pre").count() == 0
    info = file_info(ui)                                                   # the same info as the Info button, above it
    assert info["Image size"] == "%d × %d" % tuple(size[:2]) and info["Duration"].startswith("00:00:"), info
    ui.page.click(dialog + " .modal-footer .dir-uri-btn-info")
    ui.page.wait_for_selector(dialog + " img.file-preview-frame", state="detached")
    ui.page.wait_for_selector(dialog + " table.file-info")
    assert file_info(ui) == info


def test_k21_first_frame_waits_for_a_picture_when_the_first_copy_is_black(ui):
    ui.open()
    # the browser that gives nothing for the first copies of the frame: `skip` copies of a video draw nothing
    ui.js("""() => { const draw = CanvasRenderingContext2D.prototype.drawImage; window.skip = 3;
      CanvasRenderingContext2D.prototype.drawImage = function (source, ...rest) {
        if (source instanceof HTMLVideoElement && window.skip > 0) { window.skip--; return; }
        return draw.call(this, source, ...rest); }; }""")
    frame = lambda: ui.mod("video/FirstFrameImage.js", """M.videoFirstFrameImage('/data/sample/sample.mp4').then((i) =>
      ({black: i.dataset.black || null, left: [...document.querySelectorAll('video')].filter((v) => v.style.width === '1px').length}))""")
    assert frame() == {"black": None, "left": 0}
    assert ui.js("window.skip") == 0
    ui.js("window.skip = 1e9")                                              # never a picture: said, after a while
    assert frame() == {"black": "true", "left": 0}


def test_k22_resizing_a_dialog_leaves_the_other_dialogs_alone(ui, sample_dir):
    (sample_dir / "zz_bad.csv").write_text("a,b\n1,2\n")
    ui.open()
    ui.page.set_viewport_size({"width": 390, "height": 740})
    ui.js("pickEventsCSVDialog.open()")
    dialog = "#dialog-filepicker-from-server"
    ui.page.click(dialog + " .modal-body button:has-text('sample/')")
    ui.page.click(dialog + " .file-row button:has-text('zz_bad.csv')")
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


def test_k20_preview_of_an_unreadable_video_says_so_in_the_pane(ui, sample_dir):
    (sample_dir / "zz_broken.mp4").write_bytes(b"not a video" * 100)
    ui.open()
    ui.js("$('#loadVideoFromData').trigger('click')")
    dialog = "#dialog-filepicker-from-server"
    ui.page.click(dialog + " .modal-body button:has-text('sample/')")
    ui.page.click(dialog + " .file-row button:text-is('zz_broken.mp4')")
    ui.page.click(dialog + " .modal-footer .dir-uri-btn-preview")
    ui.page.wait_for_selector(dialog + " .modal-message .bad")
    assert "Could not preview the file" in ui.page.inner_text(dialog + " .modal-message .bad")
    assert ui.page.locator(dialog + " img.file-preview-frame").count() == 0
    assert file_info(ui) == {"Frame rate": "unknown", "Image size": "unknown", "Frames": "unknown",
                             "Duration": "unknown", "File size": "1.1 KB", "Codec": "unknown"}


def test_k23_video_picker_labels_the_videos_and_hides_the_other_files(ui, sample_dir):
    for name in ["yv_meta.cfr.mp4", "yv_meta.cfr.mp4.stream.json", "yv_meta.cfr.mp4.packets.csv",
                 "yv_json_only.mp4", "yv_json_only.mp4.stream.json", "yv_csv_only.mp4", "yv_csv_only.mp4.packets.csv",
                 "yv_upper.HEVC", "yv_raw.h264", "yv_notes.mp4.txt"]:
        (sample_dir / name).write_text("x")
    ui.open()
    dialog = "#dialog-filepicker-from-server"

    def pick():
        ui.js("$('#loadVideoFromData').trigger('click')")
        ui.page.click(dialog + " .modal-body button:has-text('sample/')")
        ui.page.wait_for_selector(dialog + " .file-row", state="attached")

    def listed(prefix="yv_"):
        names = ui.page.locator(dialog + " .file-row:visible").evaluate_all("rows => rows.map(r => r.dataset.name)")
        return sorted(n for n in names if n.startswith(prefix))

    pick()
    videos = ["yv_csv_only.mp4", "yv_json_only.mp4", "yv_meta.cfr.mp4", "yv_raw.h264", "yv_upper.HEVC"]
    box = dialog + " .file-filter-videos-only"
    assert ui.page.is_visible(box) and ui.page.is_checked(box)
    assert listed() == videos
    assert listed("tracks.csv") == []
    assert "[data]" not in ui.page.inner_text(dialog + " .modal-body")
    labels = ui.page.locator(dialog + " .file-row:visible").evaluate_all("""rows => Object.fromEntries(rows
      .filter(r => r.dataset.name.startsWith('yv_')).map(r => { const b = r.querySelector('.file-schema-badge');
        return [r.dataset.name, [b.textContent, getComputedStyle(b).backgroundColor]]; }))""")
    gray, purple = ["video only", "rgb(221, 221, 221)"], ["video+info", "rgb(217, 194, 240)"]
    assert labels == {n: purple if n == "yv_meta.cfr.mp4" else gray for n in videos}  # one sidecar is not enough
    ui.page.fill(dialog + " .file-filter-text", "only")                    # both filters apply
    assert listed() == ["yv_csv_only.mp4", "yv_json_only.mp4"]
    ui.page.uncheck(box)
    assert listed() == ["yv_csv_only.mp4", "yv_csv_only.mp4.packets.csv", "yv_json_only.mp4",
                        "yv_json_only.mp4.stream.json"]
    ui.page.click(dialog + " .file-filter-clear")
    assert len(listed()) == 10 and listed("tracks.csv") == ["tracks.csv"]
    assert ui.page.locator(dialog + " .file-row[data-name='yv_notes.mp4.txt'] .file-schema-badge").count() == 0

    close = dialog + " .modal-footer button:has-text('Close')"
    ui.page.click(close)
    ui.page.wait_for_selector(".modal-backdrop", state="detached")
    pick()
    assert ui.page.is_checked(box)                                         # on again at each opening
    assert listed() == videos
    ui.page.click(close)
    ui.page.wait_for_selector(".modal-backdrop", state="detached")
    open_picker_in_sample(ui)                                              # the CSV picker: no checkbox, nothing hidden
    assert not ui.page.is_visible(box)
    assert len(listed()) == 10
    kind = lambda n: ui.mod("dialogs/FilePickerFromServerDialog.js", "M.isVideoFile(arg)", n)
    assert [kind(n) for n in ["a.mp4", "/d/a.VP9?x=1.txt", "a.avi", "mp4", "a.mp4/b", "a.csv?f=b.mp4"]] \
        == [True, True, True, False, False, False]


def test_k24_info_button_shows_the_main_info_of_the_stream(ui, sample_dir):
    stream = {"codec_name": "h264", "profile": "Main", "width": 2560, "height": 1440, "r_frame_rate": "20/1",
              "avg_frame_rate": "122880000/6143983", "duration": "3599.990039", "nb_frames": "72000"}
    video = (sample_dir / "sample.mp4").read_bytes()
    for name in ["yi_full.mp4", "yi_partial.mp4", "yi_bad_json.mp4"]:
        (sample_dir / name).write_bytes(video)
    (sample_dir / "yi_full.mp4.stream.json").write_text(json.dumps({"video_info": stream}))
    (sample_dir / "yi_partial.mp4.stream.json").write_text(json.dumps(
        {"video_info": {"codec_name": "hevc", "r_frame_rate": "0/0", "avg_frame_rate": "30000/1001",
                        "nb_frames": "N/A"}}))
    (sample_dir / "yi_bad_json.mp4.stream.json").write_text("not json")
    ui.open()
    ui.js("$('#loadVideoFromData').trigger('click')")
    dialog = "#dialog-filepicker-from-server"
    button = dialog + " .modal-footer .dir-uri-btn-info"
    ui.page.click(dialog + " .modal-body button:has-text('sample/')")
    ui.page.wait_for_selector(dialog + " .file-row", state="attached")
    assert ui.page.is_visible(button)
    asked = []
    ui.page.on("request", lambda r: asked.append(r.url.rsplit("/", 1)[-1]))

    def info(name):
        ui.page.click(dialog + " .file-row button:text-is('%s')" % name)    # closes the pane
        ui.page.click(button)
        ui.page.wait_for_selector(dialog + " table.file-info")
        assert ui.page.locator(dialog + " img.file-preview-frame").count() == 0
        return file_info(ui)

    size = "%.1f KB" % (len(video) / 1024) if len(video) < 1024 ** 2 else "%.1f MB" % (len(video) / 1024 ** 2)
    assert info("yi_full.mp4") == {"Frame rate": "20 fps", "Image size": "2560 × 1440", "Frames": "72000",
                                   "Duration": "01:00:00", "File size": size, "Codec": "h264 (Main)"}
    assert "from the .stream.json file" in ui.page.inner_text(dialog + " .file-info-source")
    plain = info("sample.mp4")                                             # no sidecar: what the browser tells
    assert "yi_full.mp4.stream.json" in asked and "sample.mp4.stream.json" not in asked
    assert [plain[k] for k in ["Frame rate", "Frames", "Codec"]] == ["unknown"] * 3
    assert re.fullmatch(r"\d+ × \d+", plain["Image size"]) and re.fullmatch(r"00:00:\d\d", plain["Duration"]), plain
    assert "No readable .stream.json" in ui.page.inner_text(dialog + " .file-info-source")
    partial = info("yi_partial.mp4")                                       # the browser fills what the sidecar lacks
    assert partial == dict(plain, **{"Frame rate": "29.97 fps", "Codec": "hevc"})
    assert info("yi_bad_json.mp4") == plain
    ui.page.uncheck(dialog + " .file-filter-videos-only")
    size = (sample_dir / "tracks.csv").stat().st_size
    assert info("tracks.csv") == {"Frame rate": "N/A", "Image size": "N/A", "Frames": "N/A", "Duration": "N/A",
                                  "File size": "%.1f KB" % (size / 1024), "Codec": "N/A"}
    times = lambda s: ui.mod("dialogs/FilePickerFromServerDialog.js", "M.formatDuration(arg)", s)
    assert [times(s) for s in [0.4, 888.665581, 3599.99, 360000]] == ["00:00:00", "00:14:49", "01:00:00", "100:00:00"]

    ui.page.click(dialog + " .modal-footer button:has-text('Close')")
    ui.page.wait_for_selector(".modal-backdrop", state="detached")
    open_picker_in_sample(ui)                                              # the CSV picker has no Info button
    assert not ui.page.is_visible(button)
