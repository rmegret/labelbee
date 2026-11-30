"""The dialog of the notification center, reached here through `mainAlert` (core/Alerts.js, used by the load errors)
and its history (ADR 0021). Finding F3 of README.md, fixed."""
import pytest

from test_k_csv_dialog_and_tree import open_picker_in_sample



def test_f3_an_alert_opened_while_the_previous_one_fades_out_still_appears(ui):
    """Bootstrap 3 lost a modal shown while the previous one was still hiding: its pending hide ran after the new show,
    hid it again and left the backdrop. The page now waits for the end of the hide."""
    ui.open()
    ui.mod("core/Alerts.js", "M.mainAlert('first')")
    ui.page.wait_for_selector("#mainAlertDialog", state="visible")
    ui.page.click("#mainAlertDialog .modal-footer button")          # the real Close button
    ui.mod("core/Alerts.js", "M.mainAlert('second')")                                    # right away, the first one is still fading out
    assert "second" in ui.wait_main_alert("second")
    ui.close_main_alert()
    ui.wait_js("document.querySelectorAll('.modal-backdrop').length === 0")   # no stuck backdrop


def test_f3_alerts_in_quick_succession_all_get_their_turn(ui):
    ui.open()
    for n in range(4):
        ui.mod("core/Alerts.js", "M.mainAlert('alert %d')" % n)
        assert ("alert %d" % n) in ui.wait_main_alert("alert %d" % n)
        ui.page.click("#mainAlertDialog .modal-footer button")      # close and go straight on to the next one
    ui.mod("core/Alerts.js", "M.mainAlert('last')")
    assert "last" in ui.wait_main_alert("last")
    ui.close_main_alert()
    ui.wait_js("document.querySelectorAll('.modal-backdrop').length === 0")


def test_a_second_alert_while_one_is_open_is_added_below(ui):
    """One dialog at a time: a message arriving while it is open is added to it (a repeat of the last one is not)."""
    ui.open()
    ui.mod("core/Alerts.js", "(M.mainAlert('one'), M.mainAlert('two'), M.mainAlert('two'))")
    ui.wait_main_alert("two")
    assert ui.page.locator("#mainAlertDialog .notification").all_inner_texts() == ["one", "two"]
    ui.close_main_alert()
    ui.mod("core/Alerts.js", "M.mainAlert('three')")
    assert "two" not in ui.wait_main_alert("three")


def history_rows(ui):
    ui.page.click("#notifications-button")
    ui.page.wait_for_selector("#notificationsDialog", state="visible")
    return [row.split("\t")[1:] for row in ui.page.locator("#notificationsDialog tbody tr").all_inner_texts()]


def test_n1_the_history_keeps_every_notification_and_only_some_open_the_dialog(ui):
    ui.open()
    ui.mod("core/Notifier.js", """(M.notify('info', 'quiet <img src=x onerror="window.__ran = 1">'),
                                  M.notify('warning', 'twice'), M.notify('warning', 'twice'),
                                  M.notify('error', 'inline', {source: 'load', shownInline: true}))""")
    assert ui.main_alert() is None                                          # none of these opens the dialog
    ui.mod("core/Alerts.js", "M.mainAlert('<div>loud<br><b>bold</b></div><img src=\\'images/BeeTrackerlogo.png\\'>')")
    ui.wait_main_alert("loud")
    ui.close_main_alert()
    assert history_rows(ui) == [                                            # newest first, markup shown as text only
        ["error", "alert", "loud\nbold"],
        ["error", "load", "inline"],
        ["warning (x2)", "", "twice"],
        ["info", "", 'quiet <img src=x onerror="window.__ran = 1">'],
    ]
    assert ui.js("window.__ran === undefined")


def test_n2_the_dialog_is_green_for_a_success_and_shows_plain_text(ui):
    ui.open()
    ui.mod("core/Notifier.js", "M.notify('success', 'saved <b>x</b>\\nsecond line', {source: 'alert'})")
    assert ui.wait_main_alert("saved") == "saved <b>x</b>\nsecond line"
    assert "alert-success" in ui.page.get_attribute("#mainAlertDialog .notification", "class")


def test_n3_the_empty_history_says_so(ui):
    ui.open(hash="", wait_video=False)
    assert history_rows(ui) == []
    assert ui.page.is_visible("#notificationsDialog .notifications-empty")


