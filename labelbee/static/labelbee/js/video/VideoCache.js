/*
 * VideoCache: random access to the frames of a video, with an LRU of decoded frames and a priority queue of
 * decodes (refactor slice 8 step 5, ADR 0015). Moved verbatim from VideoControl.js (the block that ended with
 * `END VIDEOCACHE`); no behavior change. A frame is decoded by `decoder` (SeekDecoder.js). `VideoControl` builds it
 * (`new VideoCache(this)`) through the global installed by labelbeeBridge.js, at `init()` time.
 *
 * Libraries stay classic globals (ADR 0015 decision 1): `$` (jQuery) and `LRUCache` (extern/lru_cache-master), both
 * read at call time.
 */
import { SeekDecoder } from './SeekDecoder.js';

/**
  * VideoCache provides random access to individual frames in a video
  * @constructor 
*/
export function VideoCache(videoControl, videoCacheTagId) {
  let videoCache = this;
  videoCache.opts = {
    videoCacheSize: 1000,
    // Frames to expect after a step or during play, further on and behind: whoever knows the direction asks for them
    // as the prefetch of its request (VideoControl). 0: none
    lookAheadBuffer: 1,
    lookBackBuffer: 0,
    decodeTimeoutMs: 15000 // a decode that takes longer is abandoned (failed), the queue goes on
  }
  this.queryQueue = []
  this.onStatusChanged = null // optional callback, called whenever the cache content or queue changed
  this.onCountsChanged = null // the same moments, for the counts shown by the owner
  this.currentQuery = null // query being decoded (state 'inprocess'), not in queryQueue
  this.failedDecodeFrames = new Set() // keys url:frame whose last decode failed (ADR 0013)
  this.abortFlag = false
  this.preloading = false
  this.videoControl = videoControl
  this.lrucache = new LRUCache(Number(videoCache.opts.videoCacheSize))
  this.decoder = new SeekDecoder()
}

// Model methods
VideoCache.prototype.setCacheSize = function (size) {
  let psize = parseInt(size)
  if (Number.isNaN(psize)) {
    console.log('VideoCache: invalid size ', size, ' parsed as', psize)
    return
  }
  console.log('VideoCache: new size ', psize)
  this.opts.videoCacheSize = psize
  this.lrucache.setLimit(psize)
}
VideoCache.prototype.preloadFrames = async function (videoUrl, frames, fps) {
  let images = []
  if (this.abortFlag) {
    console.log('VideoCache.preloadFrames: abortFlag==true. ABORTED')
    return
  }
  //if (this.preloading) {
  //    console.log('VideoCache.preloadFrames: preloading==true. ABORTED')
  //    return
  //}
  console.log('Preloading ', frames)
  if (frames.length > this.opts.videoCacheSize / 2) {
    console.log('VideoCache.preloadFrames: frames.length > this.opts.videoCacheSize. ABORTED')
    return
  }
  //this.preloading = true
  let promises = []
  for (let frame of frames) {
    if (frame < 0) continue
    //let img = await this.getFrameImage(videoUrl, frame, fps)
    console.log('Queueing frame ', frame)
    promises.push(this.enqueueFrame(videoUrl, frame, fps))
  }
  this.processQueue()
  // Done when every requested frame has settled (loaded, failed or cancelled), not when this call returns:
  // processQueue returns at once if another call is already running the queue
  await Promise.allSettled(promises)
  console.log('Preload DONE')
  //this.preloading = false
}
// Value the promise of a cancelled query is rejected with: `VideoCache.isCanceled(err)`
VideoCache.CANCELED = Object.freeze({ canceled: true })
VideoCache.isCanceled = function (err) { return err === VideoCache.CANCELED }
// Value a regular request is rejected with when the queue is full (ADR 0013)
VideoCache.QUEUE_FULL = Object.freeze({ queueFull: true })
VideoCache.isQueueFull = function (err) { return err === VideoCache.QUEUE_FULL }

