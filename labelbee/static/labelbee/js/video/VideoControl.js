/*jshint esversion: 6, asi: true */

// ## VideoControl
// Video Control: frame/time conversion, seek

import { VideoCache } from "./VideoCache.js";
import { VideoCanvas } from "./VideoCanvas.js";
import { HoverControl } from "./HoverControl.js";
import { VideoPlay } from "./VideoPlay.js";
import { getVideoInfo } from "./VideoInfo.js";
import { logging, frameMark } from "../core/Notifier.js";

//var LRUCache = require("extern/lru_cache-master/index").LRUCache


// `page`: what the page does for the control (core/VideoPageWiring.js). The control only signals through it (currentFrameReady,
// waitingChanged, redrawNeeded, videoSizeChanged...) and is asked for information; it is never told to draw or refresh.
export function VideoControl(videoTagId, page) {
  if (this === window) {
    console.log(
      'ERROR: VideoControl should be created with "new VideoControl()"'
    );
    return new VideoControl();
  }

  /* Emit events:
        video:loaded
        frame:changed (triggered by core/FrameViews.js, once the views of the frame are drawn)
        previewframe:changed
        videosize:changed
    */

  this.page = page;
  this.isValidVideo = false;
  this.seekWallTime = 0;
  this.seekTiming = false;
  // Speed of the frames shown, for the page (frameTiming()): the last seek, the recent frames of a play
  this.timing = { kind: undefined, seekMs: 0, presented: [], presentedAt: 0 }
  this.playbackRate = 1;
  this.playingState = 'paused'
  this.videoname = "unknownVideo";
  this.currentMode = "video";
  // The frame states (ADR 0023). Requested: set at once by every seek and step, see getRequestedFrame()
  this.requestedFrame = 0;
  // Current, exactly one: currentFrame with currentImage (its picture in the cache modes, or the snapshot of the live frame with the option). Set by present() only
  this.currentFrame = 0;
  // Ticket of a request: its answer is shown if it is of the same video
  this.videoGeneration = 0;
  this.requestCount = 0;
  // Pending indicator: a requested frame that is not shown within this delay (ms) is signalled
  this.pendingDelay = 200;
  this.pendingTimer = undefined;
  this.waiting = false; // a requested frame is late (after pendingDelay): the page shows it, see waitingChanged
  // Play flows (ADR 0023). Native: the <video> plays by itself, its reports are drawn as the page can follow.
  // Controlled: each frame is requested by the page, see VideoPlay
  this.player = new VideoPlay(this);

  this.delayedSeekFrame = undefined;

  this.preloadSpanBefore = 50
  this.preloadSpanAfter = 100

  if (typeof videoTagId === "undefined") videoTagId = "video"; // Default HTML5 video tag to attach to

  /*  Drivers (ADR 0023): this.live (VideoCanvas) is the <video id='video'> of the page, which loads, decodes and plays;
      this.videoCache (VideoCache) gives any frame as an image. The rest of the app talks to this control only */
  // The video can end before its last announced frame (`nframes`) is reached
  this.live = new VideoCanvas(videoTagId, getVideoInfo().videofps, {
    playFrame: this.onPlayFrame.bind(this),
    loaded: this.onVideoLoaded2.bind(this),
    error: this.onVideoError.bind(this),
    ended: () => this.pause(),
  });

  this.videoCache = new VideoCache(this);
  this.videoCache.open({ url: () => this.live.getUrl(), frameRate: () => getVideoInfo().videofps });
  this.videoCache.onCountsChanged = () => this.showCacheStatus();

  this.hover = new HoverControl(this); // hover preview queries (cache-preview mode)
}




// The element of the live driver, for the console, the tests and the tools. The code of this file uses this.live
Object.defineProperty(VideoControl.prototype, 'video', { get: function () { return this.live.element } });

// #MARK ### Cache fields of the page

// The cache knows its content; the control only shows it and forwards the size typed in
VideoControl.prototype.showCacheStatus = function () {
  const counts = this.videoCache.counts()
  $('#cache-status').html(`${counts.used}/${counts.capacity},Q${counts.queued}`)
};

