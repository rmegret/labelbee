"""Section A of tests/CHECKLIST.md: the page as it always worked (load, play, seek, select, create, edit, undo, swap id,
delete). Every test also checks the console at teardown (item E1, see conftest.py)."""
import json


def test_a1_page_opens_and_shows_the_video(ui):
    ui.open()
    assert ui.js("[videoControl.video.videoWidth, videoControl.video.videoHeight]") == [480, 270]
    assert ui.frame() == 0
    assert ui.video_info()["nframes"] == 40


def test_a2_play_and_pause(ui):
    ui.open()
    ui.page.click("#play")
    ui.wait_js("videoControl.getCurrentFrame() > 2")
    ui.page.click("#play")                       # same button: pause
    stopped_at = ui.frame()
    ui.page.wait_for_timeout(400)
    assert ui.frame() == stopped_at


def test_a3_seek_by_frame_box_and_by_chronogram(ui, sample_dir):
    ui.open()
    ui.goto_frame(25)
    assert ui.frame() == 25
    ui.load_events(sample_dir / "events_v2.json")      # the chronogram needs something to draw
    ui.wait_tracks()
    x = ui.js("""() => { const t = [...document.querySelectorAll('#svgVisualize text')].find(t => t.textContent.trim() === '20');
                         const r = t.getBoundingClientRect(); return r.x + r.width / 2; }""")
    y = ui.js("(() => { const r = document.querySelector('#svgVisualize rect.plotAreaBackground').getBoundingClientRect(); return r.y + r.height / 2; })()")
    ui.page.mouse.click(x, y)
    ui.wait_js("Math.abs(videoControl.getCurrentFrame() - 20) <= 1")


def test_a4_click_a_box_selects_it(ui, sample_dir):
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.open_panel("Annotations")
    assert ui.js("$('#deleteButton').hasClass('disabled')") is True     # nothing selected yet
    ui.click_box("1")
    assert ui.selected_id() == "1"
    assert ui.js("$('#deleteButton').hasClass('disabled')") is False


def test_a5_shift_click_creates_an_observation(ui, sample_dir):
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    before = ui.n_observations()
    ui.shift_click_background()
    ui.wait_js("(n) => Object.values(events.toObject()).reduce((a, f) => a + Object.keys(f || {}).length, 0) === n + 1", arg=before)
    assert len(ui.boxes()) == 2                   # frame 0 had one box, now two
    new_id = ui.selected_id()
    assert new_id in ui.tracks()["0"]


def test_a6_edit_a_box_and_its_label_and_keep_it(ui, sample_dir):
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.open_panel("Annotations")
    ui.click_box("1")
    x0 = ui.tracks()["0"]["1"]["x"]
    p = ui.box_center("1")                        # drag the box 30 px to the right
    ui.page.mouse.move(p["x"], p["y"])
    ui.page.mouse.down()
    ui.page.mouse.move(p["x"] + 15, p["y"], steps=5)
    ui.page.mouse.move(p["x"] + 30, p["y"], steps=5)
    ui.page.mouse.up()
    ui.wait_js("(x0) => events.toObject()['0']['1'].x > x0 + 10", arg=x0)
    ui.open_subpanel("Labels")
    ui.page.click("button.labeltoggle[thelabel=pollen]:visible")
    ui.goto_frame(10)                             # leave the frame and come back: the edit must be kept
    ui.goto_frame(0)
    obs = ui.tracks()["0"]["1"]
    assert obs["x"] > x0 + 10
    assert "pollen" in obs["labels"]
    assert "bool_acts" not in obs                 # derived from the labels since slice 5 step 4
    assert ui.mod("annotation/Labels.js", "M.bool_acts(arg)", obs)[1] is True   # pollen is the second flag (BEH-701)


def test_a7_a_delete_is_final(ui, sample_dir):
    """Undo was removed (ADR 0019 Ez7), to be rebuilt once the command layer is clean: no Undo control, and a delete is final."""
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.open_panel("Annotations")
    assert ui.page.locator("#undoButton").count() == 0
    n = ui.n_observations()
    ui.click_box("1")
    ui.page.click("#deleteButton")
    ui.wait_js("(n) => !(events.toObject()['0'] || {})['1']", arg=n)     # the emptied frame is pruned
    assert ui.n_observations() == n - 1
    ui.page.wait_for_timeout(300)
    assert ui.n_observations() == n - 1


def test_a8_swap_id_from_the_current_frame_to_the_end(ui, sample_dir):
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.open_panel("Annotations")
    ui.goto_frame(10)
    ui.click_box("1")
    ui.page.click("#swapID")
    ui.page.fill("#swapNewIDInput", "7")
    ui.page.click("#swapIdNext")
    ui.page.click("#swapIdConfirm")
    ui.page.wait_for_selector("#swapIdDialog", state="hidden")
    ui.wait_js("Object.values(events.toObject()[10] || {}).some(o => String(o.ID) === '7')")
    original = json.loads((sample_dir / "events_v2.json").read_text())["data"]
    expected = {f: sorted(("7" if str(e["id"]) == "1" and int(f) >= 10 else str(e["id"])) for e in evs) for f, evs in original.items()}
    tracks = ui.tracks()
    assert {f: sorted(obs.keys()) for f, obs in tracks.items()} == expected
    assert tracks["10"]["7"]["ID"] == "7"


def test_a8b_swap_id_shows_a_summary_and_cancel_changes_nothing(ui, sample_dir):
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.open_panel("Annotations")
    ui.goto_frame(10)
    ui.click_box("1")
    before = ui.tracks()
    ui.page.click("#swapID")
    ui.page.wait_for_selector("#swapNewIDInput:focus")
    assert not ui.page.is_visible("#swapIdConfirm")
    ui.page.fill("#swapNewIDInput", "7")
    ui.page.click("#swapIdNext")
    assert ui.page.inner_text("#swapIdDialog .swap-text").startswith("Swap ID 1 with 7 nframes=")
    assert not ui.page.is_visible("#swapNewIDInput") and not ui.page.is_visible("#swapIdNext")
    ui.page.click("#swapIdDialog .modal-footer button:has-text('Cancel')")
    ui.page.wait_for_selector("#swapIdDialog", state="hidden")
    assert ui.tracks() == before
    ui.page.click("#swapID")                                                # opens at the first stage again
    ui.page.wait_for_selector("#swapNewIDInput:focus")
    assert ui.page.input_value("#swapNewIDInput") == "1" and not ui.page.is_visible("#swapIdConfirm")


def test_a9_delete_removes_the_box_and_the_chronogram_interval(ui, sample_dir):
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.open_panel("Annotations")
    items = ui.js("document.body.innerText.match(/data: (\\d+) items/)[1]")
    ui.click_box("1")
    ui.page.click("#deleteButton")
    ui.wait_js("!(events.toObject()['0'] || {})['1']")     # the emptied frame is pruned
    assert ui.boxes() == []
    ui.wait_js("(n) => document.body.innerText.includes('data: ' + (Number(n) - 1) + ' items')", arg=items)
