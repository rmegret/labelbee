/*jshint esversion: 6, asi: true */
// The "from /data" loader of the events: a file picker on `/api/v1/rawdata/` that loads the file by its name (ES module, refactor slice 8 step 13c, ADR 0015), moved unchanged from AnnotationIO.js.
// The instance is `pickEventsCSVDialog` of core/PageObjects.js, on `window` because the button of the page calls `pickEventsCSVDialog.open()`, built by `initEventsCSVManualFilePicker`.

import { setPageObject } from '../core/PageObjects.js';
import { FilePickerFromServerDialog } from "./FilePickerFromServerDialog.js"
import { url_for } from "../core/Utils.js"
import { loadCSVFromServer } from "../commands/LoadFromServer.js"
import * as CsvSchemas from "../codecs/CsvSchemas.js"
import { showLoadSuccess } from "../core/Alerts.js";
import { notify } from "../core/Notifier.js";
import { getVideoInfo } from "../video/VideoInfo.js";

// ## Manual load of events

// The file name of the loaded video, which the names of its CSV files contain; "" before a video is loaded
function loadedVideoName() {
  const info = getVideoInfo();
  return info.videoPath ? info.name.split("/").pop() : "";
}

class EventsCSVManualFilePicker {
  constructor() {
    const picker = this;
    this.filePicker = new FilePickerFromServerDialog();
    this.filePicker.initDialog({
      base_uri: url_for("/api/v1/rawdata/"),
      loadFileFunction: function (uri) {
        return picker.loadCSV(uri);
      },
      schemaProvider: {
        categories: () => CsvSchemas.categories(),
        classify: (uri) => {
          const schema = CsvSchemas.classifyFilename(uri);
          return schema ? { key: schema.key, label: schema.label, loadable: schema.loader != null } : null;
        },
        inspect: (uri) => CsvSchemas.inspectUri(uri),
      },
      videoName: loadedVideoName,
      dialogName: "Load tracks CSV Manually",
    });
  }
  // Detect the schema from the suffix and the header, validate, then run the loader of that schema
  async loadCSV(uri) {
    const dialog = this.filePicker;
    let res;
    try {
      res = await dialog.validateFile(uri);
    } catch (e) {
      return; // validateFile showed the error
    }
    if (!res.canLoad) {
      notify("error", "Cannot load " + res.filename + ": " + res.message, { source: "load" });
      return;
    }
    if (res.status !== "ok" &&
        !confirm(res.message + "\n\nLoad it as \"" + res.chosen.label + "\"?")) {
      return;
    }
    console.log("EventsCSVManualFilePicker: loading", uri, "as", res.chosen.key);
    try {
      await loadCSVFromServer(uri, res.chosen.loader);
    } catch (e) {
      return; // reportLoadError already showed it
    }
    this.close();
    showLoadSuccess(res.filename + " loaded as " + res.chosen.label + ".");
  }
  open() {
    this.filePicker.openDialog();
  }
  close() {
    this.filePicker.closeDialog();
  }
}

export function initEventsCSVManualFilePicker() {
  setPageObject("pickEventsCSVDialog", new EventsCSVManualFilePicker());
}
