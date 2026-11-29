/*
 * SwapIdDialog: swaps the ID of the selected bee with another one, from the current frame to the end (refactor slice 8
 * step 15b, ADR 0021). Two stages in one modal window: the new ID, then the summary and "Confirm". The page behind cannot
 * be used meanwhile, so the bee and the frame cannot change between the stages.
 */
import { videoControl, overlay } from '../core/PageObjects.js';
import { getFramesWithID, getFramesWithSwapID, obs_swapID } from "../annotation/Model.js";
import { refresh } from "../annotation/RefreshBridge.js";
import { printMessage } from "../core/Alerts.js";
import { notify } from "../core/Notifier.js";

let swap = null; // what the second stage shows: {interval, oldId, newId, summary}

export function openSwapIdDialog() {
  const activeObject = overlay.getActiveRect();
  if (activeObject === null) {
    printMessage("No bee selected", "red")
    return false;
  }
  const frame = videoControl.getCurrentFrame();
  swap = { interval: [frame, -1], oldId: activeObject.id };
  $("#swapIdDialog .swap-text").text("Swap current ID=" + swap.oldId + " with new ID for frame " + frame + " until end.");
  $("#swapNewIDInput").val(swap.oldId);
  showStage(1);
  $("#swapIdDialog").modal("show");
}

function showStage(stage) {
  $("#swapIdDialog .swap-new-id, #swapIdNext").toggle(stage === 1);
  $("#swapIdConfirm").toggle(stage === 2);
}

function showSummary() {
  const { interval, oldId } = swap;
  const newId = $("#swapNewIDInput").val();
  console.log('Swapping ID ' + oldId + ' with ' + newId)
  const frames = getFramesWithID(interval, oldId)
  const swapFrames = getFramesWithSwapID(interval, oldId, newId)
  swap.newId = newId;
  swap.summary = 'Swap ID ' + oldId + ' with ' + newId + ' nframes=' + frames.length + ' (including ' + swapFrames.length + ' swaps)';
  $("#swapIdDialog .swap-text").text(swap.summary);
  showStage(2);
}

function confirmSwap() {
  if (!swap) return; // a second click while the dialog closes
  const { interval, oldId, newId, summary } = swap;
  swap = null;
  $("#swapIdDialog").modal("hide");
  obs_swapID(interval, oldId, newId)
  refresh.rebuild()
  notify("success", summary + ": done, from frame " + interval[0] + ".");
}

/** Called once by the page wiring */
export function initSwapIdDialog() {
  $("#swapIdNext").on("click", showSummary);
  $("#swapIdConfirm").on("click", confirmSwap);
  $("#swapIdDialog").on("shown.bs.modal", () => $("#swapNewIDInput").trigger("focus"));
}
