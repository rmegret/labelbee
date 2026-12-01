/*jshint esversion: 6, asi: true */

// ## VideoControl
// Video Control: frame/time conversion, seek

import { videoManager, fromServerDialog, videoControl, overlay } from '../core/PageObjects.js';
import { statusWidget } from "../core/StatusWidget.js";
import { instrument } from "../core/RefreshInstrumentBridge.js";
import { VideoCache } from "./VideoCache.js";
import { HoverControl } from "./HoverControl.js";
import { getVideoInfo } from "./VideoInfo.js";
import { url_for } from "../core/Utils.js";
import { updateChronoXDomainFromVideo } from "../chrono/ChronoRender.js";
import { tagsFromServer } from "../commands/LoadFromServer.js";
import { logging, frameMark } from "../core/Notifier.js";
import { selection } from "../annotation/SelectionModelBridge.js";

import { hashState } from "../core/HashState.js";

//import {VideoFrame} from "extern/VideoFrame.js";
//var LRUCache = require("extern/lru_cache-master/index").LRUCache


export function VideoControl(videoTagId) {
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
  // Ticket of a request: only the answer to the latest one may be shown, see isLatest()
  this.videoGeneration = 0;
  this.requestCount = 0;
  // Pending indicator: a requested frame that is not shown within this delay (ms) is signalled
  this.pendingDelay = 200;
  this.pendingTimer = undefined;
  // Play flows (ADR 0023). Native: the <video> plays by itself, its reports are drawn as the page can follow.
  // Controlled: every frame, each requested by the page. On the live video it is pipelined, see requestLivePicture()
  this.playEveryFrame = false;
  this.liveTicket = undefined; // ticket of the latest pipelined request, until its picture is there
  this.heldPicture = undefined; // canvas copy of the shown frame, while the <video> loads the next one

  this.delayedSeekFrame = undefined;

  this.preloadSpanBefore = 50
  this.preloadSpanAfter = 100

  if (typeof videoTagId === "undefined") videoTagId = "video"; // Default HTML5 video tag to attach to

  /*  Architecture:
      this.video is handle to <video id='video'> HTML tag is responsible for loading and decoding the video
      this.video2 is VideoFrame API to control this.video frame by frame
      */
  this.video2 = new VideoFrame({
    id: videoTagId,
    /* We use the fps declared in the video here, even if not real */
    frameRate: getVideoInfo().videofps,
    callback: this.onFrameChangedVideo2.bind(this), // VERY IMPORTANT: all frame changes (play,next,prev...) trigger this callback. No refresh should be done outside of this callback
  });
  this.video2.onListen = function () {
    console.log("video2.onListen");
  };
  this.video2.onStopListen = function () {
    console.log("video2.onStopListen");
  };

  this.video = this.video2.video; // Same as $('#video')[0]
  this.video.onloadeddata = this.onVideoLoaded2.bind(this);
  this.video.onerror = this.onVideoError.bind(this);
  // The video can end before its last announced frame (`nframes`) is reached
  this.video.addEventListener('ended', () => this.pause());

  this.videoCache = new VideoCache(this);

  this.hover = new HoverControl(this); // hover preview queries (cache-preview mode)
}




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
  this.video2.setPlaybackRate(this.playbackRate);
};

