"""The dialog of the notification center, reached here through `mainAlert` (core/Alerts.js, used by the load errors)
and its history (ADR 0021). Finding F3 of README.md, fixed."""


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
