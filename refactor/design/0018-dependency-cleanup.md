# ADR 0018: dependency cleanup by topic

Status: proposed (2026-11-26), not approved. Open: [Q46](../QUESTIONS.md#q46)-[Q50](../QUESTIONS.md#q50). No code until they are answered.

## Context
State: [analysis/10](../analysis/10-module-layers.md) (findings `Lay1`-`Lay12`). 28 file dependencies go against the layer order and 25 files
form one cycle. Maintainer's proposals (2026-11-26): commands take a notification target from their caller; `refresh` sits high and a call to it
is a "dirty" signal, after which it calls down; video does not update views itself but goes through `refresh`.

## Simulation
[ran] `refactor/tools/dependency_whatif.js` ([output](../scratch/slice8-deps/whatif-output.txt)) removes and adds edges of the graph as each
topic would, then recounts. It is optimistic: it assumes the real change adds no other dependency. The refresh wiring is counted as a top file.

| After (cumulative) | Reverse file deps | Largest cycles (files) |
|---|---|---|
| today | 28 | 25 |
| A refresh | 23 | 23 |
| + B feedback | 21 | 21 |
| + C video signals | 17 | 14 + 4 |
| + D video list browser | 14 | 14 + 2 |
| + E form panels | 8 | 12 + 2 |
| A..E with the refresh instance in `core/` | 6, all selection/views | 12 + 2 |
| + F selection and views | 0 (instance in `core/`) | 5 + 5 + 2 |
| + G inside folders | 0 | none |

No topic breaks the large cycle alone (A, B and C alone leave 23, 23 and 25 files in it).

## Principles
1. **State changes are signalled, views are composed.** Whoever changes state calls `refresh`. Code that runs inside a refresh step never calls
   `refresh`: the step composes what must be redrawn. [read] `Refresh.#run` drops a nested call and logs it ([ADR 0009](0009-slice-refresh-logic.md), MVC rule).
2. **Signals stay synchronous.** Same call, same order. A deferred, merged "dirty flag" redraw changes timing and is not proposed.
3. **A shared service does not know its targets.** The page wiring, at the top, gives them to it.
4. Static direction is what improves. The run-time chain (video, then refresh, then views) stays.

## Topics

### A. Refresh: instance low, wiring high (Lay1)
- `Refresh.js` and the `refresh` instance move to `core/`, with `connect(steps)`; a call before `connect` throws. A new top-layer wiring file
  takes the steps of `RefreshBridge.js`, `audit(events)` and `window.refresh`.
- This is the maintainer's "refresh is high": the part that calls the views is high; the part that receives signals can be reached from every layer.
- Behavior: preserved. Risk: start-up order. Method names stay here. Names that say what changed (`frameShown`) instead of which view to draw
  (`chrono`, `form`, `zoom`) would be a later, separate rename.

### B. Feedback: the caller says where messages go (Lay4, part)
- A command takes an optional `report` object (`error`, `message`, `ajaxError`). Default: the page reporter of `core/Alerts.js`.
  The from-server dialog passes one that writes in its message area. `Alerts.js` and `commands/` stop importing the dialog.
- An asynchronous operation keeps the `report` it was started with. This includes the tags load started by a video load.
- Today the target is chosen by "is the dialog visible" (`core/Alerts.js`, `showLoadError`). With a parameter it is chosen by the caller, so a load
  started elsewhere while the dialog is open would change place ([Q47](../QUESTIONS.md#q47)).
- This step is plumbing. The new interface of PLAN step 15 (what the user sees, `confirm`, the `{ok, message, issues}` result) then plugs into `report`.

### C. Video states what happened (Lay3, parts of Lay4 and Lay6)
- `VideoControl` and `VideoList` stop calling overlay, chrono, selection, tags load and the dialog.
  Redraws go through `refresh`. Non-drawing reactions (load the tags, close the dialog) subscribe in the wiring to video events:
  `video:loaded` already exists and the chrono already listens to it; a failure event is new ([Q48](../QUESTIONS.md#q48)).
- Highest risk. [read] today `refresh.frame()` runs `videoControl.onFrameChanged()`, which redraws. Making that method call `refresh` as written
  would be a nested call, dropped. It has to split: video bookkeeping (no signal) and the redraw (the step).
- [ran] 27 sites outside the refresh steps call `videoControl.refresh`, `hardRefresh` or `overlay.hardRefresh` directly (Lay11). Each needs a verdict:
  signal, or part of a step. Inventory them first, with a browser test pinning the refresh log of each path (`refreshLog.tree()`).

### D. The video list browser is dialog content (rest of Lay4 in `video/`)
- The methods of `VideoList.js` that fill the from-server dialog move to a file in `dialogs/`; `VideoManager` keeps the list and the selection.
- `getTimestampNow` moves to `core/`. Behavior: preserved.

### E. Views do not call the form (Lay2, part of Lay6)
- The selection panels are composed in the wiring: the `overlayRebuild` and `selection` steps run the overlay, then `updateSelectionPanels`.
  Replacing the view's call by `refresh.selection()` would be a nested call (principle 1).
- Live updates while dragging (`overlay/Mouse.js`) come from user input, a controller: they may call `refresh.form()`, after checking the delete button.
- `VisitWidget` is given to the overlay by the wiring (a registered interaction mode). The events notes follow the load through the wiring.

### F. Selection and views (Lay5): own design
- 6 dependencies not covered by the proposals. `SelectionControl.js` mixes edit commands (delete, undo, swap ID) with selection display.
  Candidates: edits to `commands/`; display to the wiring; "go to event and center" as a request the overlay serves; `BeeRect` receives
  `labelList` and `flagShowParts` as options. Write it after A, C and E, which change what is left.

### G. Cycles inside `chrono/`, `overlay/`, `video/` (Lay7)
- Pass the folder's main object in, or give shared state its own file. No effect on cross-folder figures. Lowest value; do when touched.

### H. Encapsulation, seen only at name level (Lay11, Lay12)
- Not layer problems, so the figures above do not move. By object, cross-folder uses of a member of a member: `chrono.config` 21,
  `videoControl.videoCache` 14, `videoControl.video` 10, others 17 together. A config object may be fine as public; `video` and `canvas` are internals.
- 5 writes to another folder's state. One unused import (`chrono` in `labelBee.js`).

## Steps (proposed; one reviewed commit each unless noted)

| Step | What | Behavior | Needs |
|---|---|---|---|
| 18a | Raw data and guard: the generator writes a committed, line-free `deps.tsv` (all pairs, also inside folders); a test fails on a new reverse dependency (allow-list that only shrinks); the simulation script is already in `tools/` | none (tooling) | [Q49](../QUESTIONS.md#q49) |
| 18b | A: refresh instance and wiring | same | [Q46](../QUESTIONS.md#q46) |
| 18c | D, `getTimestampNow`, unused import | same | |
| 18d | B: `report` parameter, today's messages and places | same | [Q47](../QUESTIONS.md#q47) |
| 18e | C inventory: every redraw path and its verdict, tests pinning the refresh log | none (tests) | 18b |
| 18f | C: video through `refresh` and events, several commits | same | 18e, [Q48](../QUESTIONS.md#q48) |
| 18g | E: panels composed in the wiring | same | 18f |
| 18h | F: ADR, then steps | to define | 18g |
| later | G, H when the code is touched | same | |

Each step regenerates the diagrams: the diff of `deps.tsv` and of `edges.md` is the review evidence.

## Alternatives considered
- **Declare calls to `refresh` as allowed upward signals**, moving nothing. Cheaper, but the static cycle remains, and the guard needs an
  exception for a file that both receives signals and calls the views.
- **Event bus for everything** (store emits, views subscribe). Removes the explicit `refresh` calls chosen in ADR 0009; order becomes implicit.
- **Move files between layers to turn arrows around.** The tool already proves its order optimal for the present graph: the 30 reverse names cannot be reduced by reordering.

## Limits
- The scan misses callbacks passed at run time and event subscriptions. A rewiring by events or injection leaves the graph even though the
  run-time coupling stays: fewer arrows are not proof of less coupling. The wiring file must stay small and without logic.
