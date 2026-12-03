# ADR 0023: slice 9, frame path, replaceable video driver, derived data

Status: proposed. [Q63](../QUESTIONS.md#q63)-[Q72](../QUESTIONS.md#q72) answered 2026-11-30.
Findings: [14](../analysis/14-video-frame-path.md); refresh graph: [12](../analysis/12-refresh-graph.md).
Paths are under `labelbee/static/labelbee/js/`.

## Context

Maintainer (2026-11-30): a slice on the refresh issue, with a refactoring of the derived data and more modularization of `videoControl`, which
should behave closer to `VideoCache` and be faster. Final aim: a modular, generic `VideoControl`, replaceable later by an image-based or
WebCodecs implementation. Care is needed with the delay between intent (seek), frame ready, and frame displayed with its overlay.
New code assumes `frameoffset` is 0 ([DEBT-848](../intent/debt.md)); the existing offset arithmetic stays where that is easy.

## <a id='model'></a>Decision 1: three named frame states

| State | Set when | Content | Used by |
|---|---|---|---|
| requested (may be several) | synchronously by every seek, step, hover or prefetch (in native play: by the driver's reports) | frames, tickets | relative steps, controlled play, the pending indicator |
| ready (may be several) | the driver holds the pixels | frames, pictures | `VideoControl` only |
| shown (exactly one) | after one synchronous draw of that picture and its overlay | frame, picture | every view and every edit; `getCurrentFrame()` returns it |

- **Capacity** belongs to the driver: the cache holds many frames, compressed; the live video keeps raw pictures, which is faster but takes
  memory, so its lists are limited to 1 or 2 next frames.
- **Steps count from the latest requested frame**: three presses give +3, whatever the loading speed. A frame that takes too long is skipped.
- **Ticket**: video generation plus request number. Only the answer to the latest display request is shown; late answers to older ones are not,
  decided in one place for all modes (today: `cacheRequestedFrame`, `HoverControl.latest`, `forceFrameChanged`, mode tests in four handlers).
- **Pending indicator**: shown when the requested frame is slow to appear, without being obtrusive (delay about 200 ms, to be tried).
- **Present** is one step: set `shown`, draw picture and overlay, then the other views of the frame, with no `await` between picture and overlay.
- **Cached pictures**: overlay, zoom and image difference draw the picture of `shown`, so picture and overlay cannot mix.
- **Live video**: quick first. The canvas copy stays ([Q71](../QUESTIONS.md#q71)). Today every redraw copies the element again, so a pending
  seek can show through (Vid5, accepted); the present redraws the overlay as soon as the driver reports a new frame (Vid16).
- A picture that completes later (image difference) replaces the shown one with its overlay in one turn (changed in 9h, see below).
- "Displayed" in measurements means the animation frame after the present. The page cannot observe the screen itself.
- **Runs of steps** (maintainer, 2026-12-01: quick arrow presses showed no frame). While only steps in one direction are asked, an answer that is
  newer than the frame shown is shown too: the display goes forward and ends on the latest request. A jump, the other direction, a mode or video
  change or a play start ends the run, and its older answers are dropped as above. On the live video a paused step does not take the element away
  from a step still loading: when it is there it is drawn, and the latest step asked meanwhile is loaded (frames between are skipped). A load
  that has not come after 1 s is given up for the element's own report.

## <a id='play'></a>Play: two update flows

The code tells them apart; a driver says which it offers.

| Flow | Who sets the pace | Rule |
|---|---|---|
| **native** | the driver plays continuously, fully asynchronously, and reports each new frame | frames are dropped if drawing takes too long: no frame draw starts until the previous one has finished; of the reports that wait, only the latest is drawn. No prediction |
| **controlled** | the app requests a frame and receives it later | every frame is shown, slower than real time if needed |

Not in this slice: a controlled "skip" play at the correct speed, which would predict load and draw time and request the next frame with a stride.
Defaults and options ([Q72](../QUESTIONS.md#q72)):

| Driver | Default play | Option |
|---|---|---|
| `VideoCache` | controlled, every frame: the next one is requested after the previous is shown | |
| `VideoCanvas` | native, dropping frames | controlled, every frame, **pipelined**: the next frame is requested exactly in the `requestVideoFrameCallback` callback of the current one, so it loads while overlay and chronogram are updated |

Pipelined order [inferred]: in the callback of frame N, copy N to the canvas **before** seeking to N+1, then draw overlay and chronogram. N+1 is
presented only once it is ready and the draw of N has finished. While N+1 loads, the element no longer holds N: a redraw of N (zoom, edit) must
use a held copy, which is one use of the two buffers below. Today's every-frame play on the live video (Ctrl+Space) waits for each redraw.

## <a id='source'></a>Decision 2: `VideoControl` pilots a video driver

| Layer | Role |
|---|---|
| rest of the app | talks to `VideoControl` only |
| `VideoControl` | frame states, seek, step, play, the video controls of the page; picks a driver by configuration |
| common driver interface | table below |
| drivers | `VideoCanvas` (the live `<video>`, over `extern/VideoFrame.js`, unchanged and protected); the cached driver (`VideoCache`); later `VideoWebCodec`, image sequence |

| Member | Contract |
|---|---|
| `capacity` | how many requested or ready frames the driver can hold |
| `open(url, options)` | resolves with size, frame rate and frame count when known; a new video generation |
| `request(frame, {priority})` | controlled flow: resolves with the picture of exactly that frame (live video: the element, valid until its next seek); rejects `CANCELED`, `QUEUE_FULL` or an error |
| `play(options, onFrame)`, `pause()` | native flow, only in drivers that offer it |
| `peek(frame)`, `state(frame)` | synchronous: picture if held; `absent`, `queued`, `decoding`, `ready` |
| `prefetch(frames)`, `cancel()` | lower priority than `request` ([ADR 0013](0013-video-cache-priority-queue.md)) |
| `crop(frame, rect)` | for the timeline pictures |
| `status()`, `onStatusChanged` | raw cache status: held and queued counts, capacity, and which frames are ready or pending ([ADR 0012](0012-video-cache-status.md)) |

As of step 9j the two drivers have the names of the table, with these differences:
`VideoCanvas` (`video/VideoCanvas.js`): `open(url)` resolves on the first picture and gives no values (`getSize()` has the size);
`request(frame)` never rejects, a superseded request being dropped by its ticket; native frames are reported through the `frameReport`
callback given when it is built, not through `play`; it has no `peek`, `state`, `prefetch`, `cancel`, `crop` or `status`.
`VideoCache`: `open(source)` takes getters of the URL and frame rate, still owned by the live driver and the video information;
`request` has one priority. The video generation and ticket are held by `VideoControl`, which still chooses the driver from its mode,
not from a configuration, and runs the pipelined and cache plays. These close when a third driver needs them.

- What other modules need from a driver (crop, prefetch, cache status) they get through `VideoControl`, a **thin passthrough**.
- **Cache status** belongs to the driver, which knows its own content: it tracks it and gives the raw data. `VideoControl` keeps no tracking
  logic of its own. The timeline strip read the LRU of the cache itself until step 9j; `VideoCache.status(url)` now reports its frames, and
  the strip reads them through `VideoControl` (`cacheStatus()`, `watchCacheStatus()`).
- A picture is something `drawImage` accepts, with its frame number and a way to release it. With `frameoffset` 0, driver and chronogram frame
  numbers are the same; new code adds no offset handling.
- `VideoCache` splits into the queue with its LRU, and a **decoder** `decode(frame) -> picture`. An image sequence or WebCodecs may then only
  need a decoder. The seek-based decoder keeps decoding one frame at a time and gains a check of the frame it received, which it lacks (Vid4).
- `cache-preview` (hover) becomes a request policy (latest hover wins) over the cached driver, not a mode of its own; `HoverControl` keeps it.

## Decision 3: what stays in `VideoControl`

| Item | Place |
|---|---|
| play buttons and the other video controls | stay in `VideoControl`; the frame and time fields are views of the frame, written by `core/FrameViews.js` (9o) |
| `#cache-status`, `#videoCacheSize` | the page fields move up to `VideoControl`, which only shows and forwards; data and tracking stay in the driver |
| selection, URL hash, overlay, form, chronogram calls on a new frame or video | `refresh.frame()` runs them (`core/FrameViews.js`, 9o); `VideoControl` only signals through a callback it is given ([Q70](../QUESTIONS.md#q70)) |
| video list, metadata and info form, server loads | a video session file, above `VideoControl` |

Neither `VideoControl` nor `VideoCache` owns a view: the only drawing is `drawCurrent(ctx, ...)`, the shown picture painted on a context a view gives it (9o). `VideoControl` and the drivers import no page object.
Outside modules use `VideoControl` (`shown`, `getCurrentFrame()`, its methods), not `video`, `currentImage`, `currentMode`, `videoCache` (Vid12).
Since step 9j they call `getVideoUrl`, `isLiveMode`, `getCurrentPicture`, `getCurrentImage` (these four are `shown`, with `getCurrentFrame()`), `drawCurrent` (9o),
`requestFrameImage`, `peekFrameImage`, `frameState`, `prefetchFrames`, `getFrameCrop`, `cancelCacheQueue`, `resetCache` and the cache status methods.

**Preview video** ([Q67](../QUESTIONS.md#q67)): removed. It comes back only once `VideoCanvas` is encapsulated enough to run two of them in
parallel, using the main or the preview video according to bandwidth or need. Hover and keyframe preview are another thing and stay.

## Decision 4: derived data

- `derive/`: pure functions, inputs passed in (events, filter settings, id map, tag filters), result returned. No DOM, no `chrono.config`.
- Tag intervals are computed there, not by a redraw ([Q66](../QUESTIONS.md#q66)). One owner holds the last result; drawing steps only read it.
- `ttags`, `flatTags`, `allTagsID` belong to it ([DEBT-736](../intent/debt.md)); the overlay no longer depends on a chronogram refresh (Rfr5).
- It depends on no navigation state, so it never runs on a frame or selection change (Rfr1). A frame change must stay free of it.
- Golden tests of the present results come before any move.
- 9d layout: `derive/FlatTracks.js`, `EventRows.js`, `TagIntervals.js` hold the stages. `chrono/ChronoData.js` is the owner: it runs them in order
  and writes `chronoState`, stage by stage, so a custom filter that throws leaves the same partial state as before. `chronoState` keeps its file.
  The label stage still writes `span` and `isredundant` into the track rows (Drv3). The tag filters, built from page fields, and the commands stay.
- 9e: the redraw no longer calls `updateTagIntervals`. The renderer draws no tag interval, and the overlay reads `ttags` of the pass, so in the
  `Tracks` tag mode nothing visible changes. The differences are in the console-only paths: in the legacy `Tags` mode the ID rows take the labelled
  list (virtual IDs added, hidden invalid and switched-off tags left out); `freetag` navigation skips the labelled intervals.
- 9f: worthwhile by the 9b measurement. The label stage groups the track rows by ID first; same output.

- 9g, requested frame: a step pauses playback; a seek during playback is followed; a hover makes cache playback wait; a step past an end is
  ignored in every mode (before, the live video went back to frame 0 on a rewind that crossed it).

- 9g, ticket and present: `shown` is `currentFrame` with `currentImage`, set by `present` only (the reset of a video change aside);
  `cacheImage`, `cacheFrame`, `cacheRequestedFrame` and the two cache handlers are removed. `video` mode needs no ticket: the element
  holds the latest request. `HoverControl` keeps its rule for repeated queries of one frame.

- 9g, pending indicator: a dashed orange outline on the frame field, after 200 ms (the colour of a pending hover mark). To be judged in use.

- 9g, play flows: native play already follows the dropping rule, as each report is drawn in its own turn (pinned by a test with a slowed
  draw); it still follows `timeupdate` and a timer, and its move to frame callbacks goes with the `VideoCanvas` driver (Vid16). Ctrl+Space
  and Ctrl+Shift+Space are the pipelined play, in `VideoControl` until 9j, with one held copy (not yet two buffers). A request waits for
  both `seeked` and the frame callback. No measurable gain over the former every-frame play: 10.0 and 10.9 frames drawn per s against 9.7
  and 11.2 (one headless run per size, `refactor/scratch/slice9-9g-*`); speed is 9k. "Video Time" and "Real Time" show the element's time,
  so the loading frame (Vid8). Frame callbacks do not run in a hidden tab: pipelined play waits there.

- 9j, native forward play: `VideoCanvas` reports each presented frame from `requestVideoFrameCallback`, numbered by its `mediaTime`;
  the reports of `VideoFrame` (from `currentTime`) pass only in a hidden tab, where no frame is presented. A frame is presented before
  `currentTime` reaches it, so a report after a pause could name the frame before the picture (seen at the end of the video): a pause
  now seeks the last frame reported, unless a seek was asked since. It draws that frame twice more. At the end of the media the last
  frame is reported from the duration. Drawing rate in 5 alternating headless runs, before and after: 15.2 and 14.7 frames per s with
  a canvas 1280 wide, 17.7 and 17.2 at 297 wide (medians), about 3% less. Single requests and backward play keep `timeupdate`.

- 9h, callback: `VideoControl` is built with the object of `core/VideoPageWiring.js`: `currentFrameReady` (was `frameShown`; it is `refresh.frame()`, as in Q70,
  so every frame step is timed by the hub and a nested refresh call during it is dropped with a console error), `beforeDraw` (`#frame=` in
  the URL, selection), `draw` (frame link, overlay), `videoSizeChanged`, `videoInfoChanged`. `VideoControl` no longer imports the overlay,
  the selection, the hash state or the chronogram; the page objects of video loading stay until 9i.
- 9h, cached pictures: the picture of `shown` is always painted first. The image difference replaces it only when it has both frames, and
  takes the shown picture as the current one in the cache modes. A cache mode with no picture blanks the whole canvas.
- 9h, late difference: when the missing frames arrive, `refreshIfLoaded` still calls `overlay.hardRefresh()`, not a new present. A
  present would drop a draft selection and run the one-time `frame:changed` listeners and the pause at the last frame again although the
  frame did not change, and a view must not call `refresh`. Picture and overlay cannot mix; the repaint stays outside `refresh` (Vid6).

- 9o, direction of calls: the frame is ready, then the page refreshes; nothing goes back to `VideoControl` to be done. Before, `present`
  went through `frameShown`, the hub and the bridge to `VideoControl.onFrameChanged`, which called the page back (`beforeDraw`, `draw`),
  which asked `VideoControl` again for the picture. Now `VideoControl` sets `shown` and calls `frameShown` (= `refresh.frame()`); the step is
  `showFrame` of `core/FrameViews.js`: `#frame=` of the URL, selection, frame and time fields, frame link, `overlay.hardRefresh()`, the
  `drawn` mark, `frame:changed` (chronogram), the `views` mark. `rebuildOverlay` of the same file is the step of `refresh.overlayRebuild()`
  (fields, link, overlay). `VideoControl.onFrameChanged`, `refresh`, `hardRefresh`, `updateVideoControlForm`, `updateTimeFields` and the
  callbacks `beforeDraw` and `draw` are removed; a view that called `videoControl.refresh()` calls `refresh.overlayRebuild()`. The pause
  at the last frame is a state of `VideoControl`: it runs in `present` after `frameShown` returns (it was in `onFrameChanged`, so a frame
  step dropped by the hub guard skipped it). Where `VideoControl` called `hardRefresh` itself (invalid video, load error, 500 ms after a
  load) it now calls the callback `redrawNeeded` (= `refresh.overlayRebuild()`).
- 9o, drawing: `drawCurrent(ctx, ...dest)` paints the shown picture (the `<video>`, its held copy, or the cache image) with the arguments of
  `drawImage` after the picture, and returns false when there is none (a cache miss). Overlay and zoom no longer test live or cache, nor
  read `flagCopyVideoToCanvas`, which nothing ever set to false: the flag and its "video under the canvas" branch are removed. The overlay keeps
  its messages ("Could not load video", "not in cache"). The image difference keeps reading the cache (`peekFrameImage`).
- 9o, listeners: `frame:changed` keeps its listeners and order (chronogram time mark, track window twice); not changed here.
- 9p, calls and steps: a call of the hub (`refresh.frame()`) says what changed; a step is one view to bring up to date, and a call runs the
  steps that depend on its change, in order. `refresh.frame()` = `hash`, `frameFields`, `selectionFrame` (the selection takes the
  observation of its id on the new frame), `overlayRebuild`, `selectionPanels`, `frameChanged` (`frame:changed` and the `drawn` and
  `views` marks). `showFrame` and `rebuildOverlay` are removed: the step `overlayRebuild` is `overlay.hardRefresh()` and no longer
  writes the frame fields; the step `frameFields` (`#currentFrame`, times, link) is also the second step of `refresh.timeBase()`.
  `updateSelectionPanels` (delete button, form, chrono selection, id, zoom) moved out of `overlay.hardRefresh()` into the step
  `selectionPanels`, which `refresh.overlayRebuild()`, `rebuild()` and `frame()` run after `overlayRebuild`; the callers of `hardRefresh`
  that only redraw (canvas pan and reset, options, timeline dialog, frames loaded late) no longer update the panels, and `setInteractionMode`
  does it itself. The panels are now updated after `refreshOverlay`, not before. The callback `frameShown` is `currentFrameReady`, and the
  end-of-play `pause` runs before it: the model first, then the views. The anonymous `frame:changed` listener of the chronogram is
  `signalTrackWindowChange`: it triggers `trackWindow:change`, whose listeners redraw the span; `focusTrackWindow` (the x domain) is
  bound only while Follow is on. Not done (proposed, for the maintainer): the `derivedData` step split from `chrono`, and the chronogram
  listeners of `frame:changed` as steps of `refresh.frame()`.
- 9q, snapshot of the live frame (option): the `<video>` is only valid for the frame it shows now; a view that draws it later (hover redraw,
  option change, zoom) can draw a frame that is not `currentFrame`. With the option `useFrameSnapshot` (video settings and side panel
  "Snapshot", `VideoCanvas.opts.snapshot`, not saved, default off) the page copies the frame into one canvas of the video's size
  (`VideoCanvas.snapshotIfOn`, which is `snapshot`) in the turn the element reports it, before `present` sets `currentFrame`, so the
  canvas and `currentFrame` change together; `drawCurrent` then copies and rescales from that canvas. Taken in `onFrameChangedVideo2`
  (native play, paused seeks), `requestLivePicture` (when no copy was held) and `loadStep` (paused steps). Not taken for two-buffers
  frames, which already have their own canvas, nor when the element has no picture. The canvas is reused: `currentImage` aliases it until
  the next snapshot; turning the option off keeps it. Cost and numbers: `refactor/scratch/slice9-9q/`
  (`slice9-9q-timing.py`: micro, e2e, memory, pixel check; headless Chromium 129, software rendering, no GPU, loaded 64-core host).
  Per-frame cost is the first read of a decoded frame (YUV to RGB), whichever canvas receives it: 25 / 64 / 160 ms (median) for a 720p /
  1440p / 2160p source, direct to the 1280 view or to a full-size canvas; the copy full-size canvas to view is then 4 / 8 / 8 ms, a
  repeated draw of the same video frame about 0.3 ms (cached by the browser), of the snapshot 2.7 ms. `createImageBitmap` and a
  full-size `OffscreenCanvas`, `willReadFrequently`, `desynchronized`, `alpha: false` are within noise of a plain canvas; WebCodecs
  `VideoFrame(video)` costs nothing at the call and moves the whole cost to each draw. The page-level result at 1280 px, 1440p source,
  option off to on: step request to drawn 175 to 130 ms (p90 264 to 240), native play 14.9 to 16.8 frames/s, redraw (`hardRefresh`) 6.2 to
  8.8 ms; 2160p source: 348 to 291 ms, 7.8 to 10.2 frames/s, redraw 6.2 to 6.9 ms. Memory: one canvas, w*h*4 bytes (14.1 MB for 1440p,
  31.6 MB for 2160p); the browser processes grow by 18 and 32 MB (PSS), the JS heap by about 1 MB. Pixel check during native play: the
  canvas is the labelled frame with and without the option (0 wrong in about 100 frames each); the case the option fixes (the element
  moved on before a redraw) is pinned by `test_zb_9q_a_redraw_after_the_element_moved_on`. Default stays off: the gain is a deferred
  copy measured without a GPU or a visible tab, the redraw is slower, and the 90th percentile of the wait for the frame is worse
  (186 to 233 ms); to be decided after a run on a machine with a GPU.
- 9r, waiting and snapshot names: `VideoControl` no longer writes a view. The wait for a late frame (`pendingDelay`) is a field of the
  model, `waiting` (`isWaiting()`), and the timer that sets it tells the page through `waitingChanged` = `refresh.waiting()`, a trigger
  that runs the step `frameFields`; `updateFrameFields` sets the class `pending` of `#currentFrame` from `isWaiting()`, so the frame
  fields are written in one place, by `refresh.frame()` as well. `settlePending` is gone: `present` calls `clearWaiting()` (timer and
  flag; the views run next and show it), and the places that end a wait with no frame presented (a failed request, a new video) call
  `stopWaiting()`, which also tells the page when the wait was showing. `awaitFrame` stays the only start. In `VideoCanvas`, `holdPicture`
  is `snapshot()` (always copies the picture of the element into the one video-size canvas) and `snapshotPicture` is `snapshotIfOn()`
  (the same, only with the option and when the element has a picture); the pipelined play calls `snapshot()` as before. No behaviour
  change: the same class at the same moments.

- 9i: `VideoCache` announces that its counts changed (`onCountsChanged`, `counts()`); `VideoControl` writes `#cache-status` and handles
  the size field. The page work of a load (load dialog, status line, video name and links) is in `video/VideoSession.js`, reached through
  the same callback object (`videoRequested`, `videoLoaded`, `videoLoadFailed`). `onVideoLoaded` and `loadVideoInfo`, which nothing calls,
  moved there as they were; deleting them is not part of this slice. `VideoControl` imports no page object; its jQuery is the video
  controls of decision 3.

## <a id='requests'></a>Decision 5: one request contract and `VideoPlay` (steps 9u-9z, maintainer 2026-12-02)

Today the same wish, "this frame, now", takes five paths (native flow, random seek, paused step, every-frame play, cache), and
`VideoControl` filters the raw events of the element (`liveTicket`, `stepLoad`, loading, mode). The filtering moves to the drivers.

| Role | Does | Does not |
|---|---|---|
| `VideoControl` | commands (`seek`, `play`, `pause`); policy (a seek pauses the play; tickets; a failed request leaves `currentFrame`); `waiting`; `present`; `isPlayEnd` as a query | know element events, snapshots or play loops |
| driver (`VideoCache`, `VideoCanvas`) | `request(frame, {force})` answers with the picture, or `null` if superseded; `cancel()`; `snapshot(picture)`; natural bounds | decide what is shown |
| `VideoPlay(driver)` | `play(dir, {everyFrame, first, last, repeat})`, `pause()`; native forward play or the request loop | show frames: it calls `onPlayFrame(frame, picture)` |

- **Queue**, the same for both drivers and for hover: one request active, at most one queued. A default request waits behind the active
  one and replaces the queued one (answered `null`; the cache keeps that frame as a prefetch). A frame is shown as soon as it arrives, the
  frames skipped are those the delay forces. Only a *display* request (`{display: true}`: the picture shown, by `VideoControl` or the
  hover) replaces or is replaced; image diff and crops share the queue and are never replaced. `force` abandons the active request and
  takes its place; it is used by a jump, a request whose frame is not the previous one +/-1. The element can do it (a new seek
  overrides); the cache could (setting a new time on its hidden element cancels the decode) but its API does not expose it yet, so for now `force` is the default there; not a priority. If the active request does not answer within a delay, the queued
  one becomes active (answers of the first: `null`, or a failure if nothing is queued). `cancel()` drops all.
- **Answer by timestamp**: the live driver answers when `requestVideoFrameCallback` presents `round(mediaTime * fps)` equal to the frame
  requested; no `seeked`, no `timeupdate`, no count of events. After a source change it waits for `firstPicture`.
- **Pictures**: a live picture (the element) is valid until the next request, or during the callback while playing; a `snapshot` until
  the next snapshot. The loop snapshots when it requests the next frame before the drawing; for the cache `snapshot` is the identity.
- **Tickets** stay in `VideoControl` ("is this answer still wanted"); they never talk to the element. `canShow`: newer than the frame
  shown and not cancelled by a jump or `cancel()`. `stepRun`, the direction rule and the `stride` argument go.
- **Play**: default start is the current frame, bounds are those of the video; `first`/`last` select a segment, `repeat` is `none`
  (default), `loop` or `bounce`. Native play (forward, not every-frame, live video) reports the presented frames; backward, every-frame
  and cache play use the loop, paced to at least one frame period `1/(fps*rate)`, otherwise as fast as answered. One request ahead at most.
- **Pause** stops the loop: the frames already asked for are shown (at most one on its way and one ahead), the last one is where it rests. After native play the element is sent to the last frame
  presented (the picture drawn is the element, 9q); not when a seek follows.
- `frameoffset` is applied once, in `VideoControl`; prefetch is derived by the driver from the delta with its previous request.
- Hidden tab: no special design; the watchdog covers a request, and the current frame is reported once on return.

Edge cases pinned by tests in the step that meets them: frame 0 after a URL change, a seek to the frame shown, the last frame
(`currentTime` = duration), a request cancelled by the element, pause in the loop, backward play at frame 0, a jump during a cold decode.

## Link with refresh

This slice makes the pictures a proper late source of the refresh graph and removes the backward write that blocks it (Rfr2).
It does not build the ordered node list of [Q55](../QUESTIONS.md#q55), nor change the notification signals ([Q61](../QUESTIONS.md#q61)).
Slice 6 follow-ups are taken only where a step touches them (the track window span drawn twice on a frame change, Rfr7).
It covers topic C of [ADR 0018](0018-dependency-cleanup.md#topics) and the video part of topic I.

## <a id='steps'></a>Steps (scope and order agreed, [Q63](../QUESTIONS.md#q63); each its own review)

| Step | Content | Behavior change |
|---|---|---|
| 9a measure | time marks requested, ready, drawn, next animation frame; script per mode (step, jump, hover, play), run in Playwright Chromium (`labelbeedev` env) on a VP9 copy of `tests/webapp/data/sample_gurabo/`; video mode signals against `requestVideoFrameCallback`; canvas copy, element, two buffers; decoder cost by part; decoder frame check, log only | none (logs) |
| 9b pin | browser tests of the frame path per mode: order, frame drawn, quick repeated seeks, hover, mode change, video change; golden tests of the derived data | none (tests) |
| 9c fixes | one commit each, obvious ones without a separate approval (maintainer, 2026-11-30): playback stops at the first or last frame and at a failed request (Vid7); a video change resets the frame path (Vid17); the decoder draws frame 0 of a new source (found while fixing Vid17); Vid1; Vid4 (reject a wrong frame, once 9a shows no false alarm); Vid10 | visible |
| 9d derive | move the computation to `derive/`; one owner | none |
| 9e single result | tag intervals from the derived data only, as a fix with a test showing the screen differences for approval (the tag filters must run the full pass); overlay reads the derived result | visible |
| 9f derive speed | index the label pass (Drv2), only if 9a shows it matters | none |
| 9g frame states | first, own commit: remove the preview video. Then requested, ready, shown, ticket and present; steps from the requested frame; indicator; the two play flows, with pipelined play on the live video as an option | cached modes: steps add up; indicator; live every-frame play |
| 9h callback | page effects through the callback; cached pictures drawn from `shown` | cached pictures no longer mix |
| 9i page fields | drivers without page fields; `VideoControl` keeps the video controls; video session file | none |
| 9j drivers | driver interface, `VideoCanvas`, cache status in the driver, cache split from decoder; outside users moved to `VideoControl` | none |
| 9k speed | drawing, decoder and cache changes chosen from the 9a numbers, compared with them | speed; maybe memory |
| 9l two buffers | a mode of the live video with two canvas buffers, and a button to compare it with one ([Q74](../QUESTIONS.md#q74)); first, `VideoCanvas` cleaned until the mode changes only a few connections | none unless switched on |
| 9m step runs | quick arrow steps draw frames on the way, forward only; on the live video one step load at a time (Decision 1, runs of steps) | frames shown during quick steps |
| 9n option fields | video settings, "Frame loading": frames prepared ahead and behind (one value for both drivers), delay of the waiting mark; "Two Buffers" also next to "Image Cache". Not saved. Timeouts stay in the code | new controls |
| 9o frame views | `VideoControl` signals, `core/FrameViews.js` runs the views of the frame; one `drawCurrent` for overlay and zoom; no call back into `VideoControl` | none |
| 9p steps | `refresh.frame()` runs one step per view (hash, fields, selection, overlay, panels, `frame:changed`); panels out of `hardRefresh`; `currentFrameReady`; `pause` before the views | none |
| 9q snapshot | option "Snapshot": the live frame is copied into one canvas of the video size when the element reports it; overlay and zoom draw from it; default off | none while off |
| 9r waiting | `waiting` is a field of `VideoControl`, shown by `refresh.waiting()` through `frameFields` (`waitingChanged`); `snapshot()` and `snapshotIfOn()` in `VideoCanvas` | none |
| 9s dead code | `nextSeekFocusWindow` and `gotoEvent_seekCB` (no caller) deleted | none |
| 9t mark | time mark `presented` between `ready` and `drawn` | none (logs) |
| 9u design | [Decision 5](#requests) | none |
| 9v cache queue | `VideoCache.request(..., {display})`: a display request replaces the queued one, answered `null` at once (its frame stays queued as a prefetch); `VideoControl` ignores `null` | none (the queue order is unchanged; replaced answers were ignored by the tickets) |
| 9v2 hover | `HoverControl` asks as a display request and shows each answer newer than the last shown, not only the latest key | hover shows frames on the way |
| 9w live request | `VideoCanvas.request(frame, prefetch, {force})` for the live video, one or two buffers: one active request, at most one queued, `mediaTime` match, watchdog (`requestTimeout`); `VideoControl.seekFrame` the entry that pauses the play, `requestFrame` the request (also of the play loops); a jump is `force`; `stepLoad`, `requestStep`, `loadStep` and the `live.seek` branch removed | random seek answered by the picture, not `timeupdate`; a seek pauses the play; a step in the other direction waits for the load on its way |
| 9w2 request ticket | `force` for the cache too (every earlier unanswered display request answered `null`, also one for the same frame); an answer is shown if not `null` and of the same video, so `stepRun`, `stride` and `canShow` go; the step (delta of 1 from the frame asked for last; else a jump) is derived in `requestFrame` | frames on the way are drawn in both directions; a step of more than one frame, or a seek to the next frame, prefetches only as a ±1 step does; a jump prefetches nothing |
| 9x play loop | `VideoPlay` (`video/VideoPlay.js`) over both drivers: every-frame, backward, cache; pacing; `first`/`last`/`repeat`; `requestLivePicture`, `startPipelinedPlay`, `dropLiveRequest`, `playTick`, `liveTicket`, `seekElement` and the native backward play go; while the loop runs, the reports of the element are ignored (until 9z); a play asks for the frame after the one asked for last, one request ahead; the shown `<video>` picture is copied when the loop asks for another frame | every-frame play paced to the frame rate; cache play asks one frame ahead; a pause shows the frames already asked for, the last one is where it rests; a hover during a play returns to the frame asked for before it |
| 9y native play | native forward play started by `VideoPlay` (it alone chooses native or loop); the presented frames reach `VideoControl.onPlayFrame` through the driver event `playFrame`; the report without a frame stays in `onFrameChangedVideo2` until 9z | none |
| 9z timeupdate | no `VideoFrame` callback in the driver; `frameReport` and `onFrameChangedVideo2` removed (`showReported` folded into `onPlayFrame`); `setTwoBuffers` requests the frame asked for last again, since `cancel()` no longer reports; the seek timing log moves to `present` | hidden tab: no coarse updates; switching the buffers loads the frame again |
| 9aa frame at | one `VideoCanvas.frameAt(mediaTime)` for the rVFC reports (`_load`, native play) | none |
| 9ab own time | `VideoCanvas` owns frame/time conversion (the seek target keeps the 1 ms epsilon), time text and native play; no `VideoFrame` object; checked against `VideoFrame.js` over many frames and rates | none |
| 9ac unload | the page no longer loads `extern/VideoFrame.js` (the file stays) | none |
| 9ad settings | the video settings dialog is grouped by topic (frame source, live video, image cache, frame loading, display, toolbar); the cache size and "show the cache on the chronogram" move into it from the side panel, with new fields for the frames preloaded before and after; `#frameTiming` at the end of the Video panel, filled by `FrameViews` per frame from `VideoControl.frameTiming()` (play: rate and draw ms; seek: request-to-drawn ms and its rate) | UI only: same ids and handlers; the side panel no longer holds the cache size and the cache-on-chrono checkbox |

`VideoWebCodec` and image-sequence drivers are not in this slice.

## Decided later, from measurements

- **Two canvas buffers** (maintainer's idea): prepare the next picture in one while the other, holding `shown`, gets its overlay. It would also let
  redraws and zoom read the shown picture instead of the element. To weigh [inferred]: decoding can overlap the overlay drawing, but the copy and
  the overlay drawing share one thread; a buffer of the size of the view must be rebuilt on pan or zoom, so it may need the full frame size.
- **Compressed form** of the cached picture and the way it is made (today a JPEG data URL, Vid14). The cache stays compressed, to hold many
  frames. `createImageBitmap` keeps raw pixels (about width x height x 4 bytes a frame [inferred]), so it could only suit a small capacity.

<a id='decoder-9k'></a>**9k, form of the cached picture.** The cache keeps a JPEG made by `toDataURL`, in an `Image`; `Image.decode()` is no longer called.
9k first used `toBlob` and an object URL, faster on an idle page, and was reverted: its encoding waits for the page to be idle. In the
maintainer's browser `encodeMs` was ~150-250 ms for most frames in play and ~1.2 or ~6.9 s for most single steps, against `seekMs` 14-66 ms
(console table of the `decode` marks). [ran] 2560x1440, headless, main thread busy 15 ms of each animation frame: `toBlob` ~1.7-1.9 s against
45 ms (`refactor/scratch/slice9-toblob-load.txt`); to the first drawing, `toBlob` 1127 ms, `toDataURL` 124 ms, with `decode()` 191 ms
(idle: 54, 103, 161; `slice9-cached-picture-load.txt`). The headless idle runs on which `toBlob` had been chosen did not show it.
`toDataURL` holds the page while it encodes; encoding in a worker was not tried. An uncompressed `ImageBitmap` takes ~0 ms and
14.75 MB a frame, so it is not kept.

<a id='lookahead-9k'></a>**9k, decoding ahead** ([Q73](../QUESTIONS.md#q73)).

- A request of `VideoCache` takes `prefetch`, other frames in order of priority. With a priority request they wait right after it (at the
  head when it is not waiting), with a regular one at the back. A prefetch makes no room in a full queue. `preloadFrames` is unchanged.
- `VideoCache.opts.lookAheadBuffer` and `lookBackBuffer` say how many frames to expect further on and behind. `VideoControl` builds the list,
  from the stride of a step or of play: `frame + k * stride`, then `frame - k * stride`, inside the video. A jump, a hover, a mode change and
  a load have no stride, so no list.
- Defaults: 1 ahead, 0 behind, the least that Q73 asks for.
- A prefetch not started stays queued after later requests, which go before it. A decode in progress is not stopped. So the queue can
  decode one frame nobody will ask for (after a jump, during a hover), and a request made during that decode waits for it.

[ran] `refactor/scratch/slice9-9k-ab-lookahead.txt` and `-backtoback.txt`, in the app, cache mode, medians of 4 alternating headless
runs, 1280 / 297 wide, `lookAheadBuffer` 0 against 1. Uncached step made ~150 ms or more after the last one was drawn (also ~300 and
~650 ms): 164-170 / 169-170 ms without, 7 / 7 ms with. Steps made as soon as the last one is drawn: 166 / 151 without, 170 / 152 with, no
gain, as the next decode has barely started. Cache play: 6.0 / 6.3 frames per s, 6.5 / 6.7. (The first file labels its pauses 0, 150 and
500 ms; its timing helper adds 150 ms to each.)

<a id='buffers-9l'></a>**9l, two buffers on the live video** ([Q74](../QUESTIONS.md#q74)).

Every-frame play already keeps two pictures: the shown one, copied, while the element loads the next. A second canvas there alone would change
nothing. So two buffers means two pictures held in every flow where the page asks for the frames: the shown one and the next one, as 9k does
for the cache.

- Cleaning first, no change of behaviour: `VideoCanvas.request` (resolves with the element) becomes `seekElement`; the wait for a picture and
  its `present` is one method of `VideoControl`, for any driver; the list of expected frames comes from the options of the driver asked.
- `VideoCanvas.opts.buffers` is 1 (default) or 2. With 2 it has `request(frame, prefetch)` as `VideoCache` does: resolves with a canvas
  holding exactly that frame, at once when a buffer has it, then loads the first frame of `prefetch` into the other canvas. A later request
  replaces the pending one.
- The element may then be ahead of the frame asked for. `VideoCanvas` alone knows: its current frame and time stay those asked for, it reports
  nothing of its own, and it sends the element back before native play or a return to one buffer.
- After a source change the element is not copied, nor delivered without a seek, until a frame of the new source is presented: loaded and
  not seeking, it still draws the former picture ([ran] in the tests of 9l). As with every-frame play, a hidden tab presents none.
- `VideoControl` takes that path for a request of the live video with two buffers while paused, and forwards the switch. The switch is the button "Two Buffers" of the video settings, next to "Use Cache"; not saved.
- Native play (one buffer's flow, driven by the video) and every-frame play are the same in both modes.

[ran] `refactor/scratch/slice9-9l-ab-buffers.txt`, in the app, video mode, `forward(1)` request to drawn, medians of 4 alternating headless
runs (n=80), 1280 / 297 wide, one buffer against two. 300 ms between a drawn frame and the next step: 167 / 155 ms, 7 / 7 ms with two.
Back to back: 137 / 98 ms, 124 / 103 ms with two, no clear difference. Headless VP9 only; memory of the two canvases not measured.

<a id='runs-9m'></a>**9m, runs of steps.** [ran] before the change, 15 `forward(1)` calls in the app (headless, 40-frame sample), frames drawn while they came:
every 0 / 5 / 15 / 33 ms: video 1 / 1 / 15 / 15; two buffers 0 / 1 / 13 / 15; cold cache 0 / 2 / 4 / 15 (the 4 with the decode stall fixed since).
After: video 5-8 / 7-8 / 13-14 / 15; two buffers 3 / 4-6 / 12-15 / 15; cold cache 5-6 / 9-15 / 14-15 / 15. A warm cache drew all 15 both times.
Every run ended on frame 15 and no picture differed from its frame. The cache queue order is unchanged: its next answer is the latest one.
A timeline drag is a series of jumps, so it still shows only the answer to the latest.

## Alternatives considered

- **Write a WebCodecs driver first.** It would meet every caller that reads `video`, `currentImage` or `currentMode` (Vid12), with no common meaning of "ready".
- **Cache mode only, drop the live `<video>`.** One path instead of two, but playback speed and first display would depend on the decoder.
- **Show the `<video>` element under the canvas** ([Q71](../QUESTIONS.md#q71)): the canvas copy is the safer choice.
- **Events from `VideoControl`** instead of a callback: order becomes implicit ([ADR 0009](0009-slice-refresh-logic.md) chose explicit calls).

## Limits

Reading only: Vid findings are not reproduced until 9b; the present tests stub the decoder.
[ran] Playwright Chromium 129 of the `labelbeedev` env reports VP9 as playable, H.264 not, and has `requestVideoFrameCallback`; the env's ffmpeg
has `libvpx-vp9`. Step 9a numbers: [analysis 14](../analysis/14-video-frame-path.md#baseline). The VP9 numbers compare one version of the code with another [inferred]: H.264 decoding in the annotators'
browser, and a headed browser with a GPU, may differ.
