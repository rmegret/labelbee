// VideoCacheStatus (module): shows on the chronogram which video frames are in the VideoCache.
//
//   cachedFrames      [{frame, status}] sorted by frame, status "loaded", "pending" or "processing" (any other state is left out)
//   cachedFramesRuns  [{startFrame, endFrame, status}] consecutive frames of the same status (a run can be 1 frame long)
//
// The strip is drawn with d3 in the x axis group, just below the frame axis (it does not overlap it).
// The cache reports its content (VideoControl.cacheStatus()). Off by default: while off, no callback is installed in the
// cache and nothing is computed.
// Frames are chronogram frames (cache frame minus the frame offset of the video).

export const LOADED = "loaded";
export const PENDING = "pending";
export const PROCESSING = "processing";
const STATUS_OF_STATE = { ready: LOADED, queued: PENDING, decoding: PROCESSING }; // frame state of the cache -> status
const COLOR = { [LOADED]: "#2ca02c", [PENDING]: "#ffd400", [PROCESSING]: "#ff8c00" };

// Frames reported by the cache ({frame, state}, sorted by frame) -> {frame, status} in chronogram frames
export function collectCachedFrames(frames, frameOffset) {
  return frames.map((f) => ({ frame: f.frame - frameOffset, status: STATUS_OF_STATE[f.state] }));
}

// cachedFrames (sorted) -> intervals of consecutive frames with the same status
export function toRuns(cachedFrames) {
  const runs = [];
  let run = null;
  for (const { frame, status } of cachedFrames) {
    if (run && run.status === status && frame === run.endFrame + 1) run.endFrame = frame;
    else runs.push((run = { startFrame: frame, endFrame: frame, status }));
  }
  return runs;
}

export class VideoCacheStatus {
  // axes: ChronoAxes (xScale, chronoGroup, jQuery events); video: VideoControl (cacheStatus(), watchCacheStatus())
  // getFrameOffset(): of the video currently displayed
  constructor(axes, video, getFrameOffset, { y = 21, height = 8 } = {}) {
    this.axes = axes;
    this.video = video;
    this.getFrameOffset = getFrameOffset;
    this.y = y;
    this.height = height;
    this.enabled = false;
    this.cachedFrames = [];
    this.cachedFramesRuns = [];
    this._raf = 0;
    this._onCacheChange = () => this._schedule();

    const parent = axes.chronoGroup.select(".x.axis");
    this.g = (parent.empty() ? axes.chronoGroup : parent)
      .append("g")
      .attr("class", "cacheStatus")
      .attr("transform", "translate(0," + y + ")")
      .style("pointer-events", "none")
      .style("display", "none");
    $(axes).on("axes:changed.cacheStatus", () => this.refresh()); // zoom, pan, resize
  }

  setEnabled(enabled) {
    enabled = !!enabled;
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    if (enabled) {
      this.video.watchCacheStatus(this._onCacheChange);
      this.g.style("display", null);
      this.update();
    } else {
      this.video.unwatchCacheStatus(this._onCacheChange);
      if (this._raf) cancelAnimationFrame(this._raf);
      this._raf = 0;
      this.cachedFrames = [];
      this.cachedFramesRuns = [];
      this.g.selectAll("*").remove();
      this.g.style("display", "none");
    }
  }

  // Recompute the lists from the cache, then redraw
  update() {
    if (!this.enabled) return; // guard: no work while off
    this.cachedFrames = collectCachedFrames(this.video.cacheStatus().frames, this.getFrameOffset());
    this.cachedFramesRuns = toRuns(this.cachedFrames);
    this.refresh();
  }

  // Redraw the runs (scales changed)
  refresh() {
    if (!this.enabled) return;
    const x = this.axes.xScale;
    const [x0, x1] = x.range();
    const rects = [];
    for (const r of this.cachedFramesRuns) {
      const a = Math.max(x(r.startFrame - 0.5), x0);
      const b = Math.min(x(r.endFrame + 0.5), x1);
      if (b < x0 || a > x1) continue; // out of the visible domain
      rects.push({ x: a, w: Math.max(1, b - a), status: r.status });
    }
    this.g
      .selectAll("rect.cacheRun")
      .data(rects)
      .join("rect")
      .attr("class", "cacheRun")
      .attr("x", (d) => d.x)
      .attr("width", (d) => d.w)
      .attr("y", 0)
      .attr("height", this.height)
      .style("fill", (d) => COLOR[d.status])
      .style("stroke", (d) => COLOR[d.status]);
  }

  // One update per animation frame, however many cache changes happened
  _schedule() {
    if (!this.enabled || this._raf) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = 0;
      this.update();
    });
  }

  destroy() {
    this.setEnabled(false);
    $(this.axes).off(".cacheStatus");
    this.g.remove();
  }
}
