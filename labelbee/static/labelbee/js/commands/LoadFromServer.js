/*
 * LoadFromServer: the commands that load annotations from the server: events by database id, events from a URL, a CSV from a URL,
 * the tags by database id, the page buttons that ask for a URL (refactor slice 8 steps 14h2 to 14h4, ADR 0016). Moved from annotation/ServerIO.js (slice 3 behavior, ADR 0005): get (io/ServerIO.js) -> payload
 * -> apply (commands/Load.js) -> report a failure (core/Alerts.js, which also tells it to the from-server dialog when it is open) and
 * reject. The success message of the dialog is shown by the dialog after the promise resolves (rule 1: a command shows no dialog message).
 * Installed as globals by labelbeeBridge.js (labelBee.js, VideoControl.js, tests).
 *
 * DEBT: `tagsFromServer` shows a message in the dialog `fromServerDialog` (rule 1, step 15).
 */
import { videoManager, fromServerDialog } from '../core/PageObjects.js';
import { statusWidget } from "../core/StatusWidget.js";
import { loadTracks, loadTags, loadCSVFromRows } from './Load.js';
import { classifyFilename } from '../codecs/CsvSchemas.js';
import { ajaxGetJSON, getJSONPromise, fetchCSVRows } from '../io/ServerIO.js';
import { reportLoadError, showAjaxError, showLoadSuccess } from '../core/Alerts.js';
import { logging } from '../core/Notifier.js';
import { url_for } from '../core/Utils.js';

/* A loader is: get (a Promise, io/ServerIO.js) -> payload (Load.js) -> report. Chain the apply stage with `.then(apply, onError)`,
 * never with `.then(apply).catch(onError)`: an exception of the apply stage is not a request error. */
/* LOADS FROM THE SERVER */
export async function loadEventsFromServerByID(video_data_id) {
    //Sending GET request to flask API to retrieve json containing annotation data
    // Resolves once the events are loaded; rejects when the request fails or the data is invalid
    // (a failure is also written in the from-server dialog when it is open, core/Alerts.js; its caller shows the success)
    return ajaxGetJSON(url_for("api/v1/annotation/" + video_data_id)).then(
      function (json) {
        //alert("success");  //response from the server given as alert message

        console.log("loadEvents: Loaded events data:", json["data"]["data"]);
        // Case: event file
        let obj = JSON.parse(json["data"]["data"]);
        const success = loadTracks(obj, false, { basedOn: { source: "server-db", id: video_data_id } });

        if(success){
          console.log("Loaded event. ID:", video_data_id)
        }
        else{
          throw new Error("Invalid event information obtained from server (video_data id="+video_data_id+")")
        }
      },
      function () {
        throw new Error("Could not load video_data id="+video_data_id)
      }
    ).catch(reportLoadError("loading events with ID " + video_data_id));
}

export function eventsFromServer(url) {
  console.log("eventsFromServer: importing Tracks from URL '" + url + "'...");

  return ajaxGetJSON(url).then(
    function (json) {
      //alert("success");
      console.log("eventsFromServer: SUCCESS\njson=", json);
      let obj = json; //JSON.parse(json);

      if (!loadTracks(obj, false, { basedOn: { source: "server-file", id: url } })) throw new Error("Invalid events format (details in the console)");
    },
    function (err) {
      showAjaxError("ERROR in eventsFromServer")(err.jqXHR, err.textStatus, err.errorThrown);
    }
  ).catch(reportLoadError("loading events from " + url));
}

/* `schema`: one of the `loader` fields of codecs/CsvSchemas.js (tracks, tags, tracks_tagged, events, detections);
 * by default the one the file name announces, else tracks. */
export function loadCSVFromServer(url, schema) {
  schema = schema || (classifyFilename(url) || {}).loader || "tracks";
  console.log("loadCSVFromServer: importing " + schema + " CSV from URL '" + url + "'...");

  return fetchCSVRows(url)
  .then(function (rows) {
      console.log("loadCSVFromServer: SUCCESS\ncsv=", rows);

      loadCSVFromRows(rows, schema, url);
    })
  .catch(reportLoadError("loading " + schema + " CSV from " + url))
}

export function tagsFromServer(tagFileID) {
  if (logging.io) {
    console.log('tagsFromServer: loading tag file with ID "' + tagFileID + '"...');
  }
  statusWidget.statusRequest("tagsLoad", "");

  // The Promise is deliberately not returned: FromServerDialog.loadEvents reads the return value as
  // "success", and it has always been undefined (DEBT-719)
  getJSONPromise(url_for("rest/v2/annotation/" + tagFileID)).then(
    function (data) {
      console.log('tagsFromServer: loaded tag file with ID "' + tagFileID + '"');
      statusWidget.statusUpdate("tagsLoad", true, "");
      const tags = data["data"]["data"];
      console.log("Loaded tag data:", tags)
      if (tags == null){
        fromServerDialog.setMessage("red", "ERROR: Tag data stored in server is null.");
        return
      }
      return loadTags(tags);
    },
    function () {
      console.log('tagsFromServer: ERROR loading tag file with ID "' + tagFileID + '"');
      statusWidget.statusUpdate("tagsLoad", false, "");
      return loadTags([]);
    }
  );
}

// Buttons of the page: ask the user for a URL, then load it (DEBT: the defaults hardcode the datasets `bee_feeder` and `gurabo4`)
export async function clickLoadTracksCSVFromServer() {
  console.log("clickLoadTracksCSVFromServer: loading .tracks.csv from URL");
  const url = prompt("Enter tracks URL", url_for("/data")+"/datasets/bee_feeder/tracks/bf-cn_2025-01-30_01.cfr.mp4.tracks.csv");
  if (url == null || url == "") {
    console.log("clickLoadTracksCSVFromServer: no URL entered");
    return;
  }
  return loadCSVFromServer(url, "tracks").then(() => showLoadSuccess("Tracks loaded from " + url + "."));
}
export async function clickLoadTracksTaggedCSVFromServer() {
  console.log("clickLoadTracksTaggedCSVFromServer: loading video and .tracks_tagged.csv from URL");
  const col_videoname = prompt("Enter gurabo4 col_videoname", "col10/9_02_R_190809120000.cfr.mp4");
  if (col_videoname == null || col_videoname == "") {
    console.log("clickLoadTracksCSVFromServer: no video entered");
    return;
  }
  const videoURL = url_for("/data")+`/datasets/gurabo4/mp4/${col_videoname}`
  console.log(`Trying to load video from ${videoURL}`)
  videoManager.loadVideoManual(videoURL)
    .then(() => showLoadSuccess("Video loaded from " + videoURL + "."), reportLoadError("loading video " + videoURL));
  
  const tracksURL = url_for("/data")+`/datasets/gurabo4/tracks/${col_videoname}.tracks_tagged.csv`
  console.log(`Trying to load tracks_tagged from ${tracksURL}`)
  return loadCSVFromServer(tracksURL, "tracks_tagged").then(() => showLoadSuccess("Tracks loaded from " + tracksURL + "."))
}
