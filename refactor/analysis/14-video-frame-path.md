# 14 Video frame path and derived data (slice 9)

Question it answers: between a request for a frame and the picture with its overlay on screen, what happens and where can they disagree; and how the data derived from the annotations is built.
Paths are under `labelbee/static/labelbee/js/`. Findings come from static reading unless tagged [ran]; what the 9b tests reproduced is in [Pinned](#pinned). Timings: [baseline](#baseline). Line numbers of `video/` files are those before the step 9a time marks.
What a change must redraw is in [12](12-refresh-graph.md); this stage does not restate it.

## Frame path today

| Mode (`currentMode`) | Request | "Ready" signal | Pixels painted from | `currentFrame` set |
|---|---|---|---|---|
| `video` (default) | `video2.seekTo` | `timeupdate` of the page `<video>`; in playback also a timer reading `currentTime` (`extern/VideoFrame.js:51-67`, `:132-147`) | a copy of the `<video>` element on the canvas above it (`overlay/Overlay.js:421-426`) | on ready, from `video.currentTime` |
| `cache` | `videoCache.getFrameImageAsync` | promise resolves with a decoded `Image` | `currentImage` (`overlay/Overlay.js:456`) | on ready, the requested frame |
| `cache-preview` | `hover.query` | the same, filtered by `HoverControl` | `currentImage` | on ready, the hovered (or snapped) frame |
| `preview` | `previewVideo.currentTime` | `timeupdate` of `previewVideo` | `previewVideo` | on ready |

Every mode ends in `onFrameChanged` (`video/VideoControl.js:504-535`): URL hash, `selection.changeFrame`, then synchronously the form and `overlay.hardRefresh`, then `frame:changed` (time mark, track window).

| Moment | Meaning | Represented by |
|---|---|---|
| Intent | a frame was asked for | nothing common to the modes: `cacheRequestedFrame` (cache modes), `previewFrame`, `video.currentTime` (video) |
| Ready | pixels of that frame exist | a different signal per mode (table above) |
| Displayed | pixels and overlay of that frame are drawn | nothing: `currentFrame` is set before the draw; `frame:changed` fires after it |

## Findings: frame path

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| Vid1 | H | Changing mode repaints without seeking: the cache option sets `currentMode` and calls `hardRefresh`. The new source is not at `currentFrame`: `currentImage` is written only by the cache handlers, so it is the last cache frame (or none: "not in cache"); and cache modes do not seek the page `<video>`. An older picture can appear under the current frame's boxes | [read] `overlay/OverlayOptions.js:92-108`, `video/VideoControl.js:478`, `:494` |
| Vid2 | M | Relative steps depend on the mode. `video`: relative to `video.currentTime`, which already holds the last request. Cache modes: relative to `currentFrame`, the last ready frame, so steps made before it is ready repeat the same target. Only `forward` checks bounds in `video` mode | [read] `video/VideoControl.js:301-321`, `extern/VideoFrame.js:278-283` |
| Vid3 | M | `video` mode reads the frame number from `currentTime`, which changes when a seek is requested, so a late `timeupdate` of an earlier seek reports the later target (the comment on `forceFrameChanged` describes this race; the value is never reset). Whether the pixels are then still the old ones was not tested | [read] `extern/VideoFrame.js:54-61`, `:345-349` |
| Vid4 | | The cache decodes one frame at a time, so in normal use a picture cannot be mixed up. Nothing checks it: the frame callback only logs `mediaTime`, its only use. A cancelled (page buttons) or timed-out decode is not stopped and keeps the shared `<video>` while the next one seeks it; then a wrong picture could be cached under the requested key [inferred] | [read] `video/VideoCache.js:228-232`, `:245-252`, `:299-306`, `:382-396`; `labelbee/blueprints/labelbee/templates/labelbee_page.html:288-290` |
| Vid5 | | `video` mode is meant to be quick and show the video directly, so a mismatch is expected there; the frame events redraw the overlay as soon as possible (maintainer, 2026-11-30). In the code, the picture on screen is the canvas copy (canvas above the `<video>`; the flag for showing the element under it is never turned off). So a redraw not caused by a new frame, or the zoom view, takes whatever the element holds, possibly new pixels with the old frame's boxes | [read] `video/VideoControl.js:40`, `overlay/Overlay.js:419-434`, `labelbee/blueprints/labelbee/templates/labelbee_page.html:226-228`, `zoom/ZoomView.js:1395-1409`, `:2075-2093` |
| Vid6 | M | Pixels that arrive late (image difference mode, frames missing from the cache) repaint through `refreshIfLoaded`, outside the frame path and `refresh`; nothing says when the picture is complete | [read] `overlay/Overlay.js:268-348` |
| Vid7 | M | Playback in cache mode waits until `currentFrame` equals the requested frame; a failed decode only logs, so the loop waits for ever. `video` mode plays through other code (native playback, or interval seeks in `extern/VideoFrame.js:360-390`). The loop also has no end test: after the last frame it asks for one more, the request is ignored, and it keeps waiting | [read] `video/VideoControl.js:203-207`, `:257-266` |
| Vid8 | M | "Video Time" and "Real Time" are read from the page `<video>` in every mode, which cache modes do not seek | [read] `video/VideoControl.js:370-380`, `:561-566` |
| Vid9 | | `preview` mode is unreachable: nothing assigns it (the only assignment is commented out). Its branches remain; the preview video is still loaded | [read] `video/VideoControl.js:274` |
| Vid10 | M | The timeline crops assume 20 fps in two of three callers | [read] `overlay/TimelinePicker.js:110`, `dialogs/TimelineDialog.js:40`; compare `overlay/TimelinePicker.js:295` |
| Vid15 | M | Image difference and frame export use the chronogram frame as the cache frame number, without `frameoffset`, which display and hover add. With a non-zero offset they take another frame (`redrawVideoFromCache`, with no caller found, does the same). Debt, not fixed in this slice ([DEBT-848](../intent/debt.md)) | [read] `overlay/Overlay.js:232-234`, `:293-310`, `:338-353`; compare `video/VideoControl.js:257`, `video/HoverControl.js:47` |
| Vid16 | | In `video` mode both redraw triggers follow `currentTime` (`timeupdate`; in playback a timer at twice the frame rate), not the presentation of a frame. `requestVideoFrameCallback` drives no redraw: only the cache decoder uses it. Delays: [baseline](#baseline); the one between picture and overlay on screen was not measured | [read] `extern/VideoFrame.js:51-67`, `:132-147`, `video/VideoCache.js:391` |
| Vid17 | M | A video change does not reset the frame path. `video` mode: frame 0 is drawn although nothing requested it, and at the first `frame:changed` the label can be 0 while the canvas still shows the old picture (corrected by the refresh 500 ms later). Cache modes: the old frame number and picture stay. A pending answer is matched by frame number only, so the previous video's picture can be drawn | [ran] `refactor/tests/browser/test_zb_frame_path.py`; [read] `video/VideoControl.js:259`, `:921-981` |

### <a id='pinned'></a>Pinned by the 9b tests

[ran] `refactor/tests/browser/test_zb_frame_path.py` (frames told apart by comparing pixels, cache decodes held and released by hand). Tests named `test_zb_today_*` pin behavior that a fix is expected to change.

| Finding | Seen |
|---|---|
| Vid1 | to cache mode: the previous cache picture under the current frame number (with none: nothing new drawn); back to `video` mode: where the page `<video>` was left |
| Vid2 | cache mode: quick steps repeat one target; `video` mode: they add up, but forward is bounded by the ready frame: three steps from 38 give frame 40 with the picture of 39 |
| Vid7 | after a failed decode, and at the end of the video, cache play stays in "playing" |
| Vid17 | the cases above, in both modes |
| holds | request, ready, drawn, views in this order, picture = requested frame; out-of-range requests ignored; cache: only the latest of several requests is drawn, no answer is drawn after leaving the mode; both every-frame plays skip none |

## Findings: what blocks replacing the video code

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| Vid11 | M | `VideoControl` holds four jobs: frame source (4 modes), playback, video loading and metadata, page GUI. It imports page objects, the chronogram, a server command, the selection model and the hash state, and has ~49 jQuery lines. The frame handler writes the selection and the URL, and redraws the overlay without `refresh` | [read] `video/VideoControl.js:6-18`, `:504-600` |
| Vid12 | M | Other modules use the internals (matches of `videoControl.<name>`, `video/` included): `videoCache` 20, `currentMode` 16, `video.src` 13, `video` 5, `currentImage` 5, against 49 of `getCurrentFrame` | [ran] grep, output in `refactor/scratch/slice9-videocontrol-uses.txt` |
| Vid13 | M | `VideoCache` is a queue with an LRU, a decoder, and page fields in one: it writes `#cache-status`, reads and writes `#videoCacheSize`. It draws only on canvases that are not in the page (decode, timeline crop) | [read] `video/VideoCache.js:39-46`, `:132-139`, `:310-319`, `:410-419` |
| Vid14 | | The cache is meant to hold many frames by compressing them (maintainer). Decoding: seek, frame callback, canvas copy, JPEG data URL, `Image.decode()`; default size 1000 frames. Cost of each part: [baseline](#baseline) | [read] `video/VideoCache.js:19`, `:216-322` |

## Derived data

One pass, `updateChronoData` (`chrono/ChronoData.js:31-87`), reads the events, `chrono.config`, the tag filters (built from page fields) and, in the legacy tag mode, the Tags; it fills the mutable object `chronoState`.
It does not depend on the current frame or selection (Rfr1 of [12](12-refresh-graph.md#are-there-two-independent-sources-of-refresh-rfr1)); a frame change does not run it.
[ran, slice 6, [ADR 0009](../design/0009-slice-refresh-logic.md)] it is the cost that grows with the data: ~60 ms per call at 18000 observations.

| Values | Read outside the pass by |
|---|---|
| `chronogramData`, `allIntervals` | chronogram drawing and controls |
| `flatTracks*` (5 lists) | chronogram drawing and navigation, `SelectionControl.js`, `zoom/ZoomView.js` |
| `tagIntervals`, `allTagsID`, `flatTags` | chronogram drawing and navigation |
| `ttags` | the overlay's tag tracks only (Rfr5) |

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| Drv1 | M | `tagIntervals` is computed twice with different results (Rfr2 of [12](12-refresh-graph.md), [DEBT-311](../intent/debt.md)). Also: with the tags chronogram off the pass leaves it empty, and the drawing step fills it again | [read] `chrono/ChronoData.js:66-69`, `chrono/ChronoRender.js:429` |
| Drv2 | M | `updateTagsLabels` loops over all observations for each tag interval, so its cost grows with the product. Measured share: [derived timings](#derived-timing) | [read] `chrono/ChronoData.js:556-605` |
| Drv3 | M | The pass is mixed with GUI and state: it writes the status bar and timing fields, reads `chrono.config`, and a later stage mutates entries of an earlier list (`span`, `isredundant`), which `SelectionControl.modifyCurrentObsSpan` and navigation read | [read] `chrono/ChronoData.js:37`, `:542-632` |
| Drv4 | | The same file also holds the tag filters (state built from page fields with `Function`), the ROI filters and two commands that write | [read] `chrono/ChronoData.js:756-965` |

## <a id='baseline'></a>Baseline timings (step 9a)

[ran] `refactor/tools/frame_timing.py`, output in `refactor/scratch/slice9-9a-canvas1280.txt` (and `.json`; `slice9-9a-canvas-default.*` for the 297x167 canvas the page opens with).
Playwright Chromium 129, headless, VP9 copy of the Gurabo sample (2560x1440, 20 fps, keyframe every 50), its detections as boxes, canvas 1280x720.
One run per canvas size. Between the two, medians of the same scenario differ by up to ~40 ms (canvas size and run-to-run noise are not separated). The marks: `logging.frameTiming`.

| Request to `drawn`, ms (median / p90) | Live video | Cache, not cached | Cache, cached |
|---|---|---|---|
| step forward | 90 / 123 | 176 / 270 | |
| step backward | 100 / 135 | | 6 / 7 |
| jump | 200 / 295 | 263 / 360 | 6 / 7 |
| hover | | 210 / 275 | 5 / 7 |

| Play at rate 1 | Frames drawn per s (canvas 1280 / 297) | Frames skipped in ~3 s |
|---|---|---|
| live, native | 16.4 / 18.8 | 12 / 4 |
| live, every frame (Ctrl+Space) | 9.7 / 11.2 | 0 |
| cache, every frame | 5.2 / 5.5 | 0 |

- Cache steps forward cost a full decode each: in these runs nothing had decoded the next frames in advance.
- Decoder, median of 56 decodes: seek 76 ms, canvas copy 12, JPEG data URL 50, `Image.decode()` 58; total 193. The compression round trip (last two) is more than half of the sum of the medians. `drawImage` may defer work into the next part [inferred].
- Decoder frame check: 0 wrong frames in 56 decodes of each run, every one checked. Cancelled and timed-out decodes (the doubt in Vid4) were not provoked.
- Live video, one request at a time: `timeupdate` came after `requestVideoFrameCallback` in 51 of 55 requests; in all 55, including the others, the picture at `timeupdate` equalled the settled one (same at 297 wide). Vid3's race, with a second seek before the first ends, was not provoked.
- Live video, native play: at `ready`, the frame the app labels differed from the last frame reported by `requestVideoFrameCallback` in 20 of 51 drawings (-3 to +1 frames; 16 of 58 at 297 wide). The callback can itself run late [inferred], so this does not say how far picture and boxes are apart on screen.
- The next animation frame came at most ~16 ms (medians) after `drawn`; in the worst scenario (cached step backward) its p90 from the request was 46 ms, with `drawn` at 7 ms.
- One picture onto the 1280x720 canvas, forced by reading a pixel back: from the `<video>` (today) 22 ms; from the `<video>` into a full-size second canvas 9 ms, then onto the visible one 4 ms; from a cached `Image` 17 ms; `createImageBitmap` 62 ms before its draw (6 ms). Reading back may change how the browser stores a canvas [inferred]: to confirm on a headed browser before choosing two buffers.

### <a id='derived-timing'></a>Derived data timings (step 9b)

[ran] script and output `refactor/scratch/slice9-9b-derived-timing*` (two runs; headless, dirty-write detector off). Synthetic events: one tag per observation, 150 ids, 20 bees at a time, labels on ~5%.

| Observations / tag intervals | Pass, ms (run 1, 2) | `refreshChronogram`, ms | `updateTagsLabels`, % of the pass |
|---|---|---|---|
| 4500 / 150 | 22, - | 20, - | 51, - |
| 18000 / 600 | 148, 101 | 151, 146 | 58, 72 |
| 36000 / 1200 | 346, 324 | 499, 489 | 69, 66 |
| 18000 / 3000 (short tracks) | 353, 388 | 559, 561 | 83, 83 |

- At equal observations, five times the intervals made the pass ~2.5 to 4 times slower: the product of Drv2.
- The split among the other functions varied between runs (probably inlining [inferred]) and is not recorded.
- How close this data is to a real annotation file was not checked.

## Limits

No reproduction of Vid3-Vid6, Vid8-Vid10, Vid15 or Vid16. The timings are from a headless browser on VP9: they compare versions of the code, not what annotators see [inferred]. The refresh trace of [12](12-refresh-graph.md) used `video` mode with a stub image.
`video/VideoList.js` and `extern/VideoFrame.js` beyond seek, play and the frame callback were not analysed.
`VideoControl` has no drawing call of its own: it calls the overlay, which draws.
