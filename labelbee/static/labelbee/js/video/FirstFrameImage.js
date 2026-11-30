/*
 * FirstFrameImage: a still image of the first frame of a video, and its size and duration, as the browser gives them. Standalone: no page state, it uses its
 * own hidden <video> and a <canvas>. Used by the preview of the server file picker (dialogs/FilePickerFromServerDialog.js).
 */

const RETRY_MS = 100;       // between two attempts while the copy of the frame is black
const BLACK_WAIT_MS = 2000; // after that long, the black picture is the answer
const BLACK_LEVEL = 8;      // of 255: no channel above it, on a reduced copy

/** Whether nothing but black (or nothing at all) was drawn on `canvas` */
function isBlack(canvas) {
  const small = document.createElement("canvas");
  small.width = 32;
  small.height = 18;
  const context = small.getContext("2d");
  context.drawImage(canvas, 0, 0, small.width, small.height);
  const data = context.getImageData(0, 0, small.width, small.height).data;
  return data.every((value, i) => i % 4 === 3 || value <= BLACK_LEVEL);
}

/**
 * Resolves to an <img> (JPEG data URL, at the size of the video) of the first frame of the video at `url`, which must be of
 * the same origin as the page. Rejects when the browser cannot decode it, or after `timeoutMs`. The download of the video
 * stops as soon as the frame is there.
 * Some browsers announce the first frame before a <canvas> can copy it, and give black: then the video is played, muted,
 * until a picture comes (it may be a few frames further). `img.dataset.black` is set when it stayed black.
 * `img.dataset.duration` is the duration of the video in seconds, as the browser tells it.
 */
export function videoFirstFrameImage(url, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true; // else a phone may play it full screen, or not at all
    video.preload = "auto";
    // in the page, though not to be seen: some browsers decode no picture for a video outside of it
    video.style.cssText = "position:fixed; left:0; top:0; width:1px; height:1px; opacity:0.01; pointer-events:none;";
    let retry = null;

    const finish = (settle, value) => {
      clearTimeout(timer);
      clearTimeout(retry);
      video.onloadeddata = video.onerror = null;
      video.pause();
      video.removeAttribute("src");
      video.load();
      video.remove();
      settle(value);
    };
    const fail = (reason) => finish(reject, new Error(reason));
    const timer = setTimeout(() => fail("no frame after " + timeoutMs / 1000 + " s"), timeoutMs);

    const capture = (since) => {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const img = new Image();
      try {
        canvas.getContext("2d").drawImage(video, 0, 0);
        const black = isBlack(canvas);
        if (black && performance.now() - since < BLACK_WAIT_MS) {
          if (video.paused && !video.ended) Promise.resolve(video.play()).catch(() => {}); // refused: retries only
          retry = setTimeout(capture, RETRY_MS, since);
          return;
        }
        if (black) img.dataset.black = "true";
        img.src = canvas.toDataURL("image/jpeg", 0.85);
      } catch (e) {
        return finish(reject, e);
      }
      img.width = canvas.width;
      img.dataset.duration = video.duration;
      img.height = canvas.height;
      finish(resolve, img);
    };

    video.onerror = () => fail((video.error && video.error.message) || "the browser cannot read this video");
    video.onloadeddata = () => {
      video.onloadeddata = null;
      if (!video.videoWidth) return fail("no picture in this file");
      capture(performance.now());
    };
    document.body.appendChild(video);
    video.src = url;
  });
}

/**
 * Resolves to {width, height, duration (s)} of the video at `url`, as the browser reads them from the start of the file,
 * without decoding a picture. Rejects when it cannot read it, or after `timeoutMs`.
 */
export function videoMetadata(url, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    const finish = (settle, value) => {
      clearTimeout(timer);
      video.onloadedmetadata = video.onerror = null;
      video.removeAttribute("src");
      video.load();
      settle(value);
    };
    const fail = (reason) => finish(reject, new Error(reason));
    const timer = setTimeout(() => fail("no video info after " + timeoutMs / 1000 + " s"), timeoutMs);
    video.onerror = () => fail((video.error && video.error.message) || "the browser cannot read this video");
    video.onloadedmetadata = () =>
      finish(resolve, { width: video.videoWidth, height: video.videoHeight, duration: video.duration });
    video.src = url;
  });
}
