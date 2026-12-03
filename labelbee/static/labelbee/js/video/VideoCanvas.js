/*
 * VideoCanvas: the driver of the live video (ADR 0023). It alone handles the <video> element of the page: it seeks it,
 * converts frames and times, and gets the frames presented by requestVideoFrameCallback. The element is the picture: it holds one frame, the one
 * it was last sent to, so a picture is valid until the next seek; snapshot() copies it. With the option `snapshot`, the
 * page takes that copy for every frame it shows (snapshotIfOn): the picture is then its own, whatever the element does next.
 * request() answers one frame at a time (see there). With two buffers (opts.buffers = 2) it copies the pictures into two
 * canvases and loads the next one ahead: the element may then be past the frame asked for, which only this driver knows
 * (`target`).
 * Frames here are those of the video file. `VideoControl` pilots it; moved from VideoControl.js (refactor slice 9
 * step 9j). Log messages keep their former names. The conversions are those of the former extern/VideoFrame.js.
 */

const OPEN_TIMEOUT_MS = 10000

const timeout = (promise, time, name) =>
  Promise.race([promise, new Promise((_r, rej) => setTimeout(()=>{rej(new DOMException("TIMEOUT "+name, "TimeoutError"))}, time))]);

// `events`: playFrame(frame) (each frame presented during native play), loaded, error, ended
export function VideoCanvas(videoTagId, frameRate, events) {
  this.capacity = 1 // requested or ready frames: the element holds one
  // buffers: pictures held for request(), 1 (the element alone: no request()) or 2. lookAheadBuffer, lookBackBuffer:
  // as in VideoCache; with two buffers, only the first frame of a prefetch is loaded. snapshot: a frame shown is copied
  // at once onto a canvas of the size of the video (see snapshotIfOn)
  this.opts = { buffers: 1, lookAheadBuffer: 1, lookBackBuffer: 0, snapshot: false }
  this.target = undefined // set while requests are pending, and while the frames are served from the buffers: the frame asked for last
  this.buffered = false // the frames are served from the buffers
  this.active = undefined // the request being answered, and at most one behind it: see request()
  this.queued = undefined
  this.requestTimeout = 1000 // ms after which the active request is not waited for any more
  this.firstPicture = undefined // after a source change, until the element can be drawn: see _newSource
  this.heldPicture = undefined; // canvas copy of a frame the element is about to leave
  this.events = events
  this.following = undefined // while set, native forward play reports the presented frames
  // VERY IMPORTANT: no refresh should be done outside of the answers of request() and events.playFrame: the element is
  // not listened to (timeupdate)
  /* We use the fps declared in the video here, even if not real */
  this.frameRate = frameRate || 24
  this.playbackRate = 1
  this.element = document.getElementById(videoTagId); // Same as $('#video')[0]
  this.element.onloadeddata = events.loaded;
  this.element.onerror = events.error;
  this.element.addEventListener('ended', () => {
    // the report of the last picture may still be on its way
    if (this.following) {
      this.following.frame = Math.round(this.element.duration * this.frameRate) - 1
      events.playFrame(this.following.frame)
    }
    events.ended()
  });
}

// #MARK ## Source

// Resolves once the first picture of `url` is there; rejects on a load error or after OPEN_TIMEOUT_MS
VideoCanvas.prototype.open = function (url) {
  this._leaveBuffers()
  let P = new Promise((resolve, reject)=>{
      this.element.addEventListener('loadeddata', ()=>{console.log("loadVideo2: RESOLVED loadeddata videoURL=",url); resolve()}, {once: true});
      this.element.addEventListener('error', (error)=>{console.log("loadVideo2: REJECTED loadeddata videoURL=",url); reject(new Error("could not load " + url))}, {once: true});
      this.element.src = url;
      this._newSource()
  })

  return timeout(P, OPEN_TIMEOUT_MS,"loadVideo2 promise url="+url)
};
// Without waiting for the load
VideoCanvas.prototype.setSource = function (url) {
  this._leaveBuffers()
  this.element.src = url;
  this._newSource()
};
// Until a frame of the new source is presented, drawing the element still gives the former picture, even once loaded
VideoCanvas.prototype._newSource = function () {
  const first = this.firstPicture = new Promise((resolve) => this.element.requestVideoFrameCallback(resolve))
    .then(() => { if (this.firstPicture === first) this.firstPicture = undefined })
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
  if (frameRate !== this.frameRate) this.cancel() // the frames of the buffers are numbered with the former rate
  this.frameRate = frameRate
};

