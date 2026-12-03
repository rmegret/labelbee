# Refactor plan

Status legend: [ ] todo, [~] in progress, [x] done

Approach: **strangler**, one small slice at a time, the page working after every step
([ADR 0001](design/0001-strangler-migration.md)). Analysis and intent are frozen drafts used
as a map; they are not extended ahead of the work.

## Phase 0: Setup
- [x] Create branch `refactor`
- [x] CLAUDE.md + `refactor/` skeleton + shared `.claude/settings.json`

## Phase 1: Map (frozen)
Enough understanding to choose slices. Details are looked up just in time, only for the area
a slice touches. Nothing here is a prerequisite to keep growing.
- [x] Backend inventory -> `analysis/02-backend.md`
- [x] Frontend inventory, dependencies, global state -> `analysis/03`, `04`, `05`
- [x] Smells, risks and dead-code candidates -> `analysis/06-smells-and-risks.md` (unverified items are re-checked only when a slice touches them)
- [x] Architecture -> `analysis/01-architecture.md`
- [~] Intent drafts: `intent/capabilities.md`, `modules.md`, `cap-vs-mod.md`, `entities.md`, `invariants.md`, `decisions.md` (OQ-001..011 answered). Maintainer confirmation pending.
      `intent/behaviors/`, `debt.md`, `seams.md` are reference by ID only (a slice reads the entries it cites); not extended or restructured.
- [ ] Open duplicates in the module draft, to settle when a slice reaches them: see `intent/cap-vs-mod.md` section 3.

