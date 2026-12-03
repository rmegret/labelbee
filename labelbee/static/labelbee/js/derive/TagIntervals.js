/*jshint esversion: 6, asi: true */
// Derived data, the tag stages (ES module, ADR 0023 step 9d): tags, their reverse index, the tag intervals and the labels
// the tracks give them. Pure: no page, no jQuery, no `chrono`; everything is an argument. Called by chrono/ChronoData.js.

import { has as hasLabel } from "../annotation/Labels.js"
import { isListed } from "./FlatTracks.js"

/* Does a raw tag pass the ID filters? */
function passesIdFilters(id, filter) {
  if (filter.flag_restrictID) {
    if (!isListed(id, filter.restrictIDArray)) return false
  }
  if (filter.flag_excludeID) {
    if (isListed(id, filter.excludeIDArray)) return false
  }
  return true
}

/* flatTracksAll => flatTags: the tag stored in each observation. flatTags[k] is tag, with fields id, ... */
export function trackTags(flatTracksAll) {
  let flatTags = [];
  // Asume we already have flatTracks
  for (let chronoObs of flatTracksAll) {
    if (chronoObs.obs.tag) {
      flatTags.push(chronoObs.obs.tag);
    }
  }
  return flatTags;
}

/* Legacy: raw tags of the video (`Tags`) => flatTags. `filter` applies the ID filters, `null` keeps every tag */
export function rawFlatTags(tagsByFrame, filter) {
  let flatTags = [];
  for (let F in tagsByFrame) {
    let tags = tagsByFrame[F].tags;
    for (let i in tags) {
      if (filter && !passesIdFilters(tags[i].id, filter)) continue;
      flatTags.push(tags[i]);
    }
  }
  return flatTags;
}

/* flatTags => ttags, allTagsID. ttags[id][frame] is tag. The ID filters are already applied to flatTags */
export function tagIndex(flatTags) {
  const ids = new Set();
  let ttags = {};
  for (let tag of flatTags) {
    let id = String(tag.id);
    let F = tag.frame;
    ids.add(id);
    if (typeof ttags[id] === "undefined") ttags[id] = {};
    ttags[id][String(F)] = tag;
  }
  return { ttags, allTagsID: [...ids] };
}

/* Legacy: raw tags => ttags, allTagsID. The IDs list holds the filtered IDs too */
export function rawTagIndex(tagsByFrame, filter) {
  const ids = new Set();
  /* Transpose Tags data structure */
  let ttags = {};
  for (let F in tagsByFrame) {
    let tags = tagsByFrame[F].tags;
    for (let i in tags) {
      let id = String(tags[i].id);

      ids.add(id);

      if (!passesIdFilters(id, filter)) continue;

      if (typeof ttags[id] === "undefined") ttags[id] = {};
      ttags[id][String(F)] = tags[i];
    }
  }
  return { ttags, allTagsID: [...ids] };
}

/* ttags => tagIntervals. `filters.sample(tag)` and `filters.interval(interval)` are the tag filters */
export function tagIntervals(ttags, filters, idAxisMap) {
  const intervals = [];

  // Opens an interval at frame f
  const open = (id, f, tag) => ({
    id: id,
    y: idAxisMap(id),   // XXX Define y
    begin: f,
    end: f,
    hammingavg: tag.hamming,
    dmavg: tag.dm,
    labeling: {},
  });
  // Keeps a finished interval if the filter takes it; the sums become averages
  const close = (interval) => {
    if (!filters.interval(interval)) return;
    let len = interval["end"] - interval["begin"] + 1;
    interval.hammingavg = interval.hammingavg / len;
    interval.dmavg = interval.dmavg / len;
    intervals.push(interval);
  };

  /* Convert to intervals */
  for (let id in ttags) {
    let obsarray = ttags[id];
    let activeInterval = [];
    let isActive = false;
    for (let frame in obsarray) {
      let tags = obsarray[frame];
      let f = Number(frame);

      if (!filters.sample(tags)) {
        continue;
      }

      if (isActive) {
        if (activeInterval.end == f - 1) {
          // Extend active interval
          activeInterval["end"] = f;

          if (tags.hamming < 1000) {
            activeInterval.hammingavg =
              activeInterval.hammingavg + tags.hamming;
            activeInterval.dmavg = activeInterval.dmavg + tags.dm;
          } else {
            activeInterval.hammingavg = activeInterval.hammingavg + 0;
          }
        } else {
          // Close previous
          close(activeInterval);
          // Open new one
          activeInterval = open(id, f, tags);
        }
      } else {
        // Open new one
        activeInterval = open(id, f, tags);
        isActive = true;
      }
    }
    // Close if active
    if (isActive) close(activeInterval);
  }
  return intervals;
}

