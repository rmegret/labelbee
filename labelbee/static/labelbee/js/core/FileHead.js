/*
 * FileHead: the start of a file of the server, without downloading the rest. Standalone. Used by the preview of the server
 * file picker (dialogs/FilePickerFromServerDialog.js).
 */

/**
 * Resolves to {text, bytes, size, truncated}: the first `maxBytes` at most of the file at `uri`, decoded as UTF-8, the number
 * of bytes decoded, the size of the file (null when the server does not tell it) and whether there is more than `text`.
 * It asks for that range only; from a server that sends everything anyway, it stops reading at the limit.
 */
export async function fetchTextHead(uri, maxBytes = 8192) {
  const response = await fetch(uri, { headers: { Range: "bytes=0-" + (maxBytes - 1) } });
  const total = /\/(\d+)\s*$/.exec(response.headers.get("Content-Range") || "");
  if (response.status === 416 && total && Number(total[1]) === 0) return { text: "", bytes: 0, size: 0, truncated: false };
  if (!response.ok) throw new Error("HTTP " + response.status + " " + response.statusText + " for " + uri);

  let size = null;
  if (response.status === 206) {
    if (total) size = Number(total[1]);
  } else if (!response.headers.get("Content-Encoding") && response.headers.has("Content-Length")) {
    size = Number(response.headers.get("Content-Length")); // compressed, it would not be the size of the file
  }

  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  let ended = false;
  while (received <= maxBytes) { // one byte past the limit tells that there is more
    const { done, value } = await reader.read();
    if (done) {
      ended = true;
      break;
    }
    chunks.push(value);
    received += value.length;
  }
  reader.cancel().catch(() => {});

  const data = new Uint8Array(received);
  chunks.reduce((at, chunk) => (data.set(chunk, at), at + chunk.length), 0);
  const bytes = Math.min(received, maxBytes);
  if (size == null && ended && response.status === 200) size = received;
  const truncated = size != null ? size > bytes : !ended || received > bytes || response.status === 206 && bytes === maxBytes;
  // stream: a character cut by the limit is left out, instead of shown as a broken one
  const text = new TextDecoder().decode(data.subarray(0, bytes), { stream: truncated });
  return { text, bytes, size, truncated };
}

/** "123 B", "8.0 KB", "1.5 GB" (1 KB = 1024 B) */
export function formatBytes(n) {
  if (n < 1024) return n + " B";
  const units = ["KB", "MB", "GB", "TB"];
  let i = -1;
  do {
    n /= 1024;
    i++;
  } while (n >= 1024 && i < units.length - 1);
  return n.toFixed(1) + " " + units[i];
}
