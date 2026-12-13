/*jshint esversion: 6, asi: true */

/*
 * VideoListBrowser: the videos of the server as dialog content, and the "From /data" file picker (refactor slice 8 step 18c, ADR 0018).
 * Moved from video/VideoList.js: `VideoManager` keeps the video list and loads a video, this file shows the server's choices.
 * `initVideoListBrowser` binds the page's buttons; the buttons built here use delegated handlers, so they need no page global.
 */
import { videoManager, fromServerDialog } from "../core/PageObjects.js";
import { getUserData } from "../session/Login.js";
import { url_for } from "../core/Utils.js";
import { reportLoadError, showLoadSuccess } from "../core/Alerts.js";
import { getVideoInfo } from "../video/VideoInfo.js";
import { FilePickerFromServerDialog } from "./FilePickerFromServerDialog.js";

const REFRESH_BUTTON = "<button type='button' data-video-action='refresh'>Refresh Video List</button>";

let videoListJSON = null; // the last list received, "Error" after a failed request
let filePicker;

/* Where `videoManager.videoSelected` reports: the message area of the dialog */
export const videoLoadReport = {
  progress: (text) => fromServerDialog.setMessage("black", text),
  error: (text) => fromServerDialog.showError(text),
};

/** Called once, after `videoManager` is built */
export function initVideoListBrowser() {
  $("#from-server-dialog")
    .on("click", "[data-video-action='refresh']", () => fetchVideoList())
    .on("click", "button[data-video-id]", function () {
      // Video ids are UUID strings from DataInfrastructure
      const id = String($(this).attr("data-video-id"));
      // The dialog itself closes when the video has loaded (VideoControl.onVideoLoaded2)
      videoManager.videoSelected(id, videoLoadReport)
        .then(() => showLoadSuccess("Video loaded: " + getVideoInfo().name + "."), reportLoadError("loading video " + id, videoLoadReport));
    });
  $("#loadVideoFromDB").on("click", () => openVideoList());

  filePicker = new FilePickerFromServerDialog();
  filePicker.initDialog({
    base_uri: url_for("/api/v1/rawdata/"),
    // fileLoadedCallback: function (file, content) {
    //   console.log("fileLoadedCallback: ", file, content);
    // },
    loadFileFunction: function (uri) {
      videoManager.loadVideoManual(uri).then(() => {
        filePicker.closeDialog();
        showLoadSuccess("Video loaded from " + uri + ".");
      }, reportLoadError("loading video " + uri));
    },
    videoPicker: true,
    dialogName: "Load Video Manually from Server",
  });
  $("#loadVideoFromData, #videoListLoadFromData").on("click", () => filePicker.openDialog());
}

export { fetchVideoList };

function openVideoList() {
  fromServerDialog.resetAllHTML();
  fromServerDialog.setTitle("Load Video");
  fromServerDialog.setBody("[...]");
  fromServerDialog.setMessage("black","Loading video list from server. Please wait...")
  // fromServerDialog.closeDialog();
  if (videoListJSON == "Error"){
    fromServerDialog.setBody(REFRESH_BUTTON + "<br>");
    let errormsg;
    if (getUserData().is_authenticated){
      errormsg = "VideoManager.receiveVideoSelection ERROR: Unable to retrieve video list from server.<br>Press the refresh button above to try again.";
    }
    else{
      errormsg = "VideoManager.receiveVideoSelection ERROR: User is not logged in.<br>Log in and press the refresh button above to try again.";
    }
    fromServerDialog.showError(errormsg);
  }
  else if (videoListJSON != null){
    makeVideoListTable(videoListJSON);
  }

  fromServerDialog.openDialog();
}

function makeVideoListTable(json) {
  // Default table structure
  let html =
    REFRESH_BUTTON + "<br><br>" +
    "<table id='VideoListFromServerTable' style='width:100%'>" +
    "<thead>" +
    "<th></th>" +
    "<th>File Name</th>" +
    "<th>Created on</th>" +
    "<th>Video ID</th>" +
    "<th>Colony</th>" +
    "<th>FPS</th>" +
    "<th>W</th>" +
    "<th>H</th>" +
    "</thead>" +
    `<tbody></tbody>
<tfoot class="nopadding">\
    <th></th>
    <th>x</th>
    <th>x</th>
    <th>x</th>
    <th>x</th>
    <th>x</th>
    <th>x</th>
    <th>x</th>
</tfoot>` +
    "</table>";

  // Set dialog message and insert table skeleton into modal
  fromServerDialog.setMessage("black","WARNING: If another video is currently loaded, unsaved event/tag changes may be lost.");
  fromServerDialog.setBody(html);

  // Convert html table to bootstrap table, insert json contents
  $("#VideoListFromServerTable").DataTable({
    data: json["data"],
    columns:[
      {data:"id", render: function(id){
        // ids are UUID strings: keep only the characters a UUID can have
        const safeId = String(id).replace(/[^0-9a-zA-Z-]/g, "");
        return "<button type='button' data-video-id='"+safeId+"'>Load</button>";
      }},
      {data:"file_name"},
      {data:"timestamp", defaultContent: "", render: function(timestamp){
        return timestamp ? String(timestamp).split('T').join(' ') : "";
      }},
      {data:"id"},
      {data:"colony", defaultContent: ""},
      {data:"fps", defaultContent: ""},
      {data:"width", defaultContent: ""},
      {data:"height", defaultContent: ""}
    ],
    initComplete: function () {
        this.api()
            .columns()
            .every(function () {
                var column = this;
                var foot = column.footer();
                var title = foot.textContent;

                if (foot.textContent)
                  // Create input element and add event listener
                  $('<input type="text" placeholder="" style="width:100%;"/>')
                      .appendTo($(foot).empty())
                      .on('keyup change clear', function () {
                          if (column.search() !== this.value) {
                              column.search(this.value).draw();
                          }
                      });
            });
    }
  });
}

function fetchVideoList() {
  console.log("VideoManager.receiveVideoSelection: Loading video list from server.")
  // Set dialog message to indicate list is loading 
  fromServerDialog.setBody("[...]")
  fromServerDialog.setMessage("black","Loading video list from server. Please wait...");
  // Request to server to obtain video list
  $.ajax({
    url: url_for("/api/v1/videos"),
    method: 'get',
    data: "", 
    dataType: 'json',
    error: function (){
        // Display error message in dialog menu
        fromServerDialog.setBody(REFRESH_BUTTON + "<br>");
        let errormsg;
        if (getUserData().is_authenticated){
          errormsg = "VideoManager.receiveVideoSelection ERROR: Unable to retrieve video list from server.<br>Press the refresh button above to try again.";
        }
        else{
          errormsg = "VideoManager.receiveVideoSelection ERROR: User is not logged in.<br>Log in and press the refresh button above to try again.";
        }
        fromServerDialog.showError(errormsg);
        videoListJSON = "Error";
      },
    success: function(json){
      // Save video list json to prevent having to reload the list next time menu is opened
      videoListJSON = json;
      console.log("VideoManager.receiveVideoSelection: Successfully loaded video list from server.")
      // Display video list bootstrap table in dialog menu
      makeVideoListTable(json);
    }
  });
}
