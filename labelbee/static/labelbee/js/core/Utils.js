/*
 * Utils: small helpers with no state of their own (refactor slice 8 step 3, ADR 0015). Moved as is from labelBee.js;
 * no behavior change. `url_for` and `htmlCheckmark` are installed as globals by labelbeeBridge.js for the classic
 * scripts that still call them; `pathJoin` has no caller left.
 *
 * `url_for` prefixes the script name of the server, given by `init()` in labelBee.js through `setScriptName`.
 */

export function htmlCheckmark(flag) {
  let checkStr = "<span class='gray'>?</span>";
  if (typeof flag != "undefined") {
    if (flag == "requested") checkStr = "<span>&#x231a;</span>";
    else if (flag) checkStr = "<span class='green'>&#x2713;</span>";
    else checkStr = "<span class='red'>&times;</span>";
  }
  return checkStr;
}

export var pathJoin = function (pathArr) {
  return pathArr
    .map(function (path) {
      if (path[0] === "/") {
        path = path.slice(1);
      }
      if (path[path.length - 1] === "/") {
        path = path.slice(0, path.length - 1);
      }
      return path;
    })
    .join("/");
};

let http_script_name;
export function setScriptName(name) {
  http_script_name = name;
}

export function url_for(path) {
  if (path[0] == "/") path = path.slice(1);
  let route = http_script_name + path;
  return route;
}

/** Local time as `YYYYMMDD_HHMMSS`, for file names */
export function getTimestampNow() {
  function addZero(i) {
    if (i < 10) {
      i = "0" + i;
    }
    return String(i);
  }

  let D = new Date();
  let timestamp =
    D.getFullYear() +
    addZero(D.getMonth() + 1) +
    addZero(D.getDate()) +
    "_" +
    addZero(D.getHours()) +
    addZero(D.getMinutes()) +
    addZero(D.getSeconds());
  return timestamp;
}
