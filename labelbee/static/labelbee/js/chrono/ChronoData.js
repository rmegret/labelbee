/*jshint esversion: 6, asi: true */
// Data of the chronogram (ES module, refactor slice 8 step 8d): from the stored events to `chronoState` (flat tracks, tag
// intervals, ...), the motion direction and the removal of obsolete events. Part of the former ChronoControl.js (now Chrono.js).
// Owner of the derived data (ADR 0023 step 9d): the computations are the pure stages of derive/; this module gives them the
// events, `chrono.config` and the tag filters, read at call time, and is the one that writes the results to `chronoState`.

import { videoControl, chrono } from '../core/PageObjects.js';
import { instrument } from "../core/RefreshInstrumentBridge.js"
import { has as hasLabel } from "../annotation/Labels.js"
import { flattenTracks } from "../derive/FlatTracks.js"
import { eventRows, eventIntervals } from "../derive/EventRows.js"
import * as Tags from "../derive/TagIntervals.js"
import { cacheTags, getTags } from "../annotation/Model.js"
import { refreshChronogram } from "./ChronoRender.js"
import { logging } from "../core/Notifier.js"
import { chronoState } from "./ChronoState.js"
import { refresh } from "../annotation/RefreshBridge.js"
import { AnnotationStore, events } from "../annotation/AnnotationStore.js"

// ### CHRONO DATA PREPARATION TRACKS
var __section__chronogram_data_preparation_tracks

// Top-level
// updateChronoData   : top-level, do all updates
// Stages (derive/):
// eventRows          : events          => chronogramData
// eventIntervals     : chronogramData  => allIntervals
// updateFlatTracks   : events          => flatTracks and its variants
// trackTags          : flatTracksAll   => flatTags
// tagIndex           : flatTags        => ttags, allTagsID
// updateTagIntervals : ttags           => tagIntervals
// labelTagIntervals  : tagIntervals, flatTracksAll => tagIntervals with their labels

/* Top-level update all chrono data. Do not render */
export function updateChronoData() {

  console.log('updateChronoData')

  const start = performance.now();
  //console.time('refreshChronogram');
  $('#chronoStatusBar').html('Preparing chrono data...')

  // PREPARE TRACKS DATA
  // (no augmentTrackWithTag() here: a refresh must not write the store, ADR 0009 Q34)

  chronoState.chronogramData.length = 0;
  if (chrono.config.chronoDisplay.showObsChrono) {
    // Tracks => chronogramData
    // chronogramData[flatk].x, .y, .Activity, .labels, .pollen, .tag, .obs
    const rows = eventRows(events.observations(), chrono.config.filter, chrono.config.region.ROI,
                           chrono.config.idMap.idAxisMap, (F, id) => events.checkValid(F, id));
    for (const row of rows) chronoState.chronogramData.push(row);   // the same array is kept

    // chronogramData => allIntervals, ...
    chronoState.allIntervals = eventIntervals(chronoState.chronogramData, chrono.config.region.useROI);
  }

  // Tracks => flatTracks...
  updateFlatTracks();

  // PREPARE TAGS DATA
  const legacy = chronoState.tagMode != 'Tracks';

  chronoState.flatTags = legacy ? Tags.rawFlatTags(AnnotationStore.getTags(), null)
                                : Tags.trackTags(chronoState.flatTracksAll);

  const index = legacy ? Tags.rawTagIndex(AnnotationStore.getTags(), chrono.config.filter)
                       : Tags.tagIndex(chronoState.flatTags);
  chronoState.ttags = index.ttags; // reverse index ttags[id][frame]
  chronoState.allTagsID = index.allTagsID;

  if (logging.chrono)
    console.log("updateChronoData: convert tags to intervals...");
  
  chronoState.tagIntervals = [];
  if (chrono.config.chronoDisplay.showTagsChrono) {
    updateTagIntervals()
  }

  // Augment tags with tracks labels
  // Also generate virtual tag intervals for wrongid annotations
  chronoState.tagIntervals = Tags.labelTagIntervals(chronoState.tagIntervals, chronoState.flatTracksAll,
                                                    chronoState.flatTracksValidGroupById);

  // Filter tagIntervals
  if (chrono.config.filter.flag_hideInvalid) {
    chronoState.tagIntervals = chronoState.tagIntervals.filter(
      (interval) => !(interval.labeling.falsealarm || interval.labeling.wrongid)
    );
  }

  //console.timeEnd('refreshChronogram');
  const end = performance.now();
  chrono.perf.chronoUpdate = end-start

  //$('chronoStatusBar').html(`Chrono updateChronoData took ${chrono.perf.chronoUpdate} ms`)
}

