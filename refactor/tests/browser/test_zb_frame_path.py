"""The frame path as it is (ADR 0023 step 9b), per mode: order, picture drawn, quick repeated requests, hover, mode change,
video change, play. Tests named `..._today_...` pin a behaviour that analysis 14 lists as a finding: the step that changes
it changes the test.

Which frame is on the canvas: its pixels are compared with the 40 frames of the sample, read by a `<video>` of its own.
No events are loaded, so the canvas holds the picture only. In the cache modes a gate in front of the real decoder
(`HOLD_JS`) lets a test decide when each decode runs. Hover answers: test_n_hover_control.py. Delays are not tested
here (refactor/tools/frame_timing.py)."""
import pytest

SETUP_JS = r"""async () => {
  const load = (p) => import(new URL('js/' + p, document.baseURI).href);
  const { logging, refreshLog } = await load('core/Notifier.js');
  const v = document.createElement('video'); v.muted = true;
  await new Promise((r) => { v.onloadeddata = r; v.src = videoControl.video.currentSrc; });
  const small = document.createElement('canvas'); small.width = 96; small.height = 54;
  const ctx = small.getContext('2d', { willReadFrequently: true });
  const grab = (src) => { ctx.drawImage(src, 0, 0, 96, 54); return ctx.getImageData(0, 0, 96, 54).data; };
  const refs = [];
  for (let f = 0; f < 40; f++) {
    await new Promise((r) => { v.onseeked = r; v.currentTime = (f + 0.5) / 20; });
    refs.push(grab(v));
  }
  const distance = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
  // nearest reference frame of a picture, or null when none is near (blank canvas, message...)
  const nearest = (p) => {
    let best = 0, d = Infinity;
    refs.forEach((r, f) => { const x = distance(p, r); if (x < d) { d = x; best = f; } });
    return { frame: d < 3 ? best : null, distance: d };
  };
  const { overlay } = await load('core/PageObjects.js');
  window.__shown = () => nearest(grab(overlay.ctx.canvas)).frame;
  window.__element = () => nearest(grab(videoControl.video)).frame;
  window.__refGap = Math.min(...refs.flatMap((a, i) => refs.slice(i + 1).map((b) => distance(a, b))));
  window.__changed = [];
  $(videoControl).on('frame:changed', () => window.__changed.push(
    { frame: videoControl.currentFrame, shown: __shown(), field: $('#currentFrame').val() }));
  logging.frameTiming = true;
  window.__log = refreshLog;
}"""

# each decode waits until the test lets it run (`__run`) or fail (`__fail`); `__held` lists the frames waiting
HOLD_JS = r"""() => {
  const vc = videoControl.videoCache;
  const decode = vc.decoder.decode.bind(vc.decoder);
  window.__held = new Map();
  vc.decoder.decode = async (url, frame, fps) => {
    await new Promise((resolve, reject) => __held.set(frame, { resolve, reject }));
    return decode(url, frame, fps);
  };
  window.__run = (f) => { __held.get(f).resolve(); __held.delete(f); };
  window.__fail = (f) => { __held.get(f).reject(new Error('test: decode failed')); __held.delete(f); };
}"""

NOW = "() => ({frame: videoControl.currentFrame, shown: __shown(), mode: videoControl.currentMode})"


def _open(ui):
    ui.open()
    ui.settle()                                          # the refresh 500 ms after the video load shows frame 0 again
    ui.js(SETUP_JS)
    assert ui.js("window.__refGap") > 3                  # the frames of the sample can be told apart


def _quiet(ui, ms=300):
    ui.page.wait_for_timeout(ms)


def _wait_frame(ui, frame):
    ui.wait_js("(f) => videoControl.currentFrame === f && __changed.some((c) => c.frame === f)", frame)


def _seek(ui, frame):
    ui.js("(f) => { videoControl.seekFrame(f); }", frame)
    _wait_frame(ui, frame)


def _clear(ui):
    ui.js("() => { __changed.length = 0; __log.clear(); }")


def _cache_mode(ui):
    ui.js("() => { videoControl.currentMode = 'cache'; }")


def _let_decode(ui, frame):
    """Wait until the decode of `frame` is the one waiting, let it run."""
    ui.wait_js("(f) => __held.has(f)", frame)
    ui.js("(f) => __run(f)", frame)


def _asked(ui, frame):
    """Wait until playback has asked for `frame` (the cache may decode it ahead of that, as a prefetch)."""
    ui.wait_js("(f) => videoControl.getRequestedFrame() === f", frame)


def _drain(ui):
    """Let the decodes held run until the queue is idle."""
    ui.wait_js("() => { for (const f of [...__held.keys()]) __run(f);"
               " return videoControl.videoCache.queryQueue.length === 0 && !videoControl.videoCache.processingQueue; }")
    _quiet(ui, 100)


def _queue_idle(ui):
    ui.wait_js("videoControl.videoCache.queryQueue.length === 0 && !videoControl.videoCache.processingQueue")
    _quiet(ui, 100)


def _changed_frames(ui):
    return [c["frame"] for c in ui.js("window.__changed")]


def _marks(ui):
    return ui.js("__log.filter((e) => e.phase === 'mark' && ['requested', 'ready', 'drawn', 'views'].includes(e.what))"  # other kinds of mark do not matter here
                 ".map((e) => [e.what, e.frame])")


# ---- one request
@pytest.mark.parametrize("mode", ["video", "cache"])
def test_zb_request_ready_drawn_in_this_order_and_the_picture_is_the_requested_frame(ui, mode):
    _open(ui)
    if mode == "cache":
        _cache_mode(ui)
    for action, target in (("seekFrame(7)", 7), ("forward(1)", 8), ("rewind(1)", 7), ("seekFrame(33)", 33)):
        _clear(ui)
        before = ui.js(NOW)
        # nothing changes before the call returns: the picture comes later
        at_return = ui.js(f"() => {{ videoControl.{action}; return {NOW[6:]}; }}")
        assert at_return == before, action
        _wait_frame(ui, target)
        _quiet(ui)
        assert _marks(ui) == [["requested", target], ["ready", target], ["drawn", target], ["views", target]], action
        # at `frame:changed` the picture, `currentFrame` and the frame field already agree
        assert ui.js("window.__changed") == [{"frame": target, "shown": target, "field": str(target)}], action
        assert ui.js(NOW) == {"frame": target, "shown": target, "mode": mode}


@pytest.mark.parametrize("snapshot", [False, True])
def test_zb_9r_presented_mark_comes_between_ready_and_drawn(ui, snapshot):
    """The time marks tell where the delay goes: requested to ready (the element), ready to presented (the snapshot, if any),
    presented to drawn (the views)."""
    _open(ui)
    ui.js(f"() => videoControl.setSnapshot({str(snapshot).lower()})")
    _clear(ui)
    ui.js("() => videoControl.seekFrame(9)")
    _wait_frame(ui, 9)
    _quiet(ui)
    names = ui.js("__log.filter((e) => e.phase === 'mark' && e.frame === 9).map((e) => e.what)")
    assert [n for n in names if n in ("requested", "ready", "presented", "drawn", "views")] == \
        ["requested", "ready", "presented", "drawn", "views"]
    t = ui.js("Object.fromEntries(__log.filter((e) => e.phase === 'mark' && e.frame === 9).map((e) => [e.what, e.t]))")
    assert t["ready"] <= t["presented"] <= t["drawn"] <= t["views"]


@pytest.mark.parametrize("mode", ["video", "cache"])
def test_zb_out_of_range_requests_are_ignored(ui, mode):
    _open(ui)
    if mode == "cache":
        _cache_mode(ui)
    _seek(ui, 39)
    _clear(ui)
    for action in ("forward(1)", "seekFrame(40)", "seekFrame(-1)"):
        ui.js(f"() => {{ videoControl.{action}; }}")
    _quiet(ui)
    assert _changed_frames(ui) == [] and ui.js(NOW)["shown"] == 39


# ---- quick repeated requests
def test_zb_quick_steps_in_video_mode_add_up(ui):
    _open(ui)
    _seek(ui, 5)
    _clear(ui)
    ui.js("() => { videoControl.forward(1); videoControl.forward(1); videoControl.forward(1); }")
    _wait_frame(ui, 8)
    _quiet(ui)
    assert ui.js(NOW) == {"frame": 8, "shown": 8, "mode": "video"}
    drawn = _changed_frames(ui)                          # how many times each is drawn is up to the browser
    assert set(drawn) == {6, 8} and drawn == sorted(drawn)   # the first step on the way, then the latest one


def test_zb_quick_steps_in_cache_mode_add_up(ui):
    """A step is relative to the latest requested frame, not to the last one that is ready."""
    _open(ui)
    _cache_mode(ui)
    _seek(ui, 5)
    ui.js(HOLD_JS)
    _clear(ui)
    ui.js("() => { videoControl.forward(1); videoControl.forward(1); videoControl.forward(1); }")
    assert [m for m in _marks(ui) if m[0] == "requested"] == [["requested", f] for f in (6, 7, 8)]
    _let_decode(ui, 6)                                    # already decoding; then the latest one, before 7
    _let_decode(ui, 8)
    _let_decode(ui, 9)                                    # decoded ahead of the latest step, before the older request
    _let_decode(ui, 7)                                    # older than the frame shown: not drawn
    _queue_idle(ui)
    assert ui.js("window.__changed") == [{"frame": f, "shown": f, "field": str(f)} for f in (6, 8)]
    assert ui.js(NOW) == {"frame": 8, "shown": 8, "mode": "cache"}