VideoCache.prototype.cancelQueue = function () {
  for (let query of this.queryQueue) {
    if (this.getFrameState(query.videoUrl, query.frame) == "inqueue")
      this.removeFrame(query.videoUrl, query.frame)
    query.deferred.reject(VideoCache.CANCELED)
  }
  this.queryQueue = []
  // The decode in flight cannot be killed: flag it and stop waiting for it, its result is thrown away if it ends
  let current = this.currentQuery
  if (current) {
    current.cancelled = true
    this.removeFrame(current.videoUrl, current.frame)
    current.abandon(VideoCache.CANCELED) // the queue does not wait for it: a decode that hangs cannot block it
  }
  this.updateStatus()
}
VideoCache.prototype.resetCache = function () {
  this.cancelQueue()
  this.lrucache.removeAll()
  this.updateStatus()
}

VideoCache.prototype.counts = function () {
  return { used: this.lrucache.size, capacity: this.opts.videoCacheSize, queued: this.queryQueue.length }
}

// #MARK ## As a driver (ADR 0023)
// The member names of the driver interface, over the functions below, which take the video and its frame rate with each
// call. `source` gives both at call time: {url(), frameRate()}. Frames are those of the video file
VideoCache.prototype.open = function (source) {
  this.source = source
}
Object.defineProperty(VideoCache.prototype, 'capacity', { get: function () { return this.opts.videoCacheSize } })
// Resolves with the picture of exactly that frame, ahead of the prefetches; rejects CANCELED, QUEUE_FULL or an error.
// `prefetch` (optional): other frames, in order of priority, decoded right after it.
// `options.display`: the request is for the picture shown. Only one is waited for behind the decode in process: it
// replaces the one still queued, which resolves with null (its frame stays queued, as a prefetch). The decode in process
// is answered, unless the request is `force` (a jump) or for the same frame: then the earlier display request, even in process, is answered null
// (its decode goes on: a new time on the hidden element could cancel it, not exposed yet)
VideoCache.prototype.request = function (frame, prefetch, options) {
  return this.getFrameImageAsync(this.source.url(), frame, this.source.frameRate(), prefetch, options)
}
VideoCache.prototype.peek = function (frame) {
  return this.getFrameImageSync(this.source.url(), frame)
}
VideoCache.prototype.prefetch = function (frames) {
  return this.preloadFrames(this.source.url(), frames, this.source.frameRate())
}
VideoCache.prototype.cancel = function () {
  this.cancelQueue()
}
VideoCache.prototype.crop = function (frame, rect) {
  return this.getFrameCropDataURL(this.source.url(), frame, this.source.frameRate(), rect)
}

// Public names of the item states; an item in any other state is not reported
VideoCache.FRAME_STATES = Object.freeze({ inqueue: 'queued', inprocess: 'decoding', incache: 'ready' })
// Raw cache status of the video open: the counts (of the whole cache) and its frames, [{frame, state}] sorted by frame.
// Reads the LRU without touching its recency order
VideoCache.prototype.status = function () {
  const prefix = this.source.url() + ':'
  const frames = []
  this.lrucache.forEach(function (key, item) {
    if (!key.startsWith(prefix)) return
    const state = item && VideoCache.FRAME_STATES[item.state]
    const frame = Number(key.slice(prefix.length))
    if (state && Number.isFinite(frame)) frames.push({ frame, state })
  })
  frames.sort((a, b) => a.frame - b.frame)
  return { ...this.counts(), frames }
}

VideoCache.prototype.updateStatus = function () {
  if (this.onCountsChanged) this.onCountsChanged()
  if (this.onStatusChanged) this.onStatusChanged() // set only while the chronogram cache status is shown
}