// #MARK ## Frames and time

// The frame presented at `mediaTime` (rVFC metadata): the time of a frame is exact, so rounding needs no epsilon
VideoCanvas.prototype.frameAt = function (mediaTime) {
  return Math.round(mediaTime * this.frameRate)
};
// The frame the element is at: its currentTime (seeking: the one asked for), a frame lasts from its time to the next
VideoCanvas.prototype.elementFrame = function () {
  return Math.floor(this.element.currentTime.toFixed(5) * this.frameRate)
};
// The time of `frame`, in whole milliseconds
VideoCanvas.prototype._frameMilliseconds = function (frame) {
  return Math.floor(frame * 1000 / this.frameRate)
};
// The frame the element is at, or is seeking to; with two buffers, the one asked for. During native forward play, the
// last one presented: currentTime may not have reached it yet (see pause)
VideoCanvas.prototype.getFrame = function () {
  if (this.target !== undefined) return this.target
  const presented = this.following && this.following.frame
  if (presented !== undefined && document.visibilityState === 'visible') return presented
  return this.elementFrame()
};
VideoCanvas.prototype.getMilliseconds = function () {
  if (this.target === undefined) { // the time of the element, by whole seconds and frames
    const time = this.element.currentTime
    return Math.floor(Math.floor(time) * 1000 + (1000 / this.frameRate) * Math.floor((time % 1) * this.frameRate))
  }
  // as read from the element once there
  return this._frameMilliseconds(this.target)
};
// HH:MM:SS.mmm
VideoCanvas.prototype.formatTime = function (seconds) {
  const pad = (n, k = 2) => String(n).padStart(k, "0")
  const hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds / 60) % 60, whole = Math.floor(seconds) % 60
  return pad(hours) + ':' + pad(minutes) + ':' + pad(whole) + '.' + pad(((seconds * 1000) % 1000).toFixed(0), 3)
};
// Whether the picture of getFrame() is still on its way
VideoCanvas.prototype.isSeeking = function () {
  return this.target === undefined ? this.element.seeking : this.active !== undefined
};
// The picture to draw when the page holds no other: the element, or the buffer delivered last
VideoCanvas.prototype.getPicture = function () {
  return this.buffered && this.front ? this.front.canvas : this.element
};
// Sends the element to `frame`, without a report: the picture is not wanted (see request()). Requests pending are dropped
VideoCanvas.prototype.seek = function (frame) {
  this._leaveBuffers()
  this._seekTo(frame)
};
// A copy of the picture the element holds now, to keep with the frame it shows before the element leaves it (the same
// canvas every time, valid until the next call). Nothing while the element has no picture to copy, or with two buffers (the
// pictures are then the buffers)
VideoCanvas.prototype.holdPicture = function () {
  if (this.buffered) return undefined
  if (this.element.readyState < 2 || this.firstPicture || !this.element.videoWidth) return undefined
  return this.snapshot()
};
// With the option `snapshot`: the same, for each frame shown
VideoCanvas.prototype.snapshotIfOn = function () {
  return this.opts.snapshot ? this.holdPicture() : undefined
};
VideoCanvas.prototype.setSnapshot = function (on) {
  this.opts.snapshot = on
};
// A copy of the picture of getPicture()
VideoCanvas.prototype.snapshot = function () {
  if (!this.heldPicture) this.heldPicture = document.createElement('canvas')
  this._copy(this.getPicture(), this.heldPicture)
  return this.heldPicture
};
VideoCanvas.prototype._seekTo = function (frame) {
  if (this.following) { // the last presented frame is no longer where the element is
    this.following.frame = undefined
    this.following.from = frame
  }
  // 1 ms after the start of the frame, so that the time is inside it whatever the rounding of the video
  const time = this._frameMilliseconds(frame) / 1000 + 0.001
  if (!isNaN(time)) this.element.currentTime = time
};
// Seeks, and resolves with the element once it presents `frame`, known by the time of the picture. A later load takes over:
// this one then never settles
VideoCanvas.prototype._load = function (frame) {
  const video = this.element
  const load = this.load = {}
  if (!video.seeking && this.elementFrame() === frame) // no seek: no new picture will be presented
    return Promise.resolve(this.firstPicture).then(() => video)
  return new Promise((resolve) => {
    const watch = () => video.requestVideoFrameCallback((now, metadata) => {
      if (this.load !== load) return
      if (this.frameAt(metadata.mediaTime) === frame) resolve(video)
      else watch()
    })
    watch()
    this._seekTo(frame)
  })
};
VideoCanvas.prototype._copy = function (picture, canvas) {
  const { width, height } = this.getSize()
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  canvas.getContext('2d').drawImage(picture, 0, 0)
};