VideoControl.prototype.playPauseVideo = function (option) {
  if (logging.guiEvents) console.log("playPauseVideo()");
  //let playingState = this.video2.playingState();
  if (this.playingState == "paused" || this.playingState == "playingBackwards") {
    this.playForwards(option);
  } else {
    this.pause();
  }
};
VideoControl.prototype.playPauseVideoBackward = function (option) {
  if (logging.guiEvents) console.log("playPauseVideoBackward()");
  //let playingState = this.video2.playingState();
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
    this.video2.playForwards();
  } else {
    // cache
    this.playStart()
  }

  this.updateNavigationView();
  // Any call to refresh is handled by the video2 callback to onFrameChanged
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
    //this.video2.stopListen(); // Cut any other play occuring
    this.video2.playBackwards(); // no native backward play: one seek after the other, at the frame rate
  } else {
    // cache
    this.playStart()
  }
  this.updateNavigationView();

  // Any call to refresh is now handled by the video2 callback to onFrameChanged
};
VideoControl.prototype.pause = function () {
  // Was playing, pause
  if (logging.frameEvents) console.log("pause");

  this.playingState = "paused"
  this.video2.video.pause();
  this.video2.stopListen();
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
    this.seekFrame(this.playFrame)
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
  this.seekFrame(this.playFrame)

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
  if (requested !== this.currentFrame || this.video.seeking) { this.seekFrame(requested); return }
  this.currentImage = this.holdPicture() // the element is about to leave the shown frame
  this.seekFrame(requested + this.playDirection())
};
// Another play takes over: a pipelined request still on its way no longer counts, the element reports again
VideoControl.prototype.dropLiveRequest = function () {
  if (this.liveTicket && this.isLatest(this.liveTicket)) this.newTicket()
  this.liveTicket = undefined
};
// A copy of the picture the <video> holds
VideoControl.prototype.holdPicture = function () {
  if (!this.heldPicture) this.heldPicture = document.createElement('canvas')
  const canvas = this.heldPicture
  if (canvas.width !== this.video.videoWidth || canvas.height !== this.video.videoHeight) {
    canvas.width = this.video.videoWidth
    canvas.height = this.video.videoHeight
  }
  canvas.getContext('2d').drawImage(this.video, 0, 0)
  return canvas
};
// The picture of the shown frame, for every view that draws it
VideoControl.prototype.getShownPicture = function () {
  return this.currentImage || this.video
};
// Seeks the <video>; resolves once it holds the picture of `frame`
VideoControl.prototype.loadLivePicture = function (frame) {
  const video = this.video
  const target = frame + getVideoInfo().frameoffset
  if (!video.seeking && this.video2.get() === target) return Promise.resolve() // no new picture will be presented
  const seeked = new Promise((resolve) => video.addEventListener('seeked', resolve, { once: true }))
  const presented = new Promise((resolve) => video.requestVideoFrameCallback(resolve))
  this.video2.seekTo({ frame: target });
  return Promise.all([seeked, presented])
};
// When frame N is there: it is copied, then N+1 is requested, so it loads while N is drawn. N+1 cannot be presented
// before that draw is over
VideoControl.prototype.requestLivePicture = async function (frame, ticket) {
  this.liveTicket = ticket // until then, the reports of the element are not what shows a frame
  await this.loadLivePicture(frame)
  if (!this.isLatest(ticket)) return
  this.liveTicket = undefined
  frameMark('ready', frame)
  const next = frame + this.playDirection()
  let held = undefined
  if (this.isPipelinedPlay() && next >= 0 && next < getVideoInfo().nframes) {
    held = this.holdPicture()
    this.seekFrame(next)
  }
  this.present("video", frame, held)
  if (held) this.awaitFrame(this.requestedFrame)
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
  this.requestedFrame = frame;
  const ticket = this.newTicket();
  this.awaitFrame(frame);
  this.startSeekTimer();
  frameMark('requested', frame, { mode: this.currentMode });

  if (this.currentMode == "cache") {
    //this.currentMode = "cache";
    if (logging.frameEvents)
      console.log("videoControl.seekFrame: CACHE, f=", frame);
    this.videoCache.getFrameImageAsync(this.video.src, frame + getVideoInfo().frameoffset, getVideoInfo().videofps)
      .then((img) => {
        if (!this.isLatest(ticket)) return // a newer request was made since
        frameMark('ready', frame)
        this.present("cache", frame, img)
      }, (err) => {
        // cancelled: nobody waits for this frame any more
        if (!VideoCache.isCanceled(err)) console.error('videoControl.seekFrame getFrameImageAsync ERROR',err)
        // playback waits for the requested frame: it stops if that one will not come
        if (!this.isLatest(ticket)) return
        this.settlePending() // nothing more will come
        if (this.playingState != "paused") this.pause()
      });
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
    } else {
      this.liveTicket = undefined
      this.video2.seekTo({ frame: frame + getVideoInfo().frameoffset });
      // will call onFrameChangedVideo2 when seeked
    }
  }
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
  this.seekFrame(frame)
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
  this.videoCache.preloadFrames(videoControl.video.src, frames, getVideoInfo().videofps)
  frames = interval( f1, centerFrame-1 )
  this.videoCache.preloadFrames(videoControl.video.src, frames, getVideoInfo().videofps)
};