@pytest.mark.parametrize("mode", ["video", "cache"])
def test_zb_steps_past_an_end_are_ignored(ui, mode):
    """Checked against the requested frame, in both directions."""
    _open(ui)
    if mode == "cache":
        _cache_mode(ui)
    _seek(ui, 38)
    ui.js("() => { videoControl.forward(1); videoControl.forward(1); videoControl.forward(1); }")
    _wait_frame(ui, 39)
    _quiet(ui, 800)
    assert ui.js(NOW) == {"frame": 39, "shown": 39, "mode": mode}
    assert ui.js("videoControl.video.currentTime") < 2    # not at the very end of the video
    _seek(ui, 3)
    ui.js("() => { videoControl.rewind(20); }")
    _quiet(ui, 500)
    assert ui.js(NOW) == {"frame": 3, "shown": 3, "mode": mode}


@pytest.mark.parametrize("mode", ["video", "cache"])
def test_zb_a_step_stops_playback(ui, mode):
    _open(ui)
    if mode == "cache":
        _cache_mode(ui)
    _seek(ui, 5)
    ui.js("() => { videoControl.playForwards(); }")
    ui.wait_js("videoControl.currentFrame >= 8", timeout=20000)
    target = ui.js("() => { videoControl.forward(10); return videoControl.getRequestedFrame(); }")
    assert target >= 18
    assert ui.js("videoControl.playingState") == "paused"
    assert not ui.js("$('#play').hasClass('playing')")
    _wait_frame(ui, target)
    _quiet(ui, 500)
    assert ui.js(NOW) == {"frame": target, "shown": target, "mode": mode}


def test_zb_cache_a_seek_while_playing_pauses_the_play(ui):
    _open(ui)
    _cache_mode(ui)
    _seek(ui, 5)
    ui.js(HOLD_JS)
    _clear(ui)
    ui.js("() => { videoControl.playForwards(); }")
    ui.wait_js("__held.has(6)")
    ui.js("() => { videoControl.seekFrame(20); }")        # while 6 is still being decoded
    assert ui.js("videoControl.playingState") == "paused"
    _let_decode(ui, 6)
    _let_decode(ui, 20)
    _wait_frame(ui, 20)
    for _ in range(10):                                   # the frames prefetched are decoded too
        ui.page.wait_for_timeout(100)
        for f in ui.js("[...__held.keys()]"):
            _let_decode(ui, f)
    _queue_idle(ui)
    assert _changed_frames(ui) == [20]


def test_zb_cache_play_goes_on_after_a_hover(ui):
    _open(ui)
    _cache_mode(ui)
    _seek(ui, 5)
    ui.js(HOLD_JS)
    _clear(ui)
    ui.js("() => { videoControl.playForwards(); }")
    ui.wait_js("__held.has(6)")
    _asked(ui, 7)                                         # one ahead
    ui.js("() => { videoControl.seekFrame(30, 'preview'); }")
    _let_decode(ui, 6)
    _let_decode(ui, 30)
    _wait_frame(ui, 30)
    _let_decode(ui, 7)                                    # prefetched before the hover: it waited behind 30
    _quiet(ui, 500)
    assert ui.js("[...__held.keys()]") == [8]             # playback waits during the hover: 8 is only the prefetch of 7
    ui.js("() => { videoControl.seekFrame(-1, 'end-preview'); }")
    _asked(ui, 8)                                         # back to 7, the frame asked for before (one ahead), and on from it
    assert _changed_frames(ui) == [30, 7]
    ui.js("() => { videoControl.pause(); }")
    _let_decode(ui, 8)
    _drain(ui)                                            # and the prefetch of 8


def test_zb_cache_only_the_latest_of_several_requests_is_drawn(ui):
    _open(ui)
    _cache_mode(ui)
    _seek(ui, 2)
    ui.js(HOLD_JS)
    _clear(ui)
    ui.js("() => { videoControl.seekFrame(10); videoControl.seekFrame(20); videoControl.seekFrame(30); }")
    _let_decode(ui, 10)                                   # the first one was already decoding: it runs first
    _let_decode(ui, 30)                                   # then the latest, before 20
    assert ui.js(NOW)["frame"] in (2, 30)
    _let_decode(ui, 20)
    _queue_idle(ui)
    assert ui.js("window.__changed") == [{"frame": 30, "shown": 30, "field": "30"}]
    assert ui.js(NOW) == {"frame": 30, "shown": 30, "mode": "cache"}


def test_zb_cache_back_to_a_pending_frame_draws_it(ui):
    _open(ui)
    _cache_mode(ui)
    _seek(ui, 2)
    ui.js(HOLD_JS)
    _clear(ui)
    ui.js("() => { videoControl.seekFrame(10); videoControl.seekFrame(20); videoControl.seekFrame(10); }")
    _let_decode(ui, 10)
    _let_decode(ui, 20)
    _queue_idle(ui)
    # both requests of 10 wait for the same decode: only the answer to the second one is shown
    assert _changed_frames(ui) == [10] and ui.js(NOW)["shown"] == 10


# ---- hover
@pytest.mark.parametrize("mode", ["video", "cache"])
def test_zb_hover_draws_the_hovered_frame_and_its_end_the_frame_before(ui, mode):
    _open(ui)
    if mode == "cache":
        _cache_mode(ui)
    _seek(ui, 6)
    _clear(ui)
    ui.js("() => { videoControl.seekFrame(25, 'preview'); }")
    _wait_frame(ui, 25)
    assert ui.js(NOW) == {"frame": 25, "shown": 25, "mode": "cache-preview"}
    ui.js("() => { videoControl.seekFrame(-1, 'end-preview'); }")
    _wait_frame(ui, 6)
    _quiet(ui)
    assert ui.js(NOW) == {"frame": 6, "shown": 6, "mode": mode}
    assert ui.js("window.__element()") == (6 if mode == "video" else 0)   # the cache modes never seek the page's <video>


# ---- mode change
def _toggle_cache(ui):
    ui.mod("core/PageObjects.js", "M.overlay.opts.toggle('useImageCache')")
    _quiet(ui)


# (mode left, frames sought: [mode, frame], in order)
SWITCHES = [("video", [["video", 12]]),                                   # no cache frame yet
            ("video", [["cache", 9], ["video", 31]]),                     # the cache was left on another frame
            ("cache", [["video", 4], ["cache", 22]])]                     # the page's <video> was left on another frame


@pytest.mark.parametrize("left,seeks", SWITCHES)
def test_zb_mode_change_requests_and_draws_the_current_frame(ui, left, seeks):
    _open(ui)
    mode = "video"
    for to, frame in seeks:
        if to != mode:
            _toggle_cache(ui)
            mode = to
        _seek(ui, frame)
    assert mode == left
    _clear(ui)
    _toggle_cache(ui)
    other = "cache" if left == "video" else "video"
    frame = seeks[-1][1]
    _wait_frame(ui, frame)
    _quiet(ui)
    assert ui.js(NOW) == {"frame": frame, "shown": frame, "mode": other}
    assert _marks(ui)[0] == ["requested", frame]
    assert all(w["shown"] in (frame, None) for w in ui.js("window.__changed")), ui.js("window.__changed")


def test_zb_mode_change_keeps_the_latest_requested_frame(ui):
    _open(ui)
    _toggle_cache(ui)
    _seek(ui, 3)
    ui.js(HOLD_JS)
    ui.js("() => { videoControl.seekFrame(17); }")
    ui.wait_js("__held.has(17)")
    _toggle_cache(ui)                                     # to video before 17 is decoded
    _wait_frame(ui, 17)
    assert ui.js(NOW) == {"frame": 17, "shown": 17, "mode": "video"}
    _clear(ui)
    _let_decode(ui, 17)                                   # the cache answer comes after the mode was left
    _queue_idle(ui)
    assert _changed_frames(ui) == [] and ui.js(NOW) == {"frame": 17, "shown": 17, "mode": "video"}


@pytest.mark.parametrize("mode", ["video", "cache"])
def test_zb_mode_change_stops_playback_and_ends_the_hover(ui, mode):
    _open(ui)
    if mode == "cache":
        _toggle_cache(ui)
    _seek(ui, 6)
    ui.js("() => { videoControl.seekFrame(25, 'preview'); }")
    _wait_frame(ui, 25)
    _toggle_cache(ui)
    other = "cache" if mode == "video" else "video"
    _wait_frame(ui, 6)
    assert ui.js(NOW) == {"frame": 6, "shown": 6, "mode": other}
    ui.js("() => { videoControl.playForwards(); }")
    _toggle_cache(ui)
    _quiet(ui, 800)
    now = ui.js(NOW)
    assert ui.js("videoControl.playingState") == "paused" and now["mode"] == mode
    assert now["shown"] == now["frame"], now