// #MARK ### What the other modules need of the video and its cache (ADR 0023)
// Frames are those of the video shown. Nothing is tracked here: the cache knows its content

VideoControl.prototype.getVideoUrl = function () {
  return this.live.getUrl()
};
// Whether the frames come from the live video (otherwise from the cache)
VideoControl.prototype.isLiveMode = function () {
  return this.currentMode == "video"
};
// The image of the shown frame, if there is one: in the live mode usually none, the <video> is the picture
VideoControl.prototype.getCurrentImage = function () {
  return this.currentImage
};
// The picture of `frame` from the cache: resolves with it / what is held now, or nothing
VideoControl.prototype.requestFrameImage = function (frame) {
  return this.videoCache.request(frame)
};
VideoControl.prototype.peekFrameImage = function (frame) {
  return this.videoCache.peek(frame)
};
// 'absent', 'queued', 'decoding' or 'ready'
VideoControl.prototype.frameState = function (frame) {
  return this.videoCache.state(frame)
};
VideoControl.prototype.prefetchFrames = function (frames) {
  return this.videoCache.prefetch(frames)
};
VideoControl.prototype.getFrameCrop = function (frame, rect) {
  return this.videoCache.crop(frame, rect)
};
VideoControl.prototype.cancelCacheQueue = function () {
  this.videoCache.cancel()
};
VideoControl.prototype.resetCache = function () {
  this.videoCache.resetCache()
};
// What the cache holds of the video shown (VideoCache.status())
VideoControl.prototype.cacheStatus = function () {
  return this.videoCache.status()
};
// One listener, called whenever the content or the queue of the cache changed
VideoControl.prototype.watchCacheStatus = function (listener) {
  this.videoCache.onStatusChanged = listener
};
VideoControl.prototype.unwatchCacheStatus = function (listener) {
  if (this.videoCache.onStatusChanged === listener) this.videoCache.onStatusChanged = null
};

VideoControl.prototype.onVideoCacheParamsChanged = function (event) {
  // Read from GUI
  this.videoCache.setCacheSize($('#videoCacheSize').val())

  // Update GUI
  $('#videoCacheSize').val(String(this.videoCache.opts.videoCacheSize))
};
// "Image cache" of the video settings: the frames preloaded around the current one. A bad entry goes back to the value in use
VideoControl.prototype.onPreloadParamsChanged = function () {
  const read = (id, current) => {
    const text = $(id).val().trim()
    const n = Number(text)
    const value = text !== '' && Number.isInteger(n) && n >= 0 && n <= 10000 ? n : current
    $(id).val(String(value))
    return value
  }
  this.preloadSpanBefore = read('#preloadSpanBefore', this.preloadSpanBefore)
  this.preloadSpanAfter = read('#preloadSpanAfter', this.preloadSpanAfter)
};
// "Frame loading" of the video settings. An entry that is not a whole number in range goes back to the value in use
VideoControl.prototype.onFrameLoadingParamsChanged = function () {
  const read = (id, current, max) => {
    const text = $(id).val().trim()
    const n = Number(text)
    const value = text !== '' && Number.isInteger(n) && n >= 0 && n <= max ? n : current
    $(id).val(String(value))
    return value
  }
  const ahead = read('#lookAheadBuffer', this.videoCache.opts.lookAheadBuffer, 20)
  const behind = read('#lookBackBuffer', this.videoCache.opts.lookBackBuffer, 20)
  for (const driver of [this.live, this.videoCache]) {
    driver.opts.lookAheadBuffer = ahead
    driver.opts.lookBackBuffer = behind
  }
  this.pendingDelay = read('#pendingDelay', this.pendingDelay, 10000)
};

// #MARK ### Play/pause