## Phase 2: Strangler foundation
Minimal, only what the first slices need.
- [x] Maintainer answers for the first slice: [Q2](analysis/07-questions-and-proposals.md#q2) (ES modules, same libs), [Q8](analysis/07-questions-and-proposals.md#q8) (synthetic fixtures), [Q11](analysis/07-questions-and-proposals.md#q11) (run tests; tooling under `refactor/tests/` only). Others are asked when a slice needs them.
- [x] Confirm [ADR 0001](design/0001-strangler-migration.md) (accepted 2026-11-18)
- [x] [`tests/CHECKLIST.md`](tests/CHECKLIST.md): manual browser checklist (smoke, store, loading, saving), automated by [`tests/browser/`](tests/browser/README.md) (55 tests, `pytest refactor/tests/browser`, [ADR 0006](design/0006-browser-tests.md))
- [ ] Backend tests: deferred (maintainer 2026-11-13). The old `tests/` stay as they are, broken ([finding F5](tests/browser/README.md)); they will be replaced by tests under `refactor/tests/` when the refactor stabilizes (login, `/api/v1/videos`, annotations round-trip, `/labelbee/gui` renders). Idea for then: a conftest that points `labelbee.settings.local_settings` at SQLite and a temp `LABELBEE_LOGDIR` before `create_app()`, no production change
- [x] Frontend runner for pure-logic golden tests: `node --test refactor/tests/golden/`

## Phase 3: Slices
One slice in flight. Each follows the six steps of ADR 0001, ends with the old code deleted,
and is its own commit series and review. The next slice is chosen after the previous merged.

- [x] **Pilot: annotation loading**, slice 1 (pure load codec), done and merged (branch `slice-annotation-load-codec`); browser checks pending ([tests/CHECKLIST.md](tests/CHECKLIST.md), section C). Chosen by the maintainer: it makes testing easier. The chain that turns a file or server payload into `Tracks`/`Tags`: format conversion and sanitising (CAP-702/703/704/707, load side), from `AnnotationIO.js`. Cut into two slices: (1) the pure parse/convert/sanitise functions (`AnnotationCodec` load side) with golden tests on synthetic fixtures; (2) the loaders (file, server) calling it (done as slice 3, after the save codec of slice 2). Proves the bridge, the Node runner and the delete step.
  - Slice 1 steps: (1) goldens `refactor/tests/golden/slice1/` [x]; (2) `annotation/AnnotationCodec.js` + `core/Notifier.js` + bridges [x]; (3) old definitions deleted from `AnnotationIO.js` [x]; (4) bug fix DEBT-710 (`Array.isArray`; `&&` style only) [x]; (5) record in PLAN and intent [x]. Manual browser checks: [tests/CHECKLIST.md](tests/CHECKLIST.md) C1-C6 (a v1 file saved as an array, C2, is the riskiest case).
  - Bridge entries that stay until `AnnotationIO.js` itself moves to modules (the loaders slice made its loaders promise pipelines but left them in that file): `window.sanitizeEvents`, `tagsAddFrames`, `db_to_json`, `flatjson_to_json`, `resultToObjects`, `tracks_csv_to_json`, `tags_csv_to_json`, `tags_csv_to_tagjson`, `tracks_tagged_csv_to_json` (`annotation/AnnotationCodecBridge.js`, all called from `AnnotationIO.js`); `window.logging` (`core/NotifierBridge.js`, until no classic script reads it).
  - Left for later: nothing; both items recorded here were fixed in slice 3 (DEBT-713 `setTags` key check, rest of DEBT-710).

- [x] **Slice 2: annotation save/export codec** (encode side of `AnnotationCodec`; chosen by the maintainer 2026-11-12), done and merged (branch `slice-annotation-save-codec`); browser checks pending ([tests/CHECKLIST.md](tests/CHECKLIST.md), section D). [ADR 0004](design/0004-slice-annotation-save-codec.md) is still proposed ([Q16](QUESTIONS.md#q16), [Q17](QUESTIONS.md#q17), [OQ-712](QUESTIONS.md#oq-712) answered). Moved `convertTracksToV1/V2`, `tracksToCSV`, `tracksToBBoxes`, `tracksToBBoxes2` out of `AnnotationIO.js`.
  - Steps: (1) goldens `refactor/tests/golden/slice2/` [x]; (2) add to `annotation/AnnotationCodec.js` + bridge wrappers [x]; (3) old definitions deleted from `AnnotationIO.js` [x]; (4) bug fixes, one commit each: DEBT-707 (`Object.assign({}, evt)`) and DEBT-706 (deep-cloned `info`/`videoinfo`, `history` always an array; saves of a session no longer accumulate in the history) [x]; (5) record in PLAN and intent [x]. Manual browser checks: [tests/CHECKLIST.md](tests/CHECKLIST.md) D1-D6 (save v2 and reload, after a CSV import too; export CSV and BBoxes; save to the server).
  - Bridge entries that stay until the callers move to modules (`saveEventsToFile`, `saveEventsToCSV`, `saveEventsToBBoxes`, `eventsToServer`): `window.tracksToCSV`, `tracksToBBoxes`, `tracksToBBoxes2`, and the zero-argument wrappers `window.convertTracksToV1` and `window.convertTracksToV2` that read the page globals `Tracks`, `TracksInfo`, `videoinfo` at call time (`annotation/AnnotationCodecBridge.js`).
  - Left for later: DEBT-727 (exports crash on an observation without `bool_acts`, no escaping), DEBT-708 (`saveEventsToFile` with an unknown format downloads "null"), `history` stays a string in memory after an import, unused `tracksToBBoxes` still moved with its sibling (DEBT-728).

- [x] **Slice 3: `AnnotationStore` and the annotation loaders** (chosen by the maintainer 2026-11-12), done and merged (branch `slice-annotation-loaders`); browser checks pending ([tests/CHECKLIST.md](tests/CHECKLIST.md), sections A-E). ADR 0005 is still proposed; [Q18](QUESTIONS.md#q18)-[Q23](QUESTIONS.md#q23) answered 2026-11-12. `AnnotationStore` owns the in-memory data only (`Tracks`, `TracksInfo`, `Tags`, `TagsInfo`, `tagsHaveDM`); the loaders and their promise logic stay in `AnnotationIO.js`; nothing was deleted.
  - Steps: (0) ADR 0005 and questions [x]; (1) goldens `refactor/tests/golden/slice3/` (72 cases) [x]; (2) `annotation/AnnotationStore.js` + `AnnotationStoreBridge.js`, `var Tracks/Tags` removed from `Model.js` [x]; (3) `setTracks`/`setTags`/`setEventsProp` write through the store, `decodeTags` in the codec, DM rule in the store [x]; (4) loaders as get/decode/apply promise pipelines in `AnnotationIO.js` [x]; (5) fixes, one commit each: DEBT-713, DEBT-733, DEBT-710 (rest), DEBT-722, then visible load errors ([Q23](QUESTIONS.md#q23)) [x]; (6) record [x]. Manual browser checks: [tests/CHECKLIST.md](tests/CHECKLIST.md) sections B (store and bridge), C (loading), D (saving), E (console).
  - Bridge entries that stay until their callers move to modules: the five accessors of `annotation/AnnotationStoreBridge.js`, one per legacy global, removed when no file reads the name any more (`window.AnnotationStore` stays). References still using them, `grep -w` per file, lines, comments included, so `~`:

    | Global | Files (~lines) |
    |---|---|
    | `Tracks` | `ChronoControl.js` 31, `Model.js` 28, `ZoomView.js` 16, `AnnotationIO.js` 13, `OverlayControl.js` 6, `SelectionControl.js` 4, `labelBee.js` 1 |
    | `Tags` | `ChronoControl.js` 19, `AnnotationIO.js` 15, `OverlayControl.js` 9, `ZoomView.js` 9, `Model.js` 4, `VideoList.js` 1, `SelectionControl.js` 1 |
    | `TracksInfo` | `AnnotationIO.js` 5 |
    | `TagsInfo` | none (written through the store) |
    | `tagsHaveDM` | `OverlayControl.js` 1 |

    Also `window.decodeTags` (`annotation/AnnotationCodecBridge.js`, called by `setTags`), added to the codec bridge entries listed for slices 1 and 2.
  - Left for later: store change events and a per-observation API (SEAM-701; the double refresh of DEBT-712 goes with it), `ttags`/`flatTags`/`allTagsID` to a `Derived` module (DEBT-736), DEBT-719 (`tagsFromServer` returns `undefined` for the dialog and empties the Tags on failure, [OQ-706](QUESTIONS.md#oq-706)), DEBT-734 (a v2 events file without `data` empties the model, [OQ-714](QUESTIONS.md#oq-714)), DEBT-715 (DM rule looks at one tag; a first frame without `tags` is rejected), DEBT-718 (`FromServerDialog.loadEvents` writes into a selector that matches nothing), `success` and `tags` implicit globals (DEBT-712), the rethrow after the alert leaves an extra "Uncaught (in promise)" console line, lineage `basedOn` semantics ([OQ-707](QUESTIONS.md#oq-707), now also set by `loadEventsFromServerByID`).

- [x] **Slice 4: the Events API, encapsulating the stored events** (done and merged, branch `slice-events-api`, merge commit `763afbb3`; 7b and 7c dropped, replaced by slice 5) (chosen by the maintainer 2026-11-13; direction in [DEC-007](intent/decisions.md)). [ADR 0007](design/0007-slice-events-api.md) proposed; [Q26](QUESTIONS.md#q26)-[Q29](QUESTIONS.md#q29) answered 2026-11-13. `annotation/Events.js`, one `events` instance, ~8 operations replacing 13 writers and ~25 reader sites; undo and change events are later slices, undo may break meanwhile. Steps: (0) tests for the six unseen writers + strict dirty-write allow-list [x] (`test_f_writers.py`, `--dirty-writes-strict`, 21 allowed writers; it found two more, `bakeTagFix` and the pick-frame closures); (1) `Events` + differential tests [x] (`annotation/Events.js`, `AnnotationStore.events`, `window.events`; `refactor/tests/golden/slice4/`, 13 tests; no call site changed); (2) `Model.js` functions become wrappers [x] (allow-list 21 -> 14, detector reports "through the API", `test_f7` rename); (3) writers outside `Model.js`: 3a the zoom deletes, the span writers, `bakeTagFix`, `augmentTrackWithTag`, the `cx`/`cy` refresh through `delete`/`update` [x] (allow-list 14 -> 2); 3b `deleteEvent` and `cleanObsoleteEvents` through `delete`, they now prune the emptied frame: a saved file no longer carries `[]` for it (`test_f8`, `test_f6`; allow-list empty) [x]; (4) readers by operation [x]: 4a get one observation (`events.get`/`has`: `deleteEvent`, `modifyCurrentObsSpan`, `getCoveredTags`, `getTag`, `augmentTrackWithTag`) [x], 4b observations of one frame (`events.getFrame(0)` in Pick Flower) [x] (reading `OverlayControl.js:1389` found unseen writers of `visit` in the Pick Flower tool: `test_f9` and 3 allow-list entries; the `VisitWidget` span writers `OverlayControl.js:553-571` too: `test_f10`, 2 more allow-list entries; all of them wait for slice 5, [ADR 0008](design/0008-field-ownership.md)), 4c iteration (`events.forEach` for 4 sites, the generator `events.observations()` for the 2 loops with `continue`: `updateFlatTracks`, `updateChronogramData`; `printTracks` is dead debug code, untested; `test_g1`) [x], 4d notes and info (`events.info`, `events.setInfo`: the notes box, `setEventsProp`, whose log line stays because the golden pins it) [x], 4e export (`events.toObject()`: CSV, BBoxes, the `convertTracksToV1/V2` wrappers) [x]; (5) retire the accessors: 5a `Tracks` and `TracksInfo` removed from the bridge, harness and tests read the store/`events` (page code already read neither) [x]; console-only debug globals `Tracks`, `TracksInfo` back as an option (`?debug_globals` / `installDebugGlobals()`, error when page code reads them, `annotation/DebugGlobals.js`; the Tags ones joined in 5b) [x]; 5b `Tags` and `tagsHaveDM` readers renamed to `AnnotationStore.getTags()` / `getTagsHaveDM()` ([Q26](QUESTIONS.md#q26); 34 lines in 6 files, mechanical), the accessors removed, the three names added to the debug installer; the harness and `test_b1` read the store; `test_g2` ("Delete FA Tags...") [x]; (6) private structure [x] (`events.tracks`, `AnnotationStore.getTracks()` and `getTracksInfo()` removed; `events.toObject()` is the one door, for the codec export and the console debug view; tests use it and `events.info`); the dirty-write detector is on in every browser test (strict by default), follows references shared with the events (`parts`/`visit` after a commit, the tag objects) and can be pasted into a live session (`test_i_detector`, `test_f12`; allow-list 7, then 6 after 7a: 4 for slice 5, 2 for the tag merge); (7) deep clone and commit keeping unknown fields: 7a `commit` keeps the other fields of the working copy, the `span` of a new visit (approved 2026-11-14; allow-list 7 -> 6) [x]; 7b deep copy of `visit`/`parts` and the Pick Flower writers through `events.update` with the working copy kept in sync, 7c undo keeps all fields: dropped, replaced by slice 5 ([ADR 0008](design/0008-field-ownership.md), [Q30](QUESTIONS.md#q30) answered 2026-11-14); 7d round-trip tests on the sample files, load/save/load and a commit of unchanged working copies (`refactor/tests/golden/slice4/roundtrip.test.js`, 10 tests) [x]; (8) record [x] (PLAN, SEAM-701, `modules.md` state table, DEBT-702, DEBT-712). 

- [x] **Slice 5: store-first editing and field ownership** (done and merged, branch `slice5-adr`, merge commit `011a3f84`) (maintainer decisions 2026-11-14, [Q30](QUESTIONS.md#q30)-[Q33](QUESTIONS.md#q33) answered). [ADR 0008](design/0008-field-ownership.md) accepted. The store is the source of truth for every discrete change; the working copy (`cloneObs`, `copyObs`, `storeObs`, `status`, `submit_bee`, `automatic_sub`, 18 commit call sites) goes; an editor reads with `events.get` and writes its unit with `events.update`, the fields that changed only; fabric keeps its own representation and commits on release; creation is immediate (defaults plus the geometry and `labels` of a source, no draft); `bool_acts` is derived from `labels`; `sanitizeEvents` takes a geometry policy; undo is deactivated until its own slice. Steps: (0) tests for the edit paths that have none [x] (`refactor/tests/browser/test_j_editors.py`, 12 tests, strict detector, no new writer found; they pin today's behavior, three assertions marked KNOWN flip with steps 4 and 6); (1) deactivate undo [x] (the Undo button disabled, `deleteEvent` without the clone and the push, `test_a7` checks that undo is off; the stack code stays until the undo slice); (2) `annotation/Labels.js` [x] (pure `normalize`, `toArray`, `toString`, `contains`, `has`, `bool_acts`, `update`; `LabelsBridge.js` keeps the legacy global names, `hasLabel` and `updateObsLabel` still write `labels = ""` on an observation without labels until the editors move; the codec calls `Labels.bool_acts` and `configure()` is gone; four dead helpers deleted: `addLabel`, `removeLabel`, `updateLabelArray`, `updateLabelsFromBool`, which called an undefined function; `refactor/tests/golden/slice5/labels.test.js`, 5 tests; goldens unchanged); (3) `sanitizeEvents` center policy (`xy` or `cxcy`, per source format, warning on disagreement) [x] (`sanitizeEvents(obj, {centerPolicy})`, default `"xy"`; `setTracks(obj, skipRefresh, options)` and the four CSV and database loaders pass `"cxcy"`; tolerance 0.0015, one warning per load with the count, an observation missing one of the sets is left as it is; the real sample files do not disagree; the synthetic fixtures do, so the slice 1 and slice 3 goldens were regenerated, diff limited to `cx`/`cy` and the warning logs; `refactor/tests/golden/slice5/center-policy.test.js`, 7 tests); (4) `bool_acts` derived [x] (`Labels.bool_acts(obs)`, exposed as the global namespace `Labels` by `LabelsBridge.js`; readers `activityString`, `updateChronogramData`, `tracksToCSV`, `tracksToBBoxes`, `tracksToBBoxes2`; the editor writers and the prediction copy removed, so a prediction no longer copies flags it then lost at the first save; `Observation`, `copyObs`, `Events.commit`, the CSV decoders and the loaders no longer carry it; the v1 export writes the derived value; goldens slice 1, 2 and 3 regenerated, the slice 2 fixtures give the flags through `labels`; the three `bool_acts` KNOWN assertions of `test_j_editors.py` reduced to one, creation copying `labels`, step 6; DEBT-701 fixed, DEBT-727 partly); (5) editors one concern per commit: `parts` [x] (`selectedKey()` in `SelectionControl.js`, `{frame, id}` of a stored selection or null; `ZoomOverlay.syncToTracks` writes `parts` alone with `events.update`, the working copy follows until step 6, a rectangle not in the store yet keeps the old path; `test_j12` pins `selectedKey()`), `wrongid` [x] (`annotation/WrongId.js` pure: `wrongidToggled`, `newidTyped`, `alternateTagChosen`, `tagRotated` return the changed `newid`, `fix`, `labels`; `storeUnit(rect, fields)` in `SelectionControl.js` is the one applier, now also used by `parts`; the four writers (label toggle, newid box, alternate tag click, tag rotation) call it; they no longer write the form notes with the unit; `slice5/wrongid.test.js`, 8 tests, `test_j7b`; DEBT-740 recorded, then fixed in its own commit: `tagRotated` starts from a zero angle, `test_j7c`), `labels` [x] (the label buttons and the labels text write `{labels}` alone through `storeUnit`, with `Labels.update` and `Labels.clean`; `setLabels` and `updateObsLabel` are gone, `hasLabel` is `Labels.has` and no longer writes `labels = ""` when reading; a label edit no longer carries the form notes, `test_j5b`), `notes` [x] (the Enter key in the notes box stores `{notes}` alone through `storeUnit`; `updateRectObsActivity` is gone, `updateObsActivityFromForm` stays for creation until step 6; `test_j6`), `geometry` [x] (`rectToGeometry(rect)` in `OverlayControl.js` is the fabric adapter, returns `{x, y, width, height, angle, cx, cy}` (only `cx`, `cy` and the derived `x`, `y` in dot mode) and writes nothing; while dragging it feeds the working copy through `updateRectObsGeometry`; on `modified` `storeUnit` stores the unit with `events.update`; `test_j8`-`test_j11` pin move, resize, rotate and dot mode; no tolerance added, a release always stores); (6) creation and removal of the working copy, in sub-steps: `creation` [x] (`newObservation(id, videoRect, angle, source)` in `OverlayControl.js`: defaults, the geometry with a derived center, and from the source its whole `labels` only; `addRect(... "new" ...)` calls it, the three prediction calls pass the source observation; `updateObsActivityFromForm` is gone, a new observation no longer takes the notes shown in the form; the last KNOWN assertion of `test_j2` flipped; covered by `test_j1`-`test_j3`), `readers` [x] (no copy to read: a rectangle of a stored observation holds the stored object, `addRectFromObs` no longer clones and `submit_bee` re-points `rect.obs` to the stored object; `storeUnit` writes the working copy only for a rectangle not in the store; a drag moves the fabric rectangle alone, the geometry is stored on release, `rect.dragging` keeps `refreshRectFromObs` from putting it back; `test_j8b`), `removal` [x] (creation is immediate: `createRect` commits with `events.commit` and builds the rectangle from the stored object, an id already on the frame becomes the next free integer; the only rectangle outside the store is the draft of a ctrl-drag, `rect.draft` replaces `status`, `submitDraft(rect)` replaces `submit_bee`; the two angle buttons store `{angle}` through `storeUnit`; `cloneObs`, `copyObs`, `storeObs`, `submit_bee`, `automatic_sub`, `addRect` gone, `updateObsActivityFromForm` was already; `COMMIT_FIELDS` stays with `Events.commit`, which creation and the visit use; `test_j10b`, `test_i3` renamed, the slice 4 roundtrip golden carries its own clone) [x]; (7) the visit module out of `OverlayControl.js` [x] (`VisitControl.js`, loaded after `OverlayControl.js`: `VisitWidget` and Pick Flower moved as they were; `setSpanFrame` stores the whole `span` with `events.update`, Pick Flower stores the whole `visit` with `events.update` on a click or "No visit"; opening Pick Flower no longer writes `visit: {}`; the four visit entries leave the dirty-write allow-list, 6 -> 2, the two left are the tag merge's; `test_f9` checks that opening writes nothing; `VisitWidget.prototype.open`, dead code that could not run, moved untouched); (8) record [x] (`intent/modules.md` state table row of the stored events; DEBT-701 and DEBT-727 already recorded at step 4, DEBT-702 fixed, DEBT-739 status: policy, release store, creation and the end of the `updateChronogramData` recompute done (`events.checkValid` warns instead, `logging.store` and `logging.storeCheckValid` in `core/Notifier.js` log the store operations), the double storage remains; the selection form shows the real X, Y, Center X, Center Y (`test_j8c`); DEBT-740 fixed at step 5; ADR 0008 merged into `refactor` with the slice). Later slices, each its own: change events and fine-grained reactivity, the selection store, undo, the reorganization around `cx`/`cy`, the tag merge.

- [x] **Off plan: CSV loading debuggability and chronogram spans** (maintainer, 2026-11-16: wanted more visibility on the internals and easier manual tests; not a slice, no ADR; branch `csv-loading-debugability`, merged as `8e5a5378`, then goldens added). Behavior added, nothing moved or deleted.
  - `annotation/CsvSchemas.js` (+ `CsvSchemasBridge.js`): one schema per CSV type from the file suffix (longest wins) and the header columns. The `/data` dialog shows a badge per file, a filter by type, and on click a header validation plus the table "LabelBee field | CSV columns | conversion". Load runs the detected loader, refuses on missing columns, asks for confirmation when suffix and columns disagree; opt-in for the dialog, the video picker is unchanged.
  - New loaders in `annotation/AnnotationCodec.js` (called from `AnnotationIO.js`): `events_csv_to_json` (`*.events.csv`, `*.events_tagged.csv`: start and end observation per track, id `T<track_id>`, whole-track `span`, partial tag) and `detections_csv_to_json` (`*.detections.csv`: one observation per detection, parts from the visible keypoints). The events loader applies the `"cxcy"` center policy, the detections loader `"xy"` (its source is the top-left box); both are exposed through `AnnotationCodecBridge.js`.
  - `annotation/EventTree.js` (+ bridge): collapsible tree of the selected event in the Events info tab, rendered only while the tab is visible. `OverlayControl.js` skips tags without a center in the tag trajectory (logged by `logging.tagMissCenter`). `ChronoControl.js`: "Show spans" draws `obs.span` as a bar behind the intervals.
  - Tests: browser `refactor/tests/browser/test_k_csv_dialog_and_tree.py` (9 tests); golden `refactor/tests/golden/csvschemas/` (schemas on the real sample files) and `refactor/tests/golden/csvloaders/` (the two loaders, 9 tests with hand-written expectations: there is no old implementation to pin from).
  - Left for later: the two loaders have no `sanitizeEvents` / `setTracks` round-trip test; the dialog flow is in no `CHECKLIST.md` section; DEBT-725/726 (CSV loaders: error handling, near-identical converters) were not touched.

- [~] **Slice 6: refresh by notification, one ordered `Refresher`** (maintainer 2026-11-16; branch `slice6-refresh-logic`). [ADR 0009](design/0009-slice-refresh-logic.md) proposed; [Q34](QUESTIONS.md#q34)-[Q36](QUESTIONS.md#q36) answered 2026-11-16. Sync and coarse notifications from `events`, one ordered subscriber, `events.batch` for loops, a refresh log (`logging.refresh`) as debugging tool and test oracle, selection included, tags / frame / filters left explicit. Performance baseline measured before any migration, budget: no scenario with more refreshes or more time. Steps:
  - (0) refresh log, baseline and count test [x] (`refreshLog` in `core/Notifier.js`; every entry point of the refresh logged, the store commands and 23 view functions wrapped in one list, `core/RefreshInstrumentBridge.js`, nesting and durations recorded; `test_l_refresh.py` pins the nested sequence of 13 scenarios in `refresh_baseline.json`; baseline in the ADR: whole refreshes run twice in the label button, tag rotation and the server / CSV loaders, `drawChrono` redraws the chronogram twice, `updateChronoData` is the cost that scales (60 ms per call at 18000 observations), `videoControl.refresh` runs the selection chain up to twice)
  - (1) every call site read, coupling table [x] (169 calls of the 13 entry points, 102 across files; 57 `refreshChronogram` and 27 `videoControl.refresh` sites classified; table in ADR section 5, graph `design/0009-refresh-coupling.svg`, regenerated by `design/0009-refresh-coupling*.js`; no code change)
  - (2) `subscribe`, `batch`, `Refresher` [x] (`Events.subscribe` / `batch`; `annotation/Refresher.js` + `RefresherBridge.js` give `window.refresher`, not attached yet; 11 golden tests in `golden/slice6/`, browser test `test_l15`; the 13 pinned sequences unchanged)
  - (3) `augmentTrackWithTag` out of the refresh [x] (call removed from `updateChronoData`, the function stays as a console one-shot, [Q34](QUESTIONS.md#q34); a tags file no longer attaches its tags to the observations by itself: `test_a10`, `test_f12`, `test_i4` call it by hand, `test_a10` asserts the refresh leaves the store alone; the 13 pinned sequences unchanged)
  - (4a) ADR amendment, explicit `refresh.*` [x] (decision of 2026-11-17)
  - (4b) DEBT-825 [x] (span written at mode entry)
  - (4c) `refresh.*` module [x] (`window.refresh` replaces the unattached `Refresher`, plus an audit)
  - (4d) `storeUnit` and its 10 callers call `refresh.*` [x] (label edit at 18000 observations 142 to 88 ms)
  - (4e) other writers, one file per commit:
    - `OverlayControl.js` [x] (swap, span, ctrl-drag, predict create)
    - `SelectionControl.js` [x] (swap, delete, span buttons; undo left)
    - `VisitControl.js` [x] (new visit, span start/end)
    - `ZoomView.js` [x] (delete FA / wrong-id events, show-parts toggle; tag-store helpers left, DEBT-826)
    - `labelBee.js` [x] (ID field change, Ctrl+R)
    - `ChronoControl.js` [x] (clean obsolete events; the other calls follow chrono view settings, not store writes)
    - `AnnotationIO.js`: no writer of its own, its loaders are step 5
  - (5) load: one refresh [x] (the 7 loaders no longer refresh after `setTracks`/`setTags`; Q36)
  - (6) selection: `selection` owns id and key, `refresh.selection()` only reads it (ADR 0009 section 0b) [x] (6a-6i)
    - (6a) ADR amendment 0b, [Q37](QUESTIONS.md#q37) answered [x] (selection model owns `defaultSelectedBee`)
    - (6b) `SelectionModel` + bridge + tests; `getId`/`getKey`/`changeFrame` replace `defaultSelectedBee`, `selectedKey()` [x] (same refreshes)
    - (6c) `refresh.selection()` once per writer and rebuild; four jQuery triggers deleted [x] (select chain 2x to 1x)
    - (6d) active rect accessors: `getActiveRect`, `getActiveRectID`, `setActiveRect` in `OverlayControl`, two globals deleted [x] (rename only, baseline unchanged)
    - (6e) `selectBeeByID` becomes `setActiveRectID`; `refresh.selection()` = `activateSelection` [x] (baseline unchanged)
    - (6f) `selectionChanged` becomes `refreshFromSelection` [x] (rename only, baseline unchanged)
    - (6g) `lastSelected`, `previouslySelected` become `lastActiveRect`, `previousActiveRect` [x] (rename only, baseline unchanged)
    - (6h) `getCurrentID` replaced by `selection.getId()` [x] (rename only, baseline unchanged)
    - (6i) `axes.selectId`, `selectedID` become `highlightId`, `highlightedID` [x] (rename only, baseline unchanged)
  - (7) record [x] (diagram redone, DEBT-829 to DEBT-837, SEAM-701, modules, ADR section 8)
  - (8) follow-ups [ ] (DEBT-830, 832, 836, 837, 839; shorten the entries of steps 0 to 3 above)
  
- [x] **Slice 7: GUI layout** (maintainer, 2026-11-17: improve the appearance of the page; interactive, no ADR; branch `slice7-gui-layout`, parallel to slice 6; touches the HTML layout, CSS and GUI-only JS, not the core code). GUI-only JS goes under `labelbee/static/labelbee/js/layout/`, apart from the core features.
  - Step 1: splitter between the video+chronogram pane (`#pane-main`) and the sidebar (`#pane-side`), replacing the two-cell `main-table` by a flex `#main-split` (`labelbee_page.html`, `custom.css`; `layout/SplitLayout.js`). Sidebar default 360px, min 220px; the main pane keeps 400px and scrolls beyond (content min-width 400px); drag, double-click for the default, arrow keys on the focused splitter, collapse button; width and collapsed state kept in `localStorage`; fires `resize` so the canvases and chronogram refit. A `<div>` of the left cell that the old `</td>` closed implicitly is now closed explicitly.
  - Step 2: independent scrolling. `.container.main` fills the space below the navbar (`top: 53px`, `bottom: 0`, `overflow: hidden`, `custom.css`), `#main-split` is 100% of it, so the page itself never scrolls and `#pane-main` and `#pane-side` each scroll on their own. The fullscreen rule of `.container.main` loses its `overflow: scroll` (empty scrollbars).
  - Step 3: navbar and phone width. The navbar is a top bar: burger + logo + name (`#menu-trigger`, always shown) open `#main-menu` (user and log in/out, i.e. the existing `#whoami` filled by `whoami()`, and Quit; `layout/NavMenu.js`); at the right, a fullscreen icon and the sidebar show/hide icon (`#sidebar-toggle`, moved off the splitter). Main pane content minimum 400 -> 300px; below ~530px of width the sidebar is an overlay, closed by default, dismissed by a tap on the main pane (`layout/SplitLayout.js`, class `narrow`); at 360px the main pane is 340px wide with no horizontal scroll. The old `navbar-collapse` and the hidden `#fullscreen` input are gone.
  - Step 4: polish. Sidebar icon: two rects, the main pane in grey and the sidebar in an accent color; open = highlighted button and filled sidebar rect, closed = plain button and dashed outline. `.container.main` has no padding (the 15px of `.container` and the 10px of `.main` are gone). The closed sidebar is a 14px strip (the splitter); a click or Enter on it opens the sidebar, on desktop and phone. The `.block-content` inside the `#chronoTab` header collapsing with the block was done by the maintainer in the working tree (template and CSS), not by this job.
  - Step 5: vertical/horizontal layout button (`#layout-toggle`, left of fullscreen). Vertical = chronogram below the video (as before). Horizontal = `#left-side` (video and controls) | `#splitter2` | `#pane-chrono`; `js/layout/ChronoLayout.js` moves `#chronoTab` into `#pane-chrono` (same element, not cloned), with a draggable splitter (double-click: half and half, arrow keys), min widths 300/200px, choice and width kept in `localStorage`. In horizontal mode the chronogram fills its pane (the splitter sets its width, the inline width of the W buttons is overridden by CSS).
  - Step 6: panels and fit buttons. `#pane-chrono` is a `.sortable` connected to the others, so `.block` panels can be dragged into it. `DEFAULT_PANELS` in `ChronoLayout.js` (`#focusIntervalTab`, `#selectedTab`, `#eventsTab`, with their `<id>BR` line breaks) move above the chronogram in horizontal mode and go back to their place (kept by a comment-node marker) in vertical mode; panels the user dropped in the chrono pane then land just above the chronogram (drops are not persisted). New `js/layout/FitControls.js`: a "Fit" button in the chronogram Size panel (chronogram uses all the width of its pane) and an "Expand to Fit" button at the top-right of the video (`#video-fit-button`, video uses the pane width, same aspect ratio).
  - Step 7: Video panel settings dialog. A gear button after the Video header opens a non-modal dialog (`js/layout/VideoSettings.js`, markup `#dialog-video-settings`) with one section per concern: Cache (Use Cache, cache status, Preload, Cancel, Reset), Video Display (Fixed Aspect), Toolbar (checkboxes to hide the Backward play button and the Speed field; frame steps of the Previous/Next second and minute buttons, default 20 and 200). The moved buttons keep their ids/classes, so the core code is unchanged. The step buttons now call `videoControl.rewind/forward(videoToolbar.stepSecond|stepMinute)` (global `videoToolbar`, defined in `VideoSettings.js`); the toolbar settings are kept in `localStorage`. Also recorded: `#alerttextblock` ("Messages") is written by `printMessage()` (`labelBee.js`) and directly by the swap-ID dialog (`SelectionControl.js`) and the Timeline frame crops (`OverlayControl.js`); `refactor/tests/browser/test_a_smoke.py` clicks the SWAP/CONFIRM buttons inside it.
  - Step 8: the "Features" panel (`#features`, show/hide menu tabs) becomes a subpanel at the top of "Options" (`#parameters`), same ids and handlers; `show_tabs` in `refactor/tests/browser/test_f_writers.py` opens Options first.
  - Step 9: row breaks of the panels as an attribute instead of `<id>BR` divs. The six BR divs of the main `.sortable` (`timelineBR`, `focusIntervalTabBR`, `selectedTabBR`, `eventsTabBR`, `filterTabBR`, `chronoTabBR`) are replaced by `data-newrow="true|false"` on their panel (initial value = old BR visible/hidden). CSS: `.sortable > .block {float:left}`, `[data-newrow="true"] {clear:left}`, so the break travels with the panel and a panel dropped just above the chronogram can no longer push it to the right. New `js/layout/PanelRows.js` sets the flag on the jQuery UI placeholder while dragging (after the hovered panel: lower half = new row, upper half = beside; before it: takes its row start) and the dropped panel keeps it; `forcePlaceholderSize` added to the sortable in `labelBee.js` so the placeholder shows the landing spot. The Features checkboxes only show/hide the panel now; `ChronoLayout.js` no longer groups panels with a BR (comment-node marker instead of `#chronoTabBR`). Not stored (fresh layout on reload). Left as is: `pickframetabBR`, `pickflowertabBR` (outside any `.sortable`). Side effect: a panel shown through Features used to get a line break (its BR was shown too), now it keeps its initial flag.

- [x] **Slice 8: modularization of the remaining classic scripts** (maintainer, 2026-11-20; branch `slice8-modularization`; [ADR 0015](design/0015-slice-modularization.md) accepted, [Q38](QUESTIONS.md#q38) answered 2026-11-20). Native ES modules, `OverlayControl.js` one module over `overlay/*.js`, one `labelbeeBridge.js` (a `window.labelbee` namespace is left to the final globals cleanup).
  - (0) ADR and question [x] (plan only, no code)
  - (1) globals inventory generator [x] (438 globals, 335 file-private; 105 implicit globals; 12 cross-file state writes)
  - (2) `labelbeeBridge.js` skeleton, bridges folded in [x] one module tag; five trivial bridges folded, five wiring bridges imported
  - (3) pure helpers [x] `Model.js` to `annotation/Model.js`; `url_for`, `htmlCheckmark`, `pathJoin` to `core/Utils.js`
  - (4) store writes of the selection [x] `deleteEvent`, `storeUnit`, `submitDraft` to `annotation/EditActions.js`; `getIdsInFocus` to `Model.js`
  - (5) video data [x] `VideoCache`, `HoverControl`, `videoinfo` state to `video/`; the `VideoManager` data half waits for step 9
  - (5b) `videoinfo` global removed [x] classic scripts call `getVideoInfo()`/`setVideoInfoObject()` through the bridge
  - (6a) saves and exports [x] `annotation/FileExport.js` over `annotation/Export.js`
  - (6b) loaders, server IO [x] `annotation/Load.js`, `annotation/ServerIO.js`; goldens extract from them
  - (6c) loaders split by role [x] Load, FileImport, ServerIO, `core/Alerts.js`
  - (6d) `loadTags`/`loadTracks` cleanup [x] `decodeTags` rejects malformed, no rollback, `refresh.chrono()` then `refresh.frame()`
  - (7a) `ChronoAxes` as a module [x] `chrono/ChronoAxes.js`, four implicit globals declared
  - (7b) legacy activities deleted [x] `ChronoControlActivitiesLegacy.js` and `legacyActivities` toggle gone
  - (7c) chrono state, options and view handles regrouped [x] `chronoState`, `chrono.config.*`, `chrono.axes`
  - (7d) `ChronoControlInteraction.js` as a module [x] `chrono/ChronoControlInteraction.js`, 14 names exported
  - (8a) leaked locals declared [x] five implicit globals of `ChronoControl.js` made local
  - (8b) ChronoControl.js as a module [x] chrono/ChronoControl.js, 38 names exported, instrumentation inside
  - (8b2) `installGlobals` helper in the bridge [x] chrono names installed by explicit lists
  - (8c) static imports [x] three `import()` of the chrono modules replaced
  - (8d) chrono regrouped in five modules:
    - (8d1) utils, data, `Chrono.js` [x] two modules cut out, ChronoControl.js renamed
    - (8d2) render [x] `chrono/ChronoRender.js`, 9 instrumented rebindings moved with it
    - (8d3) controls [x] `chrono/ChronoControls.js`; `Chrono.js` keeps `Chronogram`, `initChrono`
  - (9a) `VideoList.js` as module [x] `video/VideoList.js`, five implicit globals declared
  - (9b) `VisitControl.js` as module [x] now `form/VisitControl.js`, `default_id` declared
  - (9c) `SelectionControl.js` split [x] `form/Form.js` (GUI) and `SelectionControl.js`; refresh entry points instrumented
  - (10a) `VideoControl.js` as module [x] `video/VideoControl.js`, imports its video modules, `videoCache` debug-only
  - (11a) `OverlayControl.js` analysis [x] table in ADR: delegation to registered helpers, `overlay/` folder; Q39-Q42 answered
  - (11b1) `tagMode` and `getTag` [x] to `ChronoData.js` and `SelectionControl.js`; ID prediction, `newObservation` stay
  - (11b2) `overlay/TimelinePicker.js` [x] pick-frame mode, Pick Flower and `overlay.modes` registry
  - (11b3a) angle buttons [x] to `form/Form.js`; "Disable Angle" toggle stays for the options
  - (11b3b) tag filters [x] to `chrono/ChronoData.js` (`chronoFilter`, `refreshTagsParameters`)
  - (11b3b2) track window [x] to `ChronoControlInteraction.js`, state `chrono.config.trackWindow`
  - (11b3c) ROI and exclude rects [x], state in `chrono.config`, filters in `ChronoData.js`, handlers in `ChronoControlInteraction.js`
  - (11b3d) `overlay/OverlayOptions.js` [x], `overlay.opts` class owns display options, angle switch, show flags, tag marker
  - (11c1) overlay as a module [x], `overlay/Overlay.js`, 11 functions exported, the rest module-local
  - (11c2) ID prediction class `IdPredictor` in `Overlay.js` [x], `overlay.idPredictor`, 7 call sites
  - (11c3) rectangles to `overlay/BeeRect.js` [x], 10 functions, `fabric.BeeRect`
  - (11c4) drawing to `overlay/Drawing.js` [x], ~865 lines, 7 exports
  - (11c5) mouse and fabric events to `overlay/Mouse.js` [x], ~720 lines, `overlay.canvasTransform`
  - (11t) parallel browser tests [x], pytest-xdist `-n 8`, full suite 224 s to 30 s; `test_f6` fixed
  - (11c6) canvas size and transform to `overlay/Transform.js` [x], `canvasMethods` mixin, state on `overlay`
  - (10b) `ZoomView.js` as module [x] now `zoom/ZoomView.js`, implicit globals declared, `refreshZoom` instrumented
  - (12) `labelBee.js` as module [x] entry, `init` and 5 functions installed by the bridge, dead globals cut
  - (12b) `layout/` scripts as modules [x] seven `initX` called by the bridge, tags leave the page
  - (12c) `AnnotationIO.js` as module [x] dialogs and login, 9 functions installed by the bridge
  - (13a) erase, server-load commands, events notes [x] to `Load.js`, `ServerIO.js`, new `form/EventsNotes.js`
  - (13b) login [x] `session/Login.js` owns user state and buttons; no login global left
  - (13c) dialogs [x] four dialogs in new `dialogs/`, one file each; `FilePickerFromServerDialog` off `window`
  - (13d) `initAnnotationIO` removed [x] `AnnotationIO.js` deleted; dead code cut in its own commit
  - (13e) `annotation/` review [x] analysis/08 and ADR 0016 (layers annotation, codecs, io, commands)
  - (14) annotation layers reorg per [ADR 0016](design/0016-annotation-layers.md) (revised 2026-11-24), one commit each:
    - (14a) dead code of `ServerIO.js` cut [x] `loadEventsFromFile0` and two dead blocks gone
    - (14b) `EventTree.js` to `form/` [x] moved unchanged, one import path fixed
    - (14c) AJAX error helpers to `core/Alerts.js` [x] `typesetAjaxError`, `showAjaxError` moved unchanged; bridge installs them from `Alerts`
    - (14d) `io/ServerIO.js` (requests), `io/LocalFile.js` (read, download) [x] `io/LocalFile.js`, `io/ServerIO.js` split off; POST now a Promise
    - (14e) `codecs/`: `AnnotationCodec`, `Export`, `CsvSchemas` [x] three codec files moved to `codecs/`, importers and harness repointed
    - (14f) `Load.js` split: `codecs/Decode.js`, `commands/Load.js` [x] `Load.js` split into `codecs/Decode.js` (pure) and `commands/Load.js` (apply)
    - (14g) events lineage in the store, replaces `basedOn` [x] store keeps `getBasedOn()` `{source, id, retrievedOn}`; non-server loads and erase reset it
    - (14h) server commands, dialogs import them [x] save, load by id, tags, CSV/URL are commands/; the dialog uses them
    - (14i) `commands/LoadFromFile.js`, `commands/SaveToFile.js` [x] `FileImport`/`FileExport` renamed to `commands/LoadFromFile.js`, `SaveToFile.js`
    - (14j) `EditActions.js` to `commands/` [x] `EditActions.js` moved to `commands/`
  - (15) user feedback interface [x] notification center and history; message box removed ([ADR 0021](design/0021-notification-center.md))
  - (16a) globals listed and classified [x] 233 names, 127 necessary, 106 spurious (analysis/09)
  - (16b) no-reader globals not installed [x] 16 names off the bridge, `change_id_force` made local
  - (16c) readers import instead of reading globals [x] window 233 to 175 names; 9 spurious left, 4 need the Refresh design
  - (16d) tests by import, `debug_modules()` [x] window 175 to 116 names
  - (16e) state gets an owner module [x] five names off window ([ADR 0017](design/0017-globals-reduction.md))
  - (16f) modules own the refresh functions [x] `chrono` methods, `labelForm.update`, `refresh.chronoHeight`
  - (16g) other non-handler globals off window [x] only debug ones left, 103 globals
  - (16h) handler functions in short namespaces [x] 42 globals; map in 0017-handler-name-map.md
  - (16i) page singletons reached by import [x] live bindings from `core/PageObjects.js`
  - (16j) inline page scripts into modules [x] no inline scripts left; `window` 42 → 34 names
  - (16k) table, new-global guard test, docs [x] 34 names listed; guard test added
  - (17) record [x] layer figures, globals table, layer notes and reference docs updated
  - (18) dependency cleanup [x] 18c only: server video list moved to dialogs/ ([ADR 0018](design/0018-dependency-cleanup.md))
  - (19) easy cleanups, views follow state [x] ([ADR 0019](design/0019-easy-cleanups.md))
  - (20) dev webapp data folders [x] links followed only into allowed folders ([ADR 0020](design/0020-dev-webapp-data-roots.md))
  - (21) tag seek, two-column shortcuts, chronogram Center [x] DEBT-846, DEBT-847, `test_a20`-`a22`
  - (22) ID editing, requested changes [x] taken-ID policy and wrongID dialog ([ADR 0022](design/0022-id-conflict-policy-wrongid-dialog.md))
  - (23) phones and narrow layout [x] Done key, long press creates a box, sidebar covers handles
  - (24) quick fixes [x] blank or taken ID refused (DEBT-844), listing errors shown, C13 runs
  - (25) review fixes [x] default safe; failed edits stay consistent; tap position; smallest ID
- [~] **Slice 9: video frame path and derived data** (maintainer, 2026-11-30; [ADR 0023](design/0023-slice-video-frame-path.md) proposed; [Q63](QUESTIONS.md#q63)-[Q72](QUESTIONS.md#q72) answered). Steps:
  - [x] analysis: [14](analysis/14-video-frame-path.md), frame states and derived data mapped.
  - [x] 9a measure: time marks, timing script, [baseline](analysis/14-video-frame-path.md#baseline).
  - [x] 9b pin: tests added; Vid17 found; label pass dominates derived timing.
  - [x] 9c fixes: Vid1, Vid4, Vid7, Vid10, Vid17 and first-frame decode fixed.
  - [x] 9d derive: pure stages in `derive/`; `ChronoData.js` owns the result.
  - [x] 9e single result: the redraw no longer recomputes tag intervals.
  - [x] 9f derive speed: labels by ID; pass up to ~6x faster.
  - [x] 9g frame states and play flows; preview video removed: Ctrl+Space is pipelined.
  - [x] 9h present callback: cached pictures cannot mix with overlays.
  - [x] 9i page fields: none in drivers; video session file.
  - [x] 9j drivers behind `VideoControl`; native play reports the presented frames.
  - [x] 9k speed: no `Image.decode()`; the cache decodes one frame ahead.
  - [x] 9l two-buffer mode on the live video, with a switch (off).
  - [x] 9m a run of arrow steps draws frames on the way.
  - [x] 9n fields for frames prepared and waiting delay; second Two Buffers button.
  - [x] 9o frame views in `core/FrameViews.js`, run by refresh; `VideoControl` only signals; one `drawCurrent`.
  - [x] 9p `refresh.frame()` runs one step per view; panels out of `hardRefresh`; `currentFrameReady`.
  - [x] 9q option "Snapshot": live frame copied to one video-size canvas at present; default off; timings and memory measured.
  - [x] 9r wait for a late frame shown by `refresh.waiting()`; `VideoCanvas.snapshot()` and `snapshotIfOn()`.
  - [x] 9s dead `nextSeekFocusWindow` and `gotoEvent_seekCB` deleted.
  - [x] 9t time mark `presented` between `ready` and `drawn`.
  - [x] 9u design of the request contract and `VideoPlay` (ADR 0023 Decision 5).
  - [x] 9v `VideoCache.request` display option: replaces the queued display request, answered `null`.
  - [x] 9v2 hover shows the frames on the way: display requests, answers newer than the last shown.
  - [x] 9w live video answers `request` (one active, one queued, `force`); a seek pauses the play; `loadStep` out.
  - [x] 9w2 `force` for the cache; an answer is shown if not `null` and of the same video; `stepRun` and `stride` out.
  - [x] 9x `VideoPlay`: one paced request loop for every-frame, backward and cache play; segment, `repeat`.
  - [x] 9y native forward play started by `VideoPlay`; presented frames reach `onPlayFrame`.
  - [x] 9z the driver no longer uses the `VideoFrame` callback; frames come from `request()` or `playFrame`.
  - [x] 9aa one `frameAt(mediaTime)` in `VideoCanvas` for the frames of the rVFC reports.
  - [x] 9ab `VideoCanvas` owns frame/time conversion, time text and play: no `VideoFrame` object.
  - [x] 9ac the page no longer loads `VideoFrame.js` (the file stays).
  - [x] 9ad video settings by topic (source, live, cache, loading); the Video panel shows the play/seek speed.

Backlog, unordered, not commitments (module names from `intent/modules.md`):

| Area | Candidate slices |
|---|---|
| Pure logic | `tag-image` (tag functions of `ZoomView.js`), `IdPrediction`, `derive/*` (read-only parts) |
| Shared state | `AnnotationStore` with a change event, then route the writers through it; `SelectionModel`, `UndoStack` |
| Wiring | `KeyMap` (DEC-005), replace inline `onclick` by one dispatcher |
| Large files | `OverlayControl.js` and `AnnotationIO.js` split by module, one piece per slice |
| Cycle | `VideoControl` emitting events instead of calling the overlay |
| Backend hygiene | independent small steps: dead `database/*/model.py`, one auth decorator, truthful `tox.ini`/README |

- [x] **Off plan: Ctrl+hover preview toggle** (maintainer, 2026-11-18; branch `chrono-preview-toggle`): Options/Chronogram checkbox binds or unbinds the dormant preview, off by default.

- [x] **Off plan: HoverControl** ([ADR 0010](design/0010-hover-control.md); maintainer, 2026-11-18): hover preview of an uncached frame now refreshes when it arrives, only if still hovered.
- [x] **Off plan: ChronoDragControl** ([ADR 0011](design/0011-chrono-drag-control.md); maintainer, 2026-11-18): Drag button with Ignore / Pan View / Preview Frame modes. Drag button picks Pan View (default) / Preview Frame / Ignore; replaces the Ctrl+hover checkbox.
- [x] **Off plan: VideoCacheStatus** ([ADR 0012](design/0012-video-cache-status.md); maintainer, 2026-11-19): Options/Chronogram option draws loaded/pending cache runs under the frame axis.
- [x] **Off plan: VideoCache priority queue** ([ADR 0013](design/0013-video-cache-priority-queue.md); maintainer, 2026-11-19): hover and display requests jump the queue; cancel and failed decodes settle their promises.
- [x] **Off plan: VideoCache first query**: `seekWithCallback` registers its frame callback right before the seek, so the first query answers.
- [x] **Off plan: VideoKeyframes** ([ADR 0014](design/0014-video-keyframes-preview.md); maintainer, 2026-11-19): packets sidecar gives keyframes, Drag option previews keyframes only, perf script.
- [x] **Off plan: chrono view window and touch** (maintainer, 2026-11-19): Z+/Z-/shift work again (DEBT-304); Android pan/pinch no longer lost (touch-action, selected-id rect).
- [x] **Off plan: server file picker layout** (maintainer, 2026-11-30; branch `filepicker-height`): fits the window; 50% preview split; name filter; short previews; video labels, Video only, Info.

## Not planned for now
Specs per feature, behavior-level characterization of everything, traceability matrix, a
reworked smell/risk register, full Playwright coverage, splitting analysis files to a size
budget. They can be revisited when a slice needs them.

## Decisions log
- [ADR 0001](design/0001-strangler-migration.md): strangler migration (accepted 2026-11-18)
- [ADR 0003](design/0003-notifier.md): `core/Notifier.js`, shared alert/log module (proposed)
- [ADR 0004](design/0004-slice-annotation-save-codec.md): slice 2, annotation save/export codec (proposed)
- [ADR 0005](design/0005-slice-annotation-loaders.md): slice 3, `AnnotationStore` and the annotation loaders (proposed)
- [ADR 0006](design/0006-browser-tests.md): automated browser tests, Playwright for Python in `tests/browser/` (proposed)
- [ADR 0007](design/0007-slice-events-api.md): slice 4, the Events API, encapsulating the stored events (proposed)
- [ADR 0008](design/0008-field-ownership.md): slice 5, store-first editing and field ownership ([Q30](QUESTIONS.md#q30)-[Q33](QUESTIONS.md#q33) answered 2026-11-14; accepted and implemented)
- [ADR 0009](design/0009-slice-refresh-logic.md): slice 6, refresh by notification, one ordered `Refresher` (proposed)
- [ADR 0010](design/0010-hover-control.md): `HoverControl`, one owner of the hover preview queries (proposed)
- [ADR 0011](design/0011-chrono-drag-control.md): `ChronoDragControl`, drag behaviors of the chronogram as pluggable modes (proposed)
- [ADR 0012](design/0012-video-cache-status.md): `VideoCacheStatus`, video cache content shown on the chronogram (proposed)
- [ADR 0013](design/0013-video-cache-priority-queue.md): `VideoCache` dynamic queue (priority requests), cancel signal, failed decodes (proposed)
- [ADR 0014](design/0014-video-keyframes-preview.md): `VideoKeyframes` from the packets sidecar, "Preview Keyframes Only", hover performance report (proposed)
- [ADR 0015](design/0015-slice-modularization.md): slice 8, modularization of the remaining classic scripts, `labelbeeBridge.js` (accepted)
- [ADR 0016](design/0016-annotation-layers.md): layers of the annotation code, `annotation/`, `codecs/`, `io/`, `commands/` (accepted 2026-11-24, step 14)
- [ADR 0017](design/0017-globals-reduction.md): fewer `window` names, slice 8 step 16 (done)
- [ADR 0018](design/0018-dependency-cleanup.md): dependency cleanup by topic (proposed, not approved, [Q46](QUESTIONS.md#q46)-[Q54](QUESTIONS.md#q54))
- [ADR 0019](design/0019-easy-cleanups.md): easy cleanups, views follow state (accepted 2026-11-27)
- [ADR 0020](design/0020-dev-webapp-data-roots.md): dev webapp, allowed data folders (accepted 2026-11-27)
- [ADR 0021](design/0021-notification-center.md): notification center (accepted 2026-11-28)
- [ADR 0022](design/0022-id-conflict-policy-wrongid-dialog.md): taken-ID policy, wrongID dialog (implemented; some defaults await review)
- [ADR 0023](design/0023-slice-video-frame-path.md): slice 9, video frame path, replaceable video driver, derived data (proposed)
