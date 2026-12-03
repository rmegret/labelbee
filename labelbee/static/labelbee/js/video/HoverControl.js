import { logging, frameMark } from '../core/Notifier.js';
import { VideoCache } from './VideoCache.js';
import { getVideoInfo } from './VideoInfo.js';

/**
 * HoverControl: owner of the hover preview queries (ADR 0010).
 *
 * The chronogram Ctrl+hover preview asks for frames that may not be in the VideoCache yet.
 * This is the only place that issues those queries and consumes their answers. State:
 *   active  a hover session is running (between the first query and end())
 *   latest  the last query: {key, frame, seq}, or null
 *   shown   the last query applied: {key, seq}, or null
 * The queries are display requests of the cache: a new one replaces the one still queued (answered null).
 * An answer is applied iff the session is active and its query is newer than the last one shown,
 * so the frames the decodes deliver on the way are shown (never going backward), while an answer
 * after the session ended, or for the frame already shown, is dropped.
 *
 * @constructor
 * Moved as is from HoverControl.js, a classic script (refactor slice 8 step 5, ADR 0015); installed as a global by
 * labelbeeBridge.js, read by `VideoControl` at `init()` time.
 *
 * @param {VideoControl} videoControl  provides videoCache, video.src and present()
 */
export function HoverControl(videoControl) {
  this.videoControl = videoControl;
  this.active = false;
  this.latest = null;
  this.shown = null;
  this.seq = 0;
  this.stats = { applied: 0, stale: 0 };
  this.snap = null; // optional (frame) -> frame, applied to every hovered frame (e.g. nearest keyframe, ADR 0014)
}
HoverControl.prototype = {};

HoverControl.prototype._key = function (url, cacheFrame) {
  return url + ":" + cacheFrame;
};

// Is the answer of query `seq` still wanted: session active, newer than the one shown
HoverControl.prototype.isRelevant = function (seq) {
  return this.active && (this.shown === null || seq > this.shown.seq);
};

// Hover over `frame`: show it now if cached, otherwise as soon as it is available and still wanted
HoverControl.prototype.query = function (frame) {
  if (this.snap) frame = this.snap(frame);
  let vc = this.videoControl;
  let url = vc.getVideoUrl();
  let cacheFrame = frame + getVideoInfo().frameoffset;
  let key = this._key(url, cacheFrame);

  // Same frame as the latest query (pointer still over it): already shown or pending, nothing to redo
  if (this.active && this.latest !== null && this.latest.key === key) return;

  this.active = true;
  let seq = ++this.seq;
  this.latest = { key: key, frame: frame, seq: seq };

  let promise = vc.videoCache.getFrameImageAsync(url, cacheFrame, getVideoInfo().videofps, undefined, { display: true });
  let img = vc.videoCache.getFrameImageSync(url, cacheFrame);
  if (img) {
    this._apply(key, frame, seq, img);
    return;
  }
  if (logging.frameEvents)
    console.log("HoverControl.query: not in cache, waiting for", key);
  Promise.resolve(promise).then(
    (img) => this._apply(key, frame, seq, img),
    (err) => { if (!VideoCache.isCanceled(err)) console.error("HoverControl.query: frame query failed", key, err); }
  );
};

// Hover ended (the video goes back to the frame before the preview): pending answers become stale
HoverControl.prototype.end = function () {
  this.active = false;
  this.latest = null;
  this.shown = null;
};

HoverControl.prototype._apply = function (key, frame, seq, img) {
  if (!img) return; // replaced while queued (null), decode failed or cancelled: nothing to show
  if (!this.isRelevant(seq)) {
    this.stats.stale++;
    if (logging.frameEvents)
      console.log("HoverControl: answer for", key, "is stale, no refresh");
    return;
  }
  if (this.shown !== null && this.shown.key === key) return; // same frame queried again while pending: shown already
  this.shown = { key: key, seq: seq };
  this.stats.applied++;
  frameMark('ready', frame);
  let vc = this.videoControl;
  vc.present("cache-preview", frame, img);
};