# ---- other users of the decoder
# The fps given to the decoder by the two timeline crop views, on a video said to be 12.5 fps
FPS = """async () => {
  const vc = videoControl.videoCache, seen = {pick: [], dialog: []};
  let into = 'pick';
  vc.getFrameCropDataURL = async (url, frame, fps) => { seen[into].push(fps); return undefined; };
  vc.preloadFrames = async () => {};
  const info = (await import(new URL('js/video/VideoInfo.js', document.baseURI).href)).getVideoInfo();
  info.videofps = 12.5;
  const overlay = (await import(new URL('js/core/PageObjects.js', document.baseURI).href)).overlay;
  const widget = overlay.modes['pick-frame'].timeline;
  widget.frame0 = 20;
  await widget.redraw();
  into = 'dialog';
  overlay.getActiveRect = () => ({obs: {x: 100, y: 100, width: 20, height: 20, frame: 20}});
  const dialog = await import(new URL('js/dialogs/TimelineDialog.js', document.baseURI).href);
  await dialog.openTimelineDialog();
  return {pick: [...new Set(seen.pick)], dialog: [...new Set(seen.dialog)]};
}"""


def test_zb_timeline_crops_are_decoded_at_the_frame_rate_of_the_video(ui):
    """The decoder keeps its pictures by frame number only: another rate would store another frame under it."""
    _open(ui)
    assert ui.page.evaluate(FPS) == {"pick": [12.5], "dialog": [12.5]}


# ---- video change
def _load_other_url(ui):
    """The same file under another URL: for the app, another video."""
    ui.mod("core/PageObjects.js", "M.videoControl.loadVideo2(M.videoControl.video.currentSrc + '?other')")
    _quiet(ui, 900)                                       # the refresh comes 500 ms after the load


@pytest.mark.parametrize("mode", ["video", "cache"])
def test_zb_video_change_requests_and_draws_frame_0_of_the_new_video(ui, mode):
    _open(ui)
    if mode == "cache":
        _cache_mode(ui)
    _seek(ui, 14)
    _clear(ui)
    _load_other_url(ui)
    assert ui.js(NOW) == {"frame": 0, "shown": 0, "mode": mode}
    assert _marks(ui) == [["requested", 0], ["ready", 0], ["drawn", 0], ["views", 0]]
    assert ui.js("window.__changed") == [{"frame": 0, "shown": 0, "field": "0"}]


def test_zb_video_change_drops_the_pending_cache_request(ui):
    _open(ui)
    _cache_mode(ui)
    _seek(ui, 3)
    ui.js(HOLD_JS)
    ui.js("() => { videoControl.seekFrame(17); }")
    ui.wait_js("__held.has(17)")
    _clear(ui)
    _load_other_url(ui)
    assert ui.js("[videoControl.currentFrame, videoControl.currentImage === undefined]") == [0, True]
    _let_decode(ui, 17)                                   # the old decode ends late
    _let_decode(ui, 0)
    _queue_idle(ui)
    assert _changed_frames(ui) == [0] and ui.js(NOW) == {"frame": 0, "shown": 0, "mode": "cache"}


@pytest.mark.parametrize("mode", ["video", "cache"])
def test_zb_video_change_stops_playback_and_ends_the_hover(ui, mode):
    _open(ui)
    if mode == "cache":
        _cache_mode(ui)
    _seek(ui, 5)
    ui.js("() => { videoControl.playForwards(); videoControl.seekFrame(25, 'preview'); }")
    _load_other_url(ui)
    _quiet(ui, 500)
    assert ui.js("videoControl.playingState") == "paused"
    assert ui.js(NOW) == {"frame": 0, "shown": 0, "mode": mode}


def test_zb_seek_asked_during_a_load_is_the_one_drawn(ui):
    _open(ui)
    _seek(ui, 14)
    _clear(ui)
    ui.mod("core/PageObjects.js", "(M.videoControl.loadVideo2(M.videoControl.video.currentSrc + '?other'), "
                                  "M.videoControl.delayedSeek(9), 0)")
    _wait_frame(ui, 9)
    _quiet(ui, 800)
    assert _changed_frames(ui) == [9] and ui.js(NOW) == {"frame": 9, "shown": 9, "mode": "video"}


def test_zb_video_change_drops_the_seek_waiting_for_the_previous_video(ui):
    _open(ui)
    _seek(ui, 14)
    _clear(ui)
    ui.mod("core/PageObjects.js", "(M.videoControl.loadVideo2(M.videoControl.video.currentSrc + '?a').catch(() => {}), "
                                  "M.videoControl.delayedSeek(9), 0)")
    _load_other_url(ui)
    _quiet(ui, 500)
    assert set(_changed_frames(ui)) == {0} and ui.js(NOW) == {"frame": 0, "shown": 0, "mode": "video"}


# ---- play
def _play(ui, option, count):
    """Play until `count` frames were drawn, pause, wait for late signals; returns the frames drawn, in order."""
    ui.js("(o) => { videoControl.playForwards(o); }", option)
    ui.wait_js("(n) => new Set(__changed.map((c) => c.frame)).size >= n", count, timeout=20000)
    ui.js("() => { videoControl.pause(); }")
    _quiet(ui, 800)
    changed = ui.js("window.__changed")
    frames = [c["frame"] for i, c in enumerate(changed) if i == 0 or c["frame"] != changed[i - 1]["frame"]]
    return frames, changed


def test_zb_cache_play_draws_every_frame_with_its_picture(ui):
    _open(ui)
    _cache_mode(ui)
    _seek(ui, 5)
    _clear(ui)
    frames, changed = _play(ui, None, 6)
    assert frames == list(range(6, 6 + len(frames)))
    assert all(c["shown"] == c["frame"] for c in changed), changed


def test_zb_cache_play_waits_for_the_frame_it_asked_for(ui):
    _open(ui)
    _cache_mode(ui)
    _seek(ui, 5)
    ui.js(HOLD_JS)
    _clear(ui)
    ui.js("() => { videoControl.playForwards(); }")
    ui.wait_js("__held.has(6)")
    _quiet(ui, 500)                                       # ten frame periods
    assert ui.js("[...__held.keys()]") == [6] and ui.js("videoControl.getRequestedFrame()") == 7  # one request ahead, no more
    _let_decode(ui, 6)
    _asked(ui, 8)                                         # 6 is shown, 7 is decoded, and 8 asked for: one ahead
    assert _changed_frames(ui) == [6]
    ui.js("() => { videoControl.pause(); }")
    _let_decode(ui, 7)
    _let_decode(ui, 8)
    _drain(ui)                                            # the prefetch of 8


def test_zb_cache_play_stops_after_a_failed_decode(ui):
    ui.allow(r"test: decode failed")
    _open(ui)
    _cache_mode(ui)
    _seek(ui, 5)
    ui.js(HOLD_JS)
    ui.js("() => { videoControl.playForwards(); }")
    ui.wait_js("__held.has(6)")
    ui.js("() => __fail(6)")
    ui.wait_js("videoControl.playingState === 'paused'")
    assert ui.js(NOW) == {"frame": 5, "shown": 5, "mode": "cache"}


# (mode, direction, option of playForwards/playBackwards, start, last frame): native, frame by frame, cache
ENDS = [("video", "playForwards", None, 35, 39), ("video", "playForwards", 2, 36, 39),
        ("cache", "playForwards", None, 37, 39), ("video", "playBackwards", None, 3, 0),
        ("video", "playBackwards", 2, 3, 0), ("cache", "playBackwards", None, 2, 0)]


@pytest.mark.parametrize("mode,play,option,start,last", ENDS)
def test_zb_play_stops_at_the_end_of_the_video(ui, mode, play, option, start, last):
    _open(ui)
    if mode == "cache":
        _cache_mode(ui)
    _seek(ui, start)
    _clear(ui)
    ui.js(f"(o) => {{ videoControl.{play}(o); }}", option)
    ui.wait_js("videoControl.playingState === 'paused'", timeout=20000)
    _quiet(ui, 800)
    assert ui.js(NOW) == {"frame": last, "shown": last, "mode": mode}
    assert all(0 <= f <= 39 for f in _changed_frames(ui)), _changed_frames(ui)
    assert ui.js("videoControl.video.paused") is True
    assert not ui.js("$('#play').hasClass('playing') || $('#playbackward').hasClass('playing')")


@pytest.mark.parametrize("mode", ["video", "cache"])
@pytest.mark.parametrize("play,frame", [("playForwards", 39), ("playBackwards", 0)])
def test_zb_play_from_the_end_does_nothing(ui, mode, play, frame):
    _open(ui)
    if mode == "cache":
        _cache_mode(ui)
    _seek(ui, 20)
    _seek(ui, frame)
    _clear(ui)
    ui.js(f"() => {{ videoControl.{play}(); }}")
    _quiet(ui, 500)
    assert ui.js("videoControl.playingState") == "paused" and _changed_frames(ui) == []
    assert ui.js(NOW) == {"frame": frame, "shown": frame, "mode": mode}


def test_zb_video_play_every_frame_skips_none(ui):
    """Ctrl+Space: one seek after the other."""
    _open(ui)
    _seek(ui, 5)
    _clear(ui)
    frames, _ = _play(ui, 2, 6)                           # 2: the option of Ctrl+Space
    assert frames[:6] in ([5, 6, 7, 8, 9, 10], [6, 7, 8, 9, 10, 11]), frames
    assert all(b - a in (0, 1) for a, b in zip(frames, frames[1:])), frames


@pytest.mark.parametrize("mode,option", [("video", None), ("video", 2), ("cache", None)])
@pytest.mark.parametrize("play,button,other", [("playForwards", "#play", "#playbackward"),
                                               ("playBackwards", "#playbackward", "#play")])