/* augment tagIntervals with labels from Tracks with same (frame,id) */
/* flatTracksAll, tagIntervals => tagIntervals with the virtual ones added
   also mark track obs on overlapping span as redundant.
   It writes into its arguments: `labeling` and `newid` of the intervals, `span` and `isredundant` of the track rows */
export function labelTagIntervals(intervals, flatTracksAll, flatTracksValidGroupById) {
  const rowsById = new Map();   // the rows of each id, in their order: an interval is compared with its own only
  for (let ann of flatTracksAll) {
    const key = String(ann.id);
    if (!rowsById.has(key)) rowsById.set(key, []);
    rowsById.get(key).push(ann);

    if ("span" in ann.obs) {
      ann.span = { f1: Number(ann.obs.span.f1), f2: Number(ann.obs.span.f2) };
      ann.span.b1 = "manual";
      ann.span.b2 = "manual";
    } else {
      let f = Number(ann.frame);
      ann.span = { f1: f, f2: f };
      ann.span.b1 = "obs";
      ann.span.b2 = "obs";
    }
  }
  let tagIntervalsVirtual = [];
  for (let interval of intervals) {
    interval.labeling = {
      labeled: false,
      entering: false,
      falsealarm: false,
      wrongid: false,
    };

    for (let ann of rowsById.get(String(interval.id)) ?? []) {
      let f = Number(ann.frame);
      let f1 = Number(interval["begin"]);
      let f2 = Number(interval["end"]);

      if (ann.span.b1 != "manual") {
        if (f > f1 - 20 && f < f2 + 20) {
          interval.labeling.labeled = true;
          interval.labeling.entering = hasLabel(ann, "entering");
          interval.labeling.falsealarm = hasLabel(ann, "falsealarm");
          interval.labeling.wrongid = hasLabel(ann, "wrongid");

          if (hasLabel(ann, "wrongid") && ann.obs.newid != null) {
            interval.newid = ann.obs.newid;
            //console.log('ann=',ann,'=>',interval)
          }

          if (f1 < ann.span.f1) {
            ann.span.f1 = f1;
            ann.span.b1 = "tag";
          }
          if (f2 > ann.span.f2) {
            ann.span.f2 = f2;
            ann.span.b2 = "tag";
          }
        }
      } else {
        if (ann.span.f2 >= f1 && ann.span.f1 <= f2) {
          interval.labeling.labeled = true;
          interval.labeling.entering = hasLabel(ann, "entering");
          interval.labeling.falsealarm = hasLabel(ann, "falsealarm");
          interval.labeling.wrongid = hasLabel(ann, "wrongid");

          if (hasLabel(ann, "wrongid") && ann.obs.newid != null) {
            interval.newid = ann.obs.newid;
            //console.log('ann=',ann,'=>',interval)
          }
        }
      }
    }
    if (interval.labeling.wrongid && interval.newid != null) {
      let intervalV = Object.assign({}, interval);
      intervalV.oldid = intervalV.id;
      intervalV.id = intervalV.newid;
      intervalV.wrongid = false;
      intervalV.virtual = true;
      //console.log(interval,'=>',intervalV)
      tagIntervalsVirtual.push(intervalV);
    }
  }

  // Find redundant Tracks
  for (let id in flatTracksValidGroupById) {
    let obs_for_id = flatTracksValidGroupById[id];
    for (let j in obs_for_id) {
      if (j == 0) continue;
      let i = j - 1;

      let obs1 = obs_for_id[i];
      let obs2 = obs_for_id[j];

      if (obs1.span.f2 >= obs2.span.f1) {
        obs2.isredundant = true;
      }
    }
  }

  return intervals.concat(tagIntervalsVirtual);
}