// #MARK ## Requests

// Resolves with the picture of `frame`, or null if a newer request replaced this one. One request is answered at a time,
// and at most one waits behind it: a request replaces the one waiting, and is answered when the active one is, so that
// a run of requests shows the frames that arrive on the way. `force` takes over from the active one (a jump). The active
// request that is not answered within `requestTimeout` is given up: the one waiting takes its place (it is answered null),
// or it is rejected if none waits. The picture is the element, valid until the next request, or a copy (valid until the
// next snapshot) when another request waits behind or the option `snapshot` is on. With two buffers it is a canvas, valid
// until the delivery of another one, and the first frame of `prefetch` is then loaded into the other canvas
VideoCanvas.prototype.request = function (frame, prefetch = [], { force = false } = {}) {
  return new Promise((resolve, reject) => {
    const request = { frame, prefetch, resolve, reject }
    if (this.opts.buffers > 1 && !this.buffered) this._enterBuffers()
    this.target = frame
    if (force || !this.active) {
      this._abandon()
      this._start(request)
    } else {
      if (this.queued) this.queued.resolve(null)
      this.queued = request
    }
  })
};
VideoCanvas.prototype._abandon = function () {
  const { active, queued } = this
  this.active = this.queued = undefined
  clearTimeout(this.watchdog)
  if (active) active.resolve(null)
  if (queued) queued.resolve(null)
};
VideoCanvas.prototype._start = function (request) {
  this.active = request
  this.watchdog = setTimeout(() => this._giveUp(request), this.requestTimeout)
  if (this.buffered) {
    this.next = request.prefetch[0]
    this.wanted = { frame: request.frame, resolve: (canvas) => this._answer(request, canvas) }
    this._fillBuffers()
  } else {
    this._load(request.frame).then(() => {
      if (this.active !== request) return
      // the element holds the picture, even if it has not heard 'seeked' yet (readyState): copy it if wanted
      this._answer(request, this.queued || this.opts.snapshot ? this.snapshot() : this.element)
    })
  }
};
// The picture is settled before the element goes on to the request waiting
VideoCanvas.prototype._answer = function (request, picture) {
  this.active = undefined
  clearTimeout(this.watchdog)
  const next = this.queued
  this.queued = undefined
  if (!next && !this.buffered) this.target = undefined
  request.resolve(picture)
  if (next) this._start(next)
};
VideoCanvas.prototype._giveUp = function (request) {
  if (this.active !== request) return
  console.log("VideoCanvas: no picture of frame", request.frame, "in", this.requestTimeout, "ms")
  this.active = undefined
  this.wanted = undefined
  const next = this.queued
  this.queued = undefined
  if (next) {
    request.resolve(null)
    this._start(next)
  } else {
    if (!this.buffered) this.target = undefined
    request.reject(new Error('VideoCanvas: no picture of frame ' + request.frame))
  }
};
// Drops the requests (answered null) and sends the element to the frame asked for last, which it reports as after a seek()
VideoCanvas.prototype.cancel = function () {
  if (this.target !== undefined) this.seek(this.target)
};

