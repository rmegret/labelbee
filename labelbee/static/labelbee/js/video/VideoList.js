/*jshint esversion: 6, asi: true */

// ## VideoList
// Video List: selection, metainformation, loading

// ES module (refactor slice 8 step 9a, ADR 0015): `VideoManager` is installed on window by labelbeeBridge.js; `labelBee.js` builds it.
// The shared table and current index were implicit globals; they are module state now (nothing else reads them).
let videoListTable;
let videoListCurrentID;

// The video metadata is owned by video/VideoInfo.js: `getVideoInfo()` and `setVideoInfoObject()` are installed by labelbeeBridge.js.

import { videoManager, videoControl } from '../core/PageObjects.js';
import { statusWidget } from "../core/StatusWidget.js";
import { htmlCheckmark, url_for, getTimestampNow } from "../core/Utils.js";
import { updateChronoXDomainFromVideo } from "../chrono/ChronoRender.js";
import { refresh } from "../annotation/RefreshBridge.js";
import { saveCSVToFile, saveObjToJsonFile } from "../io/LocalFile.js";
import { getVideoInfo, setVideoInfoObject } from "./VideoInfo.js";
import { logging } from "../core/Notifier.js";

export function VideoManager() {
  const videoManager = this;
  
  document
    .getElementById("loadvideolistjson")
    .addEventListener("change", (evt) =>
      this.loadVideoListFromFile(evt, "json")
    );
  document
    .getElementById("loadvideolistcsv")
    .addEventListener("change", (evt) =>
      this.loadVideoListFromFile(evt, "csv")
    );

  let defaultVideoList = [
    "DefaultList",
    "testvideo.mp4",
    "vlc1.mp4",
    "vlc2.mp4",
    "1_02_R_170419141405.mp4",
    "1_02_R_170426151700_cleaned.mp4",
    "36_01_H_160715100000_copy.mp4",
    "GuraboTest/4_02_R_170511130000.mp4",
    "2017-06-Gurabo/2_02_R_170609100000.mp4",
    "2_02_R_170609100000.mp4",
  ];

  videoListTable = [];
  // for (let videoname of defaultVideoList) {
  //   videoListTable.push(this.videonameToTable(videoname));
  // }
  videoListCurrentID = 0;

  this.updateVideoListForm();

  setVideoInfoObject({
    name: "No video loaded",
    videoPath: "",
    videofps: 20, // Should be equal to realfps (unless broken encoder)
    realfps: 20, //realfps = 20.0078;
    starttime: "2016-07-15T09:59:59.360",
    duration: 1 / 20, // Duration in seconds
    nframes: 1,
    frameoffset: 0,
    preview: {
      previewURL: undefined,
      previewInfoURL: undefined,
      previewTimescale: 1.0,
    },
  });
  this.updateVideoInfoForm();

  // this.videoListFromServer("/data/videolist.csv", 1);

  // this.filePicker = new FilePickerFromServerDialog();
  // this.filePicker.initDialog({
  //   base_uri: url_for("/rest/config/videolist/"),
  //   fileLoadedCallback: function (file, content) {
  //     videoManager.setVideoListFromCSV(content, 0);
  //   },
  //   dialogName: "Load Video List from Server",
  // });

  // Default currentVideoID value
  // Indicates that no video has been chosen
  this.currentVideoID = 0;
}

VideoManager.prototype = {};

/* I/O */

VideoManager.prototype.addDefaultVideo = function (videoname, tagname) {
  console.log("setting default video");
  videoListTable.push({
    video: videoname,
    preview: videoname + "preview.mp4",
    tags: tagname,
  });
  this.updateVideoListForm();
  this.updateVideoInfoForm();
};

