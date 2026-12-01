/*jshint esversion: 6, asi: true */
/*
 * The views of the shown frame (refactor slice 9 step 9o, ADR 0023): what the page does once VideoControl says a frame is
 * ready. `showFrame` is the step of `refresh.frame()`, `rebuildOverlay` the one of `refresh.overlayRebuild()`.
 * VideoControl is only asked for information (frame, times, picture) here; it is never told to do something.
 */
import { videoControl, videoManager, overlay } from './PageObjects.js';
import { hashState } from './HashState.js';
import { selection } from '../annotation/SelectionModelBridge.js';
import { instrument } from './RefreshInstrumentBridge.js';
import { logging, frameMark } from './Notifier.js';

// `#frame=n` stays in the URL until another frame is shown
function removeFrameFromHash() {
  if (!hashState.removeHashOnFrameChange) return
  if ((videoControl.delayedSeekFrame != undefined) || (videoControl.currentFrame == hashState.removeHashOnFrameChangeFrame)) return
  const parsedHash = new URLSearchParams(
    location.hash.substring(1) // foo=bar&baz=qux&val=val+has+spaces
  );
  if (parsedHash.has('frame')) {
    hashState.removeHashOnFrameChange = false
    // Avoid infinite feedback loop by not listening to hash changes
    removeEventListener("hashchange", onhashchange);
    console.log('removeFrameFromHash: remove hash #frame=xxx due to frame change')
    parsedHash.delete("frame")
    hashState.lasthash = String(parsedHash) // Save to check manually when hash really changed
    location.hash = parsedHash
    addEventListener("hashchange", onhashchange);
  }
}

function toLocaleISOString(date) {
  // Polyfill to get local ISO instead of UTC http://stackoverflow.com/questions/14941615/how-to-convert-isostring-to-local-isostring-in-javascript
  function pad(n) {
    return ("0" + n).substr(-2);
  }

  var day = [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
  ].join("-"),
    time = [date.getHours(), date.getMinutes(), date.getSeconds()]
      .map(pad)
      .join(":");
  if (date.getMilliseconds()) time += "." + date.getMilliseconds();
  return day + "T" + time;
}

// "Video Time" and "Real Time": they also change with the start time and the real FPS (hub step refresh.timeBase)
export function updateTimeFields() {
  $("#vidTime").html("Video Time: " + videoControl.getCurrentVideoTime(true));
  $("#realTime").html("Real Time: " + toLocaleISOString(videoControl.getCurrentRealDate()));
}

// The picture of the shown frame with its overlay, and the fields and link of the frame
export const rebuildOverlay = instrument("overlay", "FrameViews.rebuildOverlay", function rebuildOverlay() {
  if (logging.frameEvents) console.log("rebuildOverlay", videoControl.currentFrame);
  $('#currentFrame').val('' + videoControl.currentFrame)
  updateTimeFields()
  $('.currentFrameDiv').html(`<a href="#video_id=${videoManager.currentVideoID}&frame=${videoControl.currentFrame}" target="_blank">Frame: ${videoControl.currentFrame}</a>`) // Add link to current frame in Labelbee
  overlay.hardRefresh()
  // Zoom Overlay supposed to be updated by triggers from overlay refresh
})

// What follows a change of the shown frame
export const showFrame = instrument("frame", "FrameViews.showFrame", function showFrame() {
  if (logging.frameEvents) console.log("showFrame", videoControl.currentFrame);

  removeFrameFromHash()
  // The frame is the controller's to change, not a view's: the selection keeps its id and takes the observation of that id here
  selection.changeFrame(videoControl.currentFrame)
  rebuildOverlay()
  const drawnFrame = videoControl.currentFrame;
  frameMark('drawn', drawnFrame); // picture and overlay are drawn (not: shown on the screen)

  // Public event, listened by ChronoControl (track window and time mark views)
  $(videoControl).trigger('frame:changed')
  frameMark('views', drawnFrame); // the listeners of frame:changed are done
  if (logging.frameTiming) requestAnimationFrame(() => frameMark('animationframe', drawnFrame));
})
