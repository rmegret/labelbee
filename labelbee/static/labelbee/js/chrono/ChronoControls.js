/*jshint esversion: 6, asi: true */
// What the user operates on the chronogram (ES module, refactor slice 8 step 8d): the toolbar toggles, the mousewheel mode,
// the parameters, the filter (restrict and exclude ID, hide invalid and flowers) and the axes buttons (`chronoAdjust`,
// `scaleTimeDomain`, `shiftTimeDomain`). Part of the former ChronoControl.js. It reads `chrono` at call time.

import { videoControl, chrono } from '../core/PageObjects.js';
import { onClickFocusVideo } from "./ChronoControlInteraction.js"
import { adjustChronogramHeight, getWindow, refreshChronogram, sortIds } from "./ChronoRender.js"
import { debouncer } from "./ChronoUtils.js"
import { logging } from "../core/Notifier.js"
import { chronoState } from "./ChronoState.js"
import { selection } from "../annotation/SelectionModelBridge.js"

var __section__chronogram_controls

// ### TOGGLEBABLE BUTTONS AND INPUTS
var __subsection__chronogram_buttons

// Simplify handling of input and button behaviors in one function
function toggledNewState(event, current) {
  let target = $(event.target);
  if (target[0].type == "checkbox") {
    console.log("Toggled checkbox ", target);
    return target.prop("checked"); // a checkbox changes before the event: its value is the input
  }
  console.log("Toggled button ", target);
  return !current; // button or passive element: flip the stored value, updateButtons draws it
}
function updateButtons(classname, flag) {
  $("button." + classname).toggleClass("active", flag);
  $("input." + classname).prop("checked", flag);
}

// Need simpler binding framework over here !
export function onToggleButton_showPartsOnChrono(event) {
  chrono.config.chronoDisplay.flag_showPartsOnChrono = toggledNewState(event, chrono.config.chronoDisplay.flag_showPartsOnChrono);
  updateButtons_showPartsOnChrono();

  refreshChronogram();
}
export function updateButtons_showPartsOnChrono(event) {
  updateButtons("button_showPartsOnChrono", chrono.config.chronoDisplay.flag_showPartsOnChrono);
}

export function onToggleButton_showIndividualEvents(event) {
  chrono.config.chronoDisplay.flag_showIndividualEvents = toggledNewState(event, chrono.config.chronoDisplay.flag_showIndividualEvents);
  updateButtons_showIndividualEvents();

  refreshChronogram();
}
export function updateButtons_showIndividualEvents(event) {
  updateButtons("button_showIndividualEvents", chrono.config.chronoDisplay.flag_showIndividualEvents);
}

export function onToggleButton_showSpans(event) {
  chrono.config.chronoDisplay.flag_showSpans = toggledNewState(event, chrono.config.chronoDisplay.flag_showSpans);
  updateButtons_showSpans();

  refreshChronogram();
}
export function updateButtons_showSpans(event) {
  updateButtons("button_showSpans", chrono.config.chronoDisplay.flag_showSpans);
}

export function updateChronoCheckboxes() {
  $('#showTagsChrono').prop('checked', chrono.config.chronoDisplay.showTagsChrono)
  $('#showObsChrono').prop('checked', chrono.config.chronoDisplay.showObsChrono)
}
export function onChronoParametersChanged() {
  // Callback when chronogram computation parameters have changed
  chrono.config.chronoDisplay.showTagsChrono = $("#showTagsChrono")[0].checked;
  chrono.config.chronoDisplay.showObsChrono = $("#showObsChrono")[0].checked;
  console.log("onChronoParametersChanged:showTagsChrono\n=", chrono.config.chronoDisplay.showTagsChrono);
  refreshChronogram();
}