VideoManager.prototype.loadVideoListFromFile = function (event, format) {
  console.log("loadVideoListFromFile: importing from...");

  const fileToRead = event.target.files[0];
  event.target.value = ""; // Reinit value to allow loading same file again

  if (!fileToRead) {
    console.log("loadVideoListFromFile: Canceled by user."); 
    return;
  }
  console.log("loadVideoListFromFile: importing from file:", fileToRead);

  if (!format) {
    format = "csv";
  }

  var onReaderLoad = function (event) {
    if (logging.io) {
      console.log(event.target.result);
    }

    switch (format) {
      case "json":
        var json = event.target.result;
        videoManager.setVideoListFromJSON(json);
        break;
      case "csv":
        var txt = event.target.result;
        videoManager.setVideoListFromCSV(txt);
        break;
      default:
        console.log(
          "VideoManager::loadVideoListFromFile: ERROR, unknown format " + format
        );
        return;
    }
  };

  var reader = new FileReader();
  reader.onload = onReaderLoad;
  reader.readAsText(fileToRead);
};

VideoManager.prototype.videoListToCSV = function (videoListTable) {
  var fields = ["video", "preview", "tags"];

  var csv = fields.join(",");
  if (videoListTable == null) return csv;
  for (let item of videoListTable) {
    let out = [];
    for (let i in fields) {
      out.push(item[fields[i]]);
    }
    csv += "\n" + out.join(",");
  }
  return csv;
};

VideoManager.prototype.saveVideoListToFile = function (format) {
  if (format == null) format = "json";

  switch (format) {
    case "json":
      var obj = {
        schema:
          "https://bigdbee.hpcf.upr.edu/schemas/videolist-0-0-1.schema.json",
        info: { type: "videolist" },
        data: videoListTable,
      };
      saveObjToJsonFile(obj, "videolist-" + getTimestampNow() + ".json");
      break;
    case "csv":
      var txt = this.videoListToCSV(videoListTable);
      saveCSVToFile(txt, "videolist-" + getTimestampNow() + ".csv");
      break;
    default:
      console.log(
        "VideoManager::saveVideoListToFile: ERROR, unknown format" + format
      );
      return;
  }
};

VideoManager.prototype.setVideoList = function (
  _videoListTable,
  defaultvideoid
) {
  let videoManager = this;

  videoListTable = _videoListTable;

  videoManager.updateVideoListForm();
  if (defaultvideoid == null) defaultvideoid = 0;
  videoManager.selectVideoByID(defaultvideoid);
};

VideoManager.prototype.setVideoListFromJSON = function (json, defaultvideoid) {
  var obs = JSON.parse(json);

  this.setVideoList(obs.data, defaultvideoid);
};

VideoManager.prototype.setVideoListFromCSV = function (
  csv_data,
  defaultvideoid
) {
  let array = $.csv.toArrays(csv_data);
  console.log("videolist converted to array: ", array);

  var obj = []; // videoListTable
  for (let item of array) {
    if (item.length == 0) continue;
    if (item[0] == "video") {
      // This is the header, skip it...
      continue;
    }
    if (item[1]) {
      $("#previewVideoName").val(item[1]);
      $("#previewVideoTimeScale").val("1");
    }
    let tmp = { video: item[0], preview: item[1], tags: item[2] };
    obj.push(tmp);
  }

  this.setVideoList(obj, defaultvideoid);
};

VideoManager.prototype.videoListFromServer = function (path, defaultvideoid) {
  let videoManager = this;

  if (!path) {
    var userpath = window.prompt(
      "Please enter path for Video List (server)",
      "/data/videolist.csv"
    );
    if (userpath == null || userpath == "") {
      console.log("videoListFromServer: canceled");
      return;
    }

    path = userpath;
  }

  console.log('videoListFromServer: loading path "' + path + '"...');
  statusWidget.statusRequest("videolistLoad", true, "");

  $.ajax(url_for(path), function (data) {
    console.log('videoListFromServer: loaded "' + path + '"');
  })
    .done(function (data) {
      if (logging.videoList) {
        console.log("videolist CSV content = ", { data: data });
      }

      videoManager.setVideoListFromCSV(data, defaultvideoid);

      statusWidget.statusUpdate("videolistLoad", true, "");
    })
    .fail(function (data) {
      console.log('videoListFromServer: ERROR loading "' + path + '"');
      statusWidget.statusUpdate("videolistLoad", false, "");
    });
};