/* Augment Tracks with tag id if same (frame,id) exist for both.
   LEGACY (DEBT-826), one-shot, console only: no longer called by the refresh (ADR 0009 Q34); the tags are expected in the events at load time. */
export function augmentTrackWithTag() {
  for (let F of events.frames()) {
    if (AnnotationStore.getTags()[F] != undefined) {
      for (var i = 0; i < AnnotationStore.getTags()[F].tags.length; i++) {
        let id = String(AnnotationStore.getTags()[F].tags[i].id);
        if (events.has(F, id)) {
          events.update(F, id, { tag: AnnotationStore.getTags()[F].tags[i] });
        }
      }
    }
  }
}

/* Tracks => flatTracks, flatTracksAll, flatTracksValid, flatTracksAllGroupById, flatTracksValidGroupById */
export function updateFlatTracks() {
  Object.assign(chronoState, flattenTracks(events.observations(), chrono.config.filter, chrono.config.idMap.idAxisMap));
}


/* ttags => tagIntervals */
export function updateTagIntervals() {
  chronoState.tagIntervals = [];   // stays empty if a custom filter throws
  chronoState.tagIntervals = Tags.tagIntervals(chronoState.ttags, filters, chrono.config.idMap.idAxisMap);
}


function interpolateTags(maxgap) {
  chronoState.tagIntervals = [];

  function getAllTTags() {
    /* Transpose Tags data structure */
    let ttags = {};
    for (let F in AnnotationStore.getTags()) {
      let tags = AnnotationStore.getTags()[F].tags;
      for (let i in tags) {
        let id = String(tags[i].id);

        if (typeof ttags[id] === "undefined") ttags[id] = {};
        ttags[id][String(F)] = tags[i];
      }
    }
    return ttags;
  }

  let ttags = getAllTTags();

  function pushInterpolate(id, f1, f2) {
    let T1 = ttags[id][f1];
    let T2 = ttags[id][f2];
    let P1 = T1.p;

    for (let j = f1 + 1; j < f2; j++) {
      let a = (j - f1) / (f2 - f1);
      let cx = (1 - a) * T1.c[0] + a * T2.c[0];
      let cy = (1 - a) * T1.c[1] + a * T2.c[1];
      let dx = cx - T1.c[0];
      let dy = cy - T1.c[1];
      //cx = T1.c[0]
      //cy = T1.c[1]
      //dx = 0
      //dy = 0
      let pts = [
        [P1[0][0] + dx, P1[0][1] + dy],
        [P1[1][0] + dx, P1[1][1] + dy],
        [P1[2][0] + dx, P1[2][1] + dy],
        [P1[3][0] + dx, P1[3][1] + dy],
      ];
      if (AnnotationStore.getTags()[j] == null) {
        AnnotationStore.getTags()[j] = { tags: [] };
      }
      // XXX Define y
      let y = chrono.config.idMap.idAxisMap(id)
      AnnotationStore.getTags()[j].tags.push({
        id: id,
        y: y,
        c: [cx, cy],
        hamming: 1000,
        p: pts,
        frame: j,
      });
      console.log("interpolate id=" + id + " f=" + j);
    }
  }

  /* Convert to intervals */
  for (let id in ttags) {
    let obsarray = ttags[id];
    let activeInterval = [];
    let isActive = false;
    for (let f0 in obsarray) {
      let f = Number(f0);
      let tags = obsarray[f];

      if (!filters.sample(tags)) {
        continue;
      }

      if (isActive) {
        let doPush = false;
        if (activeInterval.end == f - 1) {
          activeInterval.end = f;
        } else if (f - activeInterval.end < maxgap) {
          // Try to interpolate

          pushInterpolate(id, activeInterval.end, f);

          activeInterval.end = f;
        } else {
          doPush = true;
        }
        if (doPush) {
          // Close previous
          //activeInterval['end']++
          //tagIntervals.push(activeInterval)
          // Open new one
          activeInterval = { id: id, begin: f, end: f };
        }
      } else {
        // Open new one
        activeInterval = { id: id, begin: f, end: f };
        isActive = true;
      }
    }
    // Close if active
    if (isActive) activeInterval["end"]++;
    //tagIntervals.push(activeInterval)
  }
}

