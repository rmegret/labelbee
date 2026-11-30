# 11 Events (slice 8)

Question it answers: which events does the page use, who runs when one fires, in what order, and what a direct call would have to keep.
Every site (fire, listen, unlisten, widget callback, deferred work): [11-events-table.md](11-events-table.md), generated, do not edit.
Overview and detail views: the "5 Events" tab of [module-layers/index.html](module-layers/index.html) (built as in [10](10-module-layers.md#method)).
It replaces, for the present code, the event-bus table of [03](03-frontend-structure.md).

## Method

| Part | Evidence | How |
|---|---|---|
| Sites | [ran] | `node refactor/tools/events_scan.js <acorn dir>` (parsing only) |
| Run order, nesting | [ran] | `refactor/tools/events_probe_test.py`: the listeners jQuery holds, then a trace of fires, listeners, `refresh.*` and `onFrameChanged` per user action ([output](11-events-trace.txt), generated, do not edit) |
| What handlers do, dead code | [read] | sources; callers searched with grep in `labelbee/static/labelbee/js/`, templates, `refactor/tests/` |

Paths below are under `labelbee/static/labelbee/js/`.

## Two kinds

| Kind | What | Can a direct call replace it? |
|---|---|---|
| App events | `name:with-colon` events fired with jQuery `.trigger` on the app's own objects: 10 live (object, name) pairs, 15 live listener sites | Yes: `.trigger` is synchronous and runs listeners in subscription order |
| Entry points | DOM, fabric, d3, widget callbacks, `VideoFrame` callback, media events, promises, timers, observers | No: something outside the app's call stack starts them. They are where call chains begin |

## Live app events, listeners in run order [ran]

"Up" says whether the publisher calling the listener's module itself would go against the layer order of [10](10-module-layers.md).

| ID | Event (publisher) | Listeners, in order | Up |
|---|---|---|---|
| Evt1 | `videoControl` `frame:changed`; end of `video/VideoControl.js` `onFrameChanged` | 1 `updateTimeMark`; 2 fires Evt3; 3 `updateTrackWindowSpan` (all `chrono/`) | yes: video to chrono |
| Evt2 | `videoControl` `video:loaded`; `onVideoLoaded2` | `loadKeyframes` (`chrono/Chrono.js`; also called once at chrono start) | yes: video to chrono |
| Evt3 | `chrono` `trackWindow:change`; Evt1 listener 2, `onTrackWindowChanged` | 1 `updateTrackWindowSpan`; 2 `focusTrackWindow`, only while "Follow" is on | no: inside `chrono/` |
| Evt4 | `chrono.axes` `axes:changed`; `chrono/ChronoAxes.js` `refreshAxes`, only for zoom, domain and resize changes | 1 `onAxesChanged` (`updateChrono`); 2 `videoCacheStatus.refresh` | no, but see Evt11 |
| Evt5 | `chrono.axes` `axes:clicked`; click in the plot | `onAxesClick`: `gotoEvent` or `seekFrame` | no, see Evt11 |
| Evt6 | `chrono.axes` `axes:dblclick` | `onAxesDblClick`: zoom around the frame | no, see Evt11 |
| Evt7 | `chrono.axes` `previewframe:trackmove`; `dragTarget.emit` from `chrono/ChronoDragControl.js` | time bar state, `onAxesMoved` (`seekFrame(f, "preview")`) | no, see Evt11 |
| Evt8 | `chrono.axes` `previewframe:trackend` | 1 reset bar, `seekFrame(-1, "end-preview")`, `updateTimeMark`; 2 `updateTrackWindowSpan` | no, see Evt11 |
| Evt9 | `overlay` `object:moving`; `overlay/Mouse.js` `onObjectMoving`, after `overlay.refreshOverlay`, `updateForm` | `zoomOverlay.refreshFromSelection` (subscribed in `labelBee.js`) | yes: overlay to zoom |
| Evt10 | `overlay` `object:modified`; `onObjectModified`, after `storeUnit` and `refresh.*` | the same | yes: overlay to zoom |

`refreshFromSelection` is not what `refresh.zoom()` runs: it also re-reads the model and reloads the tag image (`zoom/ZoomView.js`) [read].

## Chains per action [ran]

`->` is a synchronous call or fire; `~>` runs later, from an entry point.

| Action | Chain |
|---|---|
| `seekFrame`, video mode | `seekFrame` ~> `onFrameChanged` -> (`hardRefresh` -> overlay) -> Evt1 -> [time mark, Evt3 -> span (-> focus if Follow -> Evt4), span] |
| Click in the plot | Evt5 -> `seekFrame`, then as above |
| Preview, pointer moves | Evt7 -> `seekFrame(f, "preview")` -> or ~> `onFrameChanged`, as above |
| Preview ends | Evt8 -> [`seekFrame`, time mark, span] ~> `onFrameChanged`: the two views are drawn before the old frame is back, then again |
| Annotation or tags load | `refresh.chrono()` -> Evt4; then `refresh.frame()` -> `onFrameChanged` -> ... -> Evt1 -> Evt3, all inside the refresh |
| Video load | `onVideoLoaded2` -> `canvasSetVideoSize` -> `overlay.hardRefresh`; Evt2; ~> 500 ms: `hardRefresh` or the delayed `seekFrame` |
| Drag or resize a rectangle | fabric ~> `onObjectMoving` -> overlay, form, Evt9; ~> `onObjectModified` -> store, `refresh.*`, Evt10 |

## Findings

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| Evt11 | | `ChronoAxes` and `ChronoDragControl` know nothing of their listeners. Calling `Chrono*` handlers from them would add imports back into the files that build them; Evt4-Evt8 are the interface of a component, not cross-folder signals | [read] |
| Evt12 | H | The same `onFrameChanged` chain runs from entry points and from inside `refresh.frame()` (`commands/Load.js:50`, `:69`). A listener that called `refresh` would work in the first case and be dropped, with a log, in the second. No listener does today | [ran] trace |
| Evt13 | H | A frame arrives synchronously or later, by mode: `onFrameChanged` has five callers (the `VideoFrame` callback; the cache promise; `video/HoverControl.js:91`, synchronous for a cached image; `previewVideo` `timeupdate`; the `refresh.frame` step). Code after `seekFrame()` cannot assume the new frame is shown | [read] |
| Evt14 | M | One listener list changes while running: "Follow" subscribes and unsubscribes `focusTrackWindow` (`chrono/ChronoControlInteraction.js` `setFocusTrackWindow`), so it always runs after the span is drawn. The order comes from when each subscribed, not from any one line | [ran] trace |
| Evt15 | | Every frame change draws the track window span twice (Evt3 listener 1, Evt1 listener 3); with Follow on, `updateChrono` (through Evt4) draws it too. `updateTrackWindowSpan` only draws | [ran] trace, [read] |
| Evt16 | M | Listened, never fired: `previewframe:changed` on `videoControl` (3 sites, `chrono/Chrono.js`, `chrono/ChronoRender.js`) and `videosize:changed` (`overlay/Overlay.js:48`). The size is already passed by a direct call (`video/VideoControl.js:826` holds the commented-out trigger). `updatePreviewTimeMark` has no other use | [ran] scan, jQuery listener list |
| Evt17 | | Fired or subscribed only by code nothing calls: `nextSeekFocusWindow` and its one-shot `gotoEvent_seekCB` on `frame:changed`; `video:loaded` in `VideoControl.onVideoLoaded`; `video:loaded` on `videoCache` (`VideoCache.onVideoLoaded`, no listener). Already in [debt](../intent/debt.md) as never called | [read] grep |
| Evt18 | | Because `onVideoLoaded` is dead, loading a video does **not** call `tagsFromServer`; its one live caller is `dialogs/FromServerDialog.js:260`. The import of it in `video/VideoControl.js` serves dead code only (one of the Lay3 edges) | [read] grep |
| Evt19 | M | Events hide upward coupling from the layer scan: Evt1, Evt2 and Evt9/10 are dependencies of the publisher on its listeners that [10](10-module-layers.md) does not count | [read] |
| Evt20 | M | Hash router ([DEBT-203](../intent/debt.md), now confirmed): after the app first removes `#frame`, each hash change runs the router twice, and the removal itself runs it twice although the code means none | [ran] [output](../scratch/slice8-events/hash.txt) |
| Evt21 | | `chrono/Chrono.js:431` `debouncer(refreshChronoLayout, 300);` builds a debounced function and never calls it. `chrono/ChronoRender.js:32` `debouncer(doRefresh)()` builds a new one at each call: every call is delayed 100 ms, none is merged | [read] `chrono/ChronoUtils.js` |

## Tests that use app events

| Test (`refactor/tests/browser/`) | Use |
|---|---|
| `test_n_hover_control.py` | listens to `frame:changed` to count shown frames; fires `previewframe:trackmove` / `trackend` |
| `test_o_chrono_drag_control.py` | listens to `previewframe:*` and `axes:clicked`; checks `dragTarget.emit` |
| `test_a_features.py` | 2 lines naming app events |

## Limits

- The trace covers the actions of the table, in video mode, with a stub image for the frame cache (headless Chromium does not decode there). `axes:dblclick`, cache mode, playing and a real drag of a rectangle were not run (Evt9/10: the fabric events were fired by the probe).
- Listeners that libraries add (jQuery UI, fabric, d3, Bootstrap) are not listed; neither is the set of `window` `resize` listeners reached by the app's own `$(window).trigger("resize")` beyond those in the table.
- Handler names in templates and generated HTML are calls from entry points: they are in the dependency facts, not here.
