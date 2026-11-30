# ADR 0022: policy for an ID change to a taken ID; wrongID dialog

Status: implemented (maintainer request, 2026-11-29). A change of behavior, asked for by the maintainer; not a refactor step.
Defaults marked (d) were chosen by the implementer and await the maintainer's review.

## Policy
Applies to the currID field only (Enter on a stored box). Unchanged: new box with a taken ID (takes the smallest unused integer on the frame; maintainer, 2026-11-29, it counted up from the taken one), draft
(refused), SwapID (explicit swap over frames), newid (no check).
A blank currID (empty or spaces), on a stored box or a draft, is refused: dialog, and the field shows the current ID.

`labelForm.config.existingIdPolicy`, default `safe` (maintainer, 2026-11-29; it was `swap`); not saved across page loads (d).

| Value | When the typed ID is taken on the frame |
|---|---|
| `safe` | nothing changes, the field shows the current ID again; failure dialog with OK |
| `swap` | the two boxes exchange IDs; Confirm / Cancel |
| `replace` | the selected box gets the typed ID, the other box a new one; both shown; Confirm / Cancel |

New ID of the other box in `replace`: the smallest integer unused on the frame (d). It may name another bee on other frames.
It is never an overwrite: two renames in one store batch (`rename` with `force=true` deletes the other box).
No dialog when the ID is free or unchanged.

## A change that does not happen (maintainer, 2026-11-29)
The store and the page agree: the field shows the stored ID again. This also holds for a box still being drawn (it keeps
its ID, no success message) and for Enter with no box selected (the field empties). Spaces around a typed ID are
removed, so `" 2"` meets the same check as `"2"`.

## wrongID dialog
Today: the button switches the label; the newID field sets `newid` (and switches the label on). Neither needs the other,
and switching off keeps `newid`. The field moves into a dialog opened by wrongID (both buttons and a label access key);
nothing is lost given:

| Need | In the dialog / form |
|---|---|
| wrongid, correct ID unknown | Confirm with an empty field (also clears `newid` and `fix.newid`) |
| switch wrongid off, keeping `newid` | third button "Remove wrongID", when the label is on (d: beyond Confirm / Cancel) |
| see `newid` without acting | the wrongID button of the BeeID panel shows it |

Cost: switching on takes two actions (click, Enter). The labels text field still edits the label directly.

## Parts (each portable to a Vue component)
| File | Role | Knows of |
|---|---|---|
| `annotation/IdConflict.js` | pure: plan of an ID change, and its store commands | the events store |
| `dialogs/ChoiceDialog.js` | `askDialog(spec) -> Promise<{choice, input}>`: text, optional field, buttons | the DOM only |
| `dialogs/IdChangeDialog.js` | texts of the policy dialogs; applies the confirmed plan | the two above |
| `dialogs/WrongIdDialog.js` | content of the wrongID dialog; stores the result | ChoiceDialog, WrongId |
| `form/ChoiceMenu.js` | small drop-down: caption, current value, options | the DOM only |

`form/` is below `dialogs/`: Form does not import the wrongID dialog; the page wiring gives it the editor.
A confirmed plan is computed again before it is applied; if the frame, the box or the plan changed, nothing is done.
Outcomes go to the notification history ([ADR 0021](0021-notification-center.md)), `shownInline` when the dialog says it.
