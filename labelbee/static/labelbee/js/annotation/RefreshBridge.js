/*
 * Bridge between the classic scripts and the ES module Refresh.js (refactor slice 6, ADR 0009 section 0): builds the page's
 * `window.refresh`. The steps are looked up at each call: they use the page objects (core/PageObjects.js), built after this module runs.
 * The audit is attached from the start: `refresh.unrefreshed` lists the store writes with no refresh call after them.
 */
import { overlay, zoomOverlay, chrono, labelForm, videoControl } from '../core/PageObjects.js';
import { Refresh } from './Refresh.js';
import { activateSelection } from '../SelectionControl.js';
import { events } from './AnnotationStore.js';
import { updateEventsNotes } from '../form/EventsNotes.js';
import { selection } from './SelectionModelBridge.js';
import { updateSelectionPanels } from '../form/Form.js';
import { removeFrameFromHash, updateFrameFields, notifyFrameChanged } from '../core/FrameViews.js';

export const refresh = new Refresh({
  notes: () => updateEventsNotes(),
  timeAxis: () => chrono.refreshTimeAxis(),
  regionControls: () => chrono.roi.updateControls(),
  chrono: () => chrono.refresh(),
  chronoHeight: () => chrono.adjustHeight(),
  overlayRebuild: () => overlay.hardRefresh(),
  overlayUpdate: () => overlay.refreshOverlay(),
  form: () => labelForm.update(),
  zoom: () => zoomOverlay.refreshZoom(),
  selectionPanels: () => updateSelectionPanels(),
  hash: () => removeFrameFromHash(),
  frameFields: () => updateFrameFields(),
  // The frame is the controller's to change, not a view's: the selection keeps its id and takes the observation of that id here
  selectionFrame: () => selection.changeFrame(videoControl.getCurrentFrame()),
  frameChanged: () => notifyFrameChanged(),
  selection: () => activateSelection(),
});
refresh.audit(events);
window.refresh = refresh; // the modules import `refresh` from here; the classic scripts read the global