def test_zb_the_button_of_the_running_direction_is_marked(ui, mode, option, play, button, other):
    _open(ui)
    if mode == "cache":
        _cache_mode(ui)
    _seek(ui, 20)
    marked = f"[$('{button}').hasClass('playing'), $('{other}').hasClass('playing')]"
    assert ui.js(f"(o) => {{ videoControl.{play}(o); return {marked}; }}", option) == [True, False]
    assert ui.js(f"() => {{ videoControl.pause(); return {marked}; }}") == [False, False]


def test_zb_video_native_play_moves_forward_and_pause_settles_on_the_picture(ui):
    _open(ui)
    _seek(ui, 5)
    _clear(ui)
    ui.js("() => { videoControl.playForwards(); }")
    ui.wait_js("videoControl.currentFrame >= 12", timeout=20000)
    ui.js("() => { videoControl.pause(); }")
    _quiet(ui, 800)
    frames = _changed_frames(ui)
    assert frames == sorted(frames), frames
    now = ui.js(NOW)                                      # frames may be skipped; once paused, label and picture agree
    assert now["shown"] == now["frame"] == ui.js("videoControl.live.elementFrame()"), now
    _seek(ui, 20)
    assert ui.js(NOW) == {"frame": 20, "shown": 20, "mode": "video"}


# ---- the pending indicator

PENDING = "() => $('#currentFrame').hasClass('pending')"


def test_zb_pending_is_signalled_only_when_a_frame_is_slow(ui):
    _open(ui)
    _cache_mode(ui)
    _seek(ui, 5)
    ui.js(HOLD_JS)
    _clear(ui)
    ui.js("() => { videoControl.pendingDelay = 600; videoControl.seekFrame(10); }")
    assert not ui.js(PENDING)                             # not yet
    ui.wait_js("$('#currentFrame').hasClass('pending')")
    assert ui.js("$('#currentFrame').val()") == "5"       # the field keeps the shown frame
    assert ui.js("getComputedStyle(document.querySelector('#currentFrame')).outlineStyle") == "dashed"
    _let_decode(ui, 10)
    _wait_frame(ui, 10)
    assert not ui.js(PENDING)
    ui.js("() => { videoControl.seekFrame(11); }")        # a quick one is never signalled
    _let_decode(ui, 11)
    _wait_frame(ui, 11)
    _quiet(ui, 800)
    assert not ui.js(PENDING)


def test_zb_pending_delay_is_not_restarted_by_further_requests(ui):
    _open(ui)
    _cache_mode(ui)
    _seek(ui, 5)
    ui.js(HOLD_JS)
    _clear(ui)
    ui.js("""() => { videoControl.pendingDelay = 600; videoControl.seekFrame(10);
      window.__repeat = setInterval(() => videoControl.forward(1), 150); }""")
    ui.wait_js("$('#currentFrame').hasClass('pending')", timeout=3000)
    ui.js("() => { clearInterval(window.__repeat); videoControl.seekFrame(5); }")
    assert not ui.js(PENDING)                             # back to the frame on screen: nothing is waited for
    _quiet(ui, 800)
    assert not ui.js(PENDING)


def test_zb_pending_ends_when_the_request_fails(ui):
    ui.allow(r"test: decode failed")
    _open(ui)
    _cache_mode(ui)
    _seek(ui, 5)
    ui.js(HOLD_JS)
    _clear(ui)
    ui.js("() => { videoControl.seekFrame(10); }")
    ui.wait_js("$('#currentFrame').hasClass('pending')")
    ui.wait_js("__held.has(10)")
    ui.js("() => { __fail(10); }")
    ui.wait_js("!$('#currentFrame').hasClass('pending')")


def test_zb_pending_is_not_left_by_a_repeated_hover_or_a_quick_live_seek(ui):
    _open(ui)
    _cache_mode(ui)
    _seek(ui, 5)
    ui.js("() => { videoControl.seekFrame(12, 'preview'); }")
    _wait_frame(ui, 12)
    ui.js("() => { videoControl.seekFrame(12, 'preview'); }")       # the same frame again: no new answer
    _quiet(ui, 500)
    assert not ui.js(PENDING)
    ui.js("() => { videoControl.seekFrame(-1, 'end-preview'); }")
    _quiet(ui, 500)
    assert not ui.js(PENDING)
    ui.js("() => { videoControl.setMode('video'); videoControl.seekFrame(20); }")
    _wait_frame(ui, 20)
    _quiet(ui, 500)
    assert not ui.js(PENDING)


# ---- the two play flows

# the load of a frame by the live video, during a play, is complete only when the test releases it; the element has its
# picture before that
GATE_JS = r"""() => {
  const load = videoControl.live._load.bind(videoControl.live);
  window.__gates = new Map();
  videoControl.live._load = async (frame) => {
    const video = await load(frame);
    if (videoControl.playingState !== 'paused') await new Promise((resolve) => __gates.set(frame, resolve));
    return video;
  };
  window.__release = (f) => { __gates.get(f)(); __gates.delete(f); };
}"""


def _release(ui, frame):
    ui.wait_js("(f) => __gates.has(f)", frame)
    ui.js("(f) => __release(f)", frame)


def test_zb_pipelined_play_requests_the_next_frame_before_drawing_the_current_one(ui):
    _open(ui)
    _seek(ui, 5)
    ui.js(GATE_JS)
    _clear(ui)
    ui.js("() => { videoControl.playForwards(2); }")
    ui.wait_js("__gates.has(6)")                          # 6 is slow: 7 is asked for meanwhile, and no more than 7
    ui.wait_js("__log.some((e) => e.phase === 'mark' && e.what === 'requested' && e.frame === 7)")
    _quiet(ui, 300)
    assert ["requested", 8] not in _marks(ui)
    for n in range(6, 11):
        _release(ui, n)
        _wait_frame(ui, n)
    ui.js("() => { videoControl.pause(); }")
    _release(ui, 11)                                      # the frame asked for last is shown
    _quiet(ui, 500)
    frames = _changed_frames(ui)
    assert frames == sorted(frames) and frames[:5] == [6, 7, 8, 9, 10], frames
    assert ui.js(NOW)["shown"] == ui.js("videoControl.getRequestedFrame()") == frames[-1]
    assert all(c["shown"] == c["frame"] for c in ui.js("window.__changed"))
    marks = _marks(ui)
    for n in range(6, 11):
        assert marks.index(["requested", n + 1]) < marks.index(["drawn", n]) < marks.index(["drawn", n + 1]), marks


def test_zb_redraws_during_a_pipelined_load_keep_the_shown_picture(ui):
    _open(ui)
    _seek(ui, 5)
    ui.js(GATE_JS)
    _clear(ui)
    ui.js("() => { videoControl.playForwards(2); }")
    _release(ui, 6)
    ui.wait_js("__gates.has(7)")                          # the element holds 7, frame 6 is on screen
    assert ui.js("videoControl.live.elementFrame()") == 7
    assert ui.js(NOW) == {"frame": 6, "shown": 6, "mode": "video"}
    assert ui.js("() => { overlay.hardRefresh(); return __shown(); }") == 6
    assert ui.js("videoControl.getCurrentPicture() !== videoControl.video")
    ui.wait_js("$('#currentFrame').hasClass('pending')")  # 7 is slow
    ui.js("() => { videoControl.pause(); }")              # the frames already asked for are still shown: 8 is the last
    _release(ui, 7)
    _wait_frame(ui, 8)
    _quiet(ui, 500)
    assert ui.js(NOW) == {"frame": 8, "shown": 8, "mode": "video"}
    assert ui.js("videoControl.getCurrentPicture() === videoControl.video")
    assert not ui.js(PENDING) and ui.js("[...__gates.keys()]") == []
    _seek(ui, 20)                                         # the reports of the element are heard again


def test_zb_pipelined_a_seek_while_playing_pauses_the_play(ui):
    _open(ui)
    _seek(ui, 5)
    ui.js(GATE_JS)
    _clear(ui)
    ui.js("() => { videoControl.playForwards(2); }")
    ui.wait_js("__gates.has(6)")
    ui.js("() => { videoControl.seekFrame(20); }")
    assert ui.js("videoControl.playingState") == "paused"
    _release(ui, 6)                                       # no longer wanted
    _wait_frame(ui, 20)
    _quiet(ui)
    assert _changed_frames(ui) == [20]


def test_zb_pipelined_play_goes_on_after_a_hover(ui):
    _open(ui)
    _seek(ui, 5)
    _clear(ui)
    ui.js("() => { videoControl.playForwards(2); }")
    ui.wait_js("videoControl.currentFrame >= 7")
    ui.js("() => { videoControl.seekFrame(30, 'preview'); }")
    _wait_frame(ui, 30)
    _quiet(ui, 500)
    assert ui.js("videoControl.currentFrame") == 30       # playback waits during the hover
    ui.js("() => { videoControl.seekFrame(-1, 'end-preview'); }")
    ui.wait_js("videoControl.currentFrame > 12 && videoControl.currentFrame < 30")
    ui.js("() => { videoControl.pause(); }")
    _quiet(ui, 800)
    now = ui.js(NOW)
    assert now["shown"] == now["frame"] and now["mode"] == "video"
    changed = ui.js("window.__changed")
    assert all(c["shown"] == c["frame"] for c in changed), changed


