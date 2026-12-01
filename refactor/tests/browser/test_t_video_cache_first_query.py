"""VideoCache decodes with a real video: the first query on a fresh cache element answers (the one-shot
requestVideoFrameCallback used to be consumed by the first frame presented after the load, so the seek of the first
query waited for ever and blocked the queue), and so do the next ones."""

Q = """async (f) => { const vc = videoControl.videoCache; const url = videoControl.video.currentSrc; const t0 = performance.now();
  const r = await Promise.race([vc.getFrameImageAsync(url, f, (await import(new URL('js/video/VideoInfo.js', document.baseURI).href)).getVideoInfo().videofps).then(() => 'ok', e => 'rejected'),
                                new Promise(r => setTimeout(() => r('TIMEOUT'), 5000))]);
  return r; }"""


def query(ui, frame):
    return ui.page.evaluate(Q, frame)


def test_t1_first_query_on_a_fresh_cache_answers(ui):
    ui.open()
    assert ui.js("() => videoControl.videoCache.decoder.video.readyState") == 0      # nothing loaded yet in the cache element
    assert query(ui, 5) == "ok"
    assert ui.js("() => videoControl.videoCache.processingQueue") is False


def test_t2_following_queries_answer_too(ui):
    ui.open()
    for f in (5, 7, 30, 31, 5, 2):
        assert query(ui, f) == "ok", f
    assert ui.js("() => videoControl.videoCache.queryQueue.length") == 0


def test_t3_queries_sent_together_before_the_video_is_loaded_all_answer(ui):
    ui.open()
    r = ui.page.evaluate("""async () => { const vc = videoControl.videoCache, url = videoControl.video.currentSrc;
      const fps = (await import(new URL('js/video/VideoInfo.js', document.baseURI).href)).getVideoInfo().videofps; const ps = [3, 9, 12].map(f => vc.getFrameImageAsync(url, f, fps).then(() => 'ok', () => 'rejected'));
      return await Promise.race([Promise.all(ps), new Promise(r => setTimeout(() => r('TIMEOUT'), 8000))]); }""")
    assert r == ["ok", "ok", "ok"]


# The frame callback of a seek can come before the video has its data back (readyState 1). `loadeddata` comes once per
# source: the next decode must not wait for it
LOW_STATE = """() => Object.defineProperty(videoControl.videoCache.decoder.video, 'readyState',
  { configurable: true, get: () => 1 })"""


def test_t_a_decode_does_not_wait_again_for_the_load_of_its_video(ui):
    ui.open()
    assert query(ui, 5) == "ok"
    ui.js(LOW_STATE)
    assert query(ui, 9) == "ok"


# Mean red of what the decoder answers for frame 0 of `url`, with its canvas painted pure red before
FIRST = """async (url) => { const vc = videoControl.videoCache;
  const d = vc.decoder; d.ctx.fillStyle = 'rgb(255,0,0)'; d.ctx.fillRect(0, 0, d.canvas.width, d.canvas.height);
  const img = await vc.decoder.decode(url, 0, 20);
  const c = document.createElement('canvas'); c.width = 96; c.height = 54;
  const x = c.getContext('2d'); x.drawImage(img, 0, 0, 96, 54);
  const p = x.getImageData(0, 0, 96, 54).data; let s = 0; for (let i = 0; i < p.length; i += 4) s += p[i];
  return s / (p.length / 4); }"""


def test_t4_frame_0_of_a_newly_loaded_source_is_drawn(ui):
    """A new source is already at the time of frame 0: without a seek the decoder had nothing to draw, and answered
    with what its canvas held (the last frame it decoded, of the previous video)."""
    ui.open()
    url = ui.js("() => videoControl.video.currentSrc")
    for u in (url, url + "?other"):
        assert query(ui, 5) == "ok"
        assert ui.page.evaluate(FIRST, u + "&first" if "?" in u else u + "?first") < 200


def test_t5_a_decode_of_another_frame_is_rejected_and_not_cached(ui):
    ui.allow(r"decode(d frame differs| failed)")
    ui.open()
    assert query(ui, 5) == "ok"
    ui.js("""() => { const vc = videoControl.videoCache; window.__seek = vc.decoder.seekWithCallback;
      vc.decoder.seekWithCallback = (u, f, fps, cb) => window.__seek.call(vc.decoder, u, f + 1, fps, cb); }""")
    assert query(ui, 7) == "rejected"
    assert query(ui, 7) == "rejected"                     # asked again with no new seek: still the picture of 8
    ui.js("() => { videoControl.videoCache.decoder.seekWithCallback = window.__seek; }")
    assert query(ui, 9) == "ok" and query(ui, 7) == "ok"


# Frame 5 is decoded, then others; its picture is drawn before and after, next to a lossless-to-compare data URL of the
# same canvas content
KEPT = """async () => { const d = videoControl.videoCache.decoder, url = videoControl.video.currentSrc;
  const pixels = (picture) => { const c = document.createElement('canvas'); c.width = picture.width; c.height = picture.height;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(picture, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; };
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const picture = await d.decode(url, 5, 20);
  const reference = new Image(); reference.src = d.canvas.toDataURL('image/jpeg'); await reference.decode();
  const wanted = pixels(reference);
  const first = same(pixels(picture), wanted);
  for (const f of [30, 31, 32, 7, 38]) await d.decode(url, f, 20);
  return { first, later: same(pixels(picture), wanted), size: [picture.width, picture.height] }; }"""


def test_t5_a_decoded_picture_keeps_its_content_after_other_decodes(ui):
    ui.open()
    r = ui.js(KEPT)
    assert r["first"] and r["later"], r
    assert r["size"][0] > 1, r


# The main thread never idle: short tasks back to back, with room for events and frames between them. An encoder that
# waits for the page to be idle (toBlob) then takes more than a second a frame
BUSY = """() => { window.__busy = true; const channel = new MessageChannel();
  channel.port1.onmessage = () => { if (!window.__busy) return; const t = performance.now(); while (performance.now() - t < 4) {}
    channel.port2.postMessage(0); };
  channel.port2.postMessage(0); }"""


def test_t_a_busy_page_does_not_hold_the_encoding_of_a_cached_frame(ui):
    ui.open()
    assert query(ui, 5) == "ok"
    ui.js("() => { logging.frameTiming = true; refreshLog.clear(); }")
    ui.js(BUSY)
    assert [query(ui, f) for f in (7, 9, 11, 13, 15)] == ["ok"] * 5
    ui.js("() => { window.__busy = false; }")
    times = ui.js("() => refreshLog.filter((e) => e.what === 'decode').map((e) => Math.round(e.encodeMs))")
    assert len(times) == 5 and sorted(times)[2] < 600, times