VideoManager.prototype.checkVideoList = function () {
  console.log("checkVideoList");

  let videoManager = this;

  // Check if an URL is valid
  // Returns a Promise the resolves or rejects the URL
  function checkURL(url) {
    if (logging.videoList) console.log("Checking ", url);
    return new Promise((resolve, reject) => {
      fetch(url, {
        method: "head",
        credentials: "same-origin",
        mode: "no-cors",
      })
        .then(function (response) {
          if (logging.videoList) console.log("fetch(", url, ") =>", response);
          if (response.status == 200) {
            resolve();
          } else {
            reject();
          }
        })
        .catch(function (error) {
          if (logging.videoList) console.log("fetch(", url, ") =>", error);
          reject();
        });
    });
  }

  let count = videoListTable.length;
  for (var i = 0; i < videoListTable.length; i++) {
    let itemToUpdate = videoListTable[i];

    let videoname = videoListTable[i].video;
    itemToUpdate.checked = "requested";
    let url = videoManager.videonameToURL(videoname);
    checkURL(url)
      .then(function () {
        itemToUpdate.checked = true;
      })
      .catch(function () {
        itemToUpdate.checked = false;
      })
      .finally(function () {
        videoManager.updateVideoListForm();
      });

    let tagname = videoListTable[i].tags;
    itemToUpdate.tagsChecked = "requested";
    let urlTag = videoManager.videonameToURL(tagname);
    checkURL(urlTag)
      .then(function () {
        itemToUpdate.tagsChecked = true;
      })
      .catch(function () {
        itemToUpdate.tagsChecked = false;
      })
      .finally(function () {
        videoManager.updateVideoListForm();
      });
  }
};

VideoManager.prototype.updateVideoListForm = function () {
  let videoManager = this;

  var html = "";
  html +=
    "<tr>" +
    "<td>#</td>" +
    "<td>video</td>" +
    "<td>mp4</td>" +
    "<td>tags</td>" +
    "</tr>\n";

  for (var i = 0; i < videoListTable.length; i++) {
    let checkStr = htmlCheckmark(videoListTable[i].checked);
    let tagCheckStr = htmlCheckmark(videoListTable[i].tagsChecked);
    let videoname = videoListTable[i].video;
    let url = videoManager.videonameToURL(videoname);
    let color = "black";
    if (videoListTable[i].checked === true) color = "green";
    if (videoListTable[i].checked === false) color = "red";

    html +=
      "<tr>" +
      "<td><input type='button' data-arrayIndex='" +
      i +
      "' onclick='videoManager.selectVideoFromList(this)' class='btn btn-default btn-xs glyph-xs' value='" +
      (i + 1) +
      "'></button>" +
      "</td>" +
      "<td>" +
      videoListTable[i].video +
      "</td>" +
      "<td><a target='_blank' href='" +
      url +
      "'><span class='glyphicon glyphicon-link' style='color:" +
      color +
      "'></span></a>" +
      checkStr +
      "</td>" +
      "<td>" +
      tagCheckStr +
      "</td>" +
      "</tr>";
  }
  html +=
    '<tr><td><button value="Add video to list" onclick="videoManager.addVideoClick()" type="button" class="btn btn-default btn-xs"><span class="glyphicon glyphicon-plus-sign"></span></button></td><td></td></tr>';

  $("#videoList").html(html);

  this.updateVideoSelectbox();
  this.updateVideoListSelection();
};
VideoManager.prototype.updateVideoSelectbox = function () {
  var selectbox = $("#selectboxVideo");
  selectbox.find("option").remove();

  $.each(videoListTable, function (i, el) {
    selectbox.append(
      "<option value='data/" + el.video + "'>" + el.video + "</option>"
    );
  });
};
VideoManager.prototype.updateVideoListSelection = function () {
  var id = videoListCurrentID;
  $("#videoList tr.selected").removeClass("selected");
  $("#videoList tr:nth-child(" + (id + 2) + ")").addClass("selected"); // jQuery index starts at 1 + 1 row for table headers

  $("#selectboxVideo").prop("selectedIndex", id);
};

