/*jshint esversion: 6, asi: true */
/*
 * What the page does for the video control (refactor slice 9 step 9h, ADR 0023, Q70): the callbacks VideoControl is built
 * with. VideoControl decides when, this file knows which views of the page there are.
 */
import { videoManager, overlay } from './PageObjects.js';
import { hashState } from './HashState.js';
import { selection } from '../annotation/SelectionModelBridge.js';
import { refresh } from '../annotation/RefreshBridge.js';
import { updateChronoXDomainFromVideo } from '../chrono/ChronoRender.js';
import { videoRequested, videoLoaded, videoLoadFailed } from '../video/VideoSession.js';

// `#frame=n` stays in the URL until another frame is shown
function removeFrameFromHash(videoControl) {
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

export const videoPageWiring = {
  // A frame is shown: the page's frame step, which comes back to videoControl.onFrameChanged
  frameShown: () => refresh.frame(),
  // Before the drawing: what depends on which frame is shown
  beforeDraw: (videoControl) => {
    removeFrameFromHash(videoControl)
    // The frame is the controller's to change, not a view's: the selection keeps its id and takes the observation of that id here
    selection.changeFrame(videoControl.currentFrame)
  },
  // The picture of the shown frame, with its overlay
  draw: (videoControl) => {
    $('.currentFrameDiv').html(`<a href="#video_id=${videoManager.currentVideoID}&frame=${videoControl.currentFrame}" target="_blank">Frame: ${videoControl.currentFrame}</a>`) // Add link to current frame in Labelbee
    overlay.hardRefresh()
    // Zoom Overlay supposed to be updated by triggers from overlay refresh
  },
  videoSizeChanged: (w, h) => overlay.canvasSetVideoSize(w, h),
  videoRequested,
  videoLoaded,
  videoLoadFailed,
  videoInfoChanged: () => {
    videoManager.updateVideoInfoForm()
    updateChronoXDomainFromVideo() // Should trigger chrono refresh
  },
}
