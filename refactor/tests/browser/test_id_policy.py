"""ADR 0022: what typing a taken ID in currID does, by policy, and the menu that picks it. Frame 10 of the sample holds ids 1 and 2."""
import pytest

DIALOG = ".choice-dialog"


def ready(ui, sample_dir, policy=None):
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.open_panel("Annotations")
    ui.open_subpanel("BeeID")
    ui.goto_frame(10)
    if policy:
        ui.page.click("#idPolicyMenu .dropdown-toggle")
        ui.page.click(f"#idPolicyMenu a[data-value={policy}]")


def positions(ui):
    """{id: cx} of frame 10: tells which box has which id."""
    return {i: o["cx"] for i, o in ui.tracks()["10"].items()}


def type_id(ui, old, new):
    ui.click_box(old)
    ui.page.fill("#I", new)
    ui.page.press("#I", "Enter")


def dialog_text(ui):
    ui.page.wait_for_selector(DIALOG + ".in")
    ui.wait_js("!!document.activeElement.closest('.choice-dialog')")   # shown: the primary button has the focus
    return ui.page.inner_text(DIALOG)


def answer(ui, choice):
    ui.page.click(f"{DIALOG} button[data-choice={choice}]")
    ui.page.wait_for_selector(DIALOG, state="detached")
    ui.settle()


def last_notification(ui):
    return ui.mod("dialogs/NotificationCenter.js", "[M.history.at(-1).level, M.history.at(-1).text]")


def test_default_policy_is_safe_and_the_menu_shows_and_changes_it(ui, sample_dir):
    ready(ui, sample_dir)
    shown = lambda: ui.page.inner_text("#idPolicyMenu .dropdown-toggle").split()
    assert shown() == ["ID", "conflict:", "safe"]
    ui.page.click("#idPolicyMenu .dropdown-toggle")
    assert ui.page.locator("#idPolicyMenu li a").evaluate_all("(a) => a.map(e => e.dataset.value)") == ["safe", "swap", "replace"]
    unclipped = """(a) => a.every(e => { const r = e.getBoundingClientRect();
        return [r.left + 3, r.right - 3].every(x => e.contains(document.elementFromPoint(x, r.top + r.height / 2))); })"""
    assert ui.page.locator("#idPolicyMenu li a").evaluate_all(unclipped)           # both ends of each entry can be clicked
    ui.page.click("#idPolicyMenu a[data-value=replace]")
    assert shown()[-1] == "replace"
    assert ui.js("labelForm.config.existingIdPolicy") == "replace"
    ui.js("labelForm.config.existingIdPolicy = 'swap'; labelForm.update()")       # set from the console: the menu follows
    assert shown()[-1] == "swap"


def test_safe_the_default_tells_and_changes_nothing(ui, sample_dir):
    ready(ui, sample_dir)
    before = positions(ui)
    type_id(ui, "1", "2")
    assert "Bee 2 already exists in frame 10." in dialog_text(ui)
    assert ui.page.locator(DIALOG + " .modal-footer button").all_inner_texts() == ["OK"]
    ui.page.keyboard.press("Enter")
    ui.page.wait_for_selector(DIALOG, state="detached")
    assert positions(ui) == before
    assert ui.page.input_value("#I") == "1"
    assert last_notification(ui) == ["error", "ID not changed: bee 2 already exists in frame 10."]
    assert ui.main_alert() is None


def test_swap_confirmed_exchanges_the_two_ids(ui, sample_dir):
    ready(ui, sample_dir, "swap")
    before = positions(ui)
    type_id(ui, "1", "2")
    assert "1 will become 2, and the other box 2 will become 1" in dialog_text(ui)
    assert positions(ui) == before                                      # nothing before the answer
    ui.page.keyboard.press("Enter")                                     # Confirm has the focus
    ui.page.wait_for_selector(DIALOG, state="detached")
    ui.settle()
    assert positions(ui) == {"1": before["2"], "2": before["1"]}
    assert str(ui.selected_id()) == "2"
    assert last_notification(ui) == ["success", "IDs 1 and 2 swapped."]


def test_replace_confirmed_gives_the_other_box_a_free_id(ui, sample_dir):
    ready(ui, sample_dir, "replace")
    before = positions(ui)
    type_id(ui, "1", "2")
    text = dialog_text(ui)
    assert "Selected box: 1 will become 2." in text and "Existing box: 2 will become 0." in text
    answer(ui, "confirm")
    assert positions(ui) == {"2": before["1"], "0": before["2"]}
    assert {i: str(o["ID"]) for i, o in ui.tracks()["10"].items()} == {"2": "2", "0": "0"}
    assert str(ui.selected_id()) == "2" and ui.page.input_value("#I") == "2"


@pytest.mark.parametrize("policy", ["swap", "replace"])
@pytest.mark.parametrize("how", ["button", "escape"])
def test_cancel_changes_nothing_and_restores_the_field(ui, sample_dir, policy, how):
    ready(ui, sample_dir, policy)
    before = positions(ui)
    type_id(ui, "1", "2")
    dialog_text(ui)
    if how == "button":
        answer(ui, "cancel")
    else:
        ui.page.keyboard.press("Escape")
        ui.page.wait_for_selector(DIALOG, state="detached")
    assert positions(ui) == before
    assert ui.page.input_value("#I") == "1"
    assert last_notification(ui) == ["warning", "ID not changed"]
    assert ui.page.locator(".modal-backdrop").count() == 0


def test_a_confirmed_change_is_dropped_when_the_frame_changed_meanwhile(ui, sample_dir):
    ready(ui, sample_dir, "swap")
    before = positions(ui)
    type_id(ui, "1", "2")
    dialog_text(ui)
    ui.js("videoControl.seekFrame(5)")
    ui.wait_js("videoControl.getCurrentFrame() === 5")
    answer(ui, "confirm")
    assert positions(ui) == before
    assert "the frame or the selected box changed" in ui.main_alert()


@pytest.mark.parametrize("policy", ["safe", "swap", "replace"])
def test_a_free_id_is_changed_without_a_dialog(ui, sample_dir, policy):
    ready(ui, sample_dir, policy)
    type_id(ui, "1", "9")
    ui.wait_js("!!events.toObject()[10][9]")
    assert ui.page.locator(DIALOG).count() == 0


@pytest.mark.parametrize("typed", ["", "   "])
def test_a_blank_id_is_refused_and_the_field_restored(ui, sample_dir, typed):
    ready(ui, sample_dir)
    before = positions(ui)
    type_id(ui, "1", typed)
    ui.wait_main_alert("the ID cannot be blank")
    ui.close_main_alert()
    assert positions(ui) == before
    assert ui.page.input_value("#I") == "1"
    assert last_notification(ui) == ["error", "ID not changed: the ID cannot be blank."]
