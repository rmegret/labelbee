# ADR 0017: reducing the page globals (slice 8 step 16)

Status: accepted for 16b-16c; 16d as answered in [Q45](../QUESTIONS.md#q45) (maintainer, 2026-11-25). Done: 16b-16h. 16e-16k approved (maintainer, 2026-11-25, see below).

## Context
[analysis/09](../analysis/09-globals.md): 233 names on `window`; 127 necessary (library, handler, page script, tests/console), 106 spurious
(read only by modules that can import, or read by nobody).

## Decision
Reduce the spurious ones, each sub-step behavior-preserving, golden and targeted browser tests per step, table regenerated at each:

| Step | What | Names |
|---|---|---|
| 16b | Stop installing the names nobody reads (and delete the ones that are dead functions only if the scan shows no reference at all) | 19 (Glob2) |
| 16c | Readers import instead of reading the global: by owner module, one commit per group, then drop the name from the bridge | 87 (Glob1), `AnnotationStore` and `events` last |
| 16d | Tests reach module functions by `import` (golden) or `import()` of the module URL (browser), then the 33 test-only names are no longer installed, except `refreshLog`. `window.debug_modules()` (off by default, beside `installDebugGlobals`) exposes all modules for console checks only | 33 (Glob7) |

Policy: on `window` only singletons, modules (via `debug_modules()` only) and necessary debug globals; no individual module function or variable.

Outcome of 16d: `window` went from 175 to 116 names. `tagMode` moved to `chronoState.tagMode`. The page's observation factory is set by
`labelbeeBridge.js` with the imported `Observation` (`AnnotationStoreBridge.js` still looks it up on the target the golden tests pass).
Still global beyond the policy: the 8 names of Glob1, Glob3 and Glob4 and `labelButtonsArray` ([analysis/09](../analysis/09-globals.md)).

## Steps 16e-16k (maintainer, 2026-11-25)
Run autonomously; an item that needs a human decision is reported and skipped, then retried once answered.

| Step | What |
|---|---|
| 16e | State gets an owner module: `form/Form.js` owns `labelButtonsArray` (the dialog calls a setter); `statusWidget`, `printMessage`, `lasthash`, `getLabels` get home modules |
| 16f | Modules own the refresh functions: `getWindow`, `refreshChronogram`, `adjustChronogramHeight` under `chrono`, `updateForm` under `labelForm` (not `form`: in an inline handler inside a `<form>` that name is the element's `.form`; 16h reuses `labelForm`). `annotation/Model.js` receives the time window as an argument and `commands/Load.js` requests a refresh: data code does not depend on views |
| 16g | Other non-handler globals off `window`: `chronoDragControl`, `videoKeyframes` into `chrono`; check `AnnotationStore`, `events`, `selection`. The hook of `refactor/tests/browser/dirty_writes.js` on `window.AnnotationStore` moves first, and is proven to still catch a deliberate bad write |
| 16h | Handler functions grouped into a few short namespaces by area (`chrono.nav.gotoNextEvent()`, `files.saveEventsToCSV()`), reusing `chrono`, `overlay`, `videoControl` where they fit. The [name map](0017-handler-name-map.md) and a test that every handler name resolves (`test_w_handlers.py`) are written before renaming. `files` is not usable as a root (`input.files`). Rejected: one `app` object (long handlers, everything on one object); `addEventListener` only (222 attributes, behavior risk, later) |
| 16i | Modules import the page singletons (`videoManager`...) instead of reading globals: live bindings of the leaf module `core/PageObjects.js` (it imports nothing, so the data layer and Node can load it), written only through `setPageObject`; the bridge copies each to `window` for the inline handlers. `labelForm` goes there too, so `annotation/RefreshBridge.js` reads no view global |
| 16j | Inline page scripts move into modules; each script and its destination is reported (replaces the former 16e: `p`, `i`, `temp`) |
| 16k | Table regenerated, a test that fails on a new global, docs |

`logging`, `refreshLog`, `installDebugGlobals` and `debug_modules` stay global.

Kept global: library names, handler-named names (singletons `overlay`, `videoControl`... included, [Q38](../QUESTIONS.md#q38)), page-script names.

## Rules
1. A name is removed from the bridge only after the scan shows no module reads it without import and no handler or page script names it.
2. A dead function is not deleted in 16b, only no longer installed; deletion is a separate decision.
3. Small commits: one owner module (or a few leaf readers) per commit; a group that breaks tests is split, not fixed in bulk.
4. Order inside 16c: leaves first (functions read by one file), the state objects last.
