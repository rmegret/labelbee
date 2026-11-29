"""Helpers of the browser tests: `App` wraps a Playwright page opened on the dev webapp (see conftest.py)."""
import json
import re
import time
from pathlib import Path

# Requests the dev webapp cannot answer and the page makes at every start (not findings)
KNOWN_404 = (
    "/data/tags/tag25h5inv/",  # tag family files: not part of the dev webapp data
    ".packets.csv",  # optional video sidecar (ADR 0014): most videos have none
)


# Init script of every page: counts the timers that VideoControl.js onVideoLoaded2 sets 500 ms after a video load
# (`setTimeout(() => videoControl.hardRefresh(), 500)`, or `videoControl.seekFrame(frame)` after a delayed seek),
# so that settle() can wait for them to have run instead of for a fixed time.
POST_LOAD_TIMERS_JS = """(() => {
  const st = window.setTimeout;
  window.__postLoadTimers = 0;
  window.setTimeout = function (fn, ms, ...args) {
    if (ms === 500 && typeof fn === 'function' && /videoControl\\.(hardRefresh|seekFrame)\\(/.test(Function.prototype.toString.call(fn))) {
      window.__postLoadTimers++;
      return st.call(this, function () { try { return fn.apply(this, arguments); } finally { window.__postLoadTimers--; } }, ms, ...args);
    }
    return st.call(this, fn, ms, ...args);
  };
})();"""


# `page.evaluate` and `page.wait_for_function` with the page's `events`, `selection` and `AnnotationStore` as local names.
# LOAD_JS imports them from their modules (`import()` of the module URL is the instance the page uses; on a page without
# the modules the three are undefined). SCOPE_JS evaluates `source` (an expression, or a function called with `arg`: the
# forms `page.evaluate` takes) with them in scope. SCOPE_JS must stay synchronous: `wait_for_function` takes the promise of
# an async predicate as true and does not wait.
LOAD_JS = """async () => {
  if (!document.querySelector('script[type="module"][src$="labelbeeBridge.js"]')) return {};
  const load = (name) => import(new URL('js/annotation/' + name, document.baseURI).href);
  const store = await load('AnnotationStore.js');
  return { AnnotationStore: store.AnnotationStore, events: store.events,
           selection: (await load('SelectionModelBridge.js')).selection };
}"""
SCOPE_JS = r"""([scope, source, arg]) => {
  const code = /^\s*(async\s+)?function\b/.test(source) ? '(' + source + ')' : source;
  const run = new Function('AnnotationStore', 'events', 'selection', '__code', 'return eval(__code)');
  const value = run(scope.AnnotationStore, scope.events, scope.selection, code);
  return typeof value === 'function' ? value(arg) : value;
}"""


