"""The "from /data" loader dialog with CSV schema detection (codecs/CsvSchemas.js: category badge, filter by type, header validation
before loading) and the collapsible tree of the selected event in the "Events info" tab (form/EventTree.js)."""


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
