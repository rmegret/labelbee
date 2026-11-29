# ADR 0021: notification center (PLAN step 15)

Status: accepted (maintainer, 2026-11-28, [Q58](../QUESTIONS.md#q58)-[Q60](../QUESTIONS.md#q60)); the [decisions](#decided) override the tables where they differ.
Implemented: 15a-15f.
State: [analysis/13](../analysis/13-messages.md) (`Msg` IDs).

## Context
Maintainer (2026-11-28): show a top-level dialog the user closes; keep every high-level message, including those shown in dialogs, in a list;
a navbar button with a warning sign, left of the two-column button, opens an almost full screen history; send what the message box shows
there and remove the box; each multi-step use of the box gets its own dialog. Choosing a destination per kind of message (silent, number
badge, other routes) comes later, as does adapting where a message appears.

## <a id='decided'></a>Decided
| Topic | Decision |
|---|---|
| Dialog | Most messages go to the history only. Load results open the dialog: red when it fails, green when it succeeds. The two former browser alerts (save success, duplicate entries) and the dialogs that already block (main alert) keep opening one (reading of [Q58](../QUESTIONS.md#q58) with [Q60](../QUESTIONS.md#q60)) |
| Waiting text | Not a notification: not recorded |
| Loading dialogs | Every dialog that loads closes by itself after a successful load: the server dialog and the two `/data` pickers (video, events) (maintainer, 2026-11-28) |
| Which loads report | Those started by the user from a dialog, a button or a file field. A load from the page address (`#video_id`, `#video_data`) is silent when it succeeds, so that opening a page shows no dialog |
| Several destinations per message | Later; one destination rule now |
| Entry file | `notify` is added to `core/Notifier.js`, whose handlers the page already sets ([ADR 0003](0003-notifier.md)). No new folder; [Q61](../QUESTIONS.md#q61) stays open for refresh |

## Design

| Part | Place | Content |
|---|---|---|
| Entry | a low file with no imports of views ([Q61](../QUESTIONS.md#q61)) | `notify(level, text, {source, shownInline})`; levels `error`, `warning`, `success`, `info`. Calls made before the center is connected are kept and delivered then |
| Center | `dialogs/NotificationCenter.js`, connected by the page wiring | history, dialog, history window, button |
| Routing | one function in the center | level and `shownInline` to destinations: today history, or history plus dialog. The later badge and per-kind options change only this |
| Dialog | the present main alert dialog | one at a time; a message arriving while it is open is added to its list |
| History | memory only, this page session, last 500 | time, level, source, text; newest first |
| Button | `.topbar-actions`, before `#layout-toggle`; warning-sign glyph | "Show notifications history" |
| Text | plain text, escaped by the center | server and file strings never become HTML; a caller needing markup is decided case by case |

Messages shown inside a dialog stay there; the caller records them with `shownInline`, so no second dialog opens. A command started from a
dialog takes that dialog's reporter as a parameter (maintainer, 2026-11-26), instead of today's "is the dialog visible" test.

## Destinations

| Messages | Dialog | History | Note |
|---|---|---|---|
| Errors and warnings (Msg12 "No bee selected", Msg14, Msg20-Msg25, main alert, duplicate entries) | yes | yes | Msg20-Msg22 are probably never seen today: they would start to appear |
| Save success (browser `alert` today) | yes | yes | blocking today |
| Other success (Msg30, Msg31, swap done) | no | yes | [Q58](../QUESTIONS.md#q58) |
| Progress (Msg40-Msg42) | no | no | [Q58](../QUESTIONS.md#q58) |
| Shown inside a dialog | no | yes, without "please wait" text | [Q59](../QUESTIONS.md#q59) |
| "SwapID canceled" | no | no | the dialog closing says it |

The two clears of the box disappear with it.

## Own dialogs
| Dialog | Behavior |
|---|---|
| Swap ID | modal, two stages in the same window (new ID, then summary and Confirm), Cancel at both. The page behind cannot be used, so the swap can no longer be cancelled by accident (Msg2). The summary is recorded as a success after Confirm |
| Timeline | modal showing the crops; progress inside it |

## Risk
- Msg21 happens on a mouse press that starts a box drag: a dialog opening then could leave the canvas mid-drag. Show it after the release and test that.
- A center dialog over an already open dialog: Bootstrap 3 stacking needs a browser test.
- A message that repeats must not reopen the dialog in a loop: identical consecutive entries are counted, not duplicated.

## Steps (one commit each)
| Step | What | Visible change |
|---|---|---|
| 15a | entry, center, button, history window; `mainAlert` and browser alerts go through it (names kept; the golden harness only gains a `notify` stand-in, goldens unchanged) | button and history; alerts use the page dialog |
| 15a2 | load results: green or red, loading dialogs close; the video loads end their promise on success and on failure | a dialog after each load |
| 15b | Swap ID dialog; update `test_a8`, `test_l8` | swap in its own window |
| 15c | Timeline dialog | crops in a window |
| 15d | the other box messages go to `notify`, one browser test per warning path | warnings appear in the dialog |
| 15e | remove the box, its style, `printMessage` and the two clears | box gone |
| 15f | record the messages shown inside dialogs; reporter parameter | history is complete |

The box is removed only after 15b-15d leave it without writers. 15f removes the dependencies of `core/Alerts.js` and `commands/LoadFromServer.js`
on the server dialog, which replaces topic B of [ADR 0018](0018-dependency-cleanup.md).
