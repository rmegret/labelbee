# 14 Video frame path and derived data (slice 9)

Question it answers: between a request for a frame and the picture with its overlay on screen, what happens and where can they disagree; and how the data derived from the annotations is built.
Paths are under `labelbee/static/labelbee/js/`. Findings come from static reading unless tagged [ran]; what the 9b tests reproduced is in [Pinned](#pinned). Timings: [baseline](#baseline). Line numbers of `video/` files are those before the step 9a time marks.
What a change must redraw is in [12](12-refresh-graph.md); this stage does not restate it.

## Frame path today

| Mode (`currentMode`) | Request | "Ready" signal | Pixels painted from | `currentFrame` set |
|---|---|---|---|---|
| `video` (default) | `live.request(frame)` (`video/VideoCanvas.js`) | `seeked` and `requestVideoFrameCallback` of the page `<video>`; in native play each presented frame (`playFrame`). The frame is `frameAt(mediaTime)` (since 9z-9ac; `extern/VideoFrame.js` is no longer loaded) | a copy of the `<video>` element on the canvas above it (`overlay/Overlay.js:412-412`) | on ready, the frame of the answer or report |
| `cache` | `videoCache.getFrameImageAsync` | promise resolves with a decoded `Image` | `currentImage` (`overlay/Overlay.js:412`) | on ready, the requested frame |
| `cache-preview` | `hover.query` | the same, filtered by `HoverControl` | `currentImage` | on ready, the hovered (or snapped) frame |

On the live video, play is native (dropping frames when drawing is slow; forwards each presented frame is reported with its number, and a pause seeks the last one; backwards it is paced seeks) or, with Ctrl+Space, pipelined: after `seeked` and the frame callback of N, N is copied, N+1 requested, then N drawn from the copy (`getCurrentPicture`). Every mode shows a frame through `present`, which sets it and calls the page's `currentFrameReady` = `refresh.frame()` (`video/VideoControl.js:720-722`): URL hash, frame fields, selection, `overlay.hardRefresh`, the selection panels, then `frame:changed` (time mark, track window). Playback pauses there at the first or last frame, and when a cache request it waits for fails. Loading a video drops the whole frame path of the previous one (`resetFramePath`: playback, hover, decoder queue, frame numbers and pictures) and requests frame 0, unless another frame is asked for during the load. A mode change (`setMode`) pauses, ends a hover, and requests the latest requested frame from the new source.

| Moment | Meaning | Represented by |
|---|---|---|
| Intent | a frame was asked for | `requestedFrame`, set by every seek and step (`video` mode reads the `<video>`, which holds it); an answer is drawn only if its ticket is the latest (`video` mode needs none); a slow one is signalled on the frame field (`pendingDelay`) |
| Ready | pixels of that frame exist | a different signal per mode (table above) |
| Displayed | pixels and overlay of that frame are drawn | nothing: `present` sets the shown frame and draws it in the same turn; `frame:changed` fires after the draw |

## Findings: frame path

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| Vid3 | | Closed in 9z-9ac: `video` mode no longer reads the frame from `currentTime`; each answer carries `frameAt(mediaTime)` of its own presented frame, and a replaced request answers `null` | [read] `video/VideoCanvas.js` (`_load`, `frameAt`), `video/VideoControl.js` (`showAnswer`) |
| Vid5 | | `video` mode is meant to be quick and show the video directly, so a mismatch is expected there; the frame events redraw the overlay as soon as possible (maintainer, 2026-11-30). In the code, the picture on screen is the canvas copy (canvas above the `<video>`; the flag for showing the element under it is never turned off). So a redraw not caused by a new frame, or the zoom view, takes whatever the element holds, possibly new pixels with the old frame's boxes (not during pipelined play, which holds a copy) | [read] `video/VideoControl.js:35`, `overlay/Overlay.js:412-412`, `labelbee/blueprints/labelbee/templates/labelbee_page.html:226-228`, `zoom/ZoomView.js:1394-1405`, `:2070-2085` |
| Vid6 | M | Pixels that arrive late (image difference mode, frames missing from the cache) repaint through `refreshIfLoaded`, outside `refresh` (until then the shown picture stays); nothing says when the picture is complete | [read] `overlay/Overlay.js:268-348` |
| Vid8 | M | "Video Time" and "Real Time" are read from the page `<video>` in every mode, which cache modes do not seek | [read] `video/VideoControl.js:622-633`, `:722-722` |
| Vid15 | M | Image difference and frame export use the chronogram frame as the cache frame number, without `frameoffset`, which display and hover add. With a non-zero offset they take another frame (`redrawVideoFromCache`, with no caller found, does the same). Debt, not fixed in this slice ([DEBT-848](../intent/debt.md)) | [read] `overlay/Overlay.js:232-234`, `:291-308`, `:338-353`; compare `video/VideoControl.js:453`, `video/HoverControl.js:46` |
| Vid16 | | Requests, backward play and native forward play all follow `requestVideoFrameCallback` (a hidden tab shows nothing until visible again). `VideoControl.frameTiming()` reports the play fps or the seek time of the last frames, shown in `#frameTiming` (9ad). The delay between picture and overlay on screen was not measured | [read] `video/VideoCanvas.js`, `video/VideoControl.js` (`noteTiming`), `core/FrameViews.js` (`updateFrameTiming`) |

### <a id='pinned'></a>Pinned by the 9b tests

[ran] `refactor/tests/browser/test_zb_frame_path.py` (frames told apart by comparing pixels, cache decodes held and released by hand). Tests named `test_zb_today_*` pin behavior that a fix is expected to change.

| Finding | Seen |
|---|---|
| holds | request, ready, drawn, views in this order, picture = requested frame; out-of-range requests ignored; cache: only the latest of several requests is drawn, no answer is drawn after leaving the mode; both every-frame plays skip none, native play skips when drawing is slowed; a redraw while pipelined play loads the next frame keeps the shown picture |

## Findings: what blocks replacing the video code

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| Vid11 | M | `VideoControl` holds frame source (4 modes), playback, video loading and the video controls of the page (~25 jQuery lines). It imports no page object: the frame step and the loading reach the page through the object it is built with (`core/VideoPageWiring.js`; names, links, dialog and status in `video/VideoSession.js`) | [read] `video/VideoControl.js:6-11`, `:720-722` |
| Vid12 | | Closed in 9j: outside `video/`, no code reads `videoControl.video`, `currentImage`, `currentMode` or `videoCache`; the other modules call `VideoControl` methods. Left: the console debug global `videoCache`. The overlay still branches on the frame source (`isLiveMode()`) | [read] `video/VideoControl.js:99-172`, `labelbeeBridge.js:118-119` |
| Vid13 | | `VideoCache` is a queue with an LRU; the decoder it calls is `SeekDecoder` (split in 9j). It has no page field: it announces its counts and `VideoControl` shows them. Neither draws in the page (decode and crop canvases are not in it) | [read] `video/VideoCache.js:154-158`, `:342`, `video/SeekDecoder.js:78-91` |
| Vid14 | | The cache is meant to hold many frames by compressing them (maintainer). Decoding: seek, frame callback, canvas copy, JPEG data URL (`toDataURL`), `Image` (until 9k also `Image.decode()`); default size 1000 frames. Cost of each part: [baseline](#baseline) | [read] `video/VideoCache.js:19`, `:258-322`, `video/SeekDecoder.js:36-96` |

## Derived data

One pass, `updateChronoData` (`chrono/ChronoData.js:35-97`), reads the events, `chrono.config`, the tag filters (built from page fields) and, in the legacy tag mode, the Tags; it runs the pure stages of `derive/` (`FlatTracks.js`, `EventRows.js`, `TagIntervals.js`, step 9d) and is the writer of the mutable object `chronoState`.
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
| Drv3 | M | The pass writes the status bar and timing fields, and the label stage mutates entries of an earlier list (`span`, `isredundant`), which `SelectionControl.modifyCurrentObsSpan` and navigation read | [read] `chrono/ChronoData.js:41`, `derive/TagIntervals.js:151-241` |
| Drv4 | | The file of the owner also holds the tag filters (state built from page fields with `Function`), the ROI filters and two commands that write | [read] `chrono/ChronoData.js:247-463` |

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
| live, pipelined (Ctrl+Space since 9g, a later run) | 10.0 / 10.9 | 0 |
| cache, every frame | 5.2 / 5.5 | 0 |

- Cache steps forward cost a full decode each: in these runs nothing had decoded the next frames in advance.
- Decoder, median of 56 decodes: seek 76 ms, canvas copy 12, JPEG data URL 50, `Image.decode()` 58; total 193. The compression round trip (last two) is more than half of the sum of the medians. `drawImage` may defer work into the next part [inferred].
- Step 9k added decoding one frame ahead of a step and of cache play ([ADR 0023](../design/0023-slice-video-frame-path.md#lookahead-9k)).
- Step 9k replaced the data URL and `Image.decode()`; the decoder figures here are those of before. After: [ADR 0023](../design/0023-slice-video-frame-path.md#decoder-9k).
- Decoder frame check: 0 wrong frames in 56 decodes of each run, every one checked. Cancelled and timed-out decodes were not provoked. Since step 9c the decoder rejects a picture whose `mediaTime` gives another frame number: the request fails and nothing is cached. This relies on `videofps` matching the file; only the sample was measured.
- Live video, one request at a time: `timeupdate` came after `requestVideoFrameCallback` in 51 of 55 requests; in all 55, including the others, the picture at `timeupdate` equalled the settled one (same at 297 wide). Vid3's race, with a second seek before the first ends, was not provoked.
- Live video, native play: at `ready`, the frame the app labels differed from the last frame reported by `requestVideoFrameCallback` in 20 of 51 drawings (-3 to +1 frames; 16 of 58 at 297 wide). The callback can itself run late [inferred], so this does not say how far picture and boxes are apart on screen.
- The next animation frame came at most ~16 ms (medians) after `drawn`; in the worst scenario (cached step backward) its p90 from the request was 46 ms, with `drawn` at 7 ms.
- One picture onto the 1280x720 canvas, forced by reading a pixel back: from the `<video>` (today) 22 ms; from the `<video>` into a full-size second canvas 9 ms, then onto the visible one 4 ms; from a cached `Image` 17 ms; `createImageBitmap` 62 ms before its draw (6 ms). Reading back may change how the browser stores a canvas [inferred]: to confirm on a headed browser before choosing two buffers.

### <a id='derived-timing'></a>Derived data timings (steps 9b, 9f)

[ran] script and output `refactor/scratch/slice9-9b-derived-timing*` (two runs; headless, dirty-write detector off). Synthetic events: one tag per observation, 150 ids, 20 bees at a time, labels on ~5%.

| Observations / tag intervals | Pass, ms (run 1, 2) | `refreshChronogram`, ms | `updateTagsLabels`, % of the pass |
|---|---|---|---|
| 4500 / 150 | 22, - | 20, - | 51, - |
| 18000 / 600 | 148, 101 | 151, 146 | 58, 72 |
| 36000 / 1200 | 346, 324 | 499, 489 | 69, 66 |
| 18000 / 3000 (short tracks) | 353, 388 | 559, 561 | 83, 83 |

- The table is before step 9f. At equal observations, five times the intervals made the pass ~2.5 to 4 times slower: the label stage compared every interval with every observation.
- Step 9f compares an interval with the rows of its ID only. [ran] `refactor/scratch/slice9-9f-derived-timing.txt`, one run before and after, rows in table order: pass 29, 106, 364, 368 ms before, 11, 48, 58, 98 ms after; `refreshChronogram` after: 15, 43, 51, 97 ms; label stage after: 31-35% of the profiled pass.
- The split among the other functions varied between runs (probably inlining [inferred]) and is not recorded.
- How close this data is to a real annotation file was not checked.

## Limits

No reproduction of Vid3, Vid5, Vid6, Vid8, Vid15 or Vid16. The timings are from a headless browser on VP9: they compare versions of the code, not what annotators see [inferred]. The refresh trace of [12](12-refresh-graph.md) used `video` mode with a stub image.
`video/VideoList.js` was not analysed. The baseline timings and the table above of the `timeupdate` runs are of before 9z; the `timeupdate` observations are kept as history.
`VideoControl` has no drawing call of its own: it calls the overlay, which draws.