def test_zb_native_play_labels_a_frame_from_its_presentation(ui):
    """The number of a frame comes with the presented picture (mediaTime), not from currentTime, which runs ahead."""
    _open(ui)
    _seek(ui, 5)
    _clear(ui)
    ui.js("""() => { window.__get = videoControl.live.elementFrame; videoControl.live.elementFrame = () => 0;
      videoControl.playForwards(); }""")
    ui.wait_js("videoControl.currentFrame >= 12", timeout=20000)
    frames = _changed_frames(ui)
    ui.js("() => { videoControl.live.elementFrame = window.__get; videoControl.pause(); }")
    _quiet(ui, 800)
    assert frames == sorted(frames) and frames[0] >= 5, frames


def test_zb_native_play_drops_frames_when_drawing_is_slow(ui):
    _open(ui)
    _seek(ui, 2)
    _clear(ui)
    ui.js("""() => { $(videoControl).on('frame:changed.slow', () => {
      const end = performance.now() + 150; while (performance.now() < end) {} });
      videoControl.playForwards(); }""")
    ui.wait_js("videoControl.currentFrame >= 25", timeout=20000)
    ui.js("() => { videoControl.pause(); $(videoControl).off('.slow'); }")
    _quiet(ui, 800)
    frames = _changed_frames(ui)
    gaps = [b - a for a, b in zip(frames, frames[1:])]
    assert all(g >= 0 for g in gaps) and max(gaps) >= 2, frames
    assert ui.js(NOW)["shown"] == ui.js(NOW)["frame"]


def test_zb_native_play_takes_over_from_a_pending_pipelined_request(ui):
    _open(ui)
    _seek(ui, 5)
    ui.js(GATE_JS)
    _clear(ui)
    ui.js("() => { videoControl.playForwards(2); }")
    ui.wait_js("__gates.has(6)")
    ui.js("() => { videoControl.pause(); videoControl.playForwards(); }")
    ui.wait_js("videoControl.currentFrame >= 12")
    ui.js("() => { __release(6); }")                      # late: must not come back to 6
    ui.js("() => { videoControl.pause(); }")
    _quiet(ui, 800)
    frames = _changed_frames(ui)
    assert frames == sorted(frames), frames
    assert ui.js(NOW)["shown"] == ui.js(NOW)["frame"] >= 12


# ---- the play by requests (VideoPlay): segment, repeat, pace
def _played(ui, options, count, mode):
    """Play a segment in `mode` until `count` frames were drawn, pause; returns the frames drawn, in order."""
    if mode == "cache":
        _cache_mode(ui)
    _seek(ui, 11)
    _clear(ui)
    ui.js("(o) => { videoControl.play(1, o); }", options)
    ui.wait_js("(n) => __changed.length >= n", count, timeout=20000)
    ui.js("() => { videoControl.pause(); }")
    _quiet(ui, 500)
    return _changed_frames(ui)


@pytest.mark.parametrize("mode", ["video", "cache"])
def test_zb_play_a_segment_ends_on_its_last_frame(ui, mode):
    _open(ui)
    ui.js("() => { videoControl.setMode('%s'); }" % mode)
    _seek(ui, 11)
    _clear(ui)
    ui.js("() => { videoControl.play(1, { first: 10, last: 13 }); }")
    ui.wait_js("videoControl.playingState === 'paused'", timeout=20000)
    _quiet(ui, 300)
    assert _changed_frames(ui) == [12, 13] and ui.js(NOW)["shown"] == 13


@pytest.mark.parametrize("mode", ["video", "cache"])
def test_zb_play_a_segment_in_a_loop(ui, mode):
    _open(ui)
    frames = _played(ui, {"first": 10, "last": 12, "repeat": "loop"}, 6, mode)
    assert frames[:6] == [12, 10, 11, 12, 10, 11], frames


@pytest.mark.parametrize("mode", ["video", "cache"])
def test_zb_play_a_segment_back_and_forth(ui, mode):
    _open(ui)
    frames = _played(ui, {"first": 10, "last": 12, "repeat": "bounce"}, 6, mode)
    assert frames[:6] == [12, 11, 10, 11, 12, 11], frames


def test_zb_play_by_requests_is_paced_to_the_frame_rate(ui):
    _open(ui)
    _seek(ui, 39)
    ui.js("() => { videoControl.playbackRate = 0.25; }")
    _clear(ui)
    ui.js("() => { videoControl.playBackwards(2); }")
    _quiet(ui, 1500)
    ui.js("() => { videoControl.pause(); }")
    _quiet(ui, 300)
    rate = ui.js("videoControl.live.frameRate")
    frames = _changed_frames(ui)
    assert frames == sorted(frames, reverse=True) and 3 <= len(frames) <= 1.5 * rate * 0.25 + 3, (rate, frames)


# the colour of a corner away from the 300 px strip of the "not in cache" message
CORNER = """() => { const c = overlay.ctx.canvas;
  return [...overlay.ctx.getImageData(c.width - 5, c.height - 5, 1, 1).data].slice(0, 3); }"""


def _run_all_decodes(ui):
    for _ in range(200):
        ui.js("() => { for (const f of [...__held.keys()]) __run(f); }")
        if ui.js("__held.size === 0 && videoControl.videoCache.queryQueue.length === 0 && !videoControl.videoCache.processingQueue"):
            return
        _quiet(ui, 50)
    raise AssertionError("the decode queue did not empty")


@pytest.mark.parametrize("mode", ["video", "cache"])
def test_zb_image_difference_shows_the_shown_picture_until_both_frames_are_there(ui, mode):
    _open(ui)
    ui.js(HOLD_JS)
    if mode == "cache":
        _cache_mode(ui)
    ui.js("() => { overlay.opts.showImageDiff = true; }")
    _clear(ui)
    ui.js("() => { videoControl.seekFrame(5); }")
    if mode == "cache":
        _let_decode(ui, 5)
    _wait_frame(ui, 5)
    assert ui.js("__changed.at(-1).shown") == 5                           # no picture of an earlier frame is left
    _run_all_decodes(ui)
    ui.wait_js("__shown() === null")                                      # the difference replaces it


def test_zb_cache_mode_without_a_picture_leaves_no_older_picture_under_the_overlay(ui):
    _open(ui)
    _cache_mode(ui)
    assert ui.js(CORNER) != [221, 221, 221]
    ui.js("() => { videoControl.currentImage = undefined; refresh.overlayRebuild(); }")
    assert ui.js(CORNER) == [221, 221, 221]


def test_zb_the_page_shows_the_loaded_video_and_a_failed_load(ui, sample_dir):
    """Slice 9 step 9i: name, links, status line and error message are written above the video control."""
    ui.open()
    shown = "document.querySelector('#videoName').textContent"
    name = ui.js(shown)
    ui.js("() => { document.querySelector('#videoName').innerHTML = ''; videoControl.onVideoLoaded2(); }")
    assert name and ui.js(shown) == name
    assert ui.js("[...document.querySelectorAll('a.videoinfolink')].every(a => a.href.includes('videodata?videoid='))")
    ui.allow(r"404|Failed to load resource|could not load|ERR_")
    ui.js("() => videoControl.loadVideo2('/labelbee/static/no-such-video.mp4').catch(() => {})")
    ui.wait_js("[...document.querySelectorAll('.modal-message')].some(m => m.textContent.includes('could not load'))")
    assert ui.js("videoControl.isValidVideo") is False


def test_zb_the_first_load_of_a_page_can_fail(ui):
    """DEBT-228: the request of a load is recorded when it starts, so its failure is handled when none came before."""
    ui.open()
    ui.allow(r"404|Failed to load resource|could not load|ERR_")
    ui.mod("core/StatusWidget.js", "delete M.statusWidget.statusInfo.videoLoad")      # as before any load
    ui.js("() => videoControl.loadVideo2('/labelbee/static/no-such-video.mp4').catch(() => {})")
    ui.wait_js("[...document.querySelectorAll('.modal-message')].some(m => m.textContent.includes('could not load'))")
    assert ui.js("[videoControl.isValidVideo, videoControl.flagLoadingVideo]") == [False, False]
    assert ui.mod("core/StatusWidget.js", "M.statusWidget.statusInfo.videoLoad.done !== undefined")


def test_zb_the_cache_is_reached_through_the_video_control(ui, sample_dir):
    """Slice 9 step 9j: frame states under their public names, the two cache buttons and the frame export."""
    _open(ui)
    ui.js("""() => { const vc = videoControl.videoCache, url = videoControl.getVideoUrl();
      vc.lrucache.set(url + ':40', {state: 'inqueue'}); vc.lrucache.set(url + ':41', {state: 'inprocess'});
      vc.lrucache.set(url + ':42', {state: 'incache', image: 'picture'}); }""")
    assert ui.js("[39, 40, 41, 42].map(f => videoControl.frameState(f))") == ["absent", "queued", "decoding", "ready"]
    assert ui.js("videoControl.peekFrameImage(42)") == "picture"
    ui.js("""() => { const vc = videoControl.videoCache; window.__calls = [];
      vc.cancelQueue = () => window.__calls.push('cancel'); vc.resetCache = () => window.__calls.push('reset');
      document.querySelector('button[value="Cancel"][onclick*="cancelCacheQueue"]').click();
      document.querySelector('button[value="Reset Cache"]').click(); }""")
    assert ui.js("window.__calls") == ["cancel", "reset"]
    ui.js("""async () => { const vc = videoControl.videoCache;
      vc.getFrameImageAsync = async (url, frame) => { window.__asked = [url, frame]; return {src: 'data:,picture'}; };
      const doc = document.implementation.createHTMLDocument('');
      window.open = () => ({document: doc}); window.__doc = doc;
      await overlay.exportFrame(); }""")
    assert ui.js("window.__asked[0] === videoControl.getVideoUrl() && window.__asked[1] === videoControl.getCurrentFrame()")
    assert ui.js("window.__doc.querySelector('img').getAttribute('src')") == "data:,picture"