export function computeMotionDirection() {
  cacheTags();
  for (var activeInterval of chronoState.tagIntervals) {
    let tags1 = getTags(activeInterval.begin, activeInterval.id);
    let tags2 = getTags(activeInterval.end, activeInterval.id);
    activeInterval.dir = undefined;
    if (tags1 == null || tags2 == null) continue;
    if (tags1.length == 1 && tags2.length == 1) {
      let tag1 = tags1[0];
      let tag2 = tags2[0];
      if (tag2.c[1] < tag1.c[1]) activeInterval.dir = "entering";
      else if (tag2.c[1] > tag1.c[1]) activeInterval.dir = "leaving";
    }
  }
  updateTagIntervals();
}

export function cleanObsoleteEventsCB() {
  var r = confirm(
    "CAUTION !!!! Operation cannot be undone. Please confirm: Delete all obsolete events, i.e. no associated tag or low DM or inside excludeRects. "
  );
  if (r == true) {
    console.log("cleanObsoleteEvents");
    cleanObsoleteEvents();
  } else {
    console.log("cleanObsoleteEvents canceled");
  }
}

export function cleanObsoleteEvents() {
  events.forEach(function (obs, F, id) {
    if (hasLabel(obs, "falsealarm") || hasLabel(obs, "wrongid")) {
      if (!obs.tag) {
        console.log("No tag: Delete Tracks[" + F + "][" + id + "] = ", obs);
        events.delete(F, id);
      } else {
        if (obs.tag.dm < 20) {
          console.log("low DM: Delete Tracks[" + F + "][" + id + "] = ", obs);
          events.delete(F, id);
        }
        if (!filters.excludeRects(obs.tag)) {
          console.log(
            "excludeRect: Delete Tracks[" + F + "][" + id + "] = ",
            obs
          );
          events.delete(F, id);
        }
      }
    }
  });
  refresh.rebuild();
}

/* Tag filters. Rebuilt by `refreshTagsParameters` from the inputs of the Tags panel and the buttons of `chronoFilter`; the chronogram
   data (`updateTagIntervals`) and the overlay (tag display) call `chrono.filters.sample` and `chrono.filters.interval`.
   `filters.roi` and `filters.excludeRects` are replaced by `ROIChanged` and `excludeRectsChanged` (OverlayControl.js).
   `filters` is created at module load, because the overlay constructor calls `refreshTagsParameters` before the chronogram exists;
   the Chronogram constructor publishes it as `chrono.filters`. */