// #MARK ## Two buffers

VideoCanvas.prototype.setBuffers = function (count) {
  this.opts.buffers = count
  this.cancel()
};
VideoCanvas.prototype._enterBuffers = function () {
  this.buffered = true
  if (!this.buffers)
    this.buffers = [{ canvas: document.createElement('canvas') }, { canvas: document.createElement('canvas') }]
  for (const buffer of this.buffers) buffer.frame = undefined
  this.front = undefined // the buffer delivered last: it is never written to
  if (this.element.seeking || this.firstPicture) return
  this.front = this.buffers[0] // the picture of the element is the first one held
  this._copy(this.element, this.front.canvas)
  this.front.frame = this.elementFrame()
};
// Leaves the buffers, and drops the requests pending
VideoCanvas.prototype._leaveBuffers = function () {
  this._abandon()
  this.buffered = false
  this.target = this.wanted = this.next = this.loading = undefined
};
// Delivers the wanted frame once a buffer holds it, and has the element load what is missing: the wanted frame, which
// takes over from any other load, or else the next one
VideoCanvas.prototype._fillBuffers = function () {
  const holder = (frame) => this.buffers.find((buffer) => buffer.frame === frame)
  const wanted = this.wanted
  if (wanted && holder(wanted.frame)) {
    this.wanted = undefined
    this.front = holder(wanted.frame)
    wanted.resolve(this.front.canvas)
  }
  const frame = this.wanted ? this.wanted.frame : this.next
  if (frame === undefined || holder(frame)) return
  if (this.loading && (this.loading.frame === frame || !this.wanted)) return
  const loading = this.loading = { frame }
  const back = this.buffers.find((buffer) => buffer !== this.front)
  back.frame = undefined
  this._load(frame).then(() => {
    if (this.loading !== loading) return // replaced, or the buffers were left
    this.loading = undefined
    this._copy(this.element, back.canvas)
    back.frame = frame
    this._fillBuffers()
  })
};

// #MARK ## Native play

// Forward only: there is no native backward play (see VideoPlay)
VideoCanvas.prototype.play = function () {
  this.cancel() // play starts from the frame asked for, not from one loaded ahead
  this.followPresentedFrames();
  this.element.playbackRate = this.playbackRate
  this.element.play()
};
// Reports each frame presented, by its own time. A report is drawn in its turn, so frames presented meanwhile are
// dropped: the next report is that of the latest one
VideoCanvas.prototype.followPresentedFrames = function () {
  const following = this.following = { from: this.elementFrame() }
  const next = () => this.element.requestVideoFrameCallback((now, metadata) => {
    if (this.following !== following) return
    next()
    const frame = this.frameAt(metadata.mediaTime)
    // Played forward, nothing comes before the start: such a frame was loaded before (ahead, with two buffers)
    if (frame < following.from) return
    following.frame = frame
    this.events.playFrame(frame)
  })
  next()
};
// After native forward play the element is sent to the last frame presented: a frame is presented before currentTime
// reaches it, so that picture, currentTime and the report after the pause agree
VideoCanvas.prototype.pause = function () {
  const following = this.following
  this.following = undefined
  this.element.pause();
  if (!following) return
  if (following.frame !== undefined && document.visibilityState === 'visible') this.seek(following.frame)
};
VideoCanvas.prototype.setPlaybackRate = function (rate) {
  this.playbackRate = rate
};
