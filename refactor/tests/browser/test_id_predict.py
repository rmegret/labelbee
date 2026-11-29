"""The ID predicted for a new box is never one already on the frame (DEBT-844). Frame 10 of the sample holds ids 1 and 2."""
import pytest


def ready(ui, sample_dir):
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.open_panel("Annotations")
    ui.goto_frame(10)
    ui.settle(500)


def beside_box_1(ui):
    """A background point close enough to box 1 for its ID to be predicted."""
    o = ui.tracks()["10"]["1"]
    p = ui.video_to_client(o["cx"] + o["width"] / 2 + 25, o["cy"])
    assert ui.js("([x, y]) => document.elementFromPoint(x, y).classList.contains('upper-canvas')", [p["x"], p["y"]])
    return p


def create(ui, key, p):
    ui.page.keyboard.down(key)
    ui.page.mouse.move(p["x"], p["y"])
    ui.page.mouse.down()
    if key == "Control":
        ui.page.mouse.move(p["x"] + 40, p["y"] + 30, steps=4)
    ui.page.mouse.up()
    ui.page.keyboard.up(key)
    ui.settle(500)


@pytest.mark.parametrize("key", ["Shift", "Control"])
def test_a_box_beside_one_whose_id_is_taken_gets_a_new_id(ui, sample_dir, key):
    ready(ui, sample_dir)
    before = ui.tracks()["10"]
    create(ui, key, beside_box_1(ui))
    after = ui.tracks()["10"]
    assert {i: after[i] for i in before} == before
    (new_id,) = after.keys() - before.keys()
    assert new_id == "0"                       # the smallest ID not on the frame
    assert ui.selected_id() == new_id
    assert ui.main_alert() is None


@pytest.mark.parametrize("key", ["Shift", "Control"])
@pytest.mark.parametrize("failure", ["() => { throw new Error('forced') }", "() => '2'"], ids=["throws", "taken"])
def test_without_a_free_id_no_box_is_created_and_the_user_is_told(ui, sample_dir, key, failure):
    ready(ui, sample_dir)
    ui.allow(r"predictForNewBox")
    p = beside_box_1(ui)
    ui.js("() => { overlay.idPredictor.computeDefaultNewID = " + failure + " }")
    before = ui.tracks()
    rects = ui.js("() => overlay.canvas1.getObjects().length")
    create(ui, key, p)
    ui.wait_main_alert("Box not created")
    assert ui.tracks() == before
    assert ui.js("() => overlay.canvas1.getObjects().length") == rects