class App:
    def __init__(self, page, base_url, tmp_path):
        self.page = page
        page.add_init_script(POST_LOAD_TIMERS_JS)
        self.base = base_url
        self.tmp = Path(tmp_path)
        self.console_errors = []   # console.error texts, resource 404s excluded (listed in not_found)
        self.page_errors = []      # uncaught exceptions and unhandled promise rejections
        self.not_found = []        # URLs answered 404
        self.dialogs = []          # native alert/confirm/prompt: (type, message)
        self.dialog_accepts = True  # False: confirm() is answered "Cancel"
        self.prompt_answers = []   # answers given to prompt(), in order
        self.allowed = []          # regexes of errors the test expects (the [fail] items of the checklist)
        self._video_loaded_at = None   # when the page logged onVideoLoaded2 (see settle())
        page.on("console", self._on_console)
        page.on("pageerror", lambda e: self.page_errors.append(str(e)))
        page.on("response", lambda r: self.not_found.append(r.url) if r.status == 404 else None)
        page.on("dialog", self._on_dialog)

    # ---- watchers
    def _on_console(self, msg):
        if msg.text.startswith("onVideoLoaded2"):
            self._video_loaded_at = time.monotonic()
        if msg.type == "error" and not msg.text.startswith("Failed to load resource"):
            self.console_errors.append(msg.text)

    def _on_dialog(self, d):
        self.dialogs.append((d.type, d.message))
        if d.type == "prompt":
            d.accept(self.prompt_answers.pop(0)) if self.prompt_answers else d.dismiss()
        elif self.dialog_accepts:
            d.accept()
        else:
            d.dismiss()

    def allow(self, *patterns):
        """Declare the errors this test provokes on purpose (regexes searched in the error text)."""
        self.allowed.extend(patterns)

    def unexpected_errors(self):
        def ok(text):
            return any(re.search(p, text, re.S) for p in self.allowed)
        found = [f"console.error: {t}" for t in self.console_errors if not ok(t)]
        found += [f"pageerror: {t}" for t in self.page_errors if not ok(t)]
        found += [f"404: {u}" for u in self.not_found if not any(k in u for k in KNOWN_404) and not ok(f"404: {u}")]
        return found

    def assert_clean(self):
        errors = self.unexpected_errors()
        assert not errors, "unexpected errors in the page:\n  " + "\n  ".join(errors)

    # ---- opening
    def open(self, hash="#video_id=1", wait_video=True):
        self.page.goto(f"{self.base}/labelbee/gui{hash}", wait_until="load")
        self.page.wait_for_function("window.videoControl && window.videoManager")
        # the dirty-write detector attaches by import() (dirty_writes.js): no test action may run before it does
        self.page.wait_for_function("!window.__dirtyWritesInstalled || window.__dirtyWritesAttached === true")
        if wait_video:
            self.wait_video()
        return self

    def wait_video(self, timeout=15000):
        self.page.wait_for_function("(M) => videoControl.video && videoControl.video.readyState >= 2 && M.getVideoInfo()?.nframes",
                                    arg=self._module_handle("video/VideoInfo.js"), timeout=timeout)

    def _module_handle(self, path):
        """The page's instance of the module `path`, loaded before a wait: the predicate must be synchronous (see SCOPE_JS)."""
        return self.page.evaluate_handle("(path) => import(new URL('js/' + path, document.baseURI).href)", path)

    def js(self, expression, arg=None):
        """`page.evaluate(expression, arg)` in the scope of SCOPE_JS: the page has no global `events`, `selection` or
        `AnnotationStore`."""
        return self.page.evaluate(SCOPE_JS, [self.page.evaluate_handle(LOAD_JS), expression, arg])

    def wait_js(self, expression, arg=None, timeout=None):
        """`page.wait_for_function` in the scope of `js`."""
        return self.page.wait_for_function(SCOPE_JS, arg=[self.page.evaluate_handle(LOAD_JS), expression, arg], timeout=timeout)

    def video_info(self):
        """`getVideoInfo()` of video/VideoInfo.js (the video metadata the page uses)."""
        return self.mod("video/VideoInfo.js", "M.getVideoInfo()")

    def wait_mod(self, path, expression, timeout=5000):
        """Wait until `expression` (with `M` = the module `path`, see `mod`) is truthy."""
        self.page.wait_for_function("([M, expression]) => new Function('M', 'return (' + expression + ')')(M)",
                                    arg=[self._module_handle(path), expression], timeout=timeout)

    def mod(self, path, expression, arg=None):
        """Evaluate `expression` in the page with `M` = the module `path` (relative to the page's `js/`, e.g.
        "chrono/ChronoState.js") and `arg`. `import()` of the module URL returns the instance the page uses (the page loads
        its modules without query string), so tests reach module functions without a global."""
        return self.mods({"M": path}, expression, arg)

    def mods(self, modules, expression, arg=None):
        """Like `mod` for several modules: `modules` maps the name used in `expression` to the module path."""
        return self.page.evaluate(
            """async ([modules, expression, arg]) => {
              const names = Object.keys(modules);
              const loaded = await Promise.all(names.map((n) => import(new URL('js/' + modules[n], document.baseURI).href)));
              return await new Function(...names, 'arg', 'return (' + expression + ')')(...loaded, arg);
            }""",
            [modules, expression, arg],
        )

    # ---- the annotation model (what the user cannot read directly)
    def tracks(self):
        return self.js("JSON.parse(JSON.stringify(events.toObject()))")

    def tracks_info(self):
        return self.js("JSON.parse(JSON.stringify(events.info || null))")

    def tags(self):
        return self.js("JSON.parse(JSON.stringify(AnnotationStore.getTags()))")

    def tags_have_dm(self):
        return self.js("AnnotationStore.getTagsHaveDM()")

    def n_observations(self):
        return self.js("Object.values(events.toObject()).reduce((n, f) => n + (f ? Object.keys(f).length : 0), 0)")

    def frame(self):
        return self.js("videoControl.getCurrentFrame()")

    def wait_tracks(self, predicate="n > 0", timeout=5000):
        self.wait_js(
            "() => { const n = Object.values(events.toObject()).reduce((a, f) => a + (f ? Object.keys(f).length : 0), 0); return (" + predicate + "); }",
            timeout=timeout)

    # ---- loading files through the real file inputs
    def load_events(self, path):
        self._load_file("#load", path)

    def load_tags(self, path):
        self._load_file("#loadtags", path)

    def _load_file(self, selector, path):
        """Pick the file, wait for the outcome dialog of the load, and close it when it reports a success.
        The dialog of a failed load stays open for the test to read."""
        self.page.set_input_files(selector, str(path))
        self.page.wait_for_selector("#mainAlertDialog.in .modal-body .notification")
        if not self.page.locator("#mainAlertDialog .notification:not(.alert-success)").count():
            self.close_main_alert()

    def write(self, name, content):
        p = self.tmp / name
        p.write_text(content if isinstance(content, str) else json.dumps(content))
        return p

    # ---- alerts
    def main_alert(self):
        """Text of the main alert modal when it is open, else None."""
        loc = self.page.locator("#mainAlertDialog")
        if loc.is_visible():
            return self.page.inner_text("#mainAlertDialog .modal-body")
        return None

    def wait_main_alert(self, contains="", timeout=5000):
        self.page.wait_for_selector(f"#mainAlertDialog .modal-body:has-text({json.dumps(contains)})", state="visible", timeout=timeout)
        return self.main_alert()

    def close_main_alert(self):
        """Click the "Close" button of the main alert, as a user does, and wait until it is gone."""
        self.page.click("#mainAlertDialog .modal-footer button")
        self.page.wait_for_selector("#mainAlertDialog", state="hidden")
        # the backdrop fades out after the dialog is hidden: it still takes the clicks until it is removed
        self.page.wait_for_function("!!document.querySelector('.modal.in') || !document.querySelector('.modal-backdrop')")

    def close_load_success(self, contains):
        """Wait for the green dialog of a successful load, check its text and close it."""
        self.page.wait_for_selector(f"#mainAlertDialog.in .alert-success:has-text({json.dumps(contains)})")
        self.close_main_alert()

    # ---- downloads
    def download(self, click_selector=None, js=None, name="download"):
        """Trigger a download by a click (or a js expression) and return the saved file path."""
        with self.page.expect_download() as dl:
            if click_selector:
                self.page.click(click_selector)
            else:
                self.js(js)
        out = self.tmp / (name + "_" + dl.value.suggested_filename)
        dl.value.save_as(str(out))
        return out

    def save_events_v2(self):
        """Click "Save Events (JSON v2)" and return the parsed file (opens the panels that hold the button)."""
        self.open_panel("I/O")
        self.open_subpanel("Local storage")
        return json.loads(self.download(click_selector="#save", name="events").read_text())

    # ---- panels: the right column is a jQuery-UI accordion, most controls are hidden until their panel is open
    def open_panel(self, title):
        """Open a top-level accordion panel ("Annotations", "I/O", "Features", "Zoom", "Options", "Labeling", ...)."""
        header = self.page.locator("#right-side .ui-accordion-header", has_text=title).first
        if header.get_attribute("aria-expanded") != "true":
            header.click()
            self.page.wait_for_function("(h) => h.getAttribute('aria-expanded') === 'true'", arg=header.element_handle())

    def open_subpanel(self, title):
        """Open a collapsible sub-panel ("Events info", "Local storage", "Server storage", "Parts labeling", ...)."""
        label = self.page.locator(".subpanel.collapsible > label", has_text=title).first
        # open the collapsed accordion panels that contain it, outermost first
        for header_id in label.evaluate("""(l) => { const ids = []; for (let e = l; e; e = e.parentElement) {
              if (e.classList && e.classList.contains('ui-accordion-content')) {
                const h = e.previousElementSibling;
                if (h && h.getAttribute('aria-expanded') === 'false') ids.unshift(h.id); } } return ids; }"""):
            self.page.click("#" + header_id)
            self.page.wait_for_function("(id) => document.getElementById(id).getAttribute('aria-expanded') === 'true'", arg=header_id)
        shown = label.evaluate("(l) => !!l.nextElementSibling && getComputedStyle(l.nextElementSibling).display !== 'none'")
        if not shown:
            label.click()
            self.page.wait_for_function("(l) => getComputedStyle(l.nextElementSibling).display !== 'none'", arg=label.element_handle())

    # ---- the overlay (a fabric.js canvas, overlay.canvas1) and the frame
    def settle(self, ms=None):
        """Wait until the refresh that the page schedules 500 ms after a video is loaded has run
        (VideoControl.js onVideoLoaded2: setTimeout(hardRefresh, 500)). It rebuilds the fabric objects, so a click or a drag
        started just before it can hit a box that no longer exists (it made the drag test fail about 1 run in 8).
        Waits for that timer itself (POST_LOAD_TIMERS_JS) and one more frame, not for a time since the load; `ms` is kept
        for the callers and ignored (it used to be the minimum time since the load, 800 ms by default)."""
        if self._video_loaded_at is not None:
            self.page.wait_for_function("window.__postLoadTimers === 0", timeout=10000)
            self.page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")

    def box_center(self, obs_id):
        """Client coordinates of the centre of the box of observation `obs_id` in the current frame."""
        pos = self.js("""(id) => {
          const o = overlay.canvas1.getObjects().find(o => o.obs && String(o.obs.ID) === String(id));
          if (!o) return null;
          const r = document.querySelector('.upper-canvas').getBoundingClientRect(), bb = o.getBoundingRect();
          return {x: r.x + bb.left + bb.width / 2, y: r.y + bb.top + bb.height / 2};
        }""", obs_id)
        assert pos, f"no box for id {obs_id} in frame {self.frame()}"
        return pos

    def boxes(self):
        """Ids of the boxes drawn on the current frame."""
        return self.js("overlay.canvas1.getObjects().filter(o => o.obs).map(o => String(o.obs.ID))")

    def click_box(self, obs_id):
        self.settle()
        p = self.box_center(obs_id)
        self.page.mouse.click(p["x"], p["y"])
        self.wait_js("(id) => String(selection.getId()) === String(id)", arg=str(obs_id))

    def video_to_client(self, x, y):
        """Client coordinates of the point (x, y) of the video (the overlay maps video units to canvas pixels)."""
        return self.js("""([x, y]) => { const p = overlay.videoToCanvasPoint({x, y});
          const r = document.querySelector('.upper-canvas').getBoundingClientRect(); return {x: r.x + p.x, y: r.y + p.y}; }""", [x, y])

    def control(self, obs_id, name):
        """Client coordinates of a fabric control (tl, tr, bl, br, mtr) of the rectangle of observation obs_id."""
        return self.js("""([id, name]) => { const o = overlay.canvas1.getObjects().find(o => o.obs && String(o.obs.ID) === String(id));
          o.setCoords(); const c = o.oCoords[name]; const r = document.querySelector('.upper-canvas').getBoundingClientRect();
          return c ? {x: r.x + c.x, y: r.y + c.y} : null; }""", [obs_id, name])

    def drag(self, a, b, steps=4):
        """Press at client point a, move to b through an intermediate point, release."""
        self.page.mouse.move(a["x"], a["y"])
        self.page.mouse.down()
        self.page.mouse.move((a["x"] + b["x"]) / 2, (a["y"] + b["y"]) / 2, steps=steps)
        self.page.mouse.move(b["x"], b["y"], steps=steps)
        self.page.mouse.up()

    def video_scale(self):
        """Video units per client pixel of the overlay (the video is drawn scaled)."""
        return self.js("overlay.canvasToVideoRect({left: 0, top: 0, width: 1, height: 1}).width")

    def canvas_rect(self):
        return self.js("(() => { const r = document.querySelector('.upper-canvas').getBoundingClientRect(); return {x: r.x, y: r.y, w: r.width, h: r.height}; })()")

    def shift_click_background(self, fx=0.1, fy=0.9):
        """Shift-click on the background (fractions of the video area): creates a new observation."""
        self.settle()
        r = self.canvas_rect()
        self.page.keyboard.down("Shift")
        self.page.mouse.click(r["x"] + fx * r["w"], r["y"] + fy * r["h"])
        self.page.keyboard.up("Shift")

    def selected_id(self):
        return self.js("selection.getId()")

    def goto_frame(self, n):
        """Type the frame number in the frame box, as a user does, and wait for the video to be there."""
        self.page.fill("#currentFrame", str(n))
        self.page.press("#currentFrame", "Enter")
        self.page.wait_for_function("(n) => videoControl.getCurrentFrame() === n", arg=int(n))
