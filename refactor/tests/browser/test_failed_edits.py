"""After an ID or wrongID edit, the stored events and what the page shows agree (ADR 0022), also when the edit cannot be
done. Frame 0 of the sample holds id 1, frame 10 holds ids 1 and 2."""
from test_j_editors import WRONGID, close_wrongid, open_editor_panels, open_wrongid


def ready(ui, sample_dir):
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    open_editor_panels(ui)


def last_notification(ui):
    return ui.mod("dialogs/NotificationCenter.js", "[M.history.at(-1).level, M.history.at(-1).text]")


def test_confirming_an_empty_wrong_id_clears_both_stored_copies_of_the_new_id(ui, sample_dir):
    ready(ui, sample_dir)
    ui.click_box("1")
    open_wrongid(ui)
    ui.page.fill(".choice-dialog-input", "9")
    close_wrongid(ui, "confirm")
    open_wrongid(ui)
    ui.page.fill(".choice-dialog-input", "")
    close_wrongid(ui, "confirm")
    obs = ui.tracks()["0"]["1"]
    assert "wrongid" in obs["labels"].split(",")
    assert "newid" not in obs and "newid" not in obs["fix"]
    assert ui.page.inner_text(WRONGID).strip() == "wrongID"


def test_a_refused_id_for_a_box_being_drawn_is_not_reported_as_done(ui, sample_dir):
    """Ctrl-drag: the box is not stored until the mouse is released. Enter with a taken ID is refused."""
    ready(ui, sample_dir)
    ui.goto_frame(10)
    ui.settle(500)
    before = ui.tracks()
    r = ui.canvas_rect()
    x, y = r["x"] + 0.7 * r["w"], r["y"] + 0.8 * r["h"]
    ui.page.keyboard.down("Control")
    ui.page.mouse.move(x, y)
    ui.page.mouse.down()
    ui.page.mouse.move(x + 40, y + 40, steps=4)
    drawn = ui.js("() => String(overlay.getActiveRect().id)")
    ui.page.keyboard.up("Control")                       # the drag goes on; no keypress is sent with Ctrl held
    ui.page.fill("#I", "2")
    ui.page.press("#I", "Enter")
    ui.settle()
    assert ui.tracks() == before
    assert ui.js("() => String(overlay.getActiveRect().id)") == drawn
    assert ui.page.input_value("#I") == drawn
    assert ui.js("() => String(selection.getId())") != "2"
    assert ui.mod("dialogs/NotificationCenter.js", "M.history.every(n => n.level !== 'success' || !n.text.startsWith('ID changed'))")
    ui.page.mouse.up()


def test_an_id_typed_with_no_box_selected_does_not_stay_in_the_field(ui, sample_dir):
    ready(ui, sample_dir)
    before = ui.tracks()
    ui.page.fill("#I", "7")
    ui.page.press("#I", "Enter")
    ui.settle()
    assert ui.tracks() == before
    assert ui.page.input_value("#I") == ""
    assert last_notification(ui) == ["warning", "ID not changed: no box is selected."]


def test_spaces_around_a_typed_id_do_not_get_past_the_conflict_check(ui, sample_dir):
    ready(ui, sample_dir)
    ui.goto_frame(10)
    ui.click_box("1")
    ui.page.fill("#I", " 2 ")
    ui.page.press("#I", "Enter")
    ui.page.wait_for_selector(".choice-dialog.in")
    assert "Bee 2 already exists in frame 10." in ui.page.inner_text(".choice-dialog")
    assert sorted(ui.tracks()["10"]) == ["1", "2"]
