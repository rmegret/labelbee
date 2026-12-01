/*
 * VideoCanvas: the driver of the live video (ADR 0023). It alone handles the <video> element of the page, through
 * extern/VideoFrame.js, which seeks it and reports its frames. The element is the picture: it holds one frame, the one
 * it was last sent to, so a picture is valid until the next seek; holdPicture() copies it.
 * Frames here are those of the video file. `VideoControl` pilots it; moved from VideoControl.js (refactor slice 9
 * step 9j). Log messages keep their former names.
 *
 * `VideoFrame` stays a classic global, read at call time.
 */

const OPEN_TIMEOUT_MS = 10000

const timeout = (promise, time, name) =>
  Promise.race([promise, new Promise((_r, rej) => setTimeout(()=>{rej(new DOMException("TIMEOUT "+name, "TimeoutError"))}, time))]);

// `events`: frameReport (native flow: the element reports each new frame), loaded, error, ended
export function VideoCanvas(videoTagId, frameRate, events) {
  this.capacity = 1 // requested or ready frames: the element holds one
  this.heldPicture = undefined; // canvas copy of a frame the element is about to leave
  this.api = new VideoFrame({
    id: videoTagId,
    /* We use the fps declared in the video here, even if not real */
    frameRate: frameRate,
    callback: events.frameReport, // VERY IMPORTANT: all frame changes (play,next,prev...) trigger this callback. No refresh should be done outside of this callback
  });
  this.api.onListen = function () {
    console.log("video2.onListen");
  };
  this.api.onStopListen = function () {
    console.log("video2.onStopListen");
  };

  this.element = this.api.video; // Same as $('#video')[0]
  this.element.onloadeddata = events.loaded;
  this.element.onerror = events.error;
  this.element.addEventListener('ended', events.ended);
}

// #MARK ## Source

// Resolves once the first picture of `url` is there; rejects on a load error or after OPEN_TIMEOUT_MS
VideoCanvas.prototype.open = function (url) {
  let P = new Promise((resolve, reject)=>{
      this.element.addEventListener('loadeddata', ()=>{console.log("loadVideo2: RESOLVED loadeddata videoURL=",url); resolve()}, {once: true});
      this.element.addEventListener('error', (error)=>{console.log("loadVideo2: REJECTED loadeddata videoURL=",url); reject(new Error("could not load " + url))}, {once: true});
      this.element.src = url;
  })

  return timeout(P, OPEN_TIMEOUT_MS,"loadVideo2 promise url="+url)
};
// Without waiting for the load
VideoCanvas.prototype.setSource = function (url) {
  this.element.src = url;
};
VideoCanvas.prototype.getUrl = function () {
  return this.element.src
};
// Whether a source was ever given: otherwise a load error means nothing
VideoCanvas.prototype.isUnset = function () {
  return this.element.getAttribute('src') == ""
};
VideoCanvas.prototype.getSize = function () {
  return { width: this.element.videoWidth, height: this.element.videoHeight }
};
VideoCanvas.prototype.setFrameRate = function (frameRate) {
  this.api.frameRate = frameRate
};

// #MARK ## Frames and time

// The frame the element is at, or is seeking to
VideoCanvas.prototype.getFrame = function () {
  return this.api.get()
};
VideoCanvas.prototype.getMilliseconds = function () {
  return this.api.toMilliseconds()
};
VideoCanvas.prototype.formatTime = function (seconds) {
  return this.api.toHMSm(seconds)
};
VideoCanvas.prototype.isSeeking = function () {
  return this.element.seeking
};
// Native flow: the frame is reported through events.frameReport
VideoCanvas.prototype.seek = function (frame) {
  this.api.seekTo({ frame: frame });
};
// Controlled flow: seeks, and resolves with the element once it holds the picture of `frame`
VideoCanvas.prototype.request = function (frame) {
  const video = this.element
  if (!video.seeking && this.getFrame() === frame) return Promise.resolve(video) // no new picture will be presented
  const seeked = new Promise((resolve) => video.addEventListener('seeked', resolve, { once: true }))
  const presented = new Promise((resolve) => video.requestVideoFrameCallback(resolve))
  this.seek(frame)
  return Promise.all([seeked, presented]).then(() => video)
};
// A copy of the picture the element holds
VideoCanvas.prototype.holdPicture = function () {
  if (!this.heldPicture) this.heldPicture = document.createElement('canvas')
  const canvas = this.heldPicture
  const { width, height } = this.getSize()
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  canvas.getContext('2d').drawImage(this.element, 0, 0)
  return canvas
};

// #MARK ## Native play

VideoCanvas.prototype.play = function (direction) {
  if (direction < 0) {
    //this.api.stopListen(); // Cut any other play occuring
    this.api.playBackwards(); // no native backward play: one seek after the other, at the frame rate
  } else {
    this.api.playForwards();
  }
};
VideoCanvas.prototype.pause = function () {
  this.element.pause();
  this.api.stopListen();
};
VideoCanvas.prototype.setPlaybackRate = function (rate) {
  this.api.setPlaybackRate(rate);
};
