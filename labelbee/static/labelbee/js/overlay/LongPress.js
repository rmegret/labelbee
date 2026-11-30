/*
 * LongPress: tells a long press from a tap, for one finger that is already down. It knows nothing of the application.
 */
const HOLD_MS = 500;
const MOVE_PX = 10; // a finger is never quite still

let cancelPending = null;

/** {offsetX, offsetY, clientX, clientY} of a mouse event, or of a touch event (its first changed finger): a touch event
 * has none of these itself. Offsets are relative to the target element. */
export function eventPoint(e) {
  if (!e.changedTouches) return { offsetX: e.offsetX, offsetY: e.offsetY, clientX: e.clientX, clientY: e.clientY };
  const finger = e.changedTouches[0];
  const box = e.target.getBoundingClientRect();
  return { offsetX: finger.clientX - box.left, offsetY: finger.clientY - box.top,
    clientX: finger.clientX, clientY: finger.clientY };
}

/**
 * `start`: the touchstart event. Calls one of, once:
 *  - held({offsetX, offsetY, clientX, clientY}), while the finger is still down, after it stayed in place for HOLD_MS
 *    (offsets are relative to the touched element, as in a mouse event);
 *  - released(), when the finger was lifted or moved before that.
 * Neither is called when a second finger comes down, or when the browser takes the touch over (touchcancel).
 */
export function watchLongPress(start, { held, released }) {
  if (cancelPending) cancelPending();
  if (start.touches.length !== 1) return;

  const finger = start.changedTouches[0];
  const point = eventPoint(start);

  const find = (touches) => Array.from(touches).find((t) => t.identifier === finger.identifier);
  const onMove = (e) => {
    const t = find(e.changedTouches);
    if (t && Math.hypot(t.clientX - finger.clientX, t.clientY - finger.clientY) > MOVE_PX) finish(released);
  };
  const onEnd = (e) => { if (find(e.changedTouches)) finish(released); };
  const onCancel = () => finish();
  const onSecondFinger = (e) => { if (!find(e.changedTouches)) finish(); };
  const listeners = [["touchmove", onMove], ["touchend", onEnd], ["touchcancel", onCancel],
    ["touchstart", onSecondFinger]];

  const timer = setTimeout(() => finish(() => held(point)), HOLD_MS);
  function finish(then) {
    clearTimeout(timer);
    for (const [type, fn] of listeners) document.removeEventListener(type, fn, true);
    cancelPending = null;
    if (then) then();
  }
  for (const [type, fn] of listeners) document.addEventListener(type, fn, true);
  cancelPending = () => finish();
}