VideoControl.prototype.playRateInputChanged = function () {
  let text = $("#playRate").val();
  let a = text.split("/");
  if (a.length == 1) {
    this.playbackRate = Number(text);
  } else if (a.length == 2) {
    this.playbackRate = Number(a[0]) / Number(a[1]);
  } else {
    console.log(
      "playRateInputChanged: ERROR, playRate format not recognized. playRate=",
      text
    );
    return;
  }
  this.live.setPlaybackRate(this.playbackRate);
};

VideoControl.prototype.playPauseVideo = function (option) {
  if (logging.guiEvents) console.log("playPauseVideo()");
  if (this.playingState == "paused" || this.playingState == "playingBackwards") {
    this.playForwards(option);
  } else {
    this.pause();
  }
};
VideoControl.prototype.playPauseVideoBackward = function (option) {
  if (logging.guiEvents) console.log("playPauseVideoBackward()");
  if (this.playingState == "paused" || this.playingState == "playingForwards") {
    this.playBackwards(option);
  } else {
    this.pause();
  }
};
VideoControl.prototype.playForwards = function (option) {
  if (logging.frameEvents) console.log("playForwards");
  this.play(1, { everyFrame: Number(option) == 2 })
};
VideoControl.prototype.playBackwards = function (option) {
  if (logging.frameEvents) console.log("playBackwards");
  this.play(-1, { everyFrame: Number(option) == 2 })
};
// Plays from the frame asked for last: see VideoPlay.prepare for the options `first`, `last`, `repeat` and `everyFrame`
VideoControl.prototype.play = function (direction, options) {
  this.pause()
  this.playingState = direction > 0 ? "playingForwards" : "playingBackwards"
  this.player.prepare(direction, options)
  this.timing.presented = [] // the rate of this play only
  if (this.isPlayEnd(this.getRequestedFrame())) { this.pause(); return; }
  this.player.start()
  this.updateNavigationView();
};
VideoControl.prototype.pause = function () {
  // Was playing, pause
  if (logging.frameEvents) console.log("pause");

  this.playingState = "paused"
  this.player.stop();
  this.live.pause();
  this.updateNavigationView();
};

// Whether the play has no frame after `frame`
VideoControl.prototype.isPlayEnd = function (frame) {
  return this.playingState != "paused" && this.player.isEnd(frame)
};

// The picture of the shown frame in video mode: the <video>, or the held copy / snapshot of the shown frame
VideoControl.prototype.getCurrentPicture = function () {
  return this.currentImage || this.live.getPicture()
};
// Paints the shown picture on `ctx`: the arguments of `drawImage` follow the picture (`dx, dy` or the source and destination
// rectangles). False when there is none to paint (a cache mode whose frame is not there). Views never test live or cache.
VideoControl.prototype.drawCurrent = function (ctx, ...rect) {
  const picture = this.isLiveMode() ? this.getCurrentPicture() : this.currentImage
  if (!picture) return false
  // The picture is always copied: the canvas is the frame the overlay is drawn on, in sync with it
  ctx.drawImage(picture, ...rect)
  return true
};
// Option of the live video: each frame shown is copied at once onto a canvas of the video size, which the views then draw
// from, instead of reading the <video> when they draw (it may be elsewhere by then)
VideoControl.prototype.setSnapshot = function (on) {
  this.live.setSnapshot(on)
};

// Switch of the live video, to compare: one buffer (the <video> is the picture) or two (VideoCanvas.request)
VideoControl.prototype.setTwoBuffers = function (on) {
  this.live.setBuffers(on ? 2 : 1) // drops the requests pending: the frame asked for last is shown again
  if (this.currentMode == "video" && this.isValidVideo && !this.flagLoadingVideo) this.requestFrame(this.getRequestedFrame())
};

// #MARK # Change current frame

// Changes the frame source ("video" or "cache") and shows the current frame (the latest requested one) from it
VideoControl.prototype.setMode = function (mode) {
  this.pause()
  let frame = this.getRequestedFrame()
  if (this.currentMode == "cache-preview") {
    this.hover.end()
    this.currentMode = this.savedMode
    frame = this.savedFrame
  }
  this.currentMode = mode
  // No video to ask: nothing to show yet (a load requests its own frame)
  if (!this.isValidVideo || this.flagLoadingVideo) this.page.redrawNeeded()
  else this.seekFrame(frame)
};
VideoControl.prototype.startSeekTimer = function () {
  this.seekWallTime = performance.now();
  this.seekTiming = true;
};