# ---- two buffers on the live video (9l)

TWO_BUTTON = ".overlayOpts-useTwoBuffers"
BUFFERS = "videoControl.live.buffers.map((b) => b.frame).filter((f) => f !== undefined).sort((a, b) => a - b)"
LIVE = "() => ({element: videoControl.live.elementFrame(), seeking: videoControl.video.seeking})"
TIMES = "() => [$('#vidTime').text(), $('#realTime').text()]"


def _two_buffers(ui):
    ui.js("() => { overlay.opts.toggle('useTwoBuffers'); }")
    assert ui.js("videoControl.live.opts.buffers") == 2


def _ahead(ui, frame, other):
    """Wait until the buffers hold `frame`, on screen, and `other`, loaded ahead."""
    ui.wait_js(f"(w) => JSON.stringify({BUFFERS}) === w", f"[{min(frame, other)},{max(frame, other)}]")


def test_zb_two_buffers_is_a_switch_of_the_video_settings(ui):
    _open(ui)
    assert ui.js("videoControl.live.opts.buffers") == 1
    assert not ui.js(f"$('{TWO_BUTTON}').hasClass('active')")
    ui.js(f"() => {{ $('{TWO_BUTTON}')[0].click(); }}")
    assert ui.js("videoControl.live.opts.buffers") == 2
    assert ui.js(f"$('{TWO_BUTTON}').hasClass('active')")
    ui.js(f"() => {{ $('{TWO_BUTTON}')[0].click(); }}")   # one of the two buttons: both follow
    assert ui.js("videoControl.live.opts.buffers") == 1
    assert not ui.js(f"$('{TWO_BUTTON}').hasClass('active')")


def test_zb_two_buffers_a_step_draws_its_picture_and_loads_the_next_frame(ui):
    _open(ui)
    _seek(ui, 5)
    _two_buffers(ui)
    _clear(ui)
    ui.js("() => { videoControl.forward(1); }")
    _wait_frame(ui, 6)
    _ahead(ui, 6, 7)
    assert ui.js(LIVE) == {"element": 7, "seeking": False}          # the element is ahead, nobody else sees it
    assert ui.js(NOW) == {"frame": 6, "shown": 6, "mode": "video"}
    assert ui.js("[videoControl.getRequestedFrame(), videoControl.getCurrentVideoFrame()]") == [6, 6]
    assert ui.js("() => { overlay.hardRefresh(); return __shown(); }") == 6
    assert ui.js("videoControl.getCurrentPicture() !== videoControl.video")
    assert _changed_frames(ui) == [6]                               # the load ahead reports nothing
    # the next step is there already: it is shown before anything else can run
    at_once = ui.js("async () => { videoControl.forward(1); await null; await null; return "
                    "{frame: videoControl.currentFrame, shown: __shown()}; }")
    assert at_once == {"frame": 7, "shown": 7}
    _ahead(ui, 7, 8)
    assert _marks(ui)[-4:] == [["requested", 7], ["ready", 7], ["drawn", 7], ["views", 7]]


def test_zb_two_buffers_follow_the_step_and_a_jump_loads_nothing_ahead(ui):
    _open(ui)
    _seek(ui, 20)
    _two_buffers(ui)
    for action, frame, ahead in (("rewind(1)", 19, 18), ("forward(1)", 20, 21), ("forward(1)", 21, 22)):
        ui.js(f"() => {{ videoControl.{action}; }}")
        _wait_frame(ui, frame)
        _ahead(ui, frame, ahead)
        assert ui.js(NOW) == {"frame": frame, "shown": frame, "mode": "video"}, action
    _clear(ui)
    ui.js("() => { videoControl.rewind(5); }")            # more than one frame is a jump
    _wait_frame(ui, 16)
    _quiet(ui, 500)
    assert ui.js(LIVE) == {"element": 16, "seeking": False}
    _clear(ui)
    _seek(ui, 33)
    _quiet(ui, 500)
    assert ui.js(LIVE) == {"element": 33, "seeking": False}
    assert ui.js("window.__changed") == [{"frame": 33, "shown": 33, "field": "33"}]


def test_zb_two_buffers_quick_steps_draw_on_the_way_and_a_jump_takes_over(ui):
    _open(ui)
    _seek(ui, 5)
    _two_buffers(ui)
    _clear(ui)
    ui.js("() => { videoControl.forward(1); videoControl.forward(1); videoControl.forward(1); }")
    _wait_frame(ui, 8)
    _ahead(ui, 8, 9)
    assert ui.js("window.__changed") == [{"frame": f, "shown": f, "field": str(f)} for f in (6, 8)]
    # a jump while the next frame loads takes over from that load
    ui.js("async () => { videoControl.forward(1); await null; await null; videoControl.seekFrame(30); }")
    _wait_frame(ui, 30)
    _quiet(ui, 500)
    assert _changed_frames(ui) == [6, 8, 9, 30]
    assert ui.js(NOW) == {"frame": 30, "shown": 30, "mode": "video"}
    assert not ui.js(PENDING)


def test_zb_two_buffers_show_the_time_fields_of_the_frame_asked_for(ui):
    _open(ui)
    expected = {}
    for f in (19, 21, 39, 20):
        _seek(ui, f)
        _quiet(ui)
        ui.js("() => { refresh.overlayRebuild(); }")
        expected[f] = ui.js(TIMES)
    _two_buffers(ui)
    for action, frame in (("seekFrame(19)", 19), ("forward(2)", 21), ("seekFrame(39)", 39), ("seekFrame(20)", 20)):
        ui.js(f"() => {{ videoControl.{action}; }}")
        _wait_frame(ui, frame)
        _quiet(ui)
        ui.js("() => { refresh.overlayRebuild(); }")
        assert ui.js(TIMES) == expected[frame], frame


@pytest.mark.parametrize("option,play", [(1, "playForwards"), (2, "playForwards"), (1, "playBackwards"),
                                         (2, "playBackwards")])
def test_zb_two_buffers_play_starts_from_the_frame_on_screen(ui, option, play):
    _open(ui)
    _seek(ui, 20)
    _two_buffers(ui)
    ui.js("() => { videoControl.forward(1); }")
    _wait_frame(ui, 21)
    _ahead(ui, 21, 22)
    _clear(ui)
    ui.js(f"(o) => {{ videoControl.{play}(o); }}", option)
    ui.wait_js("__changed.filter((c) => c.frame !== 21).length >= 4")
    ui.js("() => { videoControl.pause(); }")
    _quiet(ui, 800)
    changed = ui.js("window.__changed")
    assert all(c["shown"] == c["frame"] for c in changed), changed
    moved = [c["frame"] for c in changed if c["frame"] != 21]
    step = 1 if play == "playForwards" else -1
    assert 0 < (moved[0] - 21) * step <= 3, moved
    now = ui.js(NOW)
    assert now["shown"] == now["frame"]
    # and the buffers serve again after the play
    ui.js("() => { videoControl.forward(1); }")
    _wait_frame(ui, now["frame"] + 1)
    assert ui.js("__shown()") == now["frame"] + 1


def test_zb_two_buffers_switched_off_the_video_is_the_picture_again(ui):
    _open(ui)
    _seek(ui, 5)
    _two_buffers(ui)
    ui.js("() => { videoControl.forward(1); }")
    _wait_frame(ui, 6)
    _ahead(ui, 6, 7)
    _clear(ui)
    ui.js("() => { overlay.opts.toggle('useTwoBuffers'); }")
    assert ui.js("() => { overlay.hardRefresh(); return __shown(); }") == 6     # before the element is back
    ui.wait_js("__changed.length > 0")
    _quiet(ui, 500)
    assert ui.js(LIVE) == {"element": 6, "seeking": False}
    assert ui.js("videoControl.getCurrentPicture() === videoControl.video")
    assert ui.js(NOW) == {"frame": 6, "shown": 6, "mode": "video"} and set(_changed_frames(ui)) == {6}
    _seek(ui, 20)
    assert ui.js(NOW) == {"frame": 20, "shown": 20, "mode": "video"}


def test_zb_two_buffers_across_a_mode_change_and_a_video_change(ui):
    _open(ui)
    _seek(ui, 5)
    _two_buffers(ui)
    ui.js("() => { videoControl.forward(1); }")
    _wait_frame(ui, 6)
    ui.js("() => { videoControl.setMode('cache'); videoControl.forward(3); }")
    _wait_frame(ui, 9)
    _quiet(ui)
    _clear(ui)
    ui.js("() => { videoControl.setMode('video'); }")
    ui.wait_js("__changed.some((c) => c.frame === 9)")
    _quiet(ui, 500)
    assert ui.js(NOW) == {"frame": 9, "shown": 9, "mode": "video"} and set(_changed_frames(ui)) == {9}
    ui.js("() => { videoControl.forward(1); }")
    _wait_frame(ui, 10)
    _ahead(ui, 10, 11)
    _clear(ui)
    _load_other_url(ui)
    _wait_frame(ui, 0)
    _quiet(ui, 800)
    assert ui.js(NOW) == {"frame": 0, "shown": 0, "mode": "video"}
    ui.js("() => { videoControl.forward(1); }")
    _wait_frame(ui, 1)
    _ahead(ui, 1, 2)
    assert ui.js("__shown()") == 1