VideoManager.prototype.onSelectboxVideoChanged = function () {
  let id = $("#selectboxVideo").prop("selectedIndex");
  this.selectVideoByID(id);
};
VideoManager.prototype.prefillVideoFields = function () {
  if (videoListTable == null) return;
  if (videoListTable[videoListCurrentID] == null) return;

  let tagfile = videoListTable[videoListCurrentID].tags;
  if (tagfile != null) {
    tagfile = "/data/" + tagfile;
  } else {
    tagfile = undefined;
  }
  getVideoInfo().tags = { videoTagURL: tagfile };
};
VideoManager.prototype.videonameToURL = function (videoname) {
  return url_for("/data/" + videoname);
};
VideoManager.prototype.selectVideoByID = function (id) {
  id = Number(id);
  if (id >= videoListTable.length || id < 0) {
    throw "selectVideobyID: invalid id, id=" + id;
  }
  videoListCurrentID = id;

  this.prefillVideoFields();
  this.updateVideoListSelection();

  let url = this.videonameToURL(videoListTable[videoListCurrentID].video);

  videoControl.loadVideo(url);

  // Change handled in callback onVideoLoaded
};
VideoManager.prototype.selectVideoFromList = function (target) {
  var id = Number($(target).attr("data-arrayindex"));
  console.log("selectVideoFromList: data-arrayindex=", id);
  this.selectVideoByID(id);
};

VideoManager.prototype.videonameToTable = function (videoname) {
  let path = videoname.split("/");
  let name = path[path.length - 1].replace(/\.[^/.]+$/, "");
  path[path.length - 1] = "Tags-" + name;
  let tagname = path.join("/");
  return {
    video: videoname,
    preview: videoname + "preview.mp4",
    tags: tagname,
  };
};

/* Update Video List */
VideoManager.prototype.addVideoToList = function (videoname) {
  videoListTable.push(this.videonameToTable(videoname));
  this.updateVideoListForm();
  this.selectVideoByID(videoListTable.length - 1);
};
VideoManager.prototype.addVideoClick = function () {
  var videoname = prompt(
    "Add video to the list and select it:\n\nEnter video filename\n/data/ will be prefixed to its name",
    "vlc1.mp4"
  );

  if (videoname == null || videoname == "") {
    console.log("addVideoClick: no video name entered");
  } else {
    this.addVideoToList(videoname);
  }
};

// ## Video custom metadata

VideoManager.prototype.changeStartTime = function (event) {
  console.log("changeStartTime", event);

  var d = new Date(event.target.value);
  getVideoInfo().starttime = d.toISOString();

  refresh.timeBase();
};
VideoManager.prototype.changeVideoFPS = function (event) {
  console.log("changeVideoFPS", event);

  getVideoInfo().videofps = Number(event.target.value);
  //video2.frameRate = getVideoInfo().videofps // Now handled by videoControl
  videoControl.onVideoInfoChanged(); // Force recomputation of various parameters: nframes...
};
VideoManager.prototype.changeFPS = function (event) {
  console.log("changeFPS (real)", event);

  getVideoInfo().realfps = Number(event.target.value);
  refresh.timeBase();
};
VideoManager.prototype.changeFrameOffset = function (event) {
  console.log("changeFrameOffset (real)", event);

  getVideoInfo().frameoffset = Number(event.target.value);
  videoControl.onVideoInfoChanged(); // Force recomputation of various parameters: nframes...
};

VideoManager.prototype.updateVideoInfoForm = function () {
  $('.video_id').html('<a class="small" href="#video_id='+encodeURIComponent(this.currentVideoID)+'">#video_id='+this.currentVideoID+'</a>')
  $(".videoinfo_nframes").html("Num frames: "+getVideoInfo().nframes+" [0-"+(getVideoInfo().nframes-1)+"]");

  $("#videofps").val(getVideoInfo().videofps);
  $("#realfps").val(getVideoInfo().realfps);
  $("#startTime").val(getVideoInfo().starttime);
  $("#videoTagsFamily").val(getVideoInfo().tagsfamily);
  $("#videoPlace").val(getVideoInfo().place);
  $("#videoComments").text(getVideoInfo().comments);
};