// The one entry of a seek: it stops the play, then requests the frame. `useFastSeek`: 'preview' / 'end-preview' of the hover
VideoControl.prototype.seekFrame = function (frame, useFastSeek) {
  if (useFastSeek == "preview") {
    // Legacy ChronoControl call to seek preview frame
    if (this.currentMode != "cache-preview") {  
      this.savedMode = this.currentMode;
      this.savedFrame = this.getRequestedFrame();
      console.log("videoControl.seekFrame: start-preview, saved mode", this.savedMode, " saved frame", this.savedFrame);
      this.currentMode = "cache-preview";
    }
  } else if (useFastSeek == "end-preview") {
    if (this.currentMode == "cache-preview") {
      this.hover.end();
      this.currentMode = this.savedMode;
      if (frame==-1) frame = this.savedFrame;
      console.log("videoControl.seekFrame: end-preview, come back to mode", this.savedMode, 
        " and frame,savedFrame", frame, this.savedFrame);
    } else {
      console.log("videoControl.seekFrame: end-preview, ignore, not in cache-preview mode", this.currentMode);
      return
    }
  }
  if ((frame<0)|(frame>=getVideoInfo().nframes)) {
    console.log("VideoControl.seekFrame: ABORTED, frame out of bounds",frame)
    return;
  }
  if (!useFastSeek && this.playingState != "paused") this.pause() // a seek ends the play (the hover waits for it)
  this.requestFrame(frame)
};
// Requests `frame` of the current mode. The frame next to the one asked for last is a step (the next ones are expected
// too), any other is a jump. The play comes here: it is no seek. The promise is settled once the answer is dealt with
VideoControl.prototype.requestFrame = function (frame) {
  if ((frame<0)|(frame>=getVideoInfo().nframes)) {
    console.log("VideoControl.requestFrame: ABORTED, frame out of bounds",frame)
    return;
  }
  const delta = frame - this.getRequestedFrame()
  const step = Math.abs(delta) === 1 ? delta : 0
  this.requestedFrame = frame;
  const ticket = this.newTicket();
  this.awaitFrame(frame);
  this.startSeekTimer();
  frameMark('requested', frame, { mode: this.currentMode });

  if (this.currentMode == "cache") {
    //this.currentMode = "cache";
    if (logging.frameEvents)
      console.log("videoControl.seekFrame: CACHE, f=", frame);
    return this.presentWhenReady("cache", this.videoCache, frame, step, ticket)
  } else if (this.currentMode == "cache-preview") {
    if (logging.frameEvents)
      console.log("videoControl.seekFrame: CACHE PREVIEW, f=", frame);
    this.hover.query(frame); // shows the frame when available, if still hovered then
    return Promise.resolve()
  } else if (this.currentMode == "video") {
    //this.currentMode = "video";
    if (logging.frameEvents)
      console.log("videoControl.seekFrame: VIDEO2, f=", frame);
    // The <video> is the picture of the shown frame until it is asked for another one: it then leaves that frame. A play
    // keeps asking, and the views draw in between: the shown frame is then held
    if (this.player.isRunning() && this.currentImage === undefined) this.currentImage = this.live.holdPicture()
    return this.presentWhenReady("video", this.live, frame, step, ticket)
  }
};
// Asks `driver` for the picture of `frame` (a jump takes over from the requests on their way), and for the frames expected
// after it; shows it once there. Each answer of a run of steps is shown, so frames are drawn on the way
VideoControl.prototype.presentWhenReady = function (source, driver, frame, step, ticket) {
  const offset = getVideoInfo().frameoffset
  return driver.request(frame + offset, this.expectedFrames(frame, step, driver.opts).map(f => f + offset), { display: true, force: !step })
    .then((img) => {
      if (img === null) return // replaced by a newer request: that one is waited for
      if (ticket.generation !== this.videoGeneration) return // another video since
      this.showAnswer(ticket, source, frame, img)
    }, (err) => {
      // cancelled: nobody waits for this frame any more
      if (!VideoCache.isCanceled(err)) console.error('videoControl.seekFrame getFrameImageAsync ERROR',err)
      // playback waits for the requested frame: it stops if that one will not come
      if (!this.isLatest(ticket)) return
      this.stopWaiting() // nothing more will come
      if (this.playingState != "paused") this.pause()
    });
};
VideoControl.prototype.showAnswer = function (ticket, source, frame, picture) {
  frameMark('ready', frame)
  this.present(source, frame, picture)
  if (!this.isLatest(ticket)) this.awaitFrame(this.requestedFrame) // a frame on the way: the one asked for is to come
};
// The frames likely to be asked for after `frame`, reached by `step` (0 for a jump: none), in order of priority. The options
// of the driver say how many further on (lookAheadBuffer) and behind (lookBackBuffer)
VideoControl.prototype.expectedFrames = function (frame, step, { lookAheadBuffer, lookBackBuffer }) {
  if (!step) return []
  const frames = []
  for (let k = 1; k <= lookAheadBuffer; k++) frames.push(frame + k * step)
  for (let k = 1; k <= lookBackBuffer; k++) frames.push(frame - k * step)
  return frames.filter(f => f >= 0 && f < getVideoInfo().nframes)
};
VideoControl.prototype.newTicket = function () {
  this.requestCount += 1
  return { generation: this.videoGeneration, request: this.requestCount }
};
// Whether nothing was requested since, in the same video
VideoControl.prototype.isLatest = function (ticket) {
  return ticket.generation === this.videoGeneration && ticket.request === this.requestCount
};
// The delay counts from the first request that left another frame on screen: requests that follow do not restart it
VideoControl.prototype.awaitFrame = function (frame) {
  const onScreen = frame === this.currentFrame && (this.currentMode == "video" || this.currentImage !== undefined)
  if (onScreen) { this.stopWaiting(); return }
  if (this.pendingTimer === undefined)
    this.pendingTimer = setTimeout(() => { this.waiting = true; this.page.waitingChanged() }, this.pendingDelay)
};
VideoControl.prototype.isWaiting = function () { return this.waiting };
// Nothing is waited for any more, and the page is not told: for `present`, whose frame views show it
VideoControl.prototype.clearWaiting = function () {
  clearTimeout(this.pendingTimer)
  this.pendingTimer = undefined
  this.waiting = false
};
// Same, and the page is told if it was showing the wait: when no frame is presented (failed request, new video)
VideoControl.prototype.stopWaiting = function () {
  const was = this.waiting
  this.clearWaiting()
  if (was) this.page.waitingChanged()
};
// The frame asked for last, shown or not yet. The <video> of video mode holds it itself (also while it plays)
VideoControl.prototype.getRequestedFrame = function () {
  if (this.currentMode == "video" && this.isValidVideo && !this.flagLoadingVideo)
    return Math.min(this.getCurrentVideoFrame(), getVideoInfo().nframes - 1)
  return this.requestedFrame
};
// Steps count from the latest requested frame: three presses give +3, whatever the loading speed (ADR 0023)
VideoControl.prototype.step = function (frames) {
  const frame = Math.floor(this.getRequestedFrame() + frames)
  if ((frame<0)|(frame>=getVideoInfo().nframes)) {
    console.log("VideoControl.step: ABORTED, frame out of bounds",frame)
    return;
  }
  if (this.playingState != "paused") this.pause();
  this.requestFrame(frame)
};
VideoControl.prototype.rewind = function (frames) {
  this.step(-(frames || 1))
};
VideoControl.prototype.forward = function (frames) {
  this.step(frames || 1)
};
VideoControl.prototype.rewind2 = function () {
  this.rewind(getVideoInfo().videofps); // 1s
};
VideoControl.prototype.forward2 = function () {
  this.forward(getVideoInfo().videofps);
};
VideoControl.prototype.rewind3 = function () {
  this.rewind(getVideoInfo().videofps * 10); // 10s
};
VideoControl.prototype.forward3 = function () {
  this.forward(getVideoInfo().videofps * 10);
};
VideoControl.prototype.rewind4 = function () {
  this.rewind(getVideoInfo().videofps * 60); // 1 min
};
VideoControl.prototype.forward4 = function () {
  this.forward(getVideoInfo().videofps * 60);
};

