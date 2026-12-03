/*jshint esversion: 6, asi: true */

// ## VideoPlay
// Play (ADR 0023, Decision 5). Native: the forward play of the live video is left to the <video>, which reports the frames it
// presents (`control.onPlayFrame`). Otherwise (backward, every frame, cache, a segment) the control requests the frames one
// after the other, and shows the answers: a request is what `control.requestFrame(frame)` returns, a promise settled once its
// answer is dealt with.
//
// A request is made at least one frame period `1/(fps*rate)` after the one before (otherwise as fast as answered), and the one
// before it must be answered first: one request on its way, one ahead. While another frame is previewed, the play waits.

import { getVideoInfo } from "./VideoInfo.js";

export function VideoPlay(control) {
  this.control = control
  this.run = undefined // the play on its way, or the one prepared: direction, first, last, repeat
}

// `options`: `first` and `last` frames of the play (default: those of the video); `repeat`: 'none' (default, the play ends
// at the last frame), 'loop' (goes on from the other end) or 'bounce' (goes back); `everyFrame`: no frame is skipped
VideoPlay.prototype.prepare = function (direction, options = {}) {
  const { first = 0, last = getVideoInfo().nframes - 1, repeat = 'none', everyFrame = false } = options
  const whole = options.first === undefined && options.last === undefined && repeat == 'none'
  this.run = { direction, first, last, repeat, native: direction > 0 && whole && !everyFrame && this.control.currentMode == "video" }
};
// Whether the play has no frame after `frame`
VideoPlay.prototype.isEnd = function (frame) {
  const { direction, first, last, repeat } = this.run
  return repeat == 'none' && (direction > 0 ? frame >= last : frame <= first)
};
// Whether the frames are requested by the loop (not the native play)
VideoPlay.prototype.isRunning = function () {
  return this.run !== undefined && this.run.running === true && !this.run.native
};
VideoPlay.prototype.stop = function () {
  if (this.run) this.run.running = false
};
// The frame after `frame`
VideoPlay.prototype._next = function (frame) {
  const run = this.run
  const next = frame + run.direction
  if (next >= run.first && next <= run.last) return next
  if (run.repeat == 'bounce') {
    run.direction = -run.direction
    return Math.min(Math.max(frame + run.direction, run.first), run.last)
  }
  return run.direction > 0 ? run.first : run.last
};
VideoPlay.prototype.start = async function () {
  const run = this.run
  const control = this.control
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  run.running = true
  if (run.native) { control.live.play(); return }
  let ahead = Promise.resolve() // the request before the last one, answered when the next one is made
  let last = 0 // when the last request was made
  while (run.running) {
    if (control.currentMode == "cache-preview") { await wait(20); continue }
    const frame = control.getRequestedFrame()
    if (this.isEnd(frame)) break
    const rest = last + 1000 / (getVideoInfo().videofps * control.playbackRate) - performance.now()
    if (rest > 0) { await wait(rest); continue }
    last = performance.now()
    const request = control.requestFrame(this._next(frame))
    await ahead
    ahead = request
  }
  await ahead
  if (run.running) control.pause() // the end of the play, once its last frame is shown
};
