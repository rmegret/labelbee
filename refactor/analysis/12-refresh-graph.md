# 12 Refresh graph (slice 8)

Question it answers: after a change, which values must be recomputed and which widgets redrawn, with no more order than the data requires; and how the present code compares.
All nodes with their inputs, what each source invalidates, and one topological order: [12-refresh-graph-table.md](12-refresh-graph-table.md), generated, do not edit.
Interactive view (click a source or a sink): the "6 Refresh" tab of [module-layers/index.html](module-layers/index.html).

## Method

| Part | Evidence | How |
|---|---|---|
| Nodes and edges | [read] | written by hand in `refactor/tools/refresh_graph.js` from what each drawing and derivation function reads |
| No cycle, closures, families | [ran] | `node refactor/tools/refresh_graph.js` (checks the hand-written graph, not the code) |
| Redraws per trigger, tag intervals | [ran] | `refactor/tools/refresh_probe_test.py` ([output](12-refresh-trace.txt), generated, do not edit); trigger IDs T1-T12 are its sections |

Paths below are under `labelbee/static/labelbee/js/`.

## The model

| Node | Meaning |
|---|---|
| Source | State changed from outside the graph: by a command, a gesture, or a late arrival (frame pixels, video metadata, a layout resize) |
| Derived | A value that depends only on its inputs |
| Sink | One widget, or one independently drawn part of a widget. It reads, and writes only its own pixels or DOM |

| Rule | Statement |
|---|---|
| Dirty set | Everything reachable from the sources that changed. Several sources changed by one action: the union, taken once |
| Evaluation | Each dirty node once, after its dirty inputs. Any such order gives the same result; nodes with no path between them could run in parallel |
| Guards | A hidden sink is skipped. A derived value nobody visible reads need not be computed. A conditional edge counts only when its condition holds |
| Late arrivals | Pixels that arrive later, or a delayed layout, are a new change of a source with its own dirty set |
| Draw order | Free among unconnected sinks. "Video first on a new frame" is allowed: `fobs`, `cur`, `win`, `vtx`, then the video sinks, then the rest |

Layers drawn on one canvas make one sink: repainting any of them repaints all, so `o.bg` takes the inputs of all its layers.
The graph says what is dirty, not how a sink redraws. Patching the rectangles or recreating them (today `refresh.update` and `refresh.rebuild`) is a choice inside `o.rects`.

## Shape

19 sources, 12 derived values in three tiers, 20 sinks, no cycle [ran].

```mermaid
flowchart LR
  D[Data sources<br/>annotations, tags, filters, regions] --> T1[Whole dataset<br/>lists, intervals, tag intervals, ID rows]
  D --> T2[Frame and selection<br/>frame observations, selection, window, tag]
  N[Navigation sources<br/>frame, selected ID, gesture] --> T2
  V[Display sources<br/>pan, zoom, sizes, options] --> T3[View geometry<br/>chrono scales, video transform]
  N -- Follow on --> T3
  T1 -- ID rows --> T3
  T1 --> K[Sinks]
  T2 --> K
  T3 --> K
  V --> K
  D --> K
```

The video's own metadata (a data source in the hypothesis) feeds only the view geometry and sinks: no whole-dataset value reads it. Loading another video's annotations is a change of `obs`.

## Are there two independent sources of refresh? (Rfr1)

Hypothesis: "rebuild" (video, data, derived data) and "redraw" (navigation, display options) are almost independent.

| Sources | Whole-dataset values invalidated | Frame values | Geometry | Sinks reached |
|---|---|---|---|---|
| Data (6) | 5 of 5 | 4 of 4 | 3 of 3 | 20 of 20 |
| Navigation and display (13) | **0 of 5** | 4 of 4 | 3 of 3 | 14 of 20 |

| ID | Result | Evidence |
|---|---|---|
| Rfr1 | **Independent in one direction.** Navigation and display never invalidate a whole-dataset value. Data changes do, and then run the same frame values, geometry and sinks: every sink navigation reaches (14), data reaches too. So there is one redraw graph, with a dataset stage in front that only data and data filters enter | [ran] closures; inputs [read] `chrono/ChronoData.js` |

| What looks like display but is on the data side, and the reverse | |
|---|---|
| ID filters, hide invalid, hide flowers, tag filters | Toggled like display options, but inputs of the dataset tier |
| Region of interest and excluded rectangles | Both: they filter the dataset and are drawn directly by `o.bg` |
| Choosing which chronogram layers are computed (show observations, show tags) | A guard on dataset nodes |
| The frame, the selection | Cheap derivations (`fobs`, `cur`, `win`, `ctag`) that both families need |
| Chronogram row height, time zoom | Geometry only. ID rows are the one path from the dataset tier into geometry |

