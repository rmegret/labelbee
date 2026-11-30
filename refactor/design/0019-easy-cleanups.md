# ADR 0019: easy cleanups, views follow state

Status: accepted (maintainer, 2026-11-27: [Q56](../QUESTIONS.md#q56) and the follow-up answers below).
Implemented. Ez2 came last, after the answer to [Q57](../QUESTIONS.md#q57) ([below](#ez2-state)).

## Context
Maintainer (2026-11-27): the events notes should have their state in the store, so that nothing refreshes that view directly; the Delete
button should be enabled from the selection; find the other easy fixes of the same kind. Paths are under `labelbee/static/labelbee/js/`.
`Ez` IDs are step IDs. Line numbers are those of commit `247043c7`.

## Rules for these steps
1. State has one owner outside the page: the store, the selection model or `chrono.config`.
2. A widget shows that state. A handler writes the state, never reads another widget to find it.
3. Code that computes data does not write the page.
4. Views are redrawn through the refresh hub (`refresh.*`). No change of when redraws happen, except the removal of a repeat.

## Steps (one commit each; Ez1 and Ez2 first)

| Step | Change |
|---|---|
| Ez1 notes | A hub step `refresh.notes()` writes `#events-notes` from `events.info.notes`. The loader asks the hub (never typing, so the caret is not moved); `commands/Load.js` no longer knows the view. No store subscriber (maintainer: the hub is fine) |
| Ez2 selected annotation | One value, "the selected annotation": the stored observation of `selection.getKey()`, or the box being dragged or drawn, with its live geometry. One refresh reads it and sets ID, geometry, notes, labels, label buttons, new ID, event tree, ID selection field, Delete and Annotate. The zoom view reads the same value, in its drawing and in the editing paths that find the observation through the active box (maintainer: it is just reading the selection). `deleteSelected` deletes `selection.getKey()`. ID fields: below |
| Ez3 repeated calls | Remove the direct label button update in `labelToggle` and the repeated refreshes of `ROIChanged`, `excludeRectsChanged` |
| Ez4 region controls | One hub step sets, from `chrono.config.region`: the ROI toggle, the Exclude rects toggle and the "delete highlighted exclude rect" button. The data module no longer writes the page |
| Ez5 toggles | Flip the stored value, then set the control from it: ExcludeID, Hide FA/WrongID, ROI, Exclude rects (with Ez4), `toggledNewState`. "No blue" gets a field in `chrono.config.filter`. Track window scale and shift read `chrono.config.trackWindow` |
| Ez6 default in a draw | The default written by `chrono/ChronoRender.js:605` moves to the `Chronogram` constructor |
| Ez7 dead code, undo | Delete `swapID_findAll`, `update_idAxisMap_input`, `IdPredictor.predictId`, commented refresh calls. **Remove undo entirely**: button, `editor.undo`, stack, calls, test assertion. It is to be rebuilt from scratch once the command layer is clean |
| B4 video time base | A hub step for "start time or real FPS changed": chronogram time axis and draw, "Video Time" and "Real Time". No data recompute |
| Angle (behavior change) | Drawing treats a missing angle as 0 and no longer writes `obs.angle` (`overlay/BeeRect.js:169`). Every export that needs a number treats a missing angle as 0. Saved files are tested |

### ID fields (approved table)

| Situation | ID selection field (`#selectID`) | currID (`#I`) |
|---|---|---|
| Box on this frame | its ID | its ID |
| ID selected, no box on this frame | the ID | empty |
| Deselected | empty | empty |

## Done or decided apart
| Item | Outcome |
|---|---|
| B1 tag intervals ([DEBT-311](../intent/debt.md)) | Not fixed. Both tag modes use the tags stored on the events (`chronoState.tagMode` is `'Tracks'`), not the separate Tags: "Tag" is shown (maintainer, after this correction), "UnlabeledTag" hidden ([DEBT-843](../intent/debt.md)) |
| B2 cache size ([DEBT-841](../intent/debt.md)) | Fixed |
| B3 bulk tag edits | They edit the separate Tags store: buttons hidden (DEBT-843), no redraw fix |
| Checkboxes "Show Individual Events", "Highlight events with parts", button "Show on Chrono" ([DEBT-840](../intent/debt.md)) | Hidden for now, may come back |
| Separate Tags feature | Legacy (DEBT-843). Other controls stay. Tag code is kept: it must come to work on the event tag fields |

Skipping cleanups that touch only the separate Tags was allowed. [read] None does: the sample filter (hence "No blue", ROI, Exclude rects)
applies to `ttags`, built from the event tag fields (`chrono/ChronoData.js:383`, `:419`; `overlay/Drawing.js:658`); ROI also filters the event
intervals (`chrono/ChronoData.js:361`); "Clean obsolete Events" deletes events by testing `obs.tag` against the exclude rects (`:779`).

## Not easy, left out

| Topic | Why |
|---|---|
| Overlay draws `chronoState.ttags` (Rfr5) | Moves a derived value and its owner |
| Tag filter texts read from the page when used (`ChronoData.js`, [DEBT-819](../intent/debt.md)) | Typed, unapplied text takes effect today; a stored value changes that |
| Direct `videoControl.refresh()`, `refreshChronogram()` calls; draws that start draws (Rfr7) | [ADR 0018](0018-dependency-cleanup.md) C and I, [Q55](../QUESTIONS.md#q55) |
| Dead listeners and publishers (Evt16, Evt17) | Waits for [Q53](../QUESTIONS.md#q53) |

## Tests
Targeted tests per step, full golden and browser suites after the last. Autocommit when only the expected changes appear.

## <a id='ez2-state'></a>Ez2: outcome
| Item | Content |
|---|---|
| Cause of the wait [ran] | In the default click mode, a click on the background only dropped the box highlight and kept the selection. With every widget reading the selection, the form would show, and Delete would delete, a box that was not highlighted |
| Decided ([Q57](../QUESTIONS.md#q57), choice a) | A plain click on the background deselects. After an Alt-drag pan the selected box is highlighted again |
| Where | `overlay/SelectedAnnotation.js` (`selectedAnnotation()`), read by the form, the selection buttons and the zoom view |
| Refresh log [ran] | Load, frame, bulk delete and CSV load gain one `updateSelectID`; create, delete and swap lose repeated `updateDeleteButton` |
| Differences | Boxes drawn as dots: form and zoom show the stored size and angle. The zoom box corners come from the video geometry (about 1 px). Delete is off during a Ctrl-drag |
| Existing bug fixed [ran] | After a background click, a click on the same box left Delete disabled |
| Not in this step | Swap, span editing, the timeline picker, visit control and key handlers still read the active box |
| Tests | `test_a13`, `test_a14` |

## Limits
The list comes from a search for writes and reads of the page, direct redraws and callers, not from a full reading of every file.
