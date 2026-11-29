/*
 * SaveToServer: the command that saves the events as a new record of the server (refactor slice 8 step 14h1, ADR 0016). Moved unchanged
 * from annotation/ServerIO.js. The record names the one it was loaded from (`created_from_id`, the lineage of the store, ADR 0016); the
 * request is io/ServerIO.js; the success notification and the error display are here. `eventsToServer` is installed as a global
 * by labelbeeBridge.js (the template button `eventsToServerV2`).
 *
 * DEBT: `eventsToServer(format)` ignores `format` (always V2).
 */
import { videoManager } from '../core/PageObjects.js';
import { exportTracks } from '../codecs/Export.js';
import { ajaxPostJSON } from '../io/ServerIO.js';
import { AnnotationStore } from '../annotation/AnnotationStore.js';
import { showAjaxError } from '../core/Alerts.js';
import { notify } from '../core/Notifier.js';
import { url_for } from '../core/Utils.js';
import { getUserId } from '../session/Login.js';

// The server field is a database id: only a load from a database record is a parent (ADR 0016)
function createdFromId() {
  const basedOn = AnnotationStore.getBasedOn();
  return basedOn && basedOn.source == "server-db" ? basedOn.id : undefined;
}

export function eventsToServer(format) {
  var route = "/api/v1/annotations";

  console.log("eventsToServer");

  const dataToSend = {
    video_id: videoManager.currentVideoID,
    created_by_id: getUserId(),
    data_type: "event",
    data: JSON.stringify(exportTracks("v2")),
    created_from_id: createdFromId()
  }

  ajaxPostJSON(url_for(route), dataToSend).then(
    function (json) {
      console.log(json)
      json = json['data']
      const alertMSG = "Save Events JSON (" + format + ") to server: Success." +
      "\ncreated_by_id: " + json['created_by_id'] +
      "\nfile_name: " + json['file_name'] +
      "\npath: " + json['path'] +
      "\ndata_type: " + json['data_type'] +
      "\nid: " + json['id'] +
      "\ncreated_from_id: " + json['created_from_id'] +
      "\nvideo_id: " + json['video_id'] +
      "\ntimestamp: " + json['timestamp'];
      notify("success", alertMSG, { source: "alert" }); // the server's answer, shown in a dialog
    },
    function (err) {
      showAjaxError("ERROR in eventsToServer")(err.jqXHR, err.textStatus, err.errorThrown);
    }
  );
}
