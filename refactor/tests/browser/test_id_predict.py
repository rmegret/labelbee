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


def test_a_box_on_a_tag_whose_id_is_taken_gets_the_smallest_unused_id(ui, sample_dir):
    """Frame 10 holds ids 1 and 2; the tag under the pointer reads 1. Counting up from 1 would give 3, not 0."""
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.goto_frame(10)
    ui.settle(500)
    r = ui.canvas_rect()
    at = (r["x"] + 0.7 * r["w"], r["y"] + 0.8 * r["h"])
    c = ui.js("""([x, y]) => { const c = overlay.canvas1.upperCanvasEl.getBoundingClientRect(),
        p = overlay.canvasToVideoPoint({x: x - c.x, y: y - c.y}); return [p.x, p.y] }""", list(at))
    tag = {"id": 1, "dm": 60, "c": c, "hamming": 0, "goodness": 45.5,
           "p": [[c[0] + dx, c[1] + dy] for dx, dy in [(-14, -14), (14, -14), (14, 14), (-14, 14)]]}
    ui.load_tags(ui.write("tags_taken_id.json", {"10": {"tags": [tag]}}))
    ui.wait_js("Object.keys(AnnotationStore.getTags()).length > 0")
    ui.settle(500)
    ui.page.keyboard.down("Shift")
    ui.page.mouse.click(*at)
    ui.page.keyboard.up("Shift")
    ui.settle(500)
    assert sorted(ui.tracks()["10"]) == ["0", "1", "2"]
    assert ui.selected_id() == "0"
    assert ui.mod("dialogs/NotificationCenter.js", "[M.history.at(-1).level, M.history.at(-1).text]") == [
        "warning", "Bee 1 already exists in this frame: created with id 0"]