// TODO unify all buttons and checkmarks click handling
export function onMousewheelModeToggled() {
  chrono.axes.mousewheelMode = $("#mousewheelMode").prop("checked"); 
  if (logging.mouseMouseEvents) {
    console.log(
      "onMousewheelModeToggled: toggled mousewheelMode=",
      chrono.axes.mousewheelMode
    );
  }
}
export function updateMousewheelModeButton() {
  $("#mousewheelMode").prop("checked", chrono.axes.mousewheelMode); 
}


// ### RESTRICT ID
var __subsection__chronogram_restrict_id

export function setRestrictID(ids) {
  console.log("setRestrictID");
  chrono.config.filter.restrictID = String(ids);
  chrono.config.filter.restrictIDArray = chrono.config.filter.restrictID
    .split(",")
    .map(function (d) {
      return d.trim();
    })
    .filter(function (d) {
      return d != "";
    });

  update_restrictID_GUI();

  if (chrono.config.filter.flag_restrictID) refreshChronogram();
}
export function restrictIDFromSelection() {
  console.log("restrictIDFromSelection");

  chrono.config.filter.flag_restrictID = true;
  setRestrictID(selection.getId());
}
export function restrictIDFromWindow() {
  console.log("restrictIDFromWindow");
  chrono.config.filter.restrictID = [];
  let win = getWindow();
  let f1 = win[0],
    f2 = win[1];
  // restrictIDArray = flatTags
  //   .filter(function (tag) {
  //     return tag.frame >= f1 && tag.frame <= f2;
  //   })
  //   .map(function (tag) {
  //     return String(tag.id);
  //   });
  chrono.config.filter.restrictIDArray = chronoState.chronogramData
    .filter(function (item) {
      return item.x >= f1 && item.x <= f2;
    })
    .map(function (item) {
      return String(item.id);
    });
  chrono.config.filter.restrictIDArray = sortIds([...new Set(chrono.config.filter.restrictIDArray)]);
  chrono.config.filter.restrictID = chrono.config.filter.restrictIDArray.join(",");

  chrono.config.filter.flag_restrictID = true;
  update_restrictID_GUI();

  if (chrono.config.filter.flag_restrictID) refreshChronogram();
}
function update_restrictID_GUI() {
  if (chrono.config.filter.flag_restrictID) {
    $("#restrictIDButton").addClass("active");
  } else {
    $("#restrictIDButton").removeClass("active");
  }
  $("#restrictID").val(chrono.config.filter.restrictID);
}
export function click_restrictID() {
  chrono.config.filter.flag_restrictID = !chrono.config.filter.flag_restrictID;

  update_restrictID_GUI();

  refreshChronogram();
}
export function onRestrictIDChanged() {
  chrono.config.filter.restrictID = $("#restrictID").val();
  chrono.config.filter.restrictIDArray = chrono.config.filter.restrictID.split(",");

  //selectBeeByID(restrictID)
  if (chrono.config.filter.flag_restrictID) refreshChronogram();
}

// ### EXCLUDE ID, INVALID AND FLOWERS
var __subsection__chronogram_exclude_id

export function click_excludeID() {
  chrono.config.filter.flag_excludeID = !chrono.config.filter.flag_excludeID;
  $("#excludeIDButton").toggleClass("active", chrono.config.filter.flag_excludeID);
  refreshChronogram();
}
export function onExcludeIDChanged() {
  chrono.config.filter.excludeID = $("#excludeID").val();
  chrono.config.filter.excludeIDArray = chrono.config.filter.excludeID.split(",");

  refreshChronogram();
}

export function click_hideInvalid() {
  chrono.config.filter.flag_hideInvalid = !chrono.config.filter.flag_hideInvalid;
  $("#hideInvalidButton").toggleClass("active", chrono.config.filter.flag_hideInvalid);
  refreshChronogram();
}