def test_zb_during_native_play_a_step_counts_from_the_frame_on_screen(ui):
    _open(ui)
    _seek(ui, 5)
    ui.js("""() => { window.__pairs = []; $(videoControl).on('frame:changed', () => {
      if (videoControl.playingState !== 'paused') __pairs.push([videoControl.currentFrame, videoControl.getRequestedFrame()]); }); }""")
    ui.js("() => { videoControl.playForwards(); }")
    ui.wait_js("videoControl.currentFrame >= 30", timeout=20000)
    ui.js("() => { videoControl.pause(); }")
    pairs = ui.js("__pairs")
    assert pairs and all(shown == requested for shown, requested in pairs), pairs


# ---- runs of steps: frames are drawn on the way
# each load of the live video waits until the test lets it be answered (`__answer`); `__loads` lists the frames asked
LIVE_HOLD_JS = r"""() => {
  window.__loads = [];
  const held = new Map();
  const raw = videoControl.live._load.bind(videoControl.live);
  videoControl.live._load = (frame) => {
    __loads.push(frame);
    const picture = raw(frame);
    return new Promise((resolve) => held.set(frame, () => picture.then(resolve)));
  };
  window.__answer = (f) => { held.get(f)(); held.delete(f); };
}"""
STEPS = "(n) => { for (let i = 0; i < Math.abs(n); i++) videoControl.step(Math.sign(n)); }"


def _held_steps(ui, buffers, start=10):
    _open(ui)
    _seek(ui, start)
    if buffers == 2:
        _two_buffers(ui)
    _quiet(ui)
    ui.js(LIVE_HOLD_JS)
    _clear(ui)


def _answer(ui, frame):
    ui.js(f"() => __answer({frame})")
    _wait_frame(ui, frame)


@pytest.mark.parametrize("buffers", [1, 2])
def test_zb_a_step_does_not_take_the_video_from_a_step_that_loads(ui, buffers):
    _held_steps(ui, buffers)
    ui.js(STEPS, 4)
    assert ui.js("window.__loads") == [11]
    assert ui.js("videoControl.getRequestedFrame()") == 14
    _answer(ui, 11)                                       # drawn, then the latest one is loaded: not 12 or 13
    assert ui.js("window.__loads") == [11, 14]
    ui.js(STEPS, 2)
    _answer(ui, 14)
    _answer(ui, 16)
    _quiet(ui)
    assert ui.js("window.__loads")[:3] == [11, 14, 16]    # with two buffers, 17 is loaded ahead after them
    assert ui.js("window.__changed") == [{"frame": f, "shown": f, "field": str(f)} for f in (11, 14, 16)]


@pytest.mark.parametrize("buffers", [1, 2])
def test_zb_the_other_direction_waits_behind_the_load_on_its_way(ui, buffers):
    _held_steps(ui, buffers)
    ui.js(STEPS, 3)
    ui.js(STEPS, -1)
    assert ui.js("window.__loads") == [11]                # 12, one back from 13, waits behind the load on its way
    ui.js("() => __answer(11)")                           # drawn on the way
    ui.wait_js("__loads.includes(12)")
    _answer(ui, 12)
    _quiet(ui)
    assert _changed_frames(ui) == [11, 12]


def test_zb_cache_the_other_direction_drops_the_older_steps(ui):
    _open(ui)
    _cache_mode(ui)
    _seek(ui, 10)
    ui.js(HOLD_JS)
    _clear(ui)
    ui.js(STEPS, 3)
    ui.js(STEPS, -2)                                      # back to 11, already asked for
    _let_decode(ui, 11)
    for _ in range(10):                                   # the older ones are decoded too
        ui.page.wait_for_timeout(100)
        for f in ui.js("[...__held.keys()]"):
            _let_decode(ui, f)
    _queue_idle(ui)
    assert _changed_frames(ui) == [11]


@pytest.mark.parametrize("buffers", [1, 2])
def test_zb_play_started_while_steps_load_goes_on_from_the_latest_one(ui, buffers):
    _held_steps(ui, buffers)
    ui.js(STEPS, 4)
    ui.js("() => { videoControl.playForwards(); }")
    ui.page.wait_for_function("() => videoControl.currentFrame > 16")
    ui.js("() => { videoControl.pause(); }")
    assert min(_changed_frames(ui)) >= 14


@pytest.mark.parametrize("buffers", [1, 2])
def test_zb_the_buffer_switch_does_not_leave_a_step_waiting(ui, buffers):
    _held_steps(ui, buffers)
    ui.js(STEPS, 3)
    ui.js(f"() => {{ videoControl.setTwoBuffers({'false' if buffers == 2 else 'true'}); }}")
    ui.wait_js("window.__loads.includes(13)")             # the frame asked for last is loaded again
    _answer(ui, 13)
    ui.js(STEPS, 1)
    assert ui.js("window.__loads").count(14) >= 1         # not held behind the load given up
    ui.js("() => __answer(14)")
    _wait_frame(ui, 14)
    _quiet(ui)
    assert ui.js(NOW) == {"frame": 14, "shown": 14, "mode": "video"}


@pytest.mark.parametrize("buffers", [1, 2])
def test_zb_a_step_that_does_not_load_is_given_up(ui, buffers):
    _open(ui)
    _seek(ui, 10)
    if buffers == 2:
        _two_buffers(ui)
    _quiet(ui)
    ui.js("""() => { const live = videoControl.live, raw = live._load.bind(live); let first = true;
      live.requestTimeout = 200;
      live._load = (frame) => { if (!first) return raw(frame); first = false; return new Promise(() => {}); }; }""")
    _clear(ui)
    ui.js(STEPS, 3)                                       # the first load is never answered: the step waiting takes over
    _wait_frame(ui, 13)
    _quiet(ui)
    assert ui.js(NOW) == {"frame": 13, "shown": 13, "mode": "video"}
    assert not ui.js(PENDING)


# ---- the "Frame loading" options of the video settings
OPTS = """() => ({ live: [videoControl.live.opts.lookAheadBuffer, videoControl.live.opts.lookBackBuffer],
  cache: [videoControl.videoCache.opts.lookAheadBuffer, videoControl.videoCache.opts.lookBackBuffer],
  delay: videoControl.pendingDelay,
  fields: ['lookAheadBuffer', 'lookBackBuffer', 'pendingDelay'].map((id) => document.getElementById(id).value) })"""


def _set_field(ui, name, value):
    ui.page.fill(f"#{name}", value)
    ui.page.dispatch_event(f"#{name}", "change")


def test_zb_the_frame_loading_fields_set_both_drivers(ui):
    _open(ui)
    assert ui.js(OPTS) == {"live": [1, 0], "cache": [1, 0], "delay": 200, "fields": ["1", "0", "200"]}
    ui.page.click("#video-settings-button")
    for name, value in (("lookAheadBuffer", "3"), ("lookBackBuffer", "2"), ("pendingDelay", "500")):
        _set_field(ui, name, value)
    wanted = {"live": [3, 2], "cache": [3, 2], "delay": 500, "fields": ["3", "2", "500"]}
    assert ui.js(OPTS) == wanted
    for name, value in (("lookAheadBuffer", ""), ("lookAheadBuffer", "21"), ("lookBackBuffer", "-1"),
                        ("lookBackBuffer", "1.5"), ("pendingDelay", "soon")):
        _set_field(ui, name, value)
        assert ui.js(OPTS) == wanted, (name, value)


def test_zb_frames_prepared_follow_the_field(ui):
    _open(ui)
    _cache_mode(ui)
    _seek(ui, 10)
    ui.page.click("#video-settings-button")
    _set_field(ui, "lookAheadBuffer", "3")
    ui.js("() => { const f = videoControl.videoCache.request.bind(videoControl.videoCache);"
          " window.__asked = []; videoControl.videoCache.request = (n, p) => { __asked.push([n, p]); return f(n, p); }; }")
    ui.js("() => videoControl.step(1)")
    _wait_frame(ui, 11)
    assert ui.js("window.__asked") == [[11, [12, 13, 14]]]


def test_zb_the_two_buffers_button_of_the_side_panel(ui):
    _open(ui)
    buttons = ".overlayOpts-useTwoBuffers"
    assert ui.page.locator(buttons).count() == 2
    ui.js("() => document.querySelectorAll('.overlayOpts-useTwoBuffers')[1].click()")
    assert ui.js("videoControl.live.opts.buffers") == 2
    active = "() => [...document.querySelectorAll('.overlayOpts-useTwoBuffers')].map((b) => b.classList.contains('active'))"
    assert ui.js(active) == [True, True]
    ui.js("() => document.querySelectorAll('.overlayOpts-useTwoBuffers')[0].click()")
    assert ui.js("videoControl.live.opts.buffers") == 1 and ui.js(active) == [False, False]