VideoControl.prototype.preloadCache = function (centerFrame) {
  function interval(start, end) {
    return Array.from({length: end-start+1}, (x, i) => start+i);
  }

  if (centerFrame == undefined) centerFrame = this.currentFrame

  let f1 = Math.max(0, centerFrame - this.preloadSpanBefore)
  let f2 = Math.min(getVideoInfo().nframes-1, centerFrame + this.preloadSpanAfter)
  console.log("preloadCache, centerFrame", centerFrame,", interval", f1,f2)

  let frames = interval( centerFrame, f2 )
  this.videoCache.prefetch(frames)
  frames = interval( f1, centerFrame-1 )
  this.videoCache.prefetch(frames)
};

// # Get current frame/time // FIXME: move logic to specific frameChanged callbacks
VideoControl.prototype.getCurrentVideoFrame = function () {
  return this.live.getFrame() - getVideoInfo().frameoffset;
};
VideoControl.prototype.getCurrentFrame = function () {
  // Modified only by present
  // To try to sync currentFrame with the actual frame shown
  return this.currentFrame;
};
// In seconds, or as text (h:m:s.ms) when `format` is true
VideoControl.prototype.getCurrentVideoTime = function (format) {
  const seconds = this.live.getMilliseconds() / 1000.0;
  return format ? this.live.formatTime(seconds) : seconds;
};
VideoControl.prototype.getCurrentRealDate = function (format) {
  var D = new Date(getVideoInfo().starttime);
  D = new Date(
    D.getTime() +
    (this.live.getMilliseconds() * getVideoInfo().videofps) / getVideoInfo().realfps
  );
  return D;
};
VideoControl.prototype.frameToTime = function (frame) {
  var D = new Date(getVideoInfo().starttime);
  var sec = (frame - getVideoInfo().frameoffset) / getVideoInfo().realfps;
  D = new Date(D.getTime() + sec * 1000);
  return D;
};

