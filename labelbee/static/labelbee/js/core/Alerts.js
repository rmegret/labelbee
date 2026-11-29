/*
 * Alerts: the main alert, the display of a failed load and the AJAX error callbacks (refactor slice 8 steps 6c and 14c,
 * ADR 0015, 0016). `mainAlert` and the AJAX error callbacks moved from annotation/ServerIO.js, `reportLoadError` from
 * commands/Load.js (slice 3, ADR 0005, Q23). Shared by the file and the server loaders and the dialogs; it knows nothing of the
 * data.
 *
 * DEBT: global read at call time: `$`.
 */

import { notify } from './Notifier.js';

/** An error the user has to see, as HTML: shown in the dialog of the notification center and kept in its history. */
export function mainAlert(html, source = "alert") {
  notify("error", html, { html: true, source });
}

/** An outcome (HTML) that a dialog already shows in its own message area: only kept in the history (ADR 0021). */
export function recordShown(level, html) {
  notify(level, html, { html: true, source: "load", shownInline: true });
}

/** Where a command tells its errors, `{error(html)}`: this one when no dialog started it. A dialog passes its own. */
export const pageReport = { error: (html) => mainAlert(html, "load") };

/* LOAD ERRORS (refactor ADR 0005, Q23): a failed load is told to the `report` of whoever started it, and the
 * rejection goes on to whoever awaits the loader. */
function escapeHTML(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function showLoadError(what, error, report) {
  console.error(what, error);
  var html = "ERROR " + escapeHTML(what) + "<br>" + escapeHTML((error && error.message) || error);
  report.error(html);
}
/** A load the user asked for has succeeded: shown in the dialog of the notification center (ADR 0021). */
export function showLoadSuccess(text) {
  notify("success", text, { source: "load" });
}
// To be used as the last `.catch` of a loader pipeline
export function reportLoadError(what, report = pageReport) {
  return function (error) {
    showLoadError(what, error, report);
    throw error;
  };
}

/** The `error` callback of an AJAX request for a list of files: told in the dialog of the notification center, as plain
 * text. `show(text)` also writes it in the window that asked. `what`: "the folder x". */
export function listingError(what, show) {
  return function (jqXHR, textStatus, errorThrown) {
    console.log("AJAX ERROR: listing " + what, jqXHR, textStatus, errorThrown, jqXHR.responseText);
    const reason = jqXHR.status ? jqXHR.status + " " + (errorThrown || textStatus) : "no answer from the server";
    const text = "Cannot list " + what + ": " + reason;
    show(text);
    notify("error", text, { source: "load" });
  };
}

/* AJAX ERRORS (moved from annotation/ServerIO.js, slice 8 step 14c, ADR 0016 rule 7): the `error` callbacks of $.ajax. `typesetAjaxError`
 * hands the formatted HTML to a hook, `showAjaxError` shows it in the main alert (or only logs it). */
export function typesetAjaxError(title, hook) {
  var callback = function (jqXHR, textStatus, errorThrown) {
    console.log(
      "AJAX ERROR: " + title,
      jqXHR,
      textStatus,
      errorThrown,
      jqXHR.responseText
    );
    if (hook) {
      var html =
        "<div>" +
        title +
        "<br>Status: " +
        textStatus +
        "<br>Error: " +
        errorThrown +
        "<br>" +
        jqXHR.responseText +
        "</div>";
      hook(html);
    }
  };
  return callback;
}
export function showAjaxError(title, prehook, onlyConsole) {
    var callback = function(jqXHR, textStatus, errorThrown) {
        console.log('AJAX ERROR: '+title, jqXHR, textStatus, errorThrown, jqXHR.responseText)
        if (prehook) {
            prehook(jqXHR, textStatus, errorThrown)
        }
        if (!onlyConsole) {
            mainAlert(title
                    +'<br>Status: '+ textStatus
                    +'<br>Error: '+ errorThrown
                    +'<br>'+ jqXHR.responseText
            )
        }
    }
    return callback
}
