/*jshint esversion: 6, asi: true */
import { url_for } from "../core/Utils.js"
import { showAjaxError, listingError, mainAlert } from "../core/Alerts.js"
import { notify } from "../core/Notifier.js"
import { fetchTextHead, formatBytes } from "../core/FileHead.js"
import { videoFirstFrameImage } from "../video/FirstFrameImage.js"

const VIDEO_URI = /\.(mp4|m4v|mov|webm|ogv|mkv|avi)(\?.*)?$/i; // previewed by a frame instead of by their first bytes

// The dialog that picks a file in a directory of the server (`/rest/...` listing, preview, load) (ES module, refactor slice 8 step 13c, ADR 0015), moved unchanged from labelBee.js.
// Used by dialogs/EventsCSVManualFilePicker.js and video/VideoList.js (imports). Page globals read at call time: `url_for`...

export function FilePickerFromServerDialog() {

  //#region INIT, OPEN, CLOSE FilePickerFromServerDialog

  this.dialogName = "FilePickerFromServerDialog";
  this.divId = "#dialog-filepicker-from-server";
  this.route = null;
  this.hideOnSuccess = true;

  var theDialog = this;
  this.div = $(this.divId);
  var div = this.div;
  if (!div.length) {
    console.log(
      "FilePickerFromServerDialog: ERROR, could not find div " + this.divId
    );
  }

  this.initDialog = function (params) {
    // Only internal settings. Nothing stored to DOM dialog
    theDialog.route = params.base_uri;

    // Two mechanisms: either a function to load the file, or a callback to content
    theDialog.loadFileFunction = params.loadFileFunction // gets the URI
    theDialog.fileLoadedCallback = params.fileLoadedCallback; // download, then pass the content

    theDialog.dialogName = params.dialogName
      ? params.dialogName
      : "Pick File from Server";

    if ("hideOnSuccess" in params)
      theDialog.hideOnSuccess = params.hideOnSuccess;
    else theDialog.hideOnSuccess = true;

    // Optional: schema detection of the files (see EventsCSVManualFilePicker in AnnotationIO.js):
    //   categories() -> [{key, label, loadable}], classify(uri) -> {key, label, loadable} or null,
    //   inspect(uri) -> Promise<detection result of CsvSchemas.detectSchema>
    theDialog.schemaProvider = params.schemaProvider ? params.schemaProvider : null;

    // Optional: () -> file name of the loaded video ("" without one); shows the "From Video" button of the filter
    theDialog.videoName = params.videoName ? params.videoName : null;
  };
  
  this.openDialog = function () {
    console.log(
      "FilePickerFromServerDialog: openDialog, dialogName=",
      theDialog.dialogName
    );

    if (!div.length) {
      console.log(
        "FilePickerFromServerDialog: ERROR, could not find div " + this.divId
      );
      return;
    }
    if (!theDialog.route) {
      console.log("FilePickerFromServerDialog: no route defined. abort");
      return;
    }

    // Reset it each time we open it
    div.modal({
      show: false,
      autoOpen: false,
      modal: true,
      open: function () {
        $("body").css("overflow", "auto");
      },
      close: function () {
        $("body").css("overflow", "auto");
      },
    });
    div.find(".modal-dialog").draggable({
      handle: ".modal-header",
    });
    div.find(".modal-content").resizable({
      minHeight: 300,
      minWidth: 300,
    });

    div.find(".modal-title").html(theDialog.dialogName);

    div.find(".dir-uri-btn").off("click").on("click", theDialog.onClickLoad);
    div.find(".dir-uri-btn-up").off("click").on("click", theDialog.onClickUp).prop("disabled", true);
    div.find(".dir-uri-text").val("").off("input").on("input", theDialog.updateUpButton);
    div.find(".dir-uri-btn-refresh").off("click").on("click", theDialog.onClickRefresh);
    theDialog.currentRoute = null; // the folder listed last
    theDialog.json = null;

    div
      .find(".dir-uri-btn-preview")
      .off("click")
      .on("click", theDialog.onClickPreview);
    div.find(".dir-uri-btn-headers").toggle(theDialog.schemaProvider != null).off("click").on("click", theDialog.onClickHeaders);

    theDialog.setupFilter();
    theDialog.setupPreviewPane();

    div.find(".modal-body").html("[...]");
    div
      .find(".modal-status")
      .html("<div>Loading file list from server. Please wait...</div>");

    div.modal("show");

    this.updateDialog();
  };

  this.closeDialog = function () {
    div.find(".dir-uri-btn").off("click");
    div.modal("hide");
    //this.route = null
  };

  //#endregion

  // #region UPDATE FilePickerFromServerDialog

  this.updateDialog = function (uri) {
    console.log(
      'FilePickerFromServerDialog: importing file list from URL "' +
      this.route +
      "'..."
    );

    let route = this.route;
    if (!!uri) {
      route = uri;
    }

    var data = { format: "json" };
    $.ajax({
      url: url_for(route),
      type: "GET",
      contentType: "application/json",
      dataType: "json",
      data: data,
      success: function (json) {
        // Get the file list in JSON format

        console.log("FilePickerFromServerDialog: ajax SUCCESS\njson=", json);
        theDialog.json = json;

        if (
          typeof json != "object" ||
          !("files" in json) ||
          !("dirs" in json)
        ) {
          div.find(".modal-body").html("No valid JSON");
          div.find(".modal-status").html("Format error in server response");
          mainAlert("Format error in server response", "load");
          return;
        }

        let listdiv = div.find(".modal-body").html("");

        //let html = ""
        for (let item of json.files) {

          if (theDialog.schemaProvider != null) {
            listdiv.append(theDialog.makeSchemaFileRow(item));
            continue;
          }
          
          // Use direct download uri if defined (faster download)
          // Otherwise, use the uri to the api (less efficient)
          // One row per file, which the name filter shows or hides
          const row = $("<div class='file-row'>").attr("data-name", item["filename"]);
          listdiv.append(row);
          if (item['download_uri'] != null) {
            //let button2 = $("<button class='btn-xs btn-default'>Direct download</button>");
            let button2 = $("<button>" + item["filename"] + " [data]</button>");
            button2.attr("data-uri", item["download_uri"]);
            button2.on("click", theDialog.onClickFile);
            row.append(button2);
          } else {
            let button = $("<button>" + item["filename"] + "[api]</button>");
            button.attr("data-uri", item["uri"]);
            button.on("click", theDialog.onClickFile);
            row.append(button);
          }

          //html += '<button onclick="filePickerFromServerDialog.onClickFile(' + "'" + item['uri'] + "'" + ')">' + item['filename'] + '</button> <br>'
        }

        for (let item of json.dirs) {
          let button = $("<button>" + item["filename"] + "</button>");
          button.attr("data-uri", item["uri"]);
          button.on("click", theDialog.onClickDir);

          listdiv.append(button);
          listdiv.append($("<br>"));

          //html += '<button onclick="filePickerFromServerDialog.onClickDir(' + "'" + item['uri'] + "'" + ')">' + item['filename'] + '</button> <br>'
        }

        div.find(".dir-uri-text").val(route);

        theDialog.currentRoute = route;
        theDialog.updateUpButton();

        div.find(".modal-status").html("");
        theDialog.closePreview();
        theDialog.applyFilter();

        // Nothing else to do here:
        // The modal #loadTracksFromServerDialog is supposed to be open
        // and filled with links to each Track file
        // Clicking on one of the link will trigger eventsFromServer()
      },
      error: listingError("the folder " + route, (text) => div.find(".modal-status").text(text)),
    });
  };

  // #endregion

  // #region ACTIONS FilePickerFromServerDialog

  this.onClickDir = function (evt) {
    console.log("FilePickerFromServerDialog: onClickDir " + evt);
    console.log(evt.target);
    const uri = $(evt.target).attr("data-uri");

    console.log("FilePickerFromServerDialog: change directory uri=" + uri);

    theDialog.updateDialog(uri);
  };
  
  // True when the path field names a file of the listed folder (a file click writes its download address there)
  this.isListedFile = function (path) {
    const files = (theDialog.json && theDialog.json.files) || [];
    return files.some((item) => path === item["uri"] || path === item["download_uri"]);
  };

  // The path without its last part; null at the top folder (this.route) or outside it
  this.parentOf = function (path) {
    const trim = (p) => p.replace(/^\/+|\/+$/g, "");
    if (!trim(path).startsWith(trim(theDialog.route) + "/")) return null;
    return trim(path).split("/").slice(0, -1).join("/");
  };

  // Where "Up" leads: cutting the file name of a listed file leaves the listed folder
  this.upTarget = function () {
    const path = div.find(".dir-uri-text").val();
    if (theDialog.isListedFile(path)) return theDialog.currentRoute;
    return theDialog.parentOf(path);
  };

  this.updateUpButton = function () {
    div.find(".dir-uri-btn-up").prop("disabled", theDialog.upTarget() == null);
  };

  this.onClickUp = function () {
    const target = theDialog.upTarget();
    if (target != null) theDialog.updateDialog(target);
  };

  // Reads again what the server has at the path in the field (for a listed file: its folder).
  // An empty path asks for the top folder.
  this.onClickRefresh = function () {
    const path = div.find(".dir-uri-text").val();
    theDialog.updateDialog(theDialog.isListedFile(path) ? theDialog.currentRoute : path);
  };

  this.onClickFile = function (evt) {
    console.log("FilePickerFromServerDialog: onClickFile ", evt);
    console.log(evt.target);
    const uri = $(evt.target).attr("data-uri");

    div.find(".dir-uri-text").val(uri);
    theDialog.updateUpButton();
    theDialog.previewFile(null);
    if (theDialog.schemaProvider != null) theDialog.validateFile(uri);
    //theDialog.loadFile(uri)
  };

  // #region SCHEMA DETECTION (only with a schemaProvider)

  // The filter row: by name (all pickers), by type (only with a schemaProvider)
  this.setupFilter = function () {
    div.find(".file-filter-text").val("").off("input").on("input", () => theDialog.applyFilter());
    div.find(".file-filter-clear").off("click").on("click", () => theDialog.setNameFilter(""));
    const videoName = theDialog.videoName ? theDialog.videoName() : "";
    div.find(".file-filter-video").toggle(theDialog.videoName != null).prop("disabled", !videoName)
      .off("click").on("click", () => theDialog.setNameFilter(videoName));

    const provider = theDialog.schemaProvider;
    const box = div.find(".file-filter-type-box");
    if (provider == null) {
      box.hide();
      return;
    }
    const select = box.find(".file-filter-type");
    const previous = select.val();
    select.empty();
    select.append($("<option>").attr("value", "").text("All files"));
    select.append($("<option>").attr("value", "*loadable").text("Loadable only"));
    for (const cat of provider.categories()) {
      select.append($("<option>").attr("value", cat.key).text(cat.label + (cat.loadable ? "" : " (no loader)")));
    }
    if (previous != null) select.val(previous);
    select.off("change").on("change", theDialog.applyFilter);
    box.show();
  };

  this.setNameFilter = function (text) {
    div.find(".file-filter-text").val(text);
    theDialog.applyFilter();
  };

  // Hides files only: the folders stay, to go on navigating with the same filter
  this.applyFilter = function () {
    const wanted = theDialog.schemaProvider == null ? "" : div.find(".file-filter-type").val() || "";
    const text = div.find(".file-filter-text").val();
    div.find(".file-row").each(function () {
      const row = $(this);
      let show = row.attr("data-name").includes(text);
      if (wanted === "*loadable") show = show && row.attr("data-loadable") === "true";
      else if (wanted !== "") show = show && row.attr("data-category") === wanted;
      row.toggle(show);
    });
  };

  this.makeSchemaFileRow = function (item) {
    const uri = item["download_uri"] != null ? item["download_uri"] : item["uri"];
    const cat = theDialog.schemaProvider.classify(item["filename"]);
    const row = $("<div class='file-row'>");
    row.attr("data-name", item["filename"]);
    row.attr("data-category", cat ? cat.key : "");
    row.attr("data-loadable", cat && cat.loadable ? "true" : "false");
    const button = $("<button>").text(item["filename"] + (item["download_uri"] != null ? " [data]" : "[api]"));
    button.attr("data-uri", uri);
    button.on("click", theDialog.onClickFile);
    row.append(button);
    if (cat) {
      row.append($("<span class='file-schema-badge'>").toggleClass("loadable", cat.loadable)
        .attr("data-schema", cat.key)
        .attr("title", cat.loadable ? "Schema from the suffix; loadable" : "Schema from the suffix; no loader yet")
        .text(cat.label));
    }
    return row;
  };

  // Show the detected schema and the column validation of the file in the message area
  this.validateFile = function (uri) {
    const msg = theDialog.openPreview();
    const ticket = theDialog.previewTicket;
    msg.html("Reading header of " + $("<span>").text(uri).html() + "...");
    return theDialog.schemaProvider.inspect(uri).then(function (res) {
      if (div.find(".dir-uri-text").val() !== uri) return res; // another file was clicked meanwhile
      if (ticket !== theDialog.previewTicket) return res; // the pane was closed or shows something else by now
      msg.empty().append(theDialog.describeDetection(res));
      return res;
    }).catch(function (e) {
      if (ticket === theDialog.previewTicket) msg.empty().append($("<div class='file-schema-validation'>").append(
        $("<span class='bad'>").text("Could not read the header: " + e.message)));
      notify("error", "Could not read the header: " + e.message, { source: "load", shownInline: true });
      throw e;
    });
  };

  // Table "LabelBee field | CSV columns | rule": how the columns are adapted, the unused ones in the `ignored` row
  this.mappingTableElement = function (rows) {
    const table = $("<table class='file-schema-mapping'>");
    table.append($("<tr>").append($("<th>").text("LabelBee field"), $("<th>").text("CSV columns"), $("<th>").text("Conversion")));
    rows.forEach(function (r) {
      table.append($("<tr>").addClass("map-" + r.status).toggleClass("map-ignored", r.field === "ignored").append(
        $("<td>").text(r.field), $("<td>").text(r.show), $("<td>").text(r.rule)));
    });
    return table;
  };

  this.describeDetection = function (res) {
    const box = $("<div class='file-schema-validation'>");
    const ok = res.canLoad && res.status === "ok";
    box.append($("<div>").append($("<span>").addClass(ok ? "ok" : "bad").text(
      (ok ? "Valid. " : res.canLoad ? "Loadable with a different schema. " : "Not loadable. ") + res.message)));
    if (res.chosen) {
      box.append($("<div>").text("Schema: " + res.chosen.label + " (" + res.chosen.key + ")"
        + (res.chosen.loader ? ", loader '" + res.chosen.loader + "'" : "") + ". " + res.chosen.note));
    }
    box.append($("<div>").text(res.columns.length + " columns"));
    if (res.mapping) box.append(theDialog.mappingTableElement(res.mapping));
    return box;
  };

  // #endregion

  // #region PREVIEW PANE: the lower part of the split, shown while it has something to say about a file

  this.previewTicket = 0; // changes with each new content and on closing: a late answer must not write over a later one

  // At each opening of the dialog: closed, with the split back at 50%
  this.setupPreviewPane = function () {
    const pane = div.find(".file-preview-pane").css("flex-basis", "");
    theDialog.closePreview();
    div.find(".file-preview-close").off("click").on("click", () => theDialog.closePreview());
    let grab = 0; // where the header was grabbed, below the top of the pane
    div.find(".file-preview-header").off("pointerdown pointermove")
      .on("pointerdown", function (evt) {
        if ($(evt.target).closest("button").length) return;
        grab = evt.clientY - pane[0].getBoundingClientRect().top;
        this.setPointerCapture(evt.originalEvent.pointerId);
      })
      .on("pointermove", function (evt) {
        if (!this.hasPointerCapture(evt.originalEvent.pointerId)) return;
        const split = div.find(".modal-split")[0].getBoundingClientRect();
        const percent = 100 * (split.bottom - evt.clientY + grab) / split.height;
        pane.css("flex-basis", Math.min(80, Math.max(20, percent)) + "%");
      });
  };

  // Opens the pane for a new content and returns its message area
  this.openPreview = function () {
    theDialog.previewTicket++;
    div.find(".file-preview-pane").show();
    return div.find(".modal-message");
  };

  this.closePreview = function () {
    theDialog.previewTicket++;
    div.find(".modal-message").empty();
    div.find(".file-preview-pane").hide();
  };

  // #endregion

  this.onClickLoad = function (evt) {
    console.log("FilePickerFromServerDialog: onClickLoad ", evt);
    const uri = div.find(".dir-uri-text").val();

    theDialog.loadFile(uri);
  };
  this.onClickPreview = function (evt) {
    console.log("FilePickerFromServerDialog: onClickPreview ", evt);
    const uri = div.find(".dir-uri-text").val();

    theDialog.previewFile(uri);
  };
  this.onClickHeaders = function () {
    const uri = div.find(".dir-uri-text").val();
    if (uri) theDialog.validateFile(uri).catch(() => {}); // validateFile shows the error
  };
  this.loadFile = function (uri) {
    console.log(
      "FilePickerFromServerDialog: importing file from URL '" + uri + "'..."
    );

    if (this.loadFileFunction != null) {
      this.loadFileFunction(uri)
      return
    }

    theDialog.openPreview().html("Loading file from " + uri + "...");

    $.ajax({
      url: uri,
      type: "GET", //passing data as post method
      contentType: "plain/text",
      error: showAjaxError(
        "FilePickerFromServerDialog.onClickFile: Ajax ERROR"
      ),
      success: function (content) {
        console.log("FilePickerFromServerDialog: GET " + uri + " ajax SUCCESS");
        console.log("content=", content);

        try {
          theDialog.fileLoadedCallback(uri, content);
        } catch (e) {
          console.log(
            "FilePickerFromServerDialog: error parsing file content. See error:",
            e
          );
          return;
        }

        console.log("FilePickerFromServerDialog: file loaded");
        div.find(".modal-message").html("File loaded.");

        if (theDialog.hideOnSuccess) {
          div
            .find(".modal-message")
            .html("FilePickerFromServerDialog: File loaded. Closing.");
          theDialog.closeDialog();
        }
      },
    });
  };
  this.previewFile = function (uri) {
    console.log(
      "FilePickerFromServerDialog: preview file from URL '" + uri + "'..."
    );
    if (uri == null) {
      theDialog.closePreview();
      return;
    }

    const msg = theDialog.openPreview();
    msg.text("Loading preview of " + uri + "...");
    const ticket = theDialog.previewTicket;

    const content = VIDEO_URI.test(uri) ? theDialog.describeFirstFrame(uri) : theDialog.describeTextHead(uri);
    return content.then(function (elements) {
      if (ticket !== theDialog.previewTicket) return; // the pane was closed or shows something else by now
      msg.empty().append(elements);
    }).catch(function (e) {
      if (ticket !== theDialog.previewTicket) return;
      const text = "Could not preview the file: " + e.message;
      msg.empty().append($("<div class='file-schema-validation'>").append($("<span class='bad'>").text(text)));
      notify("error", text, { source: "load", shownInline: true });
    });
  };

  // The two kinds of preview: each resolves to the elements to show
  this.describeFirstFrame = function (uri) {
    return videoFirstFrameImage(uri).then((img) => [
      $("<div class='file-preview-info'>").text("First frame, " + img.width + " × " + img.height +
        (img.dataset.black ? " (the browser gives a black picture)" : "")),
      $(img).removeAttr("width height").addClass("file-preview-frame"),
    ]);
  };

  // The first bytes of the file, as they are
  this.describeTextHead = function (uri) {
    return fetchTextHead(uri).then(function (head) {
      const size = head.size == null ? "size unknown" : formatBytes(head.size);
      const info = head.truncated
        ? "Start of the file: first " + formatBytes(head.bytes) + " (file size: " + size + ")"
        : "Whole file (" + size + ")";
      return [$("<div class='file-preview-info'>").text(info), $("<pre>").text(head.text)];
    });
  };
  // #endregion

  //this.initDialog(params)
}
