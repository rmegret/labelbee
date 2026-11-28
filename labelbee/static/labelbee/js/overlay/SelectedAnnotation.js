/*jshint esversion: 6, asi: true */
// The "selected annotation" (ADR 0019 Ez2): the one value the form and the zoom view read, so that they do not take fabric's
// active box for the selection.
import { overlay } from '../core/PageObjects.js';
import { selection } from "../annotation/SelectionModelBridge.js";
import { events } from "../annotation/AnnotationStore.js";
import { rectToGeometry } from "./BeeRect.js";

/**
 * `{id, obs, draft, geometry: {x, y, width, height, angle}}` (geometry in video coordinates), or null when there is none.
 * A box being dragged or drawn comes first: it is ahead of the store, so its geometry is read from it.
 * Else the stored observation of `selection.getKey()`. `storeUnit` takes this value (it reads `obs` and `draft`).
 */
export function selectedAnnotation() {
  const box = overlay.getActiveRect();
  if (box && (box.draft || box.dragging)) {
    // rectToGeometry leaves width, height and angle out when boxes are shown as dots: those stay the observation's
    return { id: box.id, obs: box.obs, draft: box.draft, geometry: Object.assign({}, box.obs, rectToGeometry(box)) };
  }
  const key = selection.getKey();
  if (key === null) return null;
  const obs = events.get(key.frame, key.id);
  return { id: obs.ID !== undefined ? obs.ID : key.id, obs: obs, draft: false, geometry: obs };
}
