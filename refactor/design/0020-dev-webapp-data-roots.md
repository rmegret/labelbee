# ADR 0020: dev webapp, allowed folders for links under data/

Status: accepted (maintainer, 2026-11-27: "1.a. 2.b. this is mostly for testing").

## Context
Test data can live outside the checkout (for example on a data disk) and be linked into `tests/webapp/data/`.
`tests/webapp/serve.py` refused every link that left that folder, although its listing showed it.

## Decision
| Item | Content |
|---|---|
| Scope | The dev webapp only, for `/data/` downloads and `api/v1/rawdata` listings. The Flask application is unchanged ([DEBT-845](../intent/debt.md)). Static files keep their rule |
| What the list covers (1a) | Link destinations only. URLs stay under `/data/`: an allowed folder is reachable only through a link in the data folder |
| Setting | `LABELBEE_DATA_ROOTS`, folders separated by ':'. `tests/webapp/data` is always allowed and is the only one by default |
| Check | After resolving the links, the real file or folder is inside the data folder or an allowed one (these resolved too). Only the final destination counts |
| Refused | `..` in the URL, also percent-encoded, even where it would stay inside; anything reached through `data/_saved/` |
| Blocked link | Left out of listings, 404 on request, logged with its destination and the setting name (also with `--quiet`) |
| URIs | Listings and file URIs keep the link names |
| Ignored by git | Everything new in `tests/webapp/data/` except inside `sample/` and `sample_gurabo/` |

## Tests and documentation
`refactor/tests/browser/test_s_data_roots.py` (temporary folders). Usage: the docstring of `tests/webapp/serve.py`. That docstring
refers to `tests/webapp/README.md`, which no commit has ever contained.
