/*
 * SeekDecoder: the picture of one frame of a video file, by seeking a hidden <video> and copying what it holds.
 * `decode(videoUrl, frame, fps)` resolves with an Image of exactly that frame, or rejects. One decode at a time:
 * the caller (the queue of VideoCache) waits for it, or gives it up.
 * Moved from VideoCache.js (refactor slice 9 step 9j). Log messages keep their former names.
 *
 * `$` (jQuery) stays a classic global, read at call time.
 */
import { logging, frameMark } from '../core/Notifier.js';

export function SeekDecoder() {
  this.video = document.createElement('video');
  $(this.video).addClass('videoCache')
  //this.video.addEventListener('timeupdate', 
  //      function() {videoCache.onFrameChanged()}, false);
  this.canvas = document.createElement('canvas'); // Precreated canvas
  this.ctx = this.canvas.getContext('2d');
}

SeekDecoder.prototype.loadVideo = function (url) {
  this.isValidVideo = false;
  this.name = url;
  this.video.src = url;
  // Update of display handled in callback onVideoLoaded
}
SeekDecoder.prototype.onVideoLoaded = function (event) {
  if (logging.videoEvents)
    console.log('VideoCache.onVideoLoaded', event)

  console.log('VideoCache.onVideoLoaded: VIDEO loaded ', this.video.src)
  this.isValidVideo = true;
  $(this).trigger('video:loaded')
}
SeekDecoder.prototype.decode = async function (videoUrl, frame, fps) {
  let timing = {}
  let blob = await this.getFrameBlobForce(videoUrl, frame, fps, timing)

  let start = performance.now()
  let image = await loadImage(blob)
  timing.imageLoadMs = performance.now() - start
  frameMark('decode', frame, timing)

  return image
}
// An Image of a compressed picture. It is not decoded ahead of time: `Image.decode()` took longer than it saved at the
// first drawing (step 9k). The image keeps the compressed data, so its URL is released at once
function loadImage(blob) {
  return new Promise((resolve, reject) => {
    let url = URL.createObjectURL(blob)
    let image = new Image()
    image.onload = () => { URL.revokeObjectURL(url); resolve(image) }
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('VideoCache: the encoded picture did not load')) }
    image.src = url
  })
}
// `timing` (optional) receives the cost of each part and `receivedFrame`, for the 'decode' time mark
SeekDecoder.prototype.getFrameBlobForce = async function (videoUrl, frame, fps, timing = {}) {
  let frameCallback = function (now, metadata) {
    // Draw as soon as possible
    //context.drawImage(this.video, 0, 0, w, h);
    //console.log('frameCallback', metadata)
    console.log('frameCallback: queried = ', frame, ' received = ', metadata.mediaTime * fps)
  }
  let start = performance.now()
  await this.seekWithCallback(videoUrl, frame, fps, frameCallback)
  timing.seekMs = performance.now() - start
  // Another frame's picture must not be kept under this number. Without a new seek, it is the one of the last seek
  timing.receivedFrame = Math.round(this.pictureTime * fps)
  if (timing.receivedFrame !== frame) {
    frameMark('decode', frame, timing)
    throw new Error('VideoCache: decoded frame differs: queried ' + frame + ' received ' + timing.receivedFrame +
      ' mediaTime ' + this.pictureTime)
  }
  //let vid = await this.seekToFrame(videoUrl, frame, fps)

  let canvas = this.canvas
  let context = this.ctx
  let [w, h] = [this.video.videoWidth, this.video.videoHeight]
  if ((w != canvas.width) || (h != canvas.height)) {
    canvas.width = w;
    canvas.height = h;
  }

  start = performance.now()
  context.drawImage(this.video, 0, 0, w, h);
  timing.drawMs = performance.now() - start

  start = performance.now()
  // JPEG, to hold many frames. toBlob encodes without making a base64 string of it, and holds the thread for less long
  let blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg'))
  if (!blob) throw new Error('VideoCache: frame ' + frame + ' could not be encoded')
  timing.encodeMs = performance.now() - start // includes what drawImage deferred
  timing.bytes = blob.size

  console.log('frameCallback: encoded, bytes=', blob.size)
  return blob
}
SeekDecoder.prototype.seekToFrame = async function (videoUrl, frame, fps) {
  return new Promise(async (resolve) => {

    // fully download it first (no buffering):
    //let videoBlob = await fetch(videoUrl).then(r => r.blob());
    //let videoObjectUrl = URL.createObjectURL(videoBlob);
    let video = this.video

    let seekResolve;
    video.addEventListener('seeked', async function () {
      if (seekResolve) seekResolve();
    });

    if (video.currentSrc != videoUrl)
      video.src = videoUrl;

    // workaround chromium metadata bug (https://stackoverflow.com/q/38062864/993683)
    while ((video.duration === Infinity || isNaN(video.duration)) && video.readyState < 2) {
      console.log('videoCache.seekToFrame: duration workaround')
      await new Promise(r => setTimeout(r, 1000));
      video.currentTime = 10000000 * Math.random();
    }
    let duration = video.duration;

    let frames = [];
    let interval = 1 / fps;
    let currentTime = frame / fps + 0.00001;

    if (Math.abs(video.currentTime-currentTime)<0.00005) {
      console.log('videoCache.seekToFrame: already at currentTime. RESOLVE',currentTime)
      resolve(video);
    } else {
      video.currentTime = currentTime;
      await new Promise(r => seekResolve = r);
      resolve(video);
    }
  });
}
SeekDecoder.prototype.seekWithCallback = async function (videoUrl, frame, fps, frameCallback) {
  let video = this.video

  if (video.currentSrc != videoUrl) {
    video.src = videoUrl;
    this.pictureTime = undefined
  }

  // Wait for the first frame of a newly loaded video (readyState >= 2) rather than a blind sleep and a random seek
  if (video.readyState < 2) {
    await new Promise((resolve, reject) => {
      let cleanup = () => {
        video.removeEventListener('loadeddata', onLoaded)
        video.removeEventListener('error', onError)
      }
      let onLoaded = () => { cleanup(); resolve() }
      let onError = () => { cleanup(); reject(new Error('VideoCache: video failed to load ' + videoUrl)) }
      video.addEventListener('loadeddata', onLoaded)
      video.addEventListener('error', onError)
    })
  }

  let currentTime = frame / fps + 0.00001;

  // Until a first seek, a loaded video may have nothing to draw (a new source is at the time of frame 0)
  if (this.pictureTime !== undefined && Math.abs(video.currentTime - currentTime) < 0.00005) {
    console.log('videoCache.seekWithCallback: already at currentTime. RESOLVE', currentTime)
    return video
  }
  // The one-shot callback is registered right before the seek: nothing else can use it up (e.g. the first frame
  // presented after the load), which left the seek of the first query waiting for ever
  await new Promise((resolve) => {
    video.requestVideoFrameCallback((now, metadata) => {
      this.pictureTime = metadata.mediaTime
      frameCallback(now, metadata)
      resolve()
    })
    video.currentTime = currentTime
  })
  return video
}