def test_load_from_data_video_reports_and_closes_the_picker(ui):
    """Step 15a2: a /data video load closes the picker and shows green; a failed one keeps it and shows red."""
    info = {"video_info": {"nb_frames": "40", "width": 480, "height": 270, "r_frame_rate": "20/1", "duration": "2"}}
    ui.open(hash="", wait_video=False)
    ui.open_panel("Video Info")

    def pick():
        ui.page.click("#loadVideoFromData")
        ui.page.click(".modal.in button:has-text('sample/')")
        ui.page.click(".modal.in button:has-text('sample.mp4 [data]')")
        ui.page.click(".modal.in .modal-footer button:has-text('Load')")

    ui.allow("404", "stream.json", "Unable to retrieve", "loading video")
    pick()                                   # the dev webapp has no .stream.json: the load fails
    ui.page.wait_for_selector("#mainAlertDialog.in .alert-danger:has-text('loading video')")
    ui.close_main_alert()
    assert ui.page.locator("#dialog-filepicker-from-server").is_visible()
    ui.page.click("#dialog-filepicker-from-server .modal-footer button:has-text('Close')")
    ui.page.wait_for_selector("#dialog-filepicker-from-server", state="hidden")

    ui.page.route("**/*.stream.json", lambda route: route.fulfill(json=info))
    pick()
    ui.close_load_success("Video loaded from ")
    ui.page.wait_for_selector("#dialog-filepicker-from-server", state="hidden")
    ui.wait_video()


def test_t1_draw_timeline_shows_the_frames_in_its_own_dialog(ui, sample_dir):
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.open_panel("Annotations")
    ui.click_box("1")
    draw = lambda: ui.page.dispatch_event("#drawTimelineButton", "click")        # in a section hidden by default
    draw()
    ui.page.wait_for_selector("#timelineDialog", state="visible")
    ui.wait_js("document.querySelectorAll('#timelineDialog .timeline-frames > div').length == 11")
    ui.wait_js("document.querySelector('#timelineDialog .timeline-status').textContent === ''")
    assert ui.page.inner_text("#timelineDialog .timeline-frames > div >> nth=5").strip() == "Frame 0"
    ui.page.click("#timelineDialog .modal-footer button")
    ui.page.wait_for_selector("#timelineDialog", state="hidden")
    ui.wait_js("!document.querySelector('.modal-backdrop')")                      # the close has finished
    ui.mod("SelectionControl.js", "M.deselectBee()")
    draw()                                                                        # nothing selected
    ui.wait_js("/please select an annotation/.test(document.querySelector('#timelineDialog .timeline-status').textContent)")
    assert ui.page.locator("#timelineDialog .timeline-frames > div").count() == 0
    ui.page.click("#timelineDialog .modal-footer button")
    ui.page.wait_for_selector("#timelineDialog", state="hidden")
    assert history_rows(ui)[0] == ["warning", "", "Timeline: please select an annotation"]


# The warnings and successes that used to be written in the box above the video (step 15d): history only, no dialog.
def only_history(ui, *expected):
    """`expected`: (level, text) newest first; nothing opened a dialog."""
    assert ui.main_alert() is None
    assert history_rows(ui)[:len(expected)] == [[level, "", text] for level, text in expected]


def with_tracks(ui, sample_dir):
    ui.open()
    ui.load_events(sample_dir / "events_v2.json")
    ui.wait_tracks()
    ui.open_panel("Annotations")


def test_w1_swap_id_with_nothing_selected(ui, sample_dir):
    with_tracks(ui, sample_dir)
    ui.page.click("#swapID")
    only_history(ui, ("warning", "No bee selected"))


def test_w2_id_field_refused_then_accepted(ui, sample_dir):
    with_tracks(ui, sample_dir)
    ui.open_subpanel("BeeID")
    ui.goto_frame(10)                                                  # ids 1 and 2
    ui.click_box("1")
    ui.page.fill("#I", "1")                                            # the id it already has
    ui.page.press("#I", "Enter")
    ui.click_box("1")
    ui.page.fill("#I", "9")
    ui.page.press("#I", "Enter")
    ui.wait_js("!!events.toObject()[10][9]")
    only_history(ui, ("success", "ID changed succesfully!"), ("warning", "ID not changed"))


def test_w3_new_box_with_an_id_already_on_the_frame(ui, sample_dir):
    with_tracks(ui, sample_dir)
    ui.mod("overlay/BeeRect.js", "M.createRect('1', 10, 10, 20, 20, 0)")
    only_history(ui, ("warning", "Bee 1 already exists in this frame: created with id 0"))