/* `report` is `{progress(text), error(text)}`: where the caller wants the messages of a load from the database */
VideoManager.prototype.selectVideoBy_video_id = async function (video_id, report) {
  const id = Number(video_id);
  if (id == video_id) {
    // If numerical ID, assume it is from database
    this.videoSelected(id, report)
  } else {
    // Else, this is manually loaded video. video_id is the URI. Load manual
    let uri = url_for('/data')+video_id
    this.loadVideoManual(uri)
  }
};

VideoManager.prototype.videoSelected = async function(id, report) {
  let videoManager = this
  this.loadingVideoId = true
  this.currentVideoID = id;
  if (logging.videoList)
    console.log("videoSelected: Loading video ID: ", this.currentVideoID)
  //console.log("Current video ID: ", this.currentVideoID)

  return new Promise((resolve, reject) => {
    $.ajax({
      url: url_for("/api/v1/video/" + id),
      method: 'get',
      data: "", 
      dataType: 'json',
      error: function (){
          console.log("VideoManager.videoSelected ERROR: Unable to retrieve " +
          "selected video's information from server.")
          report.error("VideoManager.videoSelected ERROR: Unable to retrieve " +
          "selected video's information from server.");
          videoManager.loadingVideoId = false;
          //throw new Error("VideoManager.videoSelected ERROR: Unable to retrieve video "+id);
          //reject(new Error("VideoManager.videoSelected ERROR: Unable to retrieve video "+id))
          throw new Error("VideoManager.videoSelected ERROR: Unable to retrieve video "+id)
        },
        success: function(videoInfoJSON){
          console.log(videoInfoJSON)
          report.progress("Loading Video.")
          if (logging.videoList)
            console.log("VideoManager.videoSelected: Received video information, setting it: ", videoInfoJSON);
          videoManager.setVideoInfo(videoInfoJSON.data)
            .then( ()=>{
              if (logging.videoList)
                console.log("VideoManager.videoSelected: videoManager.setVideoInfo SUCCESS");
              videoManager.loadingVideoId = false;
              resolve()
            })  // Resolve only once onvideoloaded
            .catch( (error)=>{
              if (logging.videoList)
                console.log("VideoManager.videoSelected: videoManager.setVideoInfo FAILED");
              videoManager.loadingVideoId = false; 
              throw error
              //reject(error)
            })
      }
    });
  })
}

VideoManager.prototype.setVideoInfo = function(videoInfoJSON){
  setVideoInfoObject({
    name: videoInfoJSON["file_name"],
    videoPath: url_for("/data") + videoInfoJSON["path"] + '/' + videoInfoJSON["file_name"],//"/webapp/data/datasets/gurabo10avi/mp4/col10/1_02_R_190718050000.mp4",
    videofps: videoInfoJSON["videofps"],
    realfps: videoInfoJSON["realfps"],
    starttime: videoInfoJSON["starttime"],
    duration: videoInfoJSON["duration"],
    nframes: videoInfoJSON["nframes"],
    frameoffset: 0,
    preview: {
      previewURL: "",
      previewInfoURL: "",
      previewTimescale: 1.0
    },
    tagsfamily: "tag25h5",
    place: "",
    comments: ""
  })
  console.log("setVideoInfo: getVideoInfo()=", getVideoInfo());
  this.updateVideoInfoForm();
  updateChronoXDomainFromVideo();
  return videoControl.loadVideo2(getVideoInfo().videoPath); //Promise
}