// #MARK ## View

VideoControl.prototype.updateNavigationView = function () {
  const playingState = this.playingState;
  if (playingState == "paused") {
    $("#play").value = "Play";
    $("#play").removeClass("playing");
    $("#playbackward").value = "Play Backwards";
    $("#playbackward").removeClass("playing");
  } else if (playingState == "playingForwards") {
    // Forwards
    $("#play").value = "Pause";
    $("#play").addClass("playing");
    $("#playbackward").value = "Play Backwards";
    $("#playbackward").removeClass("playing");
  } else if (playingState == "playingBackwards") {
    // Backwards
    $("#play").value = "Play";
    $("#play").removeClass("playing");
    $("#playbackward").value = "Pause";
    $("#playbackward").addClass("playing");
  } else {
    console.log("ERROR: unknown playingState:", playingState);
  }
};

// Event handler
VideoControl.prototype.onFrameTextChanged = function () {
  let frame = Number($("#currentFrame").val());
  this.seekFrame(frame);
};

// A frame presented by the <video> during its native play, with its number (the live driver reports it). At its very end,
// currentTime is the duration: the picture is still the last frame
VideoControl.prototype.onPlayFrame = function (presented) {
  if (this.flagLoadingVideo) return; // the new source resets currentTime: nobody asked for that frame
  if (this.currentMode != "video") {
    console.log("VideoControl.onPlayFrame: DISMISSED event, currentMode=", this.currentMode);
    return;
  }
  const frame = Math.min(presented - getVideoInfo().frameoffset, getVideoInfo().nframes - 1);

  if (logging.frameEvents) console.log("videoControl.onPlayFrame", frame);
  frameMark('ready', frame);

  if (!this.isValidVideo) {
    console.log("videoControl.onPlayFrame ABORT, no valid video");
    return
  }

  this.present("video", frame, this.live.snapshotIfOn()) // taken here, in the turn the element reports the frame
}