export function click_hideFlowers() {
  chrono.config.filter.flag_hideFlowers = !chrono.config.filter.flag_hideFlowers;
  $("#hideFlowersButton").toggleClass("active", chrono.config.filter.flag_hideFlowers);
  refreshChronogram();
}
export function chronoAdjust(mode) {
  let debouncedRefresh = debouncer(function (event) {
    chrono.axes.refreshLayout();
  });

  let factor = 1.2;
  let mh = chrono.axes.margin.top + chrono.axes.margin.bottom;
  let mw = chrono.axes.margin.left + chrono.axes.margin.right;
  if (mode == "H-") {
    //         let h = ($('#chronoDiv').height()-mh)/factor+mh
    //         if (h<100) h=100;
    //         $('#chronoDiv').height(h)
    adjustChronogramHeight(chrono.config.chronoDisplay.chronoItemHeight / factor);
    debouncedRefresh();
  }
  if (mode == "H=") {
    adjustChronogramHeight(12);
    debouncedRefresh();
  }
  if (mode == "H+") {
    //         let h = ($('#chronoDiv').height()-mh)*factor+mh
    //         $('#chronoDiv').height(h)
    adjustChronogramHeight(chrono.config.chronoDisplay.chronoItemHeight * factor);
    debouncedRefresh();
  }

  if (mode == "W-") {
    let w = ($("#chronoDiv").width() - mw) / factor + mw;
    if (w < 200) w = 200;
    $("#chronoDiv").width(w);
    debouncedRefresh();
  }
  if (mode == "W=") {
    let w = $("#canvasresize").width();
    if (w < 200) w = 200;
    $("#chronoDiv").width(w);
    debouncedRefresh();
  }
  if (mode == "W+") {
    let w = ($("#chronoDiv").width() - mw) * factor + mw;
    $("#chronoDiv").width(w);
    debouncedRefresh();
  }
}
export function scaleTimeDomain(scale) {
  let domain = chrono.axes.xdomain();
  let f = videoControl.getCurrentFrame();
  if (f >= domain[0] && f <= domain[1]) {
    // If timemark visible
    chrono.axes.xdomainScale(scale, f); // Zoom in the timemark
  } else {
    chrono.axes.xdomainScale(scale); // Zoom in center
  }
}
export function shiftTimeDomain(factor) {
  let domain = chrono.axes.xdomain();
  let f = videoControl.getCurrentFrame();
  let shift = Math.round(factor * (domain[1] - domain[0]));
  chrono.axes.xdomainShift(shift);
  //     if (f>=domain[0] && f<=domain[1]) { // If timemark visible
  //         videoControl.seekFrame(f+shift);
  //     }
}
export function centerOnCurrentFrame() {  // same zoom, the current frame in the middle of the view
  const [start, end] = chrono.axes.xdomain();
  chrono.axes.xdomainShift(videoControl.getCurrentFrame() - (start + end) / 2);
}

export const chronoView = {            // chrono.view: zoom, pan and size of the chronogram
  scale: scaleTimeDomain, shift: shiftTimeDomain, center: centerOnCurrentFrame, focusVideo: onClickFocusVideo, adjustSize: chronoAdjust,
}

export const chronoDisplayControls = {  // chrono.display: what the chronogram draws (state: chrono.config.chronoDisplay) and the mouse wheel
  toggleParts: onToggleButton_showPartsOnChrono, toggleEvents: onToggleButton_showIndividualEvents,
  toggleSpans: onToggleButton_showSpans, onChanged: onChronoParametersChanged,
  onMousewheelToggled: onMousewheelModeToggled,
}

export const chronoIdFilter = {        // chrono.idFilter: restrict, exclude and hide by ID (state: chrono.config.filter)
  restrictFromSelection: restrictIDFromSelection, restrictFromWindow: restrictIDFromWindow,
  toggleRestrict: click_restrictID, onRestrictChanged: onRestrictIDChanged,
  toggleExclude: click_excludeID, onExcludeChanged: onExcludeIDChanged,
  toggleHideInvalid: click_hideInvalid, toggleHideFlowers: click_hideFlowers,
}