def test_w4_draft_with_an_id_already_on_the_frame_is_refused(ui, sample_dir):
    with_tracks(ui, sample_dir)
    assert ui.mod("commands/EditActions.js", "M.submitDraft({obs: {frame: 0}, id: '1'})") is False
    only_history(ui, ("warning", "Conflict of ID: bee 1 already exists in this frame."))


def test_w5_new_box_for_a_tag_that_is_not_on_the_frame(ui, sample_dir):
    with_tracks(ui, sample_dir)
    ui.js("selection.select(0, '99')")
    ui.mod("overlay/Mouse.js", "M.newRectForCurrentTag()")
    only_history(ui, ("warning", "Current tag not visible in this frame. Try Next or Prev event"))


@pytest.mark.parametrize("method, what", [("drawTimelinePickFrameMode", "frame"), ("drawImagePickFlowerMode", "flower")])
def test_w6_pick_mode_without_its_annotation(ui, sample_dir, method, what):
    with_tracks(ui, sample_dir)
    ui.js("""() => { overlay.interaction.mode = 'pick-frame'; overlay.interaction.opts = {id: '99', frame: 0};
                    return overlay.modes['pick-frame'].%s() }""" % method)
    only_history(ui, ("warning", "Timeline: didn't find annotation to pick %s for" % what))


def test_w7_a_file_that_cannot_be_loaded_opens_the_dialog_over_the_picker(ui, sample_dir):
    (sample_dir / "zz_bad.csv").write_text("nothing,useful\n1,2\n")
    ui.open()
    open_picker_in_sample(ui)
    ui.page.click(".modal.in button:has-text('zz_bad.csv [data]')")
    ui.page.wait_for_selector(".modal.in .file-schema-validation .bad")
    ui.page.click(".modal.in .modal-footer button:has-text('Load')")
    assert "Cannot load zz_bad.csv: " in ui.wait_main_alert("Cannot load")
    ui.close_main_alert()
    ui.page.wait_for_selector("#dialog-filepicker-from-server", state="visible")   # the picker stays, and still works
    ui.page.click("#dialog-filepicker-from-server button:has-text('tags.csv [data]')")
    ui.page.wait_for_selector("#dialog-filepicker-from-server .file-schema-validation .ok")
    ui.page.click("#dialog-filepicker-from-server .modal-footer button:has-text('Load')")
    ui.page.wait_for_selector("#dialog-filepicker-from-server", state="hidden")
    ui.close_load_success("loaded as ")
    ui.wait_js("document.querySelectorAll('.modal-backdrop').length === 0")


def server_dialog_message(ui):
    return ui.page.inner_text("#from-server-dialog .modal-message").strip()


def test_f1_a_load_started_in_the_server_dialog_reports_there_and_in_the_history(ui):
    """Step 15f: the dialog passes its reporter; the error stays in it, no second dialog, and the history has it."""
    ui.allow(r"sort_(both|asc|desc)\.png", "500", "AJAX ERROR", "loading events", "video_data id=4")
    ui.open()
    ui.page.route("**/api/v1/annotation/4", lambda route: route.fulfill(status=500, body="boom"))
    ui.js("fromServerDialog.openRecentLoadingDialog('event')")
    ui.page.wait_for_selector("#from-server-dialog", state="visible")
    ui.js("fromServerDialog.showAdvancedLoadingDialog(false)")
    ui.page.click("#from-server-dialog button:has-text('Load #4')")
    ui.wait_js("/Could not load video_data id=4/.test(document.querySelector('#from-server-dialog .modal-message').textContent)")
    assert ui.main_alert() is None
    ui.page.click("#from-server-dialog .modal-footer button")
    ui.page.wait_for_selector("#from-server-dialog", state="hidden")
    rows = history_rows(ui)
    assert rows[0][:2] == ["error", "load"] and "Could not load video_data id=4" in rows[0][2]
    assert not any("Please wait" in r[2] for r in rows)                           # waiting texts are not recorded


def test_f2_a_load_not_started_in_the_server_dialog_reports_in_the_main_alert_even_while_it_is_open(ui):
    ui.allow(r"sort_(both|asc|desc)\.png", "404", "AJAX ERROR", "loading events", "nowhere")
    ui.open()
    ui.js("fromServerDialog.openRecentLoadingDialog('event')")
    ui.page.wait_for_selector("#from-server-dialog", state="visible")
    ui.mod("commands/LoadFromServer.js", "void M.loadCSVFromServer('/nowhere.csv', 'tracks').catch(() => {})")
    ui.page.wait_for_selector("#mainAlertDialog.in .alert-danger:has-text('loading tracks CSV from /nowhere.csv')")
    assert "nowhere" not in server_dialog_message(ui)


