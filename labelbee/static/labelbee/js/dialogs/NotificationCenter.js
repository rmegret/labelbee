/*
 * NotificationCenter: where the notifications of `notify` (core/Notifier.js) end up (refactor slice 8 step 15, ADR 0021).
 * All are kept in the history of the page session; `opensDialog` picks those the user must also see now, listed in the
 * main alert dialog. The button with the warning sign of the top bar opens the history.
 */
import { notify, setNotifier } from '../core/Notifier.js';

const HISTORY_MAX = 500;
const LEVEL_CLASS = { error: "danger", warning: "warning", success: "success", info: "info" };

export const history = []; // oldest first; `count`: identical notifications in a row make one entry
let waiting = [];          // for the dialog, while it is fading out

// The one routing rule: choices per kind of notification would go here
function opensDialog(n) {
  return !n.shownInline && (n.source === "load" || n.source === "alert");
}

function isRepeat(a, b) {
  return !!a && !!b && a.level === b.level && a.text === b.text && a.source === b.source;
}

// The text of an HTML notification, without rendering it: DOMParser builds an inert document (nothing loads or runs)
function textOf(n) {
  if (!n.html) return n.text;
  const doc = new DOMParser().parseFromString(n.text.replace(/<(br|\/div|\/p)\b[^>]*>/gi, "$&\n"), "text/html");
  return doc.body.textContent.trim();
}

function deliver(n) {
  const last = history[history.length - 1];
  if (isRepeat(last, n)) {
    last.count += 1;
    last.time = n.time;
  } else {
    history.push({ ...n, count: 1 });
    if (history.length > HISTORY_MAX) history.shift();
  }
  if ($("#notificationsDialog").is(":visible")) renderHistory();
  if (opensDialog(n)) showInDialog(n);
}

/* One dialog at a time: while it is open, further notifications are added below. */
function showInDialog(n) {
  const modal = $("#mainAlertDialog");
  const bs = modal.data("bs.modal");
  if (bs && bs.isShown) {
    appendToDialog([n]);
    return;
  }
  // Bootstrap 3 loses a modal opened while the previous one is still fading out: its pending hide runs after the
  // new show and hides it again, leaving the backdrop. While a hide is in progress, wait for it to finish.
  const hiding = bs && (bs.$backdrop || modal.is(":visible"));
  if (hiding) {
    if (waiting.length === 0) modal.one("hidden.bs.modal", () => openDialog(waiting.splice(0)));
    waiting.push(n);
  } else {
    openDialog([n]);
  }
}

function openDialog(notifications) {
  $("#mainAlertDialog .modal-body").empty().removeData("last");
  appendToDialog(notifications);
  $("#mainAlertDialog").modal("show");
}

function appendToDialog(notifications) {
  const body = $("#mainAlertDialog .modal-body");
  for (const n of notifications) {
    if (isRepeat(body.data("last"), n)) continue;
    const item = $("<div>").addClass("alert notification alert-" + (LEVEL_CLASS[n.level] || "info"));
    if (n.html) item.html(n.text);
    else item.addClass("plain").text(n.text);
    body.append(item).data("last", n);
  }
}

// The history window, newest first
function renderHistory() {
  const rows = history.slice().reverse().map((n) =>
    $("<tr>").addClass(LEVEL_CLASS[n.level] || "info").append(
      $("<td>").text(n.time.toLocaleTimeString()),
      $("<td>").text(n.level + (n.count > 1 ? " (x" + n.count + ")" : "")),
      $("<td>").text(n.source || ""),
      $("<td>").addClass("notification-text").text(textOf(n))));
  $("#notificationsDialog tbody").empty().append(rows);
  $("#notificationsDialog .notifications-empty").toggle(history.length === 0);
}

export function openHistory() {
  renderHistory();
  $("#notificationsDialog").modal("show");
}

// Connects the center: the notifications sent before are delivered now
export function initNotificationCenter() {
  $("#notifications-button").on("click", openHistory);
  setNotifier({
    notify: deliver,
    alert: (message) => notify("warning", message, { source: "alert" }),
  });
}
