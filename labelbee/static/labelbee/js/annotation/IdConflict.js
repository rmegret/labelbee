/*
 * IdConflict: what changing the id of one observation of a frame does, according to the policy for a new id that is
 * already taken on that frame (refactor ADR 0022). No DOM: the questions to the user are in dialogs/IdChangeDialog.js.
 */

export const ID_POLICIES = ["safe", "swap", "replace"];

/** The smallest integer, as a string, that is not one of `ids` */
export function firstFreeId(ids) {
  const taken = new Set(ids.map(String));
  let n = 0;
  while (taken.has(String(n))) n++;
  return String(n);
}

/** `ids`: the ids used on the frame. Returns {kind, oldId, newId} and, for "replace", `displacedId`, the new id of the
 * observation that had `newId`. `kind`: "unchanged" (nothing to do), "free" (`newId` is not taken), else what the
 * policy says: "refuse", "swap" or "replace". An unknown policy refuses. */
export function planIdChange(ids, oldId, newId, policy) {
  const taken = new Set(ids.map(String));
  const plan = (kind, more) => ({ kind, oldId: String(oldId), newId: String(newId), ...more });
  if (String(oldId) === String(newId) || !taken.has(String(oldId))) return plan("unchanged");
  if (!taken.has(String(newId))) return plan("free");
  if (policy === "swap") return plan("swap");
  // Both ids of the change are taken, so neither can be picked
  if (policy === "replace") return plan("replace", { displacedId: firstFreeId(ids) });
  return plan("refuse");
}

/** Runs the store commands of `plan` on one frame. Returns whether the ids changed. */
export function applyIdChange(events, frame, plan) {
  const { kind, oldId, newId, displacedId } = plan;
  if (kind === "free") return events.rename(frame, oldId, newId, false);
  if (kind === "swap") return events.rename(frame, oldId, newId, "swap");
  // Two renames: `rename` with force=true would delete the other observation
  if (kind === "replace") {
    return events.batch(() => events.rename(frame, newId, displacedId, false) && events.rename(frame, oldId, newId, false));
  }
  return false;
}