# a frame loaded before play can be reported as presented only after it started: here the report is sent by the test
LATE_FRAME = """() => { const v = videoControl.live.element; window.__callbacks = [];
  v.requestVideoFrameCallback = (cb) => __callbacks.push(cb);
  videoControl.playForwards(); __callbacks[0](0, { mediaTime: 12 / 20 }); }"""


def test_zb_a_frame_from_before_the_start_of_play_is_not_taken_as_played(ui):
    _open(ui)
    _seek(ui, 14)
    _quiet(ui)
    _clear(ui)
    ui.js(LATE_FRAME)
    assert 12 not in _changed_frames(ui)
    assert ui.js("videoControl.live.following.frame") != 12



def test_zb_9o_videocontrol_only_signals_and_draws_the_shown_picture_on_request(ui):
    """ADR 0023 step 9o: the page does the views (refresh.frame), VideoControl is only asked for information, plus drawCurrent."""
    _open(ui)
    _seek(ui, 5)
    _quiet(ui)
    assert ui.js("['onFrameChanged', 'refresh', 'hardRefresh', 'updateTimeFields', 'frameShown'].filter((m) => typeof videoControl[m] === 'function')") == []
    assert ui.js("""() => { const c = document.createElement('canvas'); c.width = c.height = 8;
      return videoControl.drawCurrent(c.getContext('2d'), 0, 0) }""") is True
    assert ui.js("""() => { videoControl.setMode('cache'); const c = document.createElement('canvas'); c.width = c.height = 8;
      videoControl.currentImage = undefined; return videoControl.drawCurrent(c.getContext('2d'), 0, 0) }""") is False


# ---- 9q: the option "Snapshot": the frame shown is copied at once, and the views draw from that copy

# the element goes to `frame` without the page being told (it listens to nothing), then the overlay is redrawn
ELEMENT_AWAY = r"""async (frame) => {
  const v = videoControl.video;
  await new Promise((r) => {                            // both asked before the seek: the frame can be presented before 'seeked' is heard
    let n = 0; const one = () => { if (++n === 2) r(); };
    v.addEventListener('seeked', one, { once: true }); v.requestVideoFrameCallback(one);
    v.currentTime = (frame + 0.5) / 20;
  });
  const element = __element();
  overlay.hardRefresh();
  const out = { element, shown: __shown(), current: videoControl.currentFrame };
  return out;
}"""


@pytest.mark.parametrize("snapshot", [False, True])
def test_zb_9q_a_redraw_after_the_element_moved_on(ui, snapshot):
    """Without the option the overlay draws the element, wherever it is by then (today); with it, the copy of the frame shown."""
    _open(ui)
    if snapshot:
        ui.js("() => overlay.opts.toggle('useFrameSnapshot')")
    _seek(ui, 14)
    _quiet(ui)
    assert ui.js("__shown()") == 14
    got = ui.js(ELEMENT_AWAY, 25)
    assert got["element"] == 25 and got["current"] == 14
    assert got["shown"] == (14 if snapshot else 25)


def test_zb_9q_the_snapshot_is_a_canvas_of_the_video_size_taken_with_the_frame(ui):
    _open(ui)
    assert ui.js("videoControl.currentImage") is None
    ui.js("() => overlay.opts.toggle('useFrameSnapshot')")
    assert ui.js("videoControl.live.opts.snapshot") is True
    for how in ("seek", "step", "jump"):                  # a seek of the element, a paused step (one load at a time), a jump
        frame = {"seek": 9, "step": 10, "jump": 31}[how]
        ui.js({"seek": "() => videoControl.seekFrame(9)", "step": "() => videoControl.forward(1)",
               "jump": "() => videoControl.seekFrame(31)"}[how])
        _wait_frame(ui, frame)
        _quiet(ui)
        assert ui.js("videoControl.currentImage === videoControl.live.heldPicture"), how
        assert ui.js("[videoControl.currentImage.width, videoControl.currentImage.height]") \
            == ui.js("[videoControl.video.videoWidth, videoControl.video.videoHeight]")
        assert ui.js("__shown()") == frame


def test_zb_9q_without_the_option_there_is_no_copy(ui):
    _open(ui)
    _seek(ui, 9)
    ui.js("() => videoControl.forward(1)")
    _wait_frame(ui, 10)
    _quiet(ui)
    assert ui.js("videoControl.currentImage") is None and ui.js("videoControl.live.heldPicture") is None
    assert ui.js("videoControl.live.snapshotIfOn()") is None


def test_zb_9q_during_native_play_the_views_draw_the_frame_they_are_labelled_with(ui):
    _open(ui)
    ui.js("() => overlay.opts.toggle('useFrameSnapshot')")
    _seek(ui, 0)
    _quiet(ui)
    _clear(ui)
    # 25 ms after each frame is shown, still the same frame: the overlay is redrawn, as a mouse move does
    ui.js("""() => { window.__later = [];
      $(videoControl).on('frame:changed', () => { const f = videoControl.currentFrame;
        setTimeout(() => { if (videoControl.currentFrame !== f) return; overlay.hardRefresh(); __later.push({ frame: f, shown: __shown() }); }, 25); }); }""")
    ui.js("() => videoControl.playForwards()")
    ui.wait_js("__changed.length >= 8")
    ui.js("() => videoControl.pause()")
    _quiet(ui)
    changed = [c for c in ui.js("__changed") if c["frame"] < 40]          # the references are the first 40 frames
    assert len(changed) >= 4 and all(c["shown"] == c["frame"] for c in changed), changed
    later = [c for c in ui.js("__later") if c["frame"] < 40]
    assert all(c["shown"] == c["frame"] for c in later), later


def test_zb_9q_the_snapshot_button_of_the_side_panel(ui):
    _open(ui)
    assert ui.page.locator(".overlayOpts-useFrameSnapshot").count() == 2
    ui.js("() => document.querySelectorAll('.overlayOpts-useFrameSnapshot')[1].click()")
    assert ui.js("videoControl.live.opts.snapshot") is True
    active = "() => [...document.querySelectorAll('.overlayOpts-useFrameSnapshot')].map((b) => b.classList.contains('active'))"
    assert ui.js(active) == [True, True]
    ui.js("() => document.querySelectorAll('.overlayOpts-useFrameSnapshot')[0].click()")
    assert ui.js("videoControl.live.opts.snapshot") is False and ui.js(active) == [False, False]


# Slice 9 step 9ad: the video settings dialog is organised by topic, the Video panel shows the speed of the frames

def test_zb_9ad_the_dialog_sections_follow_the_topics(ui):
    _open(ui)
    titles = ui.js("() => [...document.querySelectorAll('#dialog-video-settings .settings-section > .block-header')]"
                   ".map((h) => h.textContent.trim())")
    assert titles == ["Frame source", "Live video (without cache)", "Image cache", "Frame loading (cache and live video)",
                      "Video Display", "Toolbar"]
    section = "(id) => document.getElementById(id).closest('.settings-section').querySelector('.block-header').textContent.trim()"
    for id, title in (("videoCacheSize", "Image cache"), ("showVideoCacheStatus", "Image cache"), ("cache-status", "Image cache"),
                      ("preloadSpanBefore", "Image cache"), ("preloadSpanAfter", "Image cache"),
                      ("lookAheadBuffer", "Frame loading (cache and live video)")):
        assert ui.js(section, id) == title, id
    assert ui.js("() => document.querySelectorAll('#videoCacheSize, #showVideoCacheStatus').length") == 2   # one each: no copy left


def test_zb_9ad_the_preload_span_fields_set_the_control(ui):
    _open(ui)
    assert ui.js("() => [videoControl.preloadSpanBefore, videoControl.preloadSpanAfter]") == [50, 100]
    ui.page.click("#video-settings-button")
    _set_field(ui, "preloadSpanBefore", "7")
    _set_field(ui, "preloadSpanAfter", "12")
    assert ui.js("() => [videoControl.preloadSpanBefore, videoControl.preloadSpanAfter]") == [7, 12]
    for name, value in (("preloadSpanBefore", ""), ("preloadSpanBefore", "-1"), ("preloadSpanAfter", "1.5"),
                        ("preloadSpanAfter", "10001"), ("preloadSpanAfter", "many")):
        _set_field(ui, name, value)
        assert ui.js("() => [videoControl.preloadSpanBefore, videoControl.preloadSpanAfter]") == [7, 12], (name, value)
    assert ui.js("() => ['preloadSpanBefore', 'preloadSpanAfter'].map((id) => document.getElementById(id).value)") == ["7", "12"]


def test_zb_9ad_the_panel_shows_the_seek_then_the_play_speed(ui):
    _open(ui)
    _seek(ui, 10)
    ui.wait_js("() => /^seek: [0-9.]+ fps, [0-9]+ ms$/.test(document.getElementById('frameTiming').textContent)")
    assert ui.js("() => videoControl.frameTiming().kind") == "seek"
    ui.js("() => videoControl.playForwards()")
    ui.wait_js("() => /^play: [0-9.]+ fps, [0-9]+ ms$/.test(document.getElementById('frameTiming').textContent)")
    ui.js("() => videoControl.pause()")
    ui.js("() => videoControl.seekFrame(3)")
    ui.wait_js("() => /^seek: /.test(document.getElementById('frameTiming').textContent)")
