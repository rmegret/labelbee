# 10 Module layers and cycles (slice 8)

Question it answers: how well the page modules are layered, and which dependencies close the cycles.
Diagrams: [module-layers/index.html](module-layers/index.html) (open in a browser; the same views as `module-layers/*.svg`).
Every reverse edge with its names: [module-layers/edges.md](module-layers/edges.md), generated, do not edit.

## Views

| View | Files (`module-layers/`) | Shows |
|---|---|---|
| 1 Overview | `1-overview.svg` | 8 boxes, tightly coupled folders merged; red arrows with names |
| 2 Folders | `2-folder-matrix.svg` | every folder-to-folder dependency, 15 x 15, with name counts; in `index.html` a cell lists its names, and Details lists caller → [stand-in →] definition ×N by file pair |
| 3 Reverse edges | `3a`, `3b`, `3c` | each cross-folder reverse edge between files, grouped by cause |
| 4 Files | `4a` ... `4f` | all dependencies inside a group, with the files at the other end of its red arrows |
| 5 Events | `5-events.svg` | not a dependency view: events of [11-events](11-events.md); in `index.html` also detail per event, chains per action, findings and counts of the other sites |
| 6 Refresh | `6-refresh.svg` | not a dependency view: the refresh graph of [12-refresh-graph](12-refresh-graph.md); in `index.html` click a source or a sink to follow it |

## Method

| Part | Evidence | How |
|---|---|---|
| Dependencies | [ran] | static imports (`refactor/tools/modularity_scan.js`), plus one edge per object imported from `core/PageObjects.js` to the module that builds it (dashed) |
| Left out | [read] | `extern/`; the composition roots `labelbeeBridge.js`, `debugModules.js`; `SQLiteDB.js`, `DuckDB.js` (not loaded) |
| Layer order | [ran] | exhaustive search over folder orders for the fewest names going upwards; ties exist; the order drawn is one optimum, checked at each run |
| Causes | [read] | assigned by hand (`CAUSE_OF` in the generator); a new reverse edge without a cause stops the run |
| Generator | [ran] | `node refactor/tools/layer_diagrams.js <facts.json> <events.json>` (repo root; `events.json` from `events_scan.js`, third argument) |

## Figures

Measured 2026-11-29 [ran]. 86 modules, 358 file-to-file dependencies (496 names), 59 of them only through `core/PageObjects.js`.
Against the layer order: 23 cross-folder dependencies (23 names), 12 more inside folders (2026-11-26: 28 and 12).

| Graph | Dependency cycles (files in each) |
|---|---|
| Static imports only | 12 |
| With page object dependencies | 24 |
| Without all cross-folder reverse edges | 5 + 5 + 2 (inside `chrono/`, `overlay/`, `video/`) |

## Findings

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| Lay1 | H | `annotation/RefreshBridge.js` builds `refresh` with steps that call chrono, overlay, form, zoom and selection (6 reverse dependencies). The other `annotation/` files have none | [ran] |
| Lay2 | M | `overlay/` and `SelectionControl.js` call form functions (`updateSelectionPanels`, `updateForm`, `VisitWidget`): 5 dependencies, 5 names | [ran] |
| Lay3 | M | `video/`, used by 10 other folders, calls chrono drawing, the tags load command and the overlay: 4 dependencies, 4 names. The tags load is used only by dead code ([Evt18](11-events.md)) | [ran] |
| Lay4 | M | `video/VideoControl.js` reaches into `dialogs/FromServerDialog.js`: 1 dependency (2026-11-26: 5, from `core/Alerts.js`, `video/` and `commands/` too) | [ran] |
| Lay5 | M | Selection logic, overlay, zoom and chrono call each other: 5 dependencies | [ran] |
| Lay6 | | Two single calls upwards from `video/` (`selection`, `refresh`); `refresh` is the hub, called when a start time or real FPS changes | [ran] |
| Lay7 | M | Inside `chrono/`, `overlay/` and `video/`, files import back the folder's main object (`chrono`, `overlay`, `videoManager`) or each other: these three cycles remain without any cross-folder reverse edge | [ran] |
| Lay8 | M | `codecs/AnnotationCodec.js:144` calls `alert()`: breaks rule 1 of [ADR 0016](../design/0016-annotation-layers.md) (nothing in `codecs/` shows a message) | [read] |
| Lay9 | | The rest of ADR 0016 checked here holds: `io/` and `codecs/` import nothing from `commands/`, `dialogs/`, `form/`; only `commands/` calls `replaceTracks`/`replaceTags` | [ran] grep |
| Lay10 | M | `core/PageObjects.js` imports nothing but stands for 11 modules: a static import graph alone hides 59 dependencies and shows a cycle of 12 files instead of 24 | [ran] |
| Lay11 | M | 24 sites call `videoControl.refresh`, `hardRefresh` or `overlay.hardRefresh` directly, not through `refresh` (e.g. `labelbee/static/labelbee/js/chrono/ChronoData.js:889`, `labelbee/static/labelbee/js/overlay/OverlayOptions.js:98`). No layer figure shows it | [ran] grep |
| Lay12 | | Name level (counted 2026-11-26, not recounted): about 60 cross-folder uses of a member of a member (`chrono.config` 21, `videoControl.videoCache` 14, `videoControl.video` 10), and 5 writes to another folder's state | [ran] `index.html` data |

No single cause explains the 24-file cycle: removing one of Lay1-Lay6 alone leaves 23 or 24 files in it.
Removing Lay1-Lay3 together splits it into 13 + 6.

## Coupling between folders: which to merge in a view

| Folders | Names each way | Reading |
|---|---|---|
| `overlay/`, `form/` | 4 / 5 | same traffic both ways: one editing group |
| `overlay/`, `SelectionControl.js` | 3 / 1 | same group |
| `form/`, `SelectionControl.js` | 2 / 1 | same group |
| `overlay/`, `zoom/` | 1 / 4 | same group |
| `video/`, `dialogs/` | 1 / 9 | not a merge: unrelated roles, the upward part is Lay4 |
| `commands/`, `codecs/`, `io/` | one way | merged in view 1 only to save space |

Treating `form/`, `zoom/`, `overlay/` and `SelectionControl.js` as one group makes 7 of the 23 reverse names internal to it.

## Limits

- Not seen: callbacks passed at run time, event subscriptions ([11-events](11-events.md)), handler names in HTML, dynamic keys.
- Counts are names imported, not calls: one name called in many places counts once per file.
- Lay2-Lay5 group edges by theme; a few edges could fit two groups.
