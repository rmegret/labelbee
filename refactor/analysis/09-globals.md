# 09 Globals of the page (slice 8 step 16)

Question it answers: which names does the running page hold on `window`, and why each one is there.
Per-name table (one row and one ID each, `G001`...): [09-globals-table.md](09-globals-table.md), generated, do not edit.
Decisions and history: [ADR 0017](../design/0017-globals-reduction.md). Policy: [Q45](../QUESTIONS.md#q45).

## Policy

Our code puts on `window` only what a template cannot import (singletons and handler namespaces that inline `on*=` handlers name) and a few debug names. Modules and tests use `import`. `refactor/tests/browser/test_y_globals.py` fails on any other new name, and on a listed name of ours that disappears.

## Names by family: 34

| Family | Count | Names | Reason |
|---|---|---|---|
| Library | 14 | `$`, `jQuery`, `jQuery<random>`, `$jscomp`, `$jscomp$lookupPolyfilledValue`, `d3`, `DataTable`, `fabric`, `FrameRates`, `jsGrid`, `LRUCache`, `numeric`, `PerspT`, `ResizeSensor` | Set by the classic scripts of `js/extern/`. `jQuery<random>` is jQuery's expando, a new name at each load (one row, one ID) |
| Page objects | 11 | `chrono`, `fromServerDialog`, `labelForm`, `labelListDialog`, `labelListFromServerDialog`, `overlay`, `pickEventsCSVDialog`, `videoCacheStatus`, `videoControl`, `videoManager`, `zoomOverlay` | Named by handlers. Modules import the live binding from `core/PageObjects.js`; the bridge copies each to `window` |
| Handler namespaces | 3 | `editor`, `fileIO`, `page` | Handler functions grouped by area ([name map](../design/0017-handler-name-map.md)); built in `labelbeeBridge.js`. The `chrono.<group>` namespaces are members of `chrono` |
| Other handler singletons | 2 | `refresh`, `videoToolbar` | Named by handlers; set by their own module (`annotation/RefreshBridge.js`, `layout/VideoSettings.js`) |
| Debug | 4 | `logging`, `refreshLog`, `debug_modules`, `installDebugGlobals` | Console use: switch prints, read the refresh log, reach all modules, install the data views |
| Total | 34 | necessary 34, spurious 0 | |

## Method

| Part | Evidence | How |
|---|---|---|
| The names | [ran] | `refactor/tools/globals_probe_test.py` (copied into `refactor/tests/browser/` to run): the labelbee page with a video and events loaded, own properties of `window` minus those of a blank iframe |
| Owner module | [read] | `window.X =` in the sources, `export let` of `core/PageObjects.js`, the loop installers, the scan facts |
| Handlers | [read] | `refactor/tools/modularity_scan.js` facts (`on*=` of templates and generated HTML, by first identifier) plus every identifier inside an `on*="..."` attribute of the templates |
| Inline page scripts | [ran] | none: every `<script>` of the labelbee page loads a file (`refactor/tests/browser/test_x_page_scripts.py`) |
| Generator | [ran] | `node refactor/tools/globals_table.js <facts.json> <windump.json>`; IDs frozen in `refactor/tools/globals_ids.json` |

Criterion for each name (maintainer, 2026-11-25): "can it be imported?" Verdicts in the table: library, handler, "tests, console" (the debug names) are necessary; "importable" or "no reader" would be spurious.

## Findings

| ID | Finding | Evidence |
|---|---|---|
| Glob9 | No spurious name is left; `Glob1`-`Glob8` (findings of the earlier states, cited by ADR 0017) are closed | [ran] table |
| Glob10 | One handler names a global the page does not have: `videoCache` (`labelbee/blueprints/labelbee/templates/labelbee_page.html:1490`), the known exception of `refactor/tests/browser/test_w_handlers.py` ([DEBT-841](../intent/debt.md)) | [read] |
| Glob11 | Handler names resolve on `window` only, so a new handler needs a page object or a namespace member; `test_w_handlers.py` checks that each one resolves | [read] |
| Glob12 | In a module, a bare name that no scope declares still resolves to an element with that `id` (`zoom` is the `<canvas id="zoom">`): such a read is not a global of ours and no `window` listing shows it ([DEBT-505](../intent/debt.md)) | [ran] probe in a module of the page |

## Not in the count

- The flags of the test harness `refactor/tests/browser/dirty_writes.js` (probe and guard test remove them).
- The data views that `installDebugGlobals()` or `?debug_globals` add on demand (`annotation/DebugGlobals.js`).
- `window.onload`, `onhashchange`, `onbeforeunload`: event slots of the browser.

## Limits

- The probe and the guard test see the names present after page load, events and tags: a global created only by a later user action is not seen. An undeclared write in a module throws (strict mode); an explicit `window.x =` on such a path would pass.
- The scan does not see a name used only through a dynamic key (`window[name]`).
- "Test files" in the table counts word matches, not calls.
- `debugModules.js` imports every module: leave it out when reading the module graph.
