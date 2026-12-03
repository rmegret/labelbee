/*jshint esversion: 6, asi: true */
/*
 * What the page does for the video control (refactor slice 9 step 9h, ADR 0023, Q70): the callbacks VideoControl is built
 * with. VideoControl decides when, this file knows which views of the page there are.
 */
import { videoManager, overlay } from './PageObjects.js';
import { refresh } from '../annotation/RefreshBridge.js';
import { updateChronoXDomainFromVideo } from '../chrono/ChronoRender.js';
import { videoRequested, videoLoaded, videoLoadFailed } from '../video/VideoSession.js';

export const videoPageWiring = {
  // The current frame and its picture are set: the views that depend on the frame (refresh.frame)
  currentFrameReady: () => refresh.frame(),
  // A requested frame is late, or has come: the frame fields show it (refresh.waiting)
  waitingChanged: () => refresh.waiting(),
  // The video changed with no frame to show (invalid, load error, after a load): the overlay is drawn again
  redrawNeeded: () => refresh.overlayRebuild(),
  videoSizeChanged: (w, h) => overlay.canvasSetVideoSize(w, h),
  videoRequested,
  videoLoaded,
  videoLoadFailed,
  videoInfoChanged: () => {
    videoManager.updateVideoInfoForm()
    updateChronoXDomainFromVideo() // Should trigger chrono refresh
  },
}