// # Get current frame/time // FIXME: move logic to specific frameChanged callbacks
VideoControl.prototype.getCurrentVideoFrame = function () {
  return this.video2.get() - getVideoInfo().frameoffset;
};
VideoControl.prototype.getCurrentFrame = function () {
  // Modified only by onFrameChanged
  // To try to sync currentFrame with the actual frame shown
  return this.currentFrame;
};
VideoControl.prototype.getCurrentVideoTime = function (format) {
  return this.video2.toMilliseconds() / 1000.0;
};
VideoControl.prototype.getCurrentRealDate = function (format) {
  var D = new Date(getVideoInfo().starttime);
  D = new Date(
    D.getTime() +
    (this.video2.toMilliseconds() * getVideoInfo().videofps) / getVideoInfo().realfps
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

// This callback is the only one that should handle frame changes. It is called automatically by video2
VideoControl.prototype.onFrameChangedVideo2 = function (event) {
  //console.log("videoControl.onFrameChangedVideo2");
  if (this.flagLoadingVideo) return; // the new source resets currentTime: nobody asked for that frame
  if (this.currentMode != "video") {
    console.log("onFrameChangedVideo2: DISMISSED event, currentMode=", this.currentMode);
    return;
  }
  if (this.liveTicket && this.isLatest(this.liveTicket)) return; // pipelined: requestLivePicture() shows the frame
  //this.currentMode = "video";
  // The <video> reports the frame it is at, which is the latest requested one: no ticket needed.
  // At its very end, currentTime is its duration: the picture is still the last frame
  const frame = Math.min(this.getCurrentVideoFrame(), getVideoInfo().nframes - 1);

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
  this.onFrameChanged()
};

// What follows a change of the shown frame; also called to draw it again (refresh.frame)
VideoControl.prototype.onFrameChanged = function (event) {
  if (logging.frameEvents) console.log("frameChanged", this.currentFrame);

  if (this.removeHashOnFrameChange) {
    if ((this.delayedSeekFrame == undefined) & (this.currentFrame != this.removeHashOnFrameChangeFrame)) {
      const parsedHash = new URLSearchParams(
        location.hash.substring(1) // foo=bar&baz=qux&val=val+has+spaces
      );
      if (parsedHash.has('frame')) {
        this.removeHashOnFrameChange = false
        // Avoid infinite feedback loop by not listening to hash changes
        removeEventListener("hashchange", onhashchange);
        console.log('videoControl.onFrameChanged: remove hash #frame=xxx due to frame change')
        parsedHash.delete("frame")
        hashState.lasthash = String(parsedHash) // Save to check manually when hash really changed
        location.hash = parsedHash
        addEventListener("hashchange", onhashchange);
      }
    }
  }

  // The frame is the controller's to change, not a view's: the selection keeps its id and takes the observation of that id here
  selection.changeFrame(this.currentFrame);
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
    "Video Time: " + this.video2.toHMSm(this.getCurrentVideoTime())
  );
  $("#realTime").html(
    "Real Time: " + toLocaleISOString(this.getCurrentRealDate())
  );
};

VideoControl.prototype.updateVideoControlForm = function () {
  $('#currentFrame').val('' + this.currentFrame)
  //$('.currentFrameDiv').text('Frame: ' + this.currentFrame)
  $('.currentFrameDiv').html(`<a href="#video_id=${videoManager.currentVideoID}&frame=${this.currentFrame}" target="_blank">Frame: ${this.currentFrame}</a>`) // Add link to current frame in Labelbee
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

  overlay.hardRefresh();

  // Zoom Overlay supposed to be updated by triggers from overlay refresh
  // zoomOverlay.refreshZoom()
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
  this.video.src = url;
  getVideoInfo().videoURL = url;
  // Update of display handled in callback onVideoLoaded

  let tmp = url.split("/");
  getVideoInfo().videoName = tmp[tmp.length - 1].split(".")[0];

  statusWidget.statusRequest("videoLoad", []);
};
VideoControl.prototype.onVideoLoaded = function (event) {
  console.log('OBSOLETE FUNCTION CALL WARNING: VideoControl.onVideoLoaded', event)

  if (logging.videoEvents) console.log("onVideoLoaded", event);

  console.log("onVideoLoaded: VIDEO loaded ", this.video.src);
  fromServerDialog.closeDialog();
  statusWidget.statusUpdate("videoLoad", true, []);

  this.isValidVideo = true;

  this.onVideoSizeChanged();

  getVideoInfo().duration = this.video.duration;
  getVideoInfo().name = this.video.src;

  let name = getVideoInfo().name;
  $("#videoName").html(name);

  $("a.videolink").attr("href", getVideoInfo().videoPath);

  let videourl = getVideoInfo().videoURL;

  this.loadVideoInfo(videourl + ".info.json");

  $(this).trigger("video:loaded");

  this.hardRefresh();

  statusWidget.statusRequest("tagsLoad", []);
  tagsFromServer(getVideoInfo().tags.videoTagURL);
};
VideoControl.prototype.onVideoError = function (event) {
  let rawsrc = this.video.getAttribute('src')
  if (rawsrc == "") { // Not yet initialized
    console.log("onVideoError: rawsrc==''");
    //statusWidget.statusUpdate("videoLoad", false, []);
    this.isValidVideo = false;

  } else {
    console.log("onVideoError: could not load ", this.video.src);
    fromServerDialog.showError("onVideoError: could not load \n" + this.video.src);
    statusWidget.statusUpdate("videoLoad", false, []);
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
    w = this.video.videoWidth;
    h = this.video.videoHeight;
  } else {
    w = 600;
    h = 400;
  }

  if (logging.videoEvents) {
    console.log("videoSizeChanged: w=", w, " h=", h);
  }

  //$( this ).trigger('videosize:changed', w,h)
  overlay.canvasSetVideoSize(w, h);
};
VideoControl.prototype.videoSize = function () {
  if (this.isValidVideo) {
    return {
      left: 0,
      top: 0,
      right: this.video.videoWidth,
      bottom: this.video.videoHeight,
    };
  } else {
    return { left: 0, top: 0, right: 600, bottom: 400 };
  }
};

VideoControl.prototype.loadVideoInfo = function (infourl) {
  let videoControl = this;

  let _onVideoInfoLoaded = function (data) {
    if (logging.videoEvents) console.log("loadVideoInfo loaded");
    console.log("videojsoninfo = ", data);
    const videojsoninfo = data;

    if ($.isNumeric(videojsoninfo.videofps)) {
      getVideoInfo().videofps = Number(videojsoninfo.videofps);
      videoControl.video2.frameRate = getVideoInfo().videofps;
    }
    if ($.isNumeric(videojsoninfo.realfps)) {
      getVideoInfo().realfps = Number(videojsoninfo.realfps);
    }
    if (
      videojsoninfo.starttime instanceof Date &&
      !isNaN(videojsoninfo.starttime.valueOf())
    ) {
      getVideoInfo().starttime = videojsoninfo.starttime;
    }
    if (typeof videojsoninfo.tagsfamily !== "undefined") {
      getVideoInfo().tagsfamily = videojsoninfo.tagsfamily;
    }
    if (typeof videojsoninfo.place !== "undefined") {
      getVideoInfo().place = videojsoninfo.place;
    }
    if (typeof videojsoninfo.comments !== "undefined") {
      getVideoInfo().comments = videojsoninfo.comments;
    }
    statusWidget.statusUpdate("videoinfoLoad", true, []);
    //'starttime': '2016-07-15T09:59:59.360',
    //'duration': 1/20, // Duration in seconds
    //'nframes': 1
  };
  let _onVideoInfoError = function (jqXHR, textStatus, errorThrown) {
    console.log(
      "loadVideoInfo: could not load ",
      infourl,
      "\nerror='",
      textStatus,
      "', details='",
      errorThrown,
      "'\n  videoInfo unchanged"
    );
    statusWidget.statusUpdate("videoinfoLoad", false, []);
  };
  let _onVideoInfoChanged = function () {
    videoControl.onVideoInfoChanged();
  };

  statusWidget.statusRequest("videoinfoLoad", []);
  var jqxhr = $.getJSON(infourl, _onVideoInfoLoaded)
    .fail(_onVideoInfoError)
    .complete(_onVideoInfoChanged);
  // Update of videoInfo handled in callback onVideoInfoChanged
};
VideoControl.prototype.onVideoInfoChanged = function () {
  if (logging.videoEvents) console.log("onVideoInfoChanged");

  getVideoInfo().nframes = Math.floor(getVideoInfo().duration * getVideoInfo().videofps);
  this.video2.frameRate = getVideoInfo().videofps;

  videoManager.updateVideoInfoForm();

  updateChronoXDomainFromVideo(); // Should trigger chrono refresh
  //refreshChronogram()
};

VideoControl.prototype.maxframe = function () {
  return Math.floor(getVideoInfo().duration * getVideoInfo().videofps);
};

const timeout = (promise, time, name) =>
	Promise.race([promise, new Promise((_r, rej) => setTimeout(()=>{rej(new DOMException("TIMEOUT "+name, "TimeoutError"))}, time))]);


VideoControl.prototype.loadVideo2 = function (videoURL, callback) {
  if (logging.videoEvents) console.log("loadVideo2: url=", videoURL);
  this.resetFramePath()
  
  let P = new Promise((resolve, reject)=>{
      this.video.addEventListener('loadeddata', ()=>{console.log("loadVideo2: RESOLVED loadeddata videoURL=",videoURL); resolve()}, {once: true});
      this.video.addEventListener('error', (error)=>{console.log("loadVideo2: REJECTED loadeddata videoURL=",videoURL); reject(new Error("could not load " + videoURL))}, {once: true});
      this.video.src = videoURL;
  })

  return timeout(P, 10000,"loadVideo2 promise url="+videoURL)
}

VideoControl.prototype.onVideoLoaded2 = async function () {
  console.log("onVideoLoaded2: VIDEO loaded ", this.video.src);
  fromServerDialog.closeDialog()

  statusWidget.statusRequest("videoLoad", []);
  statusWidget.statusUpdate("videoLoad", true, []);
  
  videoControl.video2.frameRate = getVideoInfo().videofps
  this.isValidVideo = true;
  this.onVideoSizeChanged();
  
  let name = getVideoInfo().name;
  $("#videoName").html(name);
  $("a.videolink").attr("href", getVideoInfo().videoPath);
  $("a.videoinfolink").attr("href", url_for("/videodata?videoid="+videoManager.currentVideoID) );
  
  this.flagLoadingVideo = false
  console.log("onVideoLoaded2: trying to refresh, time=", this.video.currentTime);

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
    this.afterLoadTimer = setTimeout(() => { videoControl.seekFrame(frame); }, 500);
  } else {
    console.log("onVideoLoaded2 delayedSeekFrame undefined")
    this.seekFrame(0);
    this.afterLoadTimer = setTimeout(() => { videoControl.hardRefresh(); }, 500);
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
