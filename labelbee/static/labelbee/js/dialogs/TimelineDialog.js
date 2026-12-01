/*
 * TimelineDialog: the experimental "Draw timeline" button, crops of the video around the selected annotation, shown in a
 * modal window (refactor slice 8 step 15c, ADR 0021). Moved from overlay/TimelinePicker.js, which appended them to the
 * message box.
 */
import { videoControl, overlay } from '../core/PageObjects.js';
import { getVideoInfo } from '../video/VideoInfo.js';
import { notify } from "../core/Notifier.js";

const OFFSETS = [-16, -8, -4, -2, -1, 0, 1, 2, 4, 8, 16];
let run = 0; // a later opening, or closing the dialog, stops the one still drawing

function setStatus(text) {
  $("#timelineDialog .timeline-status").text(text);
}

// Why the crops cannot be drawn: shown in the dialog, kept in the history
function fail(text) {
  setStatus(text);
  notify("warning", text, { shownInline: true });
}

/* One crop of OFFSETS around the selected annotation; false when there is none to draw from */
async function drawCrop(myRun, framedelta, displaySize) {
  const rect = overlay.getActiveRect();
  if (!rect) {
    fail("Timeline: please select an annotation");
    return false;
  }
  const obs = rect.obs;
  if (!obs) {
    fail("Timeline: annotation missing obs internal data. Try changing frame");
    return false;
  }
  const size = (obs.width > obs.height ? obs.width : obs.height) * 4;
  const crop = { x: Math.round(obs.x + obs.width / 2 - size / 2), y: Math.round(obs.y + obs.height / 2 - size / 2), w: size, h: size };
  const frame = Number(obs.frame) + Number(framedelta);
  let data = undefined;
  if (frame >= 0) {
    data = await videoControl.videoCache.getFrameCropDataURL(videoControl.video.src, frame, getVideoInfo().videofps, crop);
  }
  if (myRun !== run) return false;

  const img = $('<img/>')[0];
  if (data) img.src = data;
  img.width = displaySize;
  img.height = displaySize;
  $("#timelineDialog .timeline-frames").append(
    $('<div style="display: inline-block"></div>').append($("<small>").text("Frame " + frame), $("<br>"), img));
  return true;
}

export async function openTimelineDialog() {
  const myRun = ++run;
  videoControl.pause();
  $("#timelineDialog .timeline-frames").empty();
  setStatus("Paused, need to preload video frames");
  $("#timelineDialog").modal("show");
  // DEBT-414: OFFSETS are preloaded as absolute frame numbers
  await videoControl.videoCache.preloadFrames(videoControl.video.src, OFFSETS, getVideoInfo().videofps);
  overlay.hardRefresh();
  if (myRun !== run) return;
  setStatus("Drawing the frames...");
  for (const i of OFFSETS) {
    if (!await drawCrop(myRun, i, 200)) return;
  }
  setStatus("");
}

/** Called once by the page wiring */
export function initTimelineDialog() {
  $("#drawTimelineButton").on("click", openTimelineDialog);
  $("#timelineDialog").on("hide.bs.modal", () => { run += 1; });
}
