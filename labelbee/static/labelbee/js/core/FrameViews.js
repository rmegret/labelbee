/*jshint esversion: 6, asi: true */
/*
 * Steps of `refresh.frame()` that are about the current frame itself (refactor slice 9 steps 9o and 9p, ADR 0023): the hash,
 * the fields and the link, the `frame:changed` event. The overlay, the panels and the selection have their own steps (annotation/RefreshBridge.js).
 * VideoControl is only asked for information (frame, times) here; it is never told to do something.
 */
import { videoControl, videoManager } from './PageObjects.js';
import { hashState } from './HashState.js';
import { instrument } from './RefreshInstrumentBridge.js';
import { logging, frameMark } from './Notifier.js';

// `#frame=n` stays in the URL until another frame is shown
export function removeFrameFromHash() {
  if (!hashState.removeHashOnFrameChange) return
  if ((videoControl.delayedSeekFrame != undefined) || (videoControl.getCurrentFrame() == hashState.removeHashOnFrameChangeFrame)) return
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

// The fields and the link of the current frame; the times also change with the start time and the real FPS (hub call refresh.timeBase)
export const updateFrameFields = instrument("frame", "FrameViews.updateFrameFields", function updateFrameFields() {
  $('#currentFrame').val('' + videoControl.getCurrentFrame())
  $('#currentFrame').toggleClass('pending', videoControl.isWaiting()) // a requested frame is late
  $("#vidTime").html("Video Time: " + videoControl.getCurrentVideoTime(true));
  $("#realTime").html("Real Time: " + toLocaleISOString(videoControl.getCurrentRealDate()));
  $('.currentFrameDiv').html(`<a href="#video_id=${videoManager.currentVideoID}&frame=${videoControl.getCurrentFrame()}" target="_blank">Frame: ${videoControl.getCurrentFrame()}</a>`) // Add link to current frame in Labelbee
})

// "play: 24.0 fps, 12 ms" or "seek: 11 fps, 87 ms" at the end of the Video panel. Play: the rate of the frames shown, and the
// ms from the frame shown to the views drawn. Seek: the ms from the request to the views drawn, and the rate that would give
function updateFrameTiming() {
  const timing = videoControl.frameTiming()
  if (!timing) { $('#frameTiming').text(''); return }
  const ms = timing.kind == 'play' ? timing.since : timing.ms + timing.since
  const fps = timing.kind == 'play' ? timing.fps : 1000 / ms
  $('#frameTiming').text(`${timing.kind}: ${fps.toFixed(1)} fps, ${Math.round(ms)} ms`)
}

// The views that listen to `frame:changed` (the chronogram: time mark, track window) run once the picture, the overlay and the panels are drawn
export const notifyFrameChanged = instrument("frame", "FrameViews.notifyFrameChanged", function notifyFrameChanged() {
  const frame = videoControl.getCurrentFrame();
  frameMark('drawn', frame); // picture and overlay are drawn (not: shown on the screen)
  updateFrameTiming()
  $(videoControl).trigger('frame:changed')
  frameMark('views', frame); // the listeners of frame:changed are done
  if (logging.frameTiming) requestAnimationFrame(() => frameMark('animationframe', frame));
})