// The one step that shows a frame: it becomes the shown one, then picture and overlay are drawn and the other views
// told, all in the same turn. `source` is the mode the frame comes from; `picture` is its image in the cache modes,
// and in video mode the held copy of a frame the <video> has left (otherwise none: the <video> is the picture)
VideoControl.prototype.present = function (source, frame, picture) {
  if (this.currentMode != source) {
    console.log("VideoControl.present: DISMISSED frame", frame, "of", source, ", currentMode=", this.currentMode);
    return;
  }
  this.currentFrame = frame;
  this.currentImage = picture === this.live.element ? undefined : picture; // the <video> is read when drawn, no copy
  frameMark('presented', frame) // the picture is the current one: after the snapshot, if any
  this.noteTiming()
  this.clearWaiting() // the frame views below show it
  if (this.currentMode != "cache-preview" && this.isPlayEnd(this.currentFrame)) this.pause(); // the model first, then the views
  this.page.currentFrameReady() // picture and frame are set: the views follow (refresh.frame)
};

// Notes how long the frame just presented took: from its request for a seek, from the frame before for a play
VideoControl.prototype.noteTiming = function () {
  const now = performance.now()
  const timing = this.timing
  timing.presentedAt = now
  if (this.playingState != "paused") {
    timing.kind = 'play'
    timing.presented.push(now)
    if (timing.presented.length > 25) timing.presented.shift()
  } else if (this.seekTiming) {
    timing.kind = 'seek'
    timing.seekMs = now - this.seekWallTime
    if (logging.frameEvents)
      console.log("Seek elapsed=" + timing.seekMs / 1000.0 + " s");
  }
  this.seekTiming = false
};
// The speed of the frame just presented, or undefined (no frame since the video was loaded):
// {kind: 'play', fps: rate of the last frames shown, since: ms since the frame was presented}, or
// {kind: 'seek', ms: from the request to the frame presented, since: ...}
VideoControl.prototype.frameTiming = function () {
  const { kind, seekMs, presented, presentedAt } = this.timing
  const since = performance.now() - presentedAt
  if (kind == 'seek') return { kind, ms: seekMs, since }
  if (kind == 'play' && presented.length > 1)
    return { kind, fps: 1000 * (presented.length - 1) / (presented[presented.length - 1] - presented[0]), since }
  return undefined
};

// #MARK ## Loading

// Another video is being loaded: nothing of the frame path of the previous one is kept
VideoControl.prototype.resetFramePath = function () {
  this.flagLoadingVideo = true
  this.pause()
  clearTimeout(this.afterLoadTimer)
  this.delayedSeekFrame = undefined
  if (this.currentMode == "cache-preview") this.currentMode = this.savedMode
  this.hover.end()
  this.videoCache.cancelQueue()
  this.videoGeneration += 1 // no answer asked for the previous video is shown
  this.stopWaiting()
  this.currentImage = undefined
  this.currentFrame = 0
  this.requestedFrame = 0
  this.savedFrame = 0
  this.seekTiming = false
  this.timing = { kind: undefined, seekMs: 0, presented: [], presentedAt: 0 }
};

