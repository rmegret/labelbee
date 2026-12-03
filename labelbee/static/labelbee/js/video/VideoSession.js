/*jshint esversion: 6, asi: true */
/*
 * VideoSession: what the page does around the loading of a video (names and links, load dialog, status, server loads).
 * It is above VideoControl, which reaches it through core/VideoPageWiring.js (refactor slice 9 step 9i, ADR 0023).
 */
import { videoManager, fromServerDialog } from '../core/PageObjects.js';
import { statusWidget } from "../core/StatusWidget.js";
import { getVideoInfo } from "./VideoInfo.js";
import { url_for } from "../core/Utils.js";
import { tagsFromServer } from "../commands/LoadFromServer.js";
import { logging } from "../core/Notifier.js";
import { refresh } from '../annotation/RefreshBridge.js';

export function videoRequested() {
  statusWidget.statusRequest("videoLoad", []);
}

// The video element has its first picture
export function videoLoaded() {
  fromServerDialog.closeDialog()

  statusWidget.statusUpdate("videoLoad", true, []);

  $("#videoName").html(getVideoInfo().name);
  $("a.videolink").attr("href", getVideoInfo().videoPath);
  $("a.videoinfolink").attr("href", url_for("/videodata?videoid="+videoManager.currentVideoID) );
}

export function videoLoadFailed(src) {
  fromServerDialog.showError("onVideoError: could not load \n" + src);
  statusWidget.statusUpdate("videoLoad", false, []);
}

// Nothing calls the two functions below (they were methods of VideoControl)

export function onVideoLoaded(videoControl, event) {
  console.log('OBSOLETE FUNCTION CALL WARNING: VideoControl.onVideoLoaded', event)

  if (logging.videoEvents) console.log("onVideoLoaded", event);

  console.log("onVideoLoaded: VIDEO loaded ", videoControl.video.src);
  fromServerDialog.closeDialog();
  statusWidget.statusUpdate("videoLoad", true, []);

  videoControl.isValidVideo = true;

  videoControl.onVideoSizeChanged();

  getVideoInfo().duration = videoControl.video.duration;
  getVideoInfo().name = videoControl.video.src;

  let name = getVideoInfo().name;
  $("#videoName").html(name);

  $("a.videolink").attr("href", getVideoInfo().videoPath);

  let videourl = getVideoInfo().videoURL;

  loadVideoInfo(videoControl, videourl + ".info.json");

  $(videoControl).trigger("video:loaded");

  refresh.overlayRebuild();

  statusWidget.statusRequest("tagsLoad", []);
  tagsFromServer(getVideoInfo().tags.videoTagURL);
}

export function loadVideoInfo(videoControl, infourl) {
  let _onVideoInfoLoaded = function (data) {
    if (logging.videoEvents) console.log("loadVideoInfo loaded");
    console.log("videojsoninfo = ", data);
    const videojsoninfo = data;

    if ($.isNumeric(videojsoninfo.videofps)) {
      getVideoInfo().videofps = Number(videojsoninfo.videofps);
      videoControl.live.setFrameRate(getVideoInfo().videofps);
    }
    if ($.isNumeric(videojsoninfo.realfps)) {
      getVideoInfo().realfps = Number(videojsoninfo.realfps);
    }
    if (
      videojsoninfo.starttime instanceof Date &&
      !isNaN(videojsoninfo.starttime.valueOf())
    ) {
      getVideoInfo().starttime = videojsoninfo.starttime;
    }
    if (typeof videojsoninfo.tagsfamily !== "undefined") {
      getVideoInfo().tagsfamily = videojsoninfo.tagsfamily;
    }
    if (typeof videojsoninfo.place !== "undefined") {
      getVideoInfo().place = videojsoninfo.place;
    }
    if (typeof videojsoninfo.comments !== "undefined") {
      getVideoInfo().comments = videojsoninfo.comments;
    }
    statusWidget.statusUpdate("videoinfoLoad", true, []);
    //'starttime': '2016-07-15T09:59:59.360',
    //'duration': 1/20, // Duration in seconds
    //'nframes': 1
  };
  let _onVideoInfoError = function (jqXHR, textStatus, errorThrown) {
    console.log(
      "loadVideoInfo: could not load ",
      infourl,
      "\nerror='",
      textStatus,
      "', details='",
      errorThrown,
      "'\n  videoInfo unchanged"
    );
    statusWidget.statusUpdate("videoinfoLoad", false, []);
  };
  let _onVideoInfoChanged = function () {
    videoControl.onVideoInfoChanged();
  };

  statusWidget.statusRequest("videoinfoLoad", []);
  var jqxhr = $.getJSON(infourl, _onVideoInfoLoaded)
    .fail(_onVideoInfoError)
    .complete(_onVideoInfoChanged);
  // Update of videoInfo handled in callback onVideoInfoChanged
}