VideoManager.prototype.loadVideoManual = async function(url) {
  console.log("loadVideoManual: loading video from URL: ", url);
  if (url == null || url == "") {
    console.log("loadVideoManual: no URL entered");
    return;
  }

  let info = {"id":1,
              "file_name":"bf-cn_2025-01-30_01.cfr.mp4",
              "path":"/datasets/bee_feeder/videos/ciencias-naturales/2025-01-30",
              "starttime":"2025-01-30T12:00:00",
              "location":undefined,
              "colony":undefined,
              "dataset":undefined,
              "notes":null,
              "duration":888.665581,
              "nframes":15626,
              "height":2160,
              "width":3840,
              "videofps":211/12,
              "realfps":211/12,
              "filesize":undefined,
              "hash":undefined,
              "corrupted":false,
              "trimmed":false,
              "thumb":"/datasets/bee_feeder/videos/ciencias-naturales/2025-01-30/bf-cn_2025-01-30_01.cfr.mp4.thumb.jpg"}

  function splitUrlData(url) {
    // Example: "https://host/some/prefix/data/foo/bar/file.mp4"
    // Groups: [1]=before/data, [2]=/foo/bar/, [3]=file.mp4
    const m = url.match(/^(.*?data)(\/.*\/)([^\/]+)$/);
    if (m) {
      return {
        before: m[1],
        path: m[2].replace(/\/$/, ""), // remove trailing slash if present
        filename: m[3]
      };
    } else {
      // fallback: try to split at last slash
      const idx = url.lastIndexOf('/');
      return {
        before: '',
        path: url.substring(0, idx),
        filename: url.substring(idx + 1)
      };
    }
  }
  const { before, path, filename } = splitUrlData(url);
  console.log("before: ", before);
  console.log("path: ", path);
  console.log("filename: ", filename);

  info.path = path
  info.file_name = filename
  info.file_path = path.replace(/\/$/, "")+"/"+filename

  const urljson = url+'.stream.json'

  console.log(`Trying to get video info from ${urljson}`);

  const stream_info = await new Promise((resolve, reject) => {
    $.ajax({
      url: urljson,
      method: 'get',
      data: "", 
      dataType: 'json',
      error: function () {
          console.log("VideoManager.videoSelected ERROR: Unable to retrieve " +
          "selected video's information from server.")
          //fromServerDialog.setMessage("red", "VideoManager.videoSelected ERROR: Unable to retrieve " +
          //"selected video's information from server.");
          videoManager.loadingVideoId = false;
          throw new Error("VideoManager.videoSelected ERROR: Unable to retrieve video "+url)
          //reject(new Error("VideoManager.videoSelected ERROR: Unable to retrieve video "+url))
        },
      success: function(videoStreamInfoJSON){
        console.log(videoStreamInfoJSON)
        //fromServerDialog.setMessage("black", "Loading Video.")
        if (logging.videoList)
          console.log("VideoManager.videoSelected: Received video information, setting it: ", videoStreamInfoJSON);
        resolve(videoStreamInfoJSON)
      }
    });
  })
  if (stream_info == null) return

  const video_info = stream_info.video_info;
  info.nframes = Number(video_info.nb_frames);
  info.width = video_info.width;
  info.height = video_info.height;
  info.videofps = eval(video_info.r_frame_rate);
  info.realfps = eval(video_info.r_frame_rate);
  info.duration = Number(video_info.duration);

  // url = url_for("/data") + videoInfoJSON["path"] + '/' + videoInfoJSON["file_name"]
  //getVideoInfo().videoPath = url;

  console.log("loadVideoManual: currentVideoID=", info.file_path);
  this.currentVideoID = info.file_path  // Expected to work out with automatic reload
  this.setVideoInfo(info);
}

VideoManager.prototype.clickLoadVideoManual = async function() {
  console.log("clickLoadVideoManual: loading video from URL");
  const url = prompt("Enter video URL", url_for("/data")+"/datasets/bee_feeder/videos/ciencias-naturales/2025-01-30/bf-cn_2025-01-30_01.cfr.mp4");
  if (url == null || url == "") {
    console.log("clickLoadVideoManual: no URL entered");
    return;
  }
  await this.loadVideoManual(url);
}