// WARNING: DEPRECATED. Use loadVideo2 instead
VideoControl.prototype.loadVideo = function (url) {
  if (logging.videoEvents) console.log("loadVideo: url=", url);

  this.resetFramePath();
  this.name = url;
  this.live.setSource(url);
  getVideoInfo().videoURL = url;
  // Update of display handled in callback onVideoLoaded

  let tmp = url.split("/");
  getVideoInfo().videoName = tmp[tmp.length - 1].split(".")[0];

  this.page.videoRequested();
};
VideoControl.prototype.onVideoError = function (event) {
  if (this.live.isUnset()) { // Not yet initialized
    console.log("onVideoError: rawsrc==''");
    //statusWidget.statusUpdate("videoLoad", false, []);
    this.isValidVideo = false;

  } else {
    console.log("onVideoError: could not load ", this.live.getUrl());
    this.page.videoLoadFailed(this.live.getUrl());
    this.isValidVideo = false;
    this.flagLoadingVideo = false;
    
    this.onVideoSizeChanged();
    this.page.redrawNeeded();
  }

};

VideoControl.prototype.onVideoSizeChanged = function () {
  /* Video size */

  var w, h;
  if (this.isValidVideo) {
    ({ width: w, height: h } = this.live.getSize());
  } else {
    w = 600;
    h = 400;
  }

  if (logging.videoEvents) {
    console.log("videoSizeChanged: w=", w, " h=", h);
  }

  //$( this ).trigger('videosize:changed', w,h)
  this.page.videoSizeChanged(w, h);
};
VideoControl.prototype.videoSize = function () {
  if (this.isValidVideo) {
    return {
      left: 0,
      top: 0,
      right: this.live.getSize().width,
      bottom: this.live.getSize().height,
    };
  } else {
    return { left: 0, top: 0, right: 600, bottom: 400 };
  }
};

VideoControl.prototype.onVideoInfoChanged = function () {
  if (logging.videoEvents) console.log("onVideoInfoChanged");

  getVideoInfo().nframes = Math.floor(getVideoInfo().duration * getVideoInfo().videofps);
  this.live.setFrameRate(getVideoInfo().videofps);

  this.page.videoInfoChanged();
  //refreshChronogram()
};

VideoControl.prototype.maxframe = function () {
  return Math.floor(getVideoInfo().duration * getVideoInfo().videofps);
};

VideoControl.prototype.loadVideo2 = function (videoURL, callback) {
  if (logging.videoEvents) console.log("loadVideo2: url=", videoURL);
  this.resetFramePath()
  this.page.videoRequested()

  return this.live.open(videoURL)
}

VideoControl.prototype.onVideoLoaded2 = async function () {
  console.log("onVideoLoaded2: VIDEO loaded ", this.live.getUrl());
  this.page.videoLoaded()

  this.live.setFrameRate(getVideoInfo().videofps)
  this.isValidVideo = true;
  this.onVideoSizeChanged();

  this.flagLoadingVideo = false
  console.log("onVideoLoaded2: trying to refresh, time=", this.live.getMilliseconds() / 1000.0);

  //this.hardRefresh();
  //this.hardRefresh();
  
  // HACKY SOLUTION
  // Video image was blank after loading a video
  // Using these two function calls to force display 
  // of first frame
  //videoControl.forward(1);
  //setTimeout(() => { videoControl.rewind(0); }, 1500);

  if (this.delayedSeekFrame != undefined) {
    console.log("onVideoLoaded2 delayedSeekFrame",this.delayedSeekFrame)
    const frame = this.delayedSeekFrame // read before clearing: the timer used to read the cleared value
    this.delayedSeekFrame = undefined
    this.afterLoadTimer = setTimeout(() => { this.seekFrame(frame); }, 500);
  } else {
    console.log("onVideoLoaded2 delayedSeekFrame undefined")
    this.seekFrame(0);
    this.afterLoadTimer = setTimeout(() => { this.page.redrawNeeded(); }, 500);
  }

  $(this).trigger("video:loaded");

  // Make initial video size larger when loading a video
  //$("#canvasresize")[0].style.height = "650px";
  //overlay.refreshCanvasSize();
}

VideoControl.prototype.delayedSeek = function (frame) {
  console.log("delayedSeek frame=",frame)
  if (this.flagLoadingVideo) {
    console.log("delayedSeek setting for onload event")
    this.delayedSeekFrame = frame
  } else {
    console.log("delayedSeek seeking immediatly")
    this.seekFrame(frame)
  }
}

