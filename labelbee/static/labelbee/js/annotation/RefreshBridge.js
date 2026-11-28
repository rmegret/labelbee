/*
 * Bridge between the classic scripts and the ES module Refresh.js (refactor slice 6, ADR 0009 section 0): builds the page's
 * `window.refresh`. The steps are looked up at each call: they use the page objects (core/PageObjects.js), built after this module runs.
 * The audit is attached from the start: `refresh.unrefreshed` lists the store writes with no refresh call after them.
 */
import { videoControl, overlay, zoomOverlay, chrono, labelForm } from '../core/PageObjects.js';
import { Refresh } from './Refresh.js';
import { activateSelection } from '../SelectionControl.js';
import { events } from './AnnotationStore.js';
import { updateEventsNotes } from '../form/EventsNotes.js';

export const refresh = new Refresh({
  notes: () => updateEventsNotes(),
  timeBase: () => { chrono.refreshTimeAxis(); videoControl.updateTimeFields(); },
  regionControls: () => chrono.roi.updateControls(),
  chrono: () => chrono.refresh(),
  chronoHeight: () => chrono.adjustHeight(),
  overlayRebuild: () => videoControl.refresh(),
  overlayUpdate: () => overlay.refreshOverlay(),
  form: () => labelForm.update(overlay.getActiveRect()),
  zoom: () => zoomOverlay.refreshZoom(),
  frame: () => videoControl.onFrameChanged(),
  selection: () => activateSelection(),
});
refresh.audit(events);
window.refresh = refresh; // the modules import `refresh` from here; the classic scripts read the global
