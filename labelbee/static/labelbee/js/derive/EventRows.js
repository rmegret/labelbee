/*jshint esversion: 6, asi: true */
// Derived data, stages "event rows" and "event intervals" (ES module, ADR 0023 step 9d): what the event chronogram shows.
// Pure: no page, no jQuery, no `chrono`; everything is an argument. Called by chrono/ChronoData.js.

import { has as hasLabel } from "../annotation/Labels.js"
import * as Labels from "../annotation/Labels.js"
import { passesFilters } from "./FlatTracks.js"

/* observations ([obs, F, id]) => chronogramData: one row for each activity of an observation, or one without activity.
   `filter` and `ROI` are `chrono.config.filter` and `chrono.config.region.ROI`; `check(F, id)` is told of each kept one */
export function eventRows(observations, filter, ROI, idAxisMap, check) {
  const rows = [];

  for (const [obs, F, id] of observations) {   // a generator: the loop body uses continue
    if (!passesFilters(F, id, filter)) continue;
    if (filter.flag_hideInvalid) {
      if (hasLabel(obs, "falsealarm") || hasLabel(obs, "wrongid")) continue;
    }
    if (filter.flag_hideFlowers) {
      if (String(id).startsWith('F')) continue;
    }

    // Assume cx, cy already correct
    //events.update(F, id, { cx: obs.x + obs.width/2, cy: obs.y + obs.height/2 })
    check(F, id)

    // TODO; Check x vs cx
    const inROI = (obs.cx >= ROI.left &&
      obs.cx <= ROI.right &&
      obs.cy >= ROI.top &&
      obs.cy <= ROI.bottom
    );

    // fanning, pollen, entering, leaving
    const [b0, b1, b2, b3] = Labels.bool_acts(obs);

    // XXX Define y
    const y = idAxisMap(id)
    const row = (Activity) => ({
      x: F,
      y: y,
      id: id,
      Activity: Activity,
      labels: obs.labels,
      pollen: b1,
      tag: obs.tag,
      obs: obs,
      inROI: inROI
    });
    if (!b0 && !b2 && !b3) rows.push(row(""));
    if (b2) rows.push(row("entering"));
    if (b3) rows.push(row("leaving"));
    if (b0) rows.push(row("fanning"));
  }
  return rows;
}

// chronogramData => allIntervals
// // New version is simplified: has only one interval by sequential track. not separated by activity type
export function eventIntervals(chronogramData, useROI) {
  //initiliaze allIntervals to update data
  let tempCoordinates = {};

  for (var i = 0; i < chronogramData.length; i++) {
    if (chronogramData[i].id in tempCoordinates) {
      //Make sure y coordinate is not in tempCoordiantes
      tempCoordinates[chronogramData[i].id].push(i);
    } else {
      //Create new beeId key with it's x coordiantes as value
      tempCoordinates[chronogramData[i].id] = [];
      tempCoordinates[chronogramData[i].id].push(i);
    }
  }
  //initiliaze allIntervals to update data
  let allIntervals = [];
  for (var id in tempCoordinates) {
    let xValues = [];

    let iArray = tempCoordinates[id];

    // iArray = iArray.filter(function (i) {
    //   return chronogramData[i].Activity == a;
    // });

    if (iArray.length == 0) {
      continue;
    }

    for (let j = 0; j < iArray.length; j++) {
      xValues[j] = Number(chronogramData[iArray[j]].x);
    }

    let iData = chronogramData[iArray[0]];
    let tempInterval = {
      x1: xValues[0],
      x2: xValues[0],
      y: iData.y,  // XXX Reuse y
      id: id,
      Activity: "",
      labels: iData.labels,
      haslabel: {},
      pollen: iData.pollen,
      tag: iData.tag,
      obs: iData.obs,
      passThroughROI: iData.inROI,
      startInsideROI: iData.inROI,
      endInsideROI: iData.inROI
    };
    if (iData.labels != "")
      for (let label of iData.labels.split(",")) {
        tempInterval.haslabel[label] = true
      }

    // let tempInterval = { x1: xValues[0], x2: xValues[0], y: y,
    //     Activity: iData.Activity, pollen: iData.pollen, issue: "" };

    for (var i = 1; i < xValues.length; i++) {
      let iData = chronogramData[iArray[i]];
      // console.log("Act temp interval IN: ", tempInterval[i].Activity);
      if (xValues[i] - xValues[i - 1] == 1) {
        tempInterval.x2 = xValues[i]; //Extend the existing interval
        tempInterval.pollen |= iData.pollen;
        tempInterval.passThroughROI |= iData.inROI
        tempInterval.endInsideROI = iData.inROI

        if (iData.labels != "")
          for (let label of iData.labels.split(",")) {
            tempInterval.haslabel[label] = true
        }
      } else {
        allIntervals.push(tempInterval);
        tempInterval = {
          x1: xValues[i],
          x2: xValues[i],
          y: iData.y,  // XXX Reuse y
          id: id,
          Activity: iData.Activity,
          labels: iData.labels,
          haslabel: {},
          pollen: iData.pollen,
          tag: iData.tag,
          obs: iData.obs,
          passThroughROI: iData.inROI,
          startInsideROI: iData.inROI,
          endInsideROI: iData.inROI
        }; // New interval

        if (iData.labels != "")
          for (let label of iData.labels.split(",")) {
            tempInterval.haslabel[label] = true
        }
      }
    }
    tempInterval.labels = Object.keys(tempInterval.haslabel).join(',')
    allIntervals.push(tempInterval);
  }

  // Filter out
  if (useROI)
    allIntervals = allIntervals.filter( interval => interval.passThroughROI )

  // Pass extra data from chronogramData to allInterval
  for (let interval of allIntervals) {
    var tempArray = interval.labels.split(",");
    if (tempArray.includes("wrongid")) {
      interval.wrongid = true;
      interval.newid = interval.obs.newid;
    }
  }

  return allIntervals;
}
