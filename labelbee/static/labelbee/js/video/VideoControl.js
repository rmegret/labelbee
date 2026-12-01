/*jshint esversion: 6, asi: true */

// ## VideoControl
// Video Control: frame/time conversion, seek

import { instrument } from "../core/RefreshInstrumentBridge.js";
import { VideoCache } from "./VideoCache.js";
import { VideoCanvas } from "./VideoCanvas.js";
import { HoverControl } from "./HoverControl.js";
import { getVideoInfo } from "./VideoInfo.js";
import { logging, frameMark } from "../core/Notifier.js";

//import {VideoFrame} from "extern/VideoFrame.js";
//var LRUCache = require("extern/lru_cache-master/index").LRUCache


// `page`: what the page does at the control's request (core/VideoPageWiring.js)
export function VideoControl(videoTagId, page) {
  if (this === window) {
    console.log(
      'ERROR: VideoControl should be created with "new VideoControl()"'
    );
    return new VideoControl();
  }

  /* Emit events:
        video:loaded
        frame:changed
        previewframe:changed
        videosize:changed
    */

  this.page = page;
  this.isValidVideo = false;
  this.flagCopyVideoToCanvas = true;
  this.seekWallTime = 0;
  this.seekTiming = false;
  this.playbackRate = 1;
  this.playingState = 'paused'
  this.videoname = "unknownVideo";
  this.currentMode = "video";
  // The frame states (ADR 0023). Requested: set at once by every seek and step, see getRequestedFrame()
  this.requestedFrame = 0;
  // Shown, exactly one: currentFrame with currentImage (its picture in the cache modes). Set by present() only
  this.currentFrame = 0;
  // Ticket of a request: its answer may be shown if canShow() says so
  this.videoGeneration = 0;
  this.requestCount = 0;
  // The run of steps in one direction that the latest request belongs to (direction 0: it is no step): the number of its
  // first request, and of the latest one shown
  this.stepRun = { direction: 0, first: 0, shown: 0 };
  this.stepLoad = undefined; // a paused step of the live video on its way, see requestStep()
  this.stepTimeout = 1000; // ms after which such a load is not waited for any more
  // Pending indicator: a requested frame that is not shown within this delay (ms) is signalled
  this.pendingDelay = 200;
  this.pendingTimer = undefined;
  // Play flows (ADR 0023). Native: the <video> plays by itself, its reports are drawn as the page can follow.
  // Controlled: every frame, each requested by the page. On the live video it is pipelined, see requestLivePicture()
  this.playEveryFrame = false;
  this.liveTicket = undefined; // ticket of the latest pipelined request, until its picture is there

  this.delayedSeekFrame = undefined;

  this.preloadSpanBefore = 50
  this.preloadSpanAfter = 100

  if (typeof videoTagId === "undefined") videoTagId = "video"; // Default HTML5 video tag to attach to

  /*  Drivers (ADR 0023): this.live (VideoCanvas) is the <video id='video'> of the page, which loads, decodes and plays;
      this.videoCache (VideoCache) gives any frame as an image. The rest of the app talks to this control only */
  // The video can end before its last announced frame (`nframes`) is reached
  this.live = new VideoCanvas(videoTagId, getVideoInfo().videofps, {
    frameReport: this.onFrameChangedVideo2.bind(this),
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
VideoControl.prototype.getShownImage = function () {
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

  this.pause();
  this.playingState = "playingForwards"
  if (this.isPlayEnd(this.getRequestedFrame())) { this.pause(); return; }
  this.playEveryFrame = Number(option) == 2
  this.dropLiveRequest()
  if (this.isPipelinedPlay()) {
    this.startPipelinedPlay()
  } else if (this.currentMode == "video") {
    this.live.play(1);
  } else {
    // cache
    this.playStart()
  }

  this.updateNavigationView();
  // Any call to refresh is handled by the frame reports of the live driver (onFrameChangedVideo2)
};
VideoControl.prototype.playBackwards = function (option) {
  if (logging.frameEvents) console.log("playBackwards");

  this.pause();
  this.playingState = "playingBackwards"
  if (this.isPlayEnd(this.getRequestedFrame())) { this.pause(); return; }
  this.playEveryFrame = Number(option) == 2
  this.dropLiveRequest()
  if (this.isPipelinedPlay()) {
    this.startPipelinedPlay()
  } else if (this.currentMode == "video") {
    this.live.play(-1);
  } else {
    // cache
    this.playStart()
  }
  this.updateNavigationView();

  // Any call to refresh is handled by the frame reports of the live driver
};
VideoControl.prototype.pause = function () {
  // Was playing, pause
  if (logging.frameEvents) console.log("pause");

  this.playingState = "paused"
  this.live.pause();
  this.updateNavigationView();
};

// Whether playback in the current direction has no frame after `frame`
VideoControl.prototype.isPlayEnd = function (frame) {
  if (this.playingState == "playingForwards") return frame >= getVideoInfo().nframes - 1
  if (this.playingState == "playingBackwards") return frame <= 0
  return false
};

VideoControl.prototype.playStart = function () {
  this.playLastFrame = -1
  this.playFrame = this.requestedFrame
  window.requestAnimationFrame((timestamp)=>this.playTick(timestamp));
}
VideoControl.prototype.playTick = function (timestamp) {
  if (this.playingState== 'paused') {
    if (logging.frameEvents) console.log("tick->pause");
    return
  }

  if (this.currentMode == "cache-preview") { // playback waits while another frame is previewed
    window.requestAnimationFrame((timestamp)=>this.playTick(timestamp));
    return
  }
  this.playFrame = this.requestedFrame // after a seek, playback goes on from the frame asked for

  let step = 1
  if (this.playingState== 'playingBackwards') {
    step = -1
  }

  if (this.playLastFrame == -1) {
    this.playLastFrame = this.playFrame
    this.playLastTime = timestamp
    this.playFrame += step
    this.seekFrame(this.playFrame, undefined, step)
    window.requestAnimationFrame((timestamp)=>this.playTick(timestamp));
    return
  }
  //console.log("playTick:",timestamp,this.playLastTime, getVideoInfo().videofps)
  if (timestamp - this.playLastTime < 1000/getVideoInfo().videofps/this.playbackRate) {
    // Wait for frame period
    window.requestAnimationFrame((timestamp)=>this.playTick(timestamp));
    return
  }
  if (this.currentFrame != this.playFrame) {
    // didnt display requested frame yet, need to slow down
    window.requestAnimationFrame((timestamp)=>this.playTick(timestamp));
    return
  }

  this.playLastFrame = this.playFrame
  this.playLastTime = timestamp
  this.playFrame += step
  this.seekFrame(this.playFrame, undefined, step)

  window.requestAnimationFrame((timestamp)=>this.playTick(timestamp));
};

// Pipelined play: every frame of the live video, as fast as it can be loaded and drawn
VideoControl.prototype.isPipelinedPlay = function () {
  return this.currentMode == "video" && this.playingState != "paused" && this.playEveryFrame
};
VideoControl.prototype.playDirection = function () {
  return this.playingState == "playingBackwards" ? -1 : 1
};
VideoControl.prototype.startPipelinedPlay = function () {
  const requested = this.getRequestedFrame()
  if (requested !== this.currentFrame || this.live.isSeeking()) { this.seekFrame(requested); return }
  this.currentImage = this.live.holdPicture() // the element is about to leave the shown frame
  this.seekFrame(requested + this.playDirection())
};
// Another play takes over: a pipelined request still on its way no longer counts, the element reports again
VideoControl.prototype.dropLiveRequest = function () {
  this.endStepLoad()
  if (this.liveTicket && this.isLatest(this.liveTicket)) this.newTicket()
  this.liveTicket = undefined
};
// The picture of the shown frame, for every view that draws it
VideoControl.prototype.getShownPicture = function () {
  return this.currentImage || this.live.getPicture()
};
// When frame N is there: it is copied, then N+1 is requested, so it loads while N is drawn. N+1 cannot be presented
// before that draw is over
VideoControl.prototype.requestLivePicture = async function (frame, ticket) {
  this.liveTicket = ticket // until then, the reports of the element are not what shows a frame
  await this.live.seekElement(frame + getVideoInfo().frameoffset)
  if (!this.isLatest(ticket)) return
  this.liveTicket = undefined
  frameMark('ready', frame)
  const next = frame + this.playDirection()
  let held = undefined
  if (this.isPipelinedPlay() && next >= 0 && next < getVideoInfo().nframes) {
    held = this.live.holdPicture()
    this.seekFrame(next)
  }
  this.present("video", frame, held)
  if (held) this.awaitFrame(this.requestedFrame)
};

// Switch of the live video, to compare: one buffer (the <video> is the picture) or two (VideoCanvas.request)
VideoControl.prototype.setTwoBuffers = function (on) {
  this.endStepLoad()
  this.live.setBuffers(on ? 2 : 1)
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
  if (!this.isValidVideo || this.flagLoadingVideo) this.hardRefresh()
  else this.seekFrame(frame)
};
VideoControl.prototype.startSeekTimer = function () {
  this.seekWallTime = new Date().getTime();
  this.seekTiming = true;
};

// `stride` (optional): the step, or that of playback, that leads to this frame; none for a jump
VideoControl.prototype.seekFrame = function (frame, useFastSeek, stride) {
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
  this.requestedFrame = frame;
  const ticket = this.newTicket(stride);
  this.awaitFrame(frame);
  this.startSeekTimer();
  frameMark('requested', frame, { mode: this.currentMode });

  if (this.currentMode == "cache") {
    //this.currentMode = "cache";
    if (logging.frameEvents)
      console.log("videoControl.seekFrame: CACHE, f=", frame);
    this.presentWhenReady("cache", this.videoCache, frame, stride, ticket)
  } else if (this.currentMode == "cache-preview") {
    if (logging.frameEvents)
      console.log("videoControl.seekFrame: CACHE PREVIEW, f=", frame);
    this.hover.query(frame); // shows the frame when available, if still hovered then
  } else if (this.currentMode == "video") {
    //this.currentMode = "video";
    if (logging.frameEvents)
      console.log("videoControl.seekFrame: VIDEO2, f=", frame);
    if (this.isPipelinedPlay()) {
      this.requestLivePicture(frame, ticket)
    } else if (stride && this.playingState == "paused") {
      this.liveTicket = undefined
      this.requestStep(frame, stride, ticket)
    } else if (this.live.opts.buffers > 1 && this.playingState == "paused") {
      this.liveTicket = undefined
      this.presentWhenReady("video", this.live, frame, stride, ticket)
    } else {
      this.liveTicket = undefined
      this.live.seek(frame + getVideoInfo().frameoffset);
      // will call onFrameChangedVideo2 when seeked
    }
  }
};
// Asks `driver` for the picture of `frame`, and for the frames expected after it; shows it once there, if still wanted
VideoControl.prototype.presentWhenReady = function (source, driver, frame, stride, ticket) {
  const offset = getVideoInfo().frameoffset
  driver.request(frame + offset, this.expectedFrames(frame, stride, driver.opts).map(f => f + offset))
    .then((img) => {
      if (!this.canShow(ticket)) return // newer requests were made since
      this.showAnswer(ticket, source, frame, img)
    }, (err) => {
      // cancelled: nobody waits for this frame any more
      if (!VideoCache.isCanceled(err)) console.error('videoControl.seekFrame getFrameImageAsync ERROR',err)
      // playback waits for the requested frame: it stops if that one will not come
      if (!this.isLatest(ticket)) return
      this.settlePending() // nothing more will come
      if (this.playingState != "paused") this.pause()
    });
};
VideoControl.prototype.showAnswer = function (ticket, source, frame, picture) {
  this.stepRun.shown = ticket.request
  frameMark('ready', frame)
  this.present(source, frame, picture)
  if (!this.isLatest(ticket)) this.awaitFrame(this.requestedFrame) // a frame on the way: the one asked for is to come
};
// A paused step of the live video. One load at a time, so that a run of steps shows frames on the way: the element is not
// sent elsewhere while it loads; when there, its frame is drawn and the latest step asked meanwhile is loaded
VideoControl.prototype.requestStep = function (frame, stride, ticket) {
  if (this.stepLoad) this.stepLoad.next = { frame, stride, ticket }
  else this.loadStep(frame, stride, ticket)
};
VideoControl.prototype.loadStep = function (frame, stride, ticket) {
  const load = this.stepLoad = { next: undefined }
  const offset = getVideoInfo().frameoffset
  const buffered = this.live.opts.buffers > 1
  const loading = buffered
    ? this.live.request(frame + offset, this.expectedFrames(frame, stride, this.live.opts).map(f => f + offset))
    : this.live.seekElement(frame + offset)
  // The element then goes where it was last asked to, and reports it
  load.timer = setTimeout(() => { if (this.stepLoad === load) this.endStepLoad() }, this.stepTimeout)
  loading.then((picture) => {
    if (this.stepLoad !== load) return // another kind of request took over
    clearTimeout(load.timer)
    this.stepLoad = undefined
    if (!this.canShow(ticket)) return
    let shown = buffered ? picture : undefined
    const next = load.next
    if (next) {
      if (!buffered) shown = this.live.holdPicture() // the element is about to leave it
      this.loadStep(next.frame, next.stride, next.ticket)
    }
    this.showAnswer(ticket, "video", frame, shown)
  })
};
// Gives up the step on its way: the element goes to the latest frame asked for, and reports it
VideoControl.prototype.endStepLoad = function () {
  if (!this.stepLoad) return
  this.newTicket() // drops it
  this.live.seek(this.requestedFrame + getVideoInfo().frameoffset)
};
// The frames likely to be asked for after `frame`, reached by `stride`, in order of priority. The options of the driver
// say how many further on (lookAheadBuffer) and behind (lookBackBuffer)
VideoControl.prototype.expectedFrames = function (frame, stride, { lookAheadBuffer, lookBackBuffer }) {
  if (!stride) return []
  const frames = []
  for (let k = 1; k <= lookAheadBuffer; k++) frames.push(frame + k * stride)
  for (let k = 1; k <= lookBackBuffer; k++) frames.push(frame - k * stride)
  return frames.filter(f => f >= 0 && f < getVideoInfo().nframes)
};
VideoControl.prototype.newTicket = function (stride) {
  this.requestCount += 1
  const direction = Math.sign(stride || 0)
  if (!direction || direction !== this.stepRun.direction) {
    this.stepRun = { direction, first: this.requestCount, shown: 0 }
    this.dropStepLoad()
  }
  return { generation: this.videoGeneration, request: this.requestCount }
};
// Whether nothing was requested since, in the same video
VideoControl.prototype.isLatest = function (ticket) {
  return ticket.generation === this.videoGeneration && ticket.request === this.requestCount
};
// The latest request, or in a run of steps one that is newer than the frame shown: the display only goes forward
VideoControl.prototype.canShow = function (ticket) {
  if (this.isLatest(ticket)) return true
  const run = this.stepRun
  return ticket.generation === this.videoGeneration && run.direction !== 0
    && ticket.request >= run.first && ticket.request > run.shown
};
VideoControl.prototype.dropStepLoad = function () {
  if (this.stepLoad) clearTimeout(this.stepLoad.timer)
  this.stepLoad = undefined
};
// The delay counts from the first request that left another frame on screen: requests that follow do not restart it
VideoControl.prototype.awaitFrame = function (frame) {
  const onScreen = frame === this.currentFrame && (this.currentMode == "video" || this.currentImage !== undefined)
  if (onScreen) { this.settlePending(); return }
  if (this.pendingTimer === undefined)
    this.pendingTimer = setTimeout(() => $('#currentFrame').addClass('pending'), this.pendingDelay)
};
VideoControl.prototype.settlePending = function () {
  clearTimeout(this.pendingTimer)
  this.pendingTimer = undefined
  $('#currentFrame').removeClass('pending')
};
// The frame asked for last, shown or not yet. The <video> of video mode holds it itself (also while it plays)
VideoControl.prototype.getRequestedFrame = function () {
  if (this.currentMode == "video" && this.isValidVideo && !this.flagLoadingVideo && !this.stepLoad)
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
  const stride = frame - this.getRequestedFrame()
  if (this.playingState != "paused") this.pause();
  this.seekFrame(frame, undefined, stride)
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
  // Modified only by onFrameChanged
  // To try to sync currentFrame with the actual frame shown
  return this.currentFrame;
};
VideoControl.prototype.getCurrentVideoTime = function (format) {
  return this.live.getMilliseconds() / 1000.0;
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

// This callback is the only one that should handle frame changes. It is called automatically by the live driver
VideoControl.prototype.onFrameChangedVideo2 = function (presented) {
  //console.log("videoControl.onFrameChangedVideo2");
  if (this.flagLoadingVideo) return; // the new source resets currentTime: nobody asked for that frame
  if (this.currentMode != "video") {
    console.log("onFrameChangedVideo2: DISMISSED event, currentMode=", this.currentMode);
    return;
  }
  if (this.liveTicket && this.isLatest(this.liveTicket)) return; // pipelined: requestLivePicture() shows the frame
  if (this.stepLoad) return; // paused step: loadStep() shows the frame
  //this.currentMode = "video";
  // A frame presented during native play comes with its number. Otherwise the <video> is at the latest requested one:
  // no ticket needed. At its very end, currentTime is its duration: the picture is still the last frame
  const reported = presented === undefined ? this.getCurrentVideoFrame() : presented - getVideoInfo().frameoffset;
  const frame = Math.min(reported, getVideoInfo().nframes - 1);

  if (this.seekTiming) {
    this.seekTiming = false;
    let elapsed = (new Date().getTime() - this.seekWallTime) / 1000.0;
    if (logging.frameEvents)
      console.log(
        "Seek frame " + frame + ": elapsed=" + elapsed + " s"
      );
  }

  if (logging.frameEvents) console.log("videoControl.onFrameChangedVideo2", frame);
  frameMark('ready', frame);

  if (!this.isValidVideo) {
    console.log("videoControl.onFrameChangedVideo2 ABORT, no valid video");
    return
  }

  this.present("video", frame)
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
  this.currentImage = picture;
  this.settlePending()
  this.page.frameShown()
};

// What follows a change of the shown frame; also called to draw it again (refresh.frame)
VideoControl.prototype.onFrameChanged = function (event) {
  if (logging.frameEvents) console.log("frameChanged", this.currentFrame);

  this.page.beforeDraw(this);
  this.hardRefresh();
  const drawnFrame = this.currentFrame;
  frameMark('drawn', drawnFrame); // picture and overlay are drawn (not: shown on the screen)

  // Trigger public event
  // listened by:
  // - ChronoControl to change trackWindow View and timeMark View
  // - OverlayControl to redraw overlay
  // (Update: videoControl.hardRefresh calls overlay.hardRefresh directly. Synchronicyt issue?)
  $(this).trigger('frame:changed')
  frameMark('views', drawnFrame); // the listeners of frame:changed are done
  if (logging.frameTiming) requestAnimationFrame(() => frameMark('animationframe', drawnFrame));
  if (this.currentMode != "cache-preview" && this.isPlayEnd(this.currentFrame)) this.pause();
}

// "Video Time" and "Real Time": they also change with the start time and the real FPS (hub step refresh.timeBase)
VideoControl.prototype.updateTimeFields = function () {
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
    var o = date.getTimezoneOffset();
    var h = Math.floor(Math.abs(o) / 60);
    var m = Math.abs(o) % 60;
    o = o === 0 ? "Z" : (o < 0 ? "+" : "-") + pad(h) + ":" + pad(m);
    return day + "T" + time; //+o;
  }

  $("#vidTime").html(
    "Video Time: " + this.live.formatTime(this.getCurrentVideoTime())
  );
  $("#realTime").html(
    "Real Time: " + toLocaleISOString(this.getCurrentRealDate())
  );
};

VideoControl.prototype.updateVideoControlForm = function () {
  $('#currentFrame').val('' + this.currentFrame)
  this.updateTimeFields();
};

VideoControl.prototype.hardRefresh = function () {
  // Hard refresh when video or frame changed

  if (logging.frameEvents) console.log("hardRefresh", this.currentFrame);

  this.refresh();
};
VideoControl.prototype.refresh = function () {
  // Refresh when frame changed

  if (logging.frameEvents)
    console.log("videoControl.refresh", this.currentFrame);

  this.updateVideoControlForm();

  this.page.draw(this);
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
  this.dropStepLoad()
  this.settlePending()
  this.currentImage = undefined
  this.currentFrame = 0
  this.requestedFrame = 0
  this.savedFrame = 0
  this.seekTiming = false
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
    this.hardRefresh();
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
    this.afterLoadTimer = setTimeout(() => { this.hardRefresh(); }, 500);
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

// Entry points of the refresh (ADR 0009 step 0): logged by `refreshLog`
VideoControl.prototype.refresh = instrument("overlay", "VideoControl.refresh", VideoControl.prototype.refresh);
VideoControl.prototype.onFrameChanged = instrument("frame", "VideoControl.onFrameChanged", VideoControl.prototype.onFrameChanged);