// Only two functions supposed to interact with lrucache
VideoCache.prototype.getFrameImageSync = function (videoUrl, frame) {
  let key = videoUrl + ':' + frame

  let item = this.lrucache.get(key)
  if (item && item.state == 'incache') {
    console.log('VideoCache: found in cache: ' + key)
    return item.image
  }
  console.log('VideoCache: not found in cache: ' + key)
  return undefined
}
VideoCache.prototype.getFrameState = function (videoUrl, frame) {
  let key = videoUrl + ':' + frame

  let item = this.lrucache.get(key)
  if (!item) return undefined
  return item.state
}
// The state of a frame under its public name (FRAME_STATES), 'absent' when the cache has nothing of it
VideoCache.prototype.state = function (frame) {
  return VideoCache.FRAME_STATES[this.getFrameState(this.source.url(), frame)] || 'absent'
}
VideoCache.prototype.setFrameState = function (videoUrl, frame, state, image, promise) {
  let key = videoUrl + ':' + frame

  let item = { 'state': state, 'image': image, 'promise': promise }
  this.lrucache.set(key, item)
}
VideoCache.prototype.removeFrame = function (videoUrl, frame) {
  let key = videoUrl + ':' + frame
  this.lrucache.remove(key)
}
// A request may come with `prefetch`, other frames of the same video in order of priority: after a priority request they
// wait right after it (at the front when it does not wait), after a regular one at the back. Their answers are not
// waited for. preloadFrames is the same without a frame asked for
// Regular request (preload): a new frame goes at the back, a known frame is left as it is
VideoCache.prototype.enqueueFrame = async function (videoUrl, frame, fps, prefetch = []) {
  let promise = this._enqueue(videoUrl, frame, fps)
  for (let other of prefetch) this._enqueue(videoUrl, other, fps, undefined, true)
  return promise
}
// Priority request (hover, display of the current frame): a new frame goes at the front,
// a frame waiting in the queue moves to the front; a frame in process or in cache is left as it is
VideoCache.prototype.enqueueFramePriority = async function (videoUrl, frame, fps, prefetch = []) {
  let promise = this._enqueue(videoUrl, frame, fps, 0)
  let place = this._queueIndex(videoUrl + ':' + frame) + 1
  for (let other of prefetch) {
    if (other === frame) continue
    this._enqueue(videoUrl, other, fps, place, true)
    if (this._queueIndex(videoUrl + ':' + other) === place) place += 1
  }
  return promise
}
VideoCache.prototype._queueIndex = function (key) {
  return this.queryQueue.findIndex((q) => q.key === key)
}
// `place` (priority): the index in the queue where the frame is to wait, or to move forward to; undefined: regular.
// A prefetch gets no answer if it cannot be queued, and takes the place of no other frame
VideoCache.prototype._enqueue = function (videoUrl, frame, fps, place, isPrefetch = false) {
  let key = videoUrl + ':' + frame
  const priority = place !== undefined

  let item = this.lrucache.get(key)
  if (item) {
    if (priority && item.state == 'inqueue') {
      let i = this._queueIndex(key)
      if (i > place) this.queryQueue.splice(place, 0, ...this.queryQueue.splice(i, 1))
    }
    console.log('videoCache.enqueue: already ' + item.state, key)
    return item.promise
  }
  // The queue never holds more frames than the cache: a priority request makes room, a regular one fails
  if (this.queryQueue.length >= this.opts.videoCacheSize) {
    if (isPrefetch) return undefined
    if (!priority || this.queryQueue.length === 0) {
      console.log('videoCache.enqueue: queue full, rejected', key)
      return Promise.reject(VideoCache.QUEUE_FULL)
    }
    let dropped = this.queryQueue.pop()
    this.removeFrame(dropped.videoUrl, dropped.frame)
    dropped.deferred.reject(VideoCache.CANCELED)
    console.log('videoCache.enqueue: queue full, dropped', dropped.key)
  }
  console.log('videoCache.enqueue: Pushing ', key, priority ? '(priority)' : '')
  let D = $.Deferred()
  this.setFrameState(videoUrl, frame, 'inqueue', undefined, D.promise())

  let query = { videoUrl: videoUrl, frame: frame, fps: fps, key: key, deferred: D, cancelled: false, abandon: null }
  if (priority) this.queryQueue.splice(place, 0, query)
  else this.queryQueue.push(query)
  this.updateStatus()
  return D.promise()
}
VideoCache.prototype.getFrameImageAsync = async function (videoUrl, frame, fps, prefetch, { display = false, force = false } = {}) {
  let promise = this.enqueueFramePriority(videoUrl, frame, fps, prefetch)
  if (display) promise = this._displayAnswer(videoUrl, frame, promise, force)
  this.processQueue()
  return promise
}
// The answer of a display request: null, at once, if a newer display request replaces it while it is still queued, or
// whatever its state if the newer one is forced or is for the same frame (the same decode answers that one)
VideoCache.prototype._displayAnswer = function (videoUrl, frame, promise, force) {
  if (!this.displayRequests) this.displayRequests = new Set() // those not answered yet
  const pending = this.displayRequests
  const request = { videoUrl, frame }
  for (const previous of pending)
    if (force || previous.frame === frame || this.getFrameState(previous.videoUrl, previous.frame) === 'inqueue')
      previous.replace()
  const replaced = new Promise((resolve) => { request.replace = () => resolve(null) })
  pending.add(request)
  const answer = Promise.race([promise, replaced])
  const done = () => pending.delete(request)
  answer.then(done, done)
  return answer
}
VideoCache.prototype.processQueue = async function (force) {
  this.updateStatus()
  if (this.queryQueue.length == 0) {
    console.log('VideoCache.processQueue: empty queue. ABORTED')
    return
  }
  // Force singleton processing
  if (this.processingQueue && (!force)) {
    console.log('VideoCache.processQueue: already processing. ABORTED')
    return
  }
  this.processingQueue = true

  try {
    console.log('VideoCache.processQueue: start processing...')
    while (this.queryQueue.length > 0) {
      if (this.abortFlag) {
        console.log('VideoCache.processQueue: abortFlag==true. ABORTED')
        return
      }
      let query = this.queryQueue.shift()
      let key = query.key
      this.currentQuery = query
      this.setFrameState(query.videoUrl, query.frame, 'inprocess', undefined, query.deferred.promise())
      this.updateStatus()
      console.log('VideoCache.processQueue: processing',key,query)
      // The decode cannot be killed, but the queue stops waiting for it when it is cancelled or too slow
      let timer
      let abandoned = new Promise((resolve, reject) => {
        query.abandon = reject
        timer = setTimeout(() => reject(new Error('decode timeout')), this.opts.decodeTimeoutMs)
      })
      let decoding = this.decoder.decode(query.videoUrl, query.frame, query.fps)
      decoding.catch(() => {}) // if abandoned, a later failure is not an error
      try {
        let image = await Promise.race([decoding, abandoned])
        if (query.cancelled) {
          query.deferred.reject(VideoCache.CANCELED) // result thrown away (entry already removed by cancelQueue)
        } else {
          this.lrucache.set(key, { 'state': 'incache', 'image': image, 'promise': query.deferred.promise() })
          this.failedDecodeFrames.delete(key)
          console.log('videoCache.processQueue: resolve ', key)
          query.deferred.resolve(image)
        }
      } catch (err) {
        if (query.cancelled) {
          query.deferred.reject(VideoCache.CANCELED)
        } else {
          console.error('VideoCache.processQueue: decode failed', key, err)
          this.removeFrame(query.videoUrl, query.frame)
          this.failedDecodeFrames.add(key)
          query.deferred.reject(err)
        }
      } finally {
        clearTimeout(timer)
        this.currentQuery = null
      }

      this.updateStatus()
    }
  } finally {
    this.processingQueue = false
  }

}
VideoCache.prototype.getFrameCropDataURL = async function (videoUrl, frame, fps, crop) {
  if (this.abortFlag) {
    console.log('VideoCache.preloadFrames: abortFlag==true. ABORTED')
    return
  }
  let key = videoUrl + ':' + frame

  let image = await this.getFrameImageAsync(videoUrl, frame, fps)
  //console.log('videoCache.getFrameCropDataURL: got image ', image)
  if (!image) return undefined

  let canvas = document.createElement('canvas');
  let context = canvas.getContext('2d');
  let [w, h] = [crop.w, crop.h]
  if ((w != canvas.width) || (h != canvas.height)) {
    canvas.width = w;
    canvas.height = h;
  }

  context.drawImage(image, crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w, crop.h);
  let base64ImageData = canvas.toDataURL('image/jpeg');

  return base64ImageData
}
/* END VIDEOCACHE */