let tagsRGBSampleFilter = function (tag) {
  return true;
};
let tagsDMSampleFilter = function (tag) {
  return true;
};
let tagsHammingSampleFilter = function (tag) {
  return true;
};
let tagsSampleFilterCustom = function (tag) {
  return true;
};
let tagsIDFilter = function (idinfo) {   // DEBT: built from #tagsIDFilter, read by nobody
  return true;
};
export const filters = {
  sample: function (tag) { return true; },          // all the tag filters below combined
  interval: function (interval) { return true; },   // length and custom code of an interval
  roi: function (tag) { return true; },
  excludeRects: function (tag) { return true; },
};
export function refreshTagsParameters() {
  if (logging.overlay) {
    console.log("refreshTagsParameters");
  }
  // Reread tag parameters from GUI

  tagsSampleFilterCustom = Function("tag", $("#tagsSampleFilter")[0].value);

  let minDM = Number($("#tagsMinDM").val());
  if (minDM > 0) {
    tagsDMSampleFilter = function (tag) {
      return !AnnotationStore.getTagsHaveDM() || tag.dm >= minDM;
    };
  } else {
    tagsDMSampleFilter = function (tag) {
      return true;
    };
  }

  // the overlay constructor calls this before the chronogram exists
  if (chrono?.config.filter.flag_noBlue) {
    tagsRGBSampleFilter = function (tag) {
      let rgb_mean = tag.rgb_mean;
      if (!rgb_mean) return true;
      let y = 0.299 * rgb_mean[0] + 0.587 * rgb_mean[1] + 0.1114 * rgb_mean[2];
      let CB = (rgb_mean[2] - y) / y;
      let CR = (rgb_mean[0] - y) / y;
      return CB - CR < 0.35;
    };
  } else {
    tagsRGBSampleFilter = function (tag) {
      return true;
    };
  }

  filters.sample = function (tag) {
    return (
      tagsHammingSampleFilter(tag) &&
      filters.roi(tag) &&
      filters.excludeRects(tag) &&
      tagsDMSampleFilter(tag) &&
      tagsRGBSampleFilter(tag) &&
      tagsSampleFilterCustom(tag)
    );
  };

  let minLength = Number($("#tagsIntervalFilterMinLength").val());

  filters.interval = function (interval) {
    let fun = Function("interval", $("#tagsIntervalFilter")[0].value);
    return interval.end - interval.begin >= minLength && fun(interval);
  };
  tagsIDFilter = Function("idinfo", $("#tagsIDFilter")[0].value);

  if (logging.overlay) {
    console.log(
      "refreshTagsParameters:",
      "\nfilters.sample=",
      filters.sample,
      "\nfilters.interval=",
      filters.interval,
      "\ntagsIDFilter=",
      tagsIDFilter
    );
  }
}
export function onTagsParametersChanged() {
  console.log("onTagsParametersChanged");
  // Callback when tags chronogram computation parameters have changed
  refreshTagsParameters();
  refreshChronogram();
  videoControl.refresh();
}
export function onTagsParametersSelectChanged(event) {
  $("#tagsIntervalFilter").val($("#tagsIntervalFilterSelect").val());
  onTagsParametersChanged();
}
export function chronoFilter(mode) {
  if (mode == "H0") {
    tagsHammingSampleFilter = function (tag) {
      return tag.hamming == 0;
    };
    onTagsParametersChanged();
  }
  if (mode == "H1") {
    tagsHammingSampleFilter = function (tag) {
      return tag.hamming <= 1;
    };
    onTagsParametersChanged();
  }
  if (mode == "H2") {
    tagsHammingSampleFilter = function (tag) {
      return tag.hamming <= 2;
    };
    onTagsParametersChanged();
  }
  if (mode == "Hall") {
    tagsHammingSampleFilter = function (tag) {
      return true;
    };
    onTagsParametersChanged();
  }
  if (mode == "RGB") {
    chrono.config.filter.flag_noBlue = !chrono.config.filter.flag_noBlue;
    $("#tagsUseRgbFilter").toggleClass("active", chrono.config.filter.flag_noBlue);
    onTagsParametersChanged();
  }
}

/* ROI and exclude rects: the filters `filters.roi` and `filters.excludeRects` follow `chrono.config.region`;
   their buttons and dialog are in ChronoControlInteraction.js (step 11b3c, ADR 0015) */
// ROI changed
export function ROIChanged() {
  if (chrono.config.region.useROI) {
    filters.roi = function (tag) {
      return (
        tag.c[0] >= chrono.config.region.ROI.left &&
        tag.c[0] <= chrono.config.region.ROI.right &&
        tag.c[1] >= chrono.config.region.ROI.top &&
        tag.c[1] <= chrono.config.region.ROI.bottom
      );
    };
  } else {
    filters.roi = function (tag) {
      return true;
    };
  }
  onTagsParametersChanged();
}
// Exclude rects changed
export function excludeRectsChanged() {
  if (chrono.config.region.useExcludeRects) {
    filters.excludeRects = function (tag) {
      for (let r of chrono.config.region.excludeRects) {
        //console.log(tag,r)
        let dx = Math.abs(tag.c[0] - r.cx);
        let dy = Math.abs(tag.c[1] - r.cy);
        if (dx < r.w / 2 && dy < r.h / 2) return false;
      }
      return true;
    };
  } else {
    filters.excludeRects = function (tag) {
      return true;
    };
  }
  onTagsParametersChanged();
}

updateChronoData = instrument("derived", "updateChronoData", updateChronoData)
updateTagIntervals = instrument("chrono", "updateTagIntervals", updateTagIntervals)

export const chronoTagControls = {     // chrono.tags: the controls of the tag filters (the filters themselves: chrono.filters)
  setHammingFilter: chronoFilter, onParamsChanged: onTagsParametersChanged, cleanObsoleteEvents: cleanObsoleteEventsCB,
}
