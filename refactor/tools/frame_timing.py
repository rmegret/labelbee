#!/usr/bin/env python3
"""Delays of the video frame path (ADR 0023, step 9a): step, jump, hover and play, per video mode.

The page is the real one of this checkout, served by tests/webapp/serve.py from a throw-away folder with a VP9 copy of
tests/webapp/data/sample_gurabo/ (the Chromium of Playwright does not decode H.264) and its detections as boxes.
The delays come from the time marks of `refreshLog` (`logging.frameTiming`, core/Notifier.js `frameMark`):
    requested        a seek is asked (`seekFrame`, or `rewind`/`forward` on the live video)
    ready            the picture is there: `timeupdate` (live video) or the cache answered
    drawn            `onFrameChanged` has drawn picture and overlay (`hardRefresh` returned)
    views            the listeners of `frame:changed` are done (chronogram time mark...)
    animationframe   the next animation frame: the earliest time the drawing can be on the screen
Numbers compare one version of the code with another on one machine; headless VP9 is not H.264 on an annotator's screen.

Run, in the conda environment `labelbeedev` (refactor/tests/devenv/), ffmpeg on PATH:
    python refactor/tools/frame_timing.py [--out refactor/scratch/frame_timing] [--video copy.vp9.mp4] [--canvas-width 1280]
Writes <out>.txt (tables) and <out>.json (every sample).
"""
import argparse
import json
import os
import platform
import shutil
import statistics
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "refactor" / "tests" / "browser"))

from playwright.sync_api import sync_playwright  # noqa: E402

from conftest import _free_port  # noqa: E402
from helpers import App  # noqa: E402
from test_k_csv_dialog_and_tree import open_picker_in_sample  # noqa: E402

SOURCE = REPO / "tests" / "webapp" / "data" / "sample_gurabo"
NAME = "sample_gurabo.cfr.mp4"
FPS, NFRAMES, WIDTH, HEIGHT = 20, 100, 2560, 1440
KEYFRAMES = 50  # as the source: one keyframe every 50 frames
JUMPS = [73, 12, 88, 41, 5, 96, 33, 67, 19, 54, 81, 27, 9, 62, 45]
HOVERS = [10, 14, 18, 22, 26, 60, 64, 68, 30, 92]
STEPS = 20
PLAY_SECONDS = 3.0


# ---- the throw-away dev webapp
def encode_vp9(out: Path):
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", str(SOURCE / NAME), "-an", "-c:v", "libvpx-vp9", "-pix_fmt", "yuv420p",
         "-g", str(KEYFRAMES), "-keyint_min", str(KEYFRAMES), "-b:v", "0", "-crf", "32", "-deadline", "good",
         "-cpu-used", "4", "-row-mt", "1", "-movflags", "+faststart", str(out)], check=True)


def make_devroot(root: Path, video: Path):
    web = root / "tests" / "webapp"
    sample = web / "data" / "sample"
    sample.mkdir(parents=True)
    shutil.copy(REPO / "tests" / "webapp" / "serve.py", web / "serve.py")
    shutil.copy(video, sample / "sample.mp4")
    info = {"fps": FPS, "nframes": NFRAMES, "duration": NFRAMES / FPS, "width": WIDTH, "height": HEIGHT}
    (sample / "sample.info.json").write_text(json.dumps(info))
    boxes = web / "data" / "sample_gurabo"
    boxes.mkdir()
    shutil.copy(SOURCE / (NAME + ".detections.csv"), boxes)
    os.symlink(REPO / "labelbee", root / "labelbee")