## Present code against the graph

### Arrows the code runs backwards (the graph is acyclic only once these go)

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| Rfr2 | H | A sink rewrites a dataset value: `updateChrono` calls `updateTagIntervals()`, which drops the labels, the virtual intervals and the hide-invalid filter that `updateChronoData` just applied. Every full refresh runs it (through `drawChrono`, `axes:changed`), as does every zoom. Confirms [DEBT-311](../intent/debt.md), pending [OQ-303](../QUESTIONS.md#oq-303): after a refresh `labeled` is undefined; right after the data pass it is true. Readers: next/previous free tag (`chrono/ChronoControlInteraction.js:329`) | [ran] trace, last section; [read] `chrono/ChronoRender.js:429` |
| Rfr3 | M | Other writes by a drawing step: a default `angle` into the stored observation (`overlay/BeeRect.js:169`); a config default (`chrono/ChronoRender.js:605`); the row height derived while drawing, stored in config (`chrono/ChronoRender.js:59`); the zoom refresh may start auto-labelling (`zoom/ZoomView.js:406`). The frame handler also writes the selection model (`video/VideoControl.js:527`): in the graph that is `cur` | [read] |

### Edges the code adds or hides

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| Rfr4 | M | Sink to sink: form, selection buttons and zoom read the active rectangle from the overlay, so the overlay must be drawn first. In the graph they read `cur` (the observation, or the draft during a drag) | [read] `form/Form.js:481`, `zoom/ZoomView.js:383` |
| Rfr5 | M | A shared value owned by one view: the overlay draws tag tracks from `chronoState.ttags`, which only the chronogram refresh computes, so the chronogram data pass must precede the overlay | [read] `overlay/Drawing.js:648` |
| Rfr6 | | A sink inside a sink: drawing the tags also writes the tag details text, which is not rewritten on a frame without tags | [read] `overlay/Drawing.js:592` |

### Redrawn more than once, or not at all [ran]

"Calls" counts the logged redraw functions, not the cost: some return early.

| Trigger | Run more than once |
|---|---|
| T1 frame change | track window span x2 |
| T3 field edit (`refresh.update`) | `updateChrono` x2, tag intervals x3, time cursor x2, span x2 |
| T4 observation set (`refresh.rebuild`) | the same, and the zoom canvas x2 |
| T5 chronogram filter | `updateChrono` x3, tag intervals x4, time cursor x3, span x3 |
| T11 events file loaded | `updateChrono` x2, time cursor x3, span x4 |
| T12 region of interest | whole chronogram refresh x2, whole overlay refresh x2, with form and zoom; `updateChrono` x4 ([DEBT-818](../intent/debt.md), confirmed) |
| T2, T7-T10 selection, overlay option, canvas pan, time zoom, row height | none |

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| Rfr7 | M | The repeats have three causes: a draw that starts another draw (setting the y domain fires `axes:changed`, which runs `updateChrono`; a delayed layout runs it again); composed calls that overlap (`rebuild` redraws the zoom inside the overlay and again after; the frame handler and two events each draw the span, Evt15 of [11](11-events.md)); handlers that call a refresh and then the same parts again (`chrono/ChronoData.js:946`) | [ran] trace, [read] |
| Rfr8 | M | Dirty sinks not redrawn: the legacy tag bulk edits redraw only the chronogram, not `o.bg`, `o.tagtxt`, `z.view` (`zoom/ZoomView.js:1993`); changing the start time or real FPS redraws only the chronogram, so the time fields (`o.info`) keep the old value until the frame is drawn again (`video/VideoList.js:495`, `:511`) | [read], not run |

## Limits

- The edges are a reading of the code. The check proves the graph has no cycle and computes closures; it cannot find a missing edge. A missing edge is a stale widget in a design built on it.
- A source stands for any change of that state. A field edit and an added observation are both `obs`, so a finer graph could dirty less (for example `p.notes` reads only the file's notes).
- Left out: the undo button (always disabled), the chronogram status line, statistics computed on demand, the mode buttons.
- The trace logs the instrumented entry points only (not the parts of `updateChrono`, not `refreshFromSelection`), in video mode with a stub cache image. Cache and image-difference modes were not run.
