"""A long press on the video of a touch screen does what a Shift+click does: it creates a box. A tap acts when the finger
is lifted. Real touches are sent through the browser (CDP), so that fabric's own touch handling is in the loop."""
import pytest

HOLD_MS = 500


@pytest.fixture(scope="session")
def browser_context_args(browser_context_args):
    return {**browser_context_args, "has_touch": True}


class Finger:
    def __init__(self, ui):
        self.ui = ui
        self.cdp = ui.page.context.new_cdp_session(ui.page)

    def send(self, kind, *points):
        self.cdp.send("Input.dispatchTouchEvent",
                      {"type": kind, "touchPoints": [{"x": x, "y": y, "id": i} for i, (x, y) in enumerate(points)]})

    def press(self, x, y, ms, move=0):
        self.send("touchStart", (x, y))
        if move:
            self.send("touchMove", (x + move, y))
        self.ui.page.wait_for_timeout(ms)
        self.send("touchEnd")
        self.ui.settle(500)


def ready(ui, sample_dir):
    # fabric 1.6 (extern) calls preventDefault in its document touchmove listener, which Chrome makes passive
    ui.allow(r"Unable to preventDefault inside passive event listener")
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.open_panel("Annotations")
    ui.settle()
    assert ui.js("() => fabric.isTouchSupported")
    r = ui.canvas_rect()
    return Finger(ui), (r["x"] + 0.7 * r["w"], r["y"] + 0.8 * r["h"]), r


def boxes(ui):
    return {i: (o["x"], o["y"], o["width"], o["height"]) for i, o in ui.tracks()["0"].items()}


def test_a_long_press_creates_the_box_that_a_shift_click_creates(ui, sample_dir):
    finger, (x, y), _ = ready(ui, sample_dir)
    before = boxes(ui)
    ui.page.keyboard.down("Shift")
    ui.page.mouse.click(x, y)
    ui.page.keyboard.up("Shift")
    ui.settle(500)
    by_click = {i: b for i, b in boxes(ui).items() if i not in before}
    assert len(by_click) == 1
    ui.page.click("#deleteButton")
    ui.settle(500)
    assert boxes(ui) == before

    finger.send("touchStart", (x, y))
    ui.page.wait_for_timeout(HOLD_MS + 300)
    held = {i: b for i, b in boxes(ui).items() if i not in before}      # it appears while the finger is still down
    finger.send("touchEnd")
    ui.settle(500)
    assert held.keys() == by_click.keys()
    (new_id,) = held
    assert held[new_id] == pytest.approx(by_click[new_id], abs=3)       # same place and size
    assert {i: b for i, b in boxes(ui).items() if i not in before} == held
    assert ui.selected_id() == new_id


def test_a_long_press_keeps_the_selected_id_for_the_new_box(ui, sample_dir):
    """As a Shift+click: the touch does not deselect before the press is known to be long."""
    finger, (x, y), _ = ready(ui, sample_dir)
    ui.click_box("1")
    ui.goto_frame(2)
    ui.settle(500)
    assert "1" not in ui.tracks().get("2", {})
    assert ui.js("() => selection.getId()") == "1"
    finger.send("touchStart", (x, y))
    ui.page.wait_for_timeout(150)
    assert ui.js("() => selection.getId()") == "1"
    ui.page.wait_for_timeout(HOLD_MS + 300)
    finger.send("touchEnd")
    ui.settle(500)
    assert "1" in ui.tracks()["2"]


@pytest.mark.parametrize("gesture", ["tap", "slide", "two fingers"])
def test_other_touches_create_no_box(ui, sample_dir, gesture):
    finger, (x, y), _ = ready(ui, sample_dir)
    ui.click_box("1")
    ui.settle(300)
    before = ui.tracks()
    if gesture == "tap":
        finger.press(x, y, 100)
        assert ui.js("() => selection.getId()") is None                 # a tap on the background still deselects
    elif gesture == "slide":
        finger.press(x, y, HOLD_MS + 300, move=40)
    else:
        finger.send("touchStart", (x, y))
        finger.send("touchStart", (x, y), (x - 60, y))
        ui.page.wait_for_timeout(HOLD_MS + 300)
        finger.send("touchEnd")
        ui.settle(500)
    assert ui.tracks() == before


def test_a_long_press_on_a_box_creates_no_box(ui, sample_dir):
    finger, _, _ = ready(ui, sample_dir)
    ui.click_box("1")
    ui.settle(300)
    at = ui.js("""() => { const o = overlay.getActiveRect(), c = overlay.canvas1.upperCanvasEl.getBoundingClientRect(),
        p = o.getCenterPoint(); return [c.x + p.x, c.y + p.y] }""")
    before = ui.tracks()
    finger.press(at[0], at[1], HOLD_MS + 300)
    assert ui.tracks() == before


def shift_click_box(ui, x, y):
    """{id: box} that a Shift+click at (x, y) creates; it is deleted again."""
    before = boxes(ui)
    ui.page.keyboard.down("Shift")
    ui.page.mouse.click(x, y)
    ui.page.keyboard.up("Shift")
    ui.settle(500)
    made = {i: b for i, b in boxes(ui).items() if i not in before}
    ui.page.click("#deleteButton")
    ui.settle(500)
    assert boxes(ui) == before
    return made


@pytest.mark.parametrize("pointer", ["tap", "mouse click"])
def test_new_annotation_mode_creates_one_box_where_the_pointer_is(ui, sample_dir, pointer):
    finger, (x, y), _ = ready(ui, sample_dir)
    expected = shift_click_box(ui, x, y)
    before = boxes(ui)
    ui.js("() => { overlay.opts.clickModeNewAnnotation = true }")
    if pointer == "tap":
        finger.press(x, y, 100)
    else:
        ui.page.mouse.click(x, y)
        ui.settle(500)
    ui.page.wait_for_timeout(500)                                        # no second box from an emulated mouse event
    made = {i: b for i, b in boxes(ui).items() if i not in before}
    assert made.keys() == expected.keys()
    (new_id,) = made
    assert made[new_id] == pytest.approx(expected[new_id], abs=3)


@pytest.mark.parametrize("pointer", ["tap", "mouse click"])
def test_select_trajectory_mode_finds_the_box_under_the_pointer(ui, sample_dir, pointer):
    finger, _, _ = ready(ui, sample_dir)
    at = ui.box_center("1")                                              # where bee 1 is in frame 0
    ui.goto_frame(2)
    ui.settle(500)
    ui.js("() => { overlay.opts.clickModeSelectMultiframe = true; overlay.opts.showObsTracks = true }")
    before = ui.tracks()
    if pointer == "tap":
        finger.press(at["x"], at["y"], 100)
    else:
        ui.page.mouse.click(at["x"], at["y"])
    ui.settle(800)
    assert ui.tracks() == before
    assert ui.js("() => String(selection.getId())") == "1"
    assert ui.frame() == 0