def test_f3_a_failed_video_list_stays_in_the_dialog_and_is_recorded(ui):
    ui.allow(r"sort_(both|asc|desc)\.png", "500", "video list", "videos")
    ui.open(hash="", wait_video=False)
    ui.page.route("**/api/v1/videos", lambda route: route.fulfill(status=500, body="boom"))
    ui.open_panel("Video Info")
    ui.page.click("#loadVideoFromDB")
    ui.page.wait_for_selector("#from-server-dialog", state="visible")
    ui.mod("dialogs/VideoListBrowser.js", "M.fetchVideoList()")           # the list was fetched before the route was set
    ui.wait_js("/Unable to retrieve video list|User is not logged in/.test(document.querySelector('#from-server-dialog .modal-message').textContent)")
    assert ui.main_alert() is None
    ui.page.click("#from-server-dialog .modal-footer button")
    ui.page.wait_for_selector("#from-server-dialog", state="hidden")
    assert [r[:2] for r in history_rows(ui)] == [["error", "load"]]


def test_f4_database_tags_load_from_the_server_dialog_what_is_shown(ui):
    """The Loading/Tags loaded/ERROR lines of `loadEvents` look for an h4 inside the message area, which is the h4 itself."""
    ui.allow(r"sort_(both|asc|desc)\.png", "404", "rest/v2", "tag file", "loadTags", "tags format")
    ui.open()
    ui.js("fromServerDialog.openRecentLoadingDialog('event')")
    ui.page.wait_for_selector("#from-server-dialog", state="visible")
    ui.js("fromServerDialog.showAdvancedLoadingDialog(false)")
    ui.page.wait_for_selector("#from-server-dialog #TagOrEventFileListFromServer tbody tr")
    ui.js("fromServerDialog.data_type = 'tag'")
    ui.page.click("#from-server-dialog button:has-text('Load #4')")
    ui.page.wait_for_timeout(1000)
    assert "ERROR" not in ui.page.inner_text("#from-server-dialog")
    assert server_dialog_message(ui) == ""
    assert ui.main_alert() is None


@pytest.mark.parametrize("answer, expected", [
    ({"status": 500, "body": "<h1>boom</h1>"}, "Cannot list the folder {}: 500"),
    ({"status": 200, "content_type": "application/json", "body": "{}"}, "Format error in server response"),
], ids=["server error", "bad answer"])
def test_a_folder_that_cannot_be_listed_is_told_in_a_dialog(ui, answer, expected):
    ui.allow("500", "AJAX ERROR")
    ui.open()
    ui.open_subpanel("Server storage")
    ui.page.click("a[onclick*='pickEventsCSVDialog']")
    ui.page.wait_for_selector(".modal.in button:has-text('sample/')")
    ui.page.route("**/sample*format=json*", lambda route: route.fulfill(**answer))
    ui.page.click(".modal.in button:has-text('sample/')")
    shown = ui.wait_main_alert("Format error" if "Format" in expected else "Cannot list the folder")
    assert expected.split("{}")[0] in shown and "boom" not in shown
    ui.close_main_alert()
    assert ui.page.locator("#dialog-filepicker-from-server").is_visible()
    ui.page.click("#dialog-filepicker-from-server .modal-footer button:has-text('Close')")
    ui.page.wait_for_selector("#dialog-filepicker-from-server", state="hidden")
    assert history_rows(ui)[0][:2] == ["error", "load"]


def test_an_advanced_list_that_cannot_be_read_is_told_in_a_dialog(ui):
    ui.allow(r"sort_(both|asc|desc)\.png", "500", "AJAX ERROR")
    ui.open()
    ui.js("fromServerDialog.openRecentLoadingDialog('event')")
    ui.page.wait_for_selector("#from-server-dialog", state="visible")
    ui.wait_js("!/Please wait/.test(document.querySelector('#from-server-dialog .modal-message').textContent)")
    ui.settle(500)
    ui.page.route("**/api/v1/annotations?*", lambda route: route.fulfill(status=500, body="boom"))
    ui.js("fromServerDialog.showAdvancedLoadingDialog(false)")
    text = "Cannot list the event files: 500"
    assert text in ui.wait_main_alert(text)
    assert text in server_dialog_message(ui)
    ui.close_main_alert()
    ui.page.click("#from-server-dialog .modal-footer button")
    ui.page.wait_for_selector("#from-server-dialog", state="hidden")
    assert history_rows(ui)[0][:2] == ["error", "load"]
