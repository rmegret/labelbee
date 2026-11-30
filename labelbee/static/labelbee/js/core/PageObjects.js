/*
 * The objects of the page that `init()` and the `init*` functions build (refactor slice 8 step 16i, ADR 0017): modules import
 * them from here, as live bindings. Whoever builds one calls `setPageObject`; the bridge copies each to `window`, for the
 * inline handlers only. This module imports nothing, so the data layer can import it without loading a view (Node tests).
 */
export let videoManager;              // video/VideoList.js, built by init()
export let fromServerDialog;          // dialogs/FromServerDialog.js
export let labelListDialog;           // form/Form.js
export let labelListFromServerDialog; // dialogs/LabelListFromServerDialog.js
export let pickEventsCSVDialog;       // dialogs/EventsCSVManualFilePicker.js
export let videoControl;              // video/VideoControl.js, built by init()
export let overlay;                   // overlay/Overlay.js, built by init()
export let zoomOverlay;               // zoom/ZoomView.js, built by initZoomView()
export let chrono;                    // chrono/Chrono.js, built by init()
export let videoCacheStatus;          // chrono/Chrono.js
export let labelForm;                 // form/Form.js, set by the bridge (a constant of Form.js: no view import for the data layer)

const setters = {
  videoManager: (v) => { videoManager = v; },
  videoControl: (v) => { videoControl = v; },
  fromServerDialog: (v) => { fromServerDialog = v; },
  labelListDialog: (v) => { labelListDialog = v; },
  labelListFromServerDialog: (v) => { labelListFromServerDialog = v; },
  pickEventsCSVDialog: (v) => { pickEventsCSVDialog = v; },
  overlay: (v) => { overlay = v; },
  zoomOverlay: (v) => { zoomOverlay = v; },
  chrono: (v) => { chrono = v; },
  videoCacheStatus: (v) => { videoCacheStatus = v; },
  labelForm: (v) => { labelForm = v; },
};
const values = {};
let observer = null;

export function setPageObject(name, value) {
  if (!Object.hasOwn(setters, name)) throw new Error('unknown page object: ' + name);
  setters[name](value);
  values[name] = value;
  if (observer) observer(name, value);
}

/** `fn(name, value)` for the objects already set and for each later `setPageObject` (the bridge only). */
export function observePageObjects(fn) {
  observer = fn;
  for (const [name, value] of Object.entries(values)) fn(name, value);
}
