/*jshint esversion: 6, asi: true */
// Derived data, stage "flat tracks" (ES module, ADR 0023 step 9d): the observations as lists. Pure: no page, no jQuery,
// no `chrono`; everything is an argument. Called by chrono/ChronoData.js.

import { contains as containsLabel } from "../annotation/Labels.js"

/* Is `id` in the list? A list that was never set holds nothing */
export function isListed(id, list) {
  return list != null && list.indexOf(String(id)) >= 0
}

/* Does the observation pass the frame and ID filters? `filter` is `chrono.config.filter` */
export function passesFilters(F, id, filter) {
  // TODO: filter in only one place instead of both updateObsTable and refreshChronogram
  if (filter.frameFilter.active) {
    if ((F < filter.frameFilter.frameMin) || (F > filter.frameFilter.frameMax)) return false // Just skip out of active zone
  }
  if (filter.flag_restrictID) {
    if (!isListed(id, filter.restrictIDArray)) return false
  }
  if (filter.flag_excludeID) {
    if (isListed(id, filter.excludeIDArray)) return false
  }
  return true
}

var groupBy = function (array, key) {
  return array.reduce(function (groups, x) {
    // Appends x to groups[x[key]]
    (groups[x[key]] = groups[x[key]] || []).push(x);
    return groups;
  }, {});
}; // Keep order of frames

/* observations ([obs, F, id], sorted by frame,id) => flatTracks, flatTracksAll, flatTracksValid, flatTracksAllGroupById,
   flatTracksValidGroupById */
export function flattenTracks(observations, filter, idAxisMap) {
  // All obs sorted by frame,id
  const flatTracksAll = [];
  for (const [obs, F, id] of observations) {
    if (!passesFilters(F, id, filter)) continue;

    // XX Define y
    let y = idAxisMap(id)
    let chronoObs = { frame: F, id: id, y: y, labels: obs.labels, obs: obs };

    flatTracksAll.push(chronoObs);
  }
  const flatTracksValid = flatTracksAll.filter(function (d) {
    return (
      !containsLabel(d.labels, "falsealarm") &&
      !containsLabel(d.labels, "wrongid")
    );
  });
  return {
    flatTracksAll,
    flatTracksValid,
    flatTracksAllGroupById: groupBy(flatTracksAll, "id"),
    flatTracksValidGroupById: groupBy(flatTracksValid, "id"),
    flatTracks: filter.flag_hideInvalid ? flatTracksValid : flatTracksAll,
  };
}