def start_server(root: Path):
    port = _free_port()
    proc = subprocess.Popen([sys.executable, str(root / "tests" / "webapp" / "serve.py"), "--port", str(port), "--quiet"],
                            stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
    url = f"http://127.0.0.1:{port}"
    for _ in range(100):
        try:
            urllib.request.urlopen(url + "/_dev/status", timeout=1).read()
            return proc, url
        except Exception:
            time.sleep(0.1)
    proc.terminate()
    raise RuntimeError("the dev webapp did not start")


# ---- in the page
SETUP_JS = r"""async () => {
  const load = (p) => import(new URL('js/' + p, document.baseURI).href);
  const { logging, refreshLog } = await load('core/Notifier.js');
  const video = videoControl.video;
  const T = window.__timing = { pictures: [], presented: [] };
  logging.frameTiming = true;
  logging.videoEvents = false;
  // this listener is added after the app's, so at its `timeupdate` the app has already drawn
  const small = document.createElement('canvas');
  small.width = 160; small.height = 90;
  const sctx = small.getContext('2d', { willReadFrequently: true });
  T.picture = () => { sctx.drawImage(video, 0, 0, 160, 90); return sctx.getImageData(0, 0, 160, 90).data; };
  video.addEventListener('timeupdate', () => { if (T.keepPictures) T.pictures.push(T.picture()); });
  const onPresented = (now, meta) => {
    T.presented.push({ t: performance.now(), frame: Math.round(meta.mediaTime * %(fps)d) });
    video.requestVideoFrameCallback(onPresented);
  };
  video.requestVideoFrameCallback(onPresented);
  T.reset = () => { refreshLog.clear(); T.pictures.length = 0; T.presented.length = 0; };
  T.log = refreshLog;
  T.marks = () => refreshLog.filter((e) => e.phase === 'mark').map((e) => Object.assign({}, e));
}""" % {"fps": FPS}

# one request: runs `action`, waits for the `animationframe` mark of `frame`, then a pause so that late signals arrive
REQUEST_JS = r"""async ([action, frame, checkPicture]) => {
  const T = window.__timing;
  T.reset();
  T.keepPictures = checkPicture;
  const t0 = performance.now();
  new Function(action)();
  const done = () => T.log.some((e) => e.what === 'animationframe' && e.frame === frame);
  while (!done() && performance.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 4));
  await new Promise((r) => setTimeout(r, 150));
  const marks = T.marks();
  const start = marks.find((e) => e.what === 'requested');
  const out = { frame, ok: done(), delays: {}, decode: marks.filter((e) => e.what === 'decode') };
  if (!start) return out;
  const first = (what) => marks.find((e) => e.what === what && e.frame === frame);
  for (const what of ['ready', 'drawn', 'views', 'animationframe'])
    if (first(what)) out.delays[what] = first(what).t - start.t;
  const p = T.presented.find((e) => e.frame === frame);
  if (p) out.delays.videoframecallback = p.t - start.t;
  out.overlayMs = T.log.filter((e) => e.what === 'OverlayControl.hardRefresh').map((e) => e.ms);
  if (checkPicture && T.pictures.length) {
    // is the picture at the first `timeupdate` (what the app drew) the one the element holds once settled?
    const a = T.pictures[0], b = T.picture();
    let diff = 0;
    for (let i = 0; i < a.length; i += 4) diff += Math.abs(a[i] - b[i]);
    out.pictureDiffAtTimeupdate = diff / (a.length / 4);
  }
  T.keepPictures = false;
  return out;
}"""

PLAY_JS = r"""async ([action, seconds]) => {
  const T = window.__timing;
  T.reset();
  const marks = [];
  let seq = 0;
  const collect = () => { for (const e of T.marks()) if (e.seq > seq) { marks.push(e); seq = e.seq; } };
  const t0 = performance.now();
  new Function(action)();
  while (performance.now() - t0 < seconds * 1000) { await new Promise((r) => setTimeout(r, 200)); collect(); }
  videoControl.pause();
  const elapsed = (performance.now() - t0) / 1000;
  await new Promise((r) => setTimeout(r, 300));
  collect();
  return { elapsed, marks, presented: T.presented.slice() };
}"""

# cost of getting one picture on a canvas; getImageData of one pixel forces the pending drawing to be done
COPY_JS = r"""async (frames) => {
  const video = videoControl.video;
  const view = document.getElementById('canvas');
  const make = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const visible = make(view.width, view.height), full = make(video.videoWidth, video.videoHeight);
  document.body.appendChild(visible);
  const vctx = visible.getContext('2d'), fctx = full.getContext('2d');
  const flush = (ctx) => ctx.getImageData(0, 0, 1, 1);
  const seek = (frame) => new Promise((resolve) => {
    video.requestVideoFrameCallback(() => resolve());
    video.currentTime = frame / %(fps)d + 0.00001;
  });
  const out = {};
  const time = async (name, ctx, fn) => {
    const t = performance.now();
    await fn();
    if (ctx) flush(ctx);
    (out[name] = out[name] || []).push(performance.now() - t);
  };
  const toVisible = (src) => vctx.drawImage(src, 0, 0, visible.width, visible.height);
  for (const f of frames) {
    await seek(f);
    await time('element to visible canvas (today)', vctx, () => toVisible(video));
  }
  for (const f of frames) {
    await seek(f + 1);
    await time('element to full size buffer', fctx, () => fctx.drawImage(video, 0, 0));
    await time('full size buffer to visible canvas', vctx, () => toVisible(full));
  }
  for (const f of frames) {
    await seek(f + 2);
    let bitmap;
    await time('element to ImageBitmap (async)', null, async () => { bitmap = await createImageBitmap(video); });
    await time('ImageBitmap to visible canvas', vctx, () => toVisible(bitmap));
    bitmap.close();
  }
  for (const f of frames) {
    await seek(f);
    fctx.drawImage(video, 0, 0);
    const img = new Image();
    img.src = full.toDataURL('image/jpeg');
    await img.decode();
    await time('cached Image to visible canvas', vctx, () => toVisible(img));
  }
  visible.remove();
  return { sizes: { video: [video.videoWidth, video.videoHeight], visible: [view.width, view.height] }, ms: out };
}""" % {"fps": FPS}


# the size of the video panel, as dragging its corner does (`--canvas-width 0`: the size the page opens with)
RESIZE_JS = r"""([w, h]) => {
  const panel = document.getElementById('canvasresize');
  panel.style.width = (w + 18) + 'px';
  panel.style.height = (h + 4) + 'px';
  overlay.refreshCanvasSize();
}"""


# ---- scenarios
def open_page(browser, url, tmp, mode, canvas_width=0):
    context = browser.new_context(viewport={"width": 1600, "height": 1000})
    ui = App(context.new_page(), url, tmp)
    ui.open()
    open_picker_in_sample(ui, "sample_gurabo")
    ui.page.click(".modal.in button:has-text('.detections.csv')")
    ui.page.wait_for_selector(".modal.in .file-schema-mapping")
    ui.page.click(".modal.in .modal-footer button:has-text('Load')")
    ui.wait_js("Object.keys(events.toObject()).length > 0", timeout=20000)
    ui.close_load_success("loaded as ")
    ui.page.wait_for_function("!window.__postLoadTimers")
    if canvas_width:
        ui.page.evaluate(RESIZE_JS, [canvas_width, round(canvas_width * HEIGHT / WIDTH)])
    ui.page.evaluate(SETUP_JS)
    if mode == "cache":
        ui.js("videoControl.currentMode = 'cache'")
    return context, ui


def request(ui, action, frame, check_picture=False):
    return ui.page.evaluate(REQUEST_JS, [action, frame, check_picture])


def run_requests(ui, mode):
    live = mode == "video"
    out = {}
    request(ui, "videoControl.seekFrame(1)", 1)
    request(ui, "videoControl.seekFrame(0)", 0)
    out["step forward"] = [request(ui, "videoControl.forward(1)", f, live) for f in range(1, STEPS + 1)]
    out["step backward"] = [request(ui, "videoControl.rewind(1)", f, live) for f in range(STEPS - 1, -1, -1)]
    out["jump"] = [request(ui, f"videoControl.seekFrame({f})", f, live) for f in JUMPS]
    if not live:
        out["jump again (cached)"] = [request(ui, f"videoControl.seekFrame({f})", f) for f in JUMPS]
    return out


def run_hover(ui):
    samples = [request(ui, f'videoControl.seekFrame({f}, "preview")', f) for f in HOVERS]
    again = [request(ui, f'videoControl.seekFrame({f}, "preview")', f) for f in HOVERS]
    ui.js("videoControl.seekFrame(-1, 'end-preview')")
    return {"hover": samples, "hover again (cached)": again}


def run_play(ui, action):
    request(ui, "videoControl.seekFrame(1)", 1)
    request(ui, "videoControl.seekFrame(0)", 0)
    return ui.page.evaluate(PLAY_JS, [action, PLAY_SECONDS])


def measure(browser, url, tmp, canvas_width):
    result = {"requests": {}, "play": {}, "browser": browser.version}
    for mode in ("video", "cache"):
        context, ui = open_page(browser, url, tmp, mode, canvas_width)
        result["requests"][mode] = run_requests(ui, mode)
        context.close()
    context, ui = open_page(browser, url, tmp, "video", canvas_width)
    result["requests"]["hover (cache-preview)"] = run_hover(ui)
    context.close()
    plays = [("video", "native", "videoControl.playForwards()"),
             ("video", "every frame (Ctrl+Space)", "videoControl.playForwards(2)"),
             ("cache", "every frame", "videoControl.playForwards()")]
    for mode, label, action in plays:
        context, ui = open_page(browser, url, tmp, mode, canvas_width)
        result["play"][f"{mode}, {label}"] = run_play(ui, action)
        context.close()
    context, ui = open_page(browser, url, tmp, "video", canvas_width)
    result["copy"] = ui.page.evaluate(COPY_JS, list(range(3, 93, 6)))
    context.close()
    return result


# ---- tables
def stats(values):
    if not values:
        return "-"
    v = sorted(values)
    p90 = v[min(len(v) - 1, round(0.9 * (len(v) - 1)))]
    return f"{statistics.median(v):.0f} / {p90:.0f} / {v[-1]:.0f}"


def table(title, header, rows):
    lines = [f"\n## {title}\n", "| " + " | ".join(header) + " |", "|" + "---|" * len(header)]
    lines += ["| " + " | ".join(str(c) for c in row) + " |" for row in rows]
    return lines


def report(result):
    lines = [f"Frame path timings. Chromium {result['browser']} headless (Playwright), {platform.machine()}, "
             f"VP9 {WIDTH}x{HEIGHT} {FPS} fps, {NFRAMES} frames, keyframe every {KEYFRAMES}; detections loaded; "
             f"canvas {result['copy']['sizes']['visible'][0]}x{result['copy']['sizes']['visible'][1]}.",
             "Cells are `median / p90 / max` in ms from the request."]
    columns = ["videoframecallback", "ready", "drawn", "views", "animationframe"]
    rows = []
    for mode, scenarios in result["requests"].items():
        for name, samples in scenarios.items():
            rows.append([mode, name, f"{sum(s['ok'] for s in samples)}/{len(samples)}"]
                        + [stats([s["delays"][c] for s in samples if c in s["delays"]]) for c in columns])
    lines += table("One request at a time", ["mode", "scenario", "shown"] + columns, rows)

    rows = []
    for name, samples in result["requests"]["video"].items():
        diffs = [s["pictureDiffAtTimeupdate"] for s in samples if "pictureDiffAtTimeupdate" in s]
        late = [s for s in samples if {"ready", "videoframecallback"} <= s["delays"].keys()]
        rows.append([name, len(late), sum(s["delays"]["ready"] < s["delays"]["videoframecallback"] for s in late),
                     len(diffs), sum(d > 0.5 for d in diffs), f"{max(diffs):.2f}" if diffs else "-"])
    lines += table("Live video: is the picture there when the app draws?",
                   ["scenario", "compared", "ready before requestVideoFrameCallback", "pictures compared",
                    "differ at timeupdate (mean grey > 0.5)", "largest mean grey difference"], rows)

    rows = []
    for mode, scenarios in result["requests"].items():
        ms = [m for samples in scenarios.values() for s in samples for m in s.get("overlayMs", [])]
        rows.append([mode, len(ms), stats(ms)])
    lines += table("Overlay redraw (`OverlayControl.hardRefresh`)", ["mode", "calls", "ms"], rows)

    decodes = [d for scenarios in result["requests"].values() for samples in scenarios.values()
               for s in samples for d in s["decode"]]
    decodes += [m for p in result["play"].values() for m in p["marks"] if m["what"] == "decode"]
    parts = ["seekMs", "drawMs", "encodeMs", "imageDecodeMs"]
    rows = [[p, stats([d[p] for d in decodes if p in d])] for p in parts]
    rows.append(["total of the four", stats([sum(d.get(p, 0) for p in parts) for d in decodes])])
    lines += table(f"Cache decoder, by part ({len(decodes)} decodes)", ["part", "ms"], rows)
    checked = [d for d in decodes if "receivedFrame" in d]
    wrong = [d for d in checked if d["receivedFrame"] != d["frame"]]
    lines.append(f"\nDecoder frame check: {len(checked)} checked, {len(wrong)} differ, "
                 f"{len(decodes) - len(checked)} not checked (no callback: the video was already at that time)."
                 + "".join(f"\n- queried {d['frame']}, received {d['receivedFrame']}" for d in wrong[:20]))

    rows = []
    for name, play in result["play"].items():
        marks = play["marks"]
        drawn = [m for m in marks if m["what"] == "drawn"]
        frames = [m["frame"] for m in drawn]
        gaps = [b["t"] - a["t"] for a, b in zip(drawn, drawn[1:])]
        skipped = sum(max(0, b - a - 1) for a, b in zip(frames, frames[1:]))
        behind = []
        if name.startswith("video"):
            # frames between the one the app labels its drawing with and the last one the element had presented
            for m in marks:
                if m["what"] == "ready":
                    before = [p for p in play["presented"] if p["t"] <= m["t"]]
                    if before:
                        behind.append(before[-1]["frame"] - m["frame"])
        rows.append([name, f"{len(set(frames))} in {play['elapsed']:.1f} s", f"{len(set(frames)) / play['elapsed']:.1f}",
                     stats(gaps), skipped, len(frames) - len(set(frames)),
                     " ".join(f"{k:+d}:{behind.count(k)}" for k in sorted(set(behind))) or "-"])
    lines += table(f"Play at rate 1 (video: {FPS} fps)",
                   ["play", "frames drawn", "drawn per s", "ms between drawings", "frames skipped", "drawn twice",
                    "presented - labelled frame at ready (diff:count)"], rows)

    copy = result["copy"]
    lines += table(f"Getting the picture on a canvas (video {copy['sizes']['video']}, visible canvas {copy['sizes']['visible']})",
                   ["operation", "ms (median / p90 / max)"],
                   [[k, " / ".join(f"{x:.1f}" for x in (statistics.median(v), sorted(v)[round(0.9 * (len(v) - 1))], max(v)))]
                    for k, v in copy["ms"].items()])
    return "\n".join(lines) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--out", default=str(REPO / "refactor" / "scratch" / "frame_timing"))
    parser.add_argument("--video", help="an existing VP9 copy of the sample (default: encode one)")
    parser.add_argument("--report", help="print the tables of an existing .json instead of measuring")
    parser.add_argument("--canvas-width", type=int, default=1280, help="width of the video canvas; 0: as the page opens")
    args = parser.parse_args()
    if args.report:
        print(report(json.loads(Path(args.report).read_text())))
        return
    with tempfile.TemporaryDirectory() as folder:
        folder = Path(folder)
        video = Path(args.video) if args.video else folder / "gurabo.vp9.mp4"
        if not args.video:
            encode_vp9(video)
        make_devroot(folder / "devroot", video)
        proc, url = start_server(folder / "devroot")
        try:
            with sync_playwright() as p:
                browser = p.chromium.launch()
                result = measure(browser, url, folder, args.canvas_width)
                browser.close()
        finally:
            proc.terminate()
            proc.wait(timeout=5)
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.with_suffix(".json").write_text(json.dumps(result))
    text = report(result)
    out.with_suffix(".txt").write_text(text)
    print(text)


if __name__ == "__main__":
    main()
