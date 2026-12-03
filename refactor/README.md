# refactor/

Single home for refactor working assets. Committed unless noted.

- `PLAN.md`: roadmap, phases, status checklist (living document)
- `analysis/`: architecture map, module inventory, dependency graphs, code smells
- `design/`: target architecture and ADRs, numbered `NNNN-title.md`
- `tests/`: safety-net notes: characterization tests, fixtures, `CHECKLIST.md`
- `scratch/`: **git-ignored** throwaway notes, dumps, generated graphs

## Analysis
Start at `analysis/README.md` (stages 1-7: architecture -> backend -> frontend
structure -> data model -> classes/interactions -> smells -> questions & proposals).

## Map of the repo root
- `labelbee/app.py`, `blueprints/`, `models.py`, `database/`, `settings/`: backend
- `labelbee/static/labelbee/js/`: frontend, native ES modules. Entry `labelbeeBridge.js` (wires the page and installs the
  `window` names), `labelBee.js`, `SelectionControl.js`; folders `core/`, `io/`, `session/`, `video/`, `annotation/`,
  `codecs/`, `commands/`, `chrono/`, `derive/` (pure), `overlay/`, `zoom/`, `form/`, `dialogs/`, `layout/`. A new module is also listed in
  `debugModules.js`. `DuckDB.js`, `SQLiteDB.js` belong to other pages. Layers: [analysis/10](analysis/10-module-layers.md)
- `tests/`: old pytest backend tests (broken, deferred, see PLAN); `tests/webapp/`: dev webapp without database or login
- `docs/`: Sphinx docs

## Commands
- Run / setup: see `README.md`, `README_deployment.md`, `gunicorn_start.sh`
- Frontend tests (environment: [tests/devenv](tests/devenv/README.md), details: [tests/README.md](tests/README.md)):
  `node --test refactor/tests/golden/` and `pytest refactor/tests/browser -n 6`
- Backend tests: `pytest tests/` (`tox.ini` is stale; do not rely on it)
- Debugging in the browser console: `debug_modules()` returns every module of the page by file name
  (`debug_modules().AnnotationStore.events`: `get(f, id)`, `getFrame(f)`, `frames()`, `forEach(fn)`). For the old names
  `Tracks`, `TracksInfo`, `Tags`, `TagsInfo`, `tagsHaveDM`, open the page with `?debug_globals` (or run
  `installDebugGlobals()`): read-only views (plus `videoCache`) that throw when page code reads them
  (`labelbee/static/labelbee/js/annotation/DebugGlobals.js`). The `window` names: [analysis/09](analysis/09-globals.md).

## Conventions
TBD after analysis.
