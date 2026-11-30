/*
 * WrongIdDialog: the editor of the wrong-id unit of the selected annotation, opened by the wrongID buttons and the
 * label's access key (refactor ADR 0022; it replaces the newID field of the form). The fields to store are computed by
 * annotation/WrongId.js.
 */
import { videoControl, overlay } from "../core/PageObjects.js";
import * as WrongId from "../annotation/WrongId.js";
import { has as hasLabel } from "../annotation/Labels.js";
import { selectedAnnotation } from "../overlay/SelectedAnnotation.js";
import { storeUnit } from "../commands/EditActions.js";
import { refresh } from "../annotation/RefreshBridge.js";
import { notify } from "../core/Notifier.js";
import { askDialog } from "./ChoiceDialog.js";

/** `annotation`: the value of `selectedAnnotation()` */
export function editWrongId(annotation) {
  const frame = videoControl.getCurrentFrame();
  const { id, obs } = annotation;
  const isOn = hasLabel(obs, "wrongid");

  const buttons = [{ value: "cancel", label: "Cancel" }];
  if (isOn) buttons.push({ value: "remove", label: "Remove wrongID", style: "warning" });
  buttons.push({ value: "confirm", label: "Confirm", style: "primary", primary: true });

  return askDialog({
    title: "Wrong ID",
    lines: [`Box ${id}, frame ${frame}: the tag was detected but decoded with a wrong ID.`,
      "Leave the field empty if the correct ID is unknown."],
    field: { label: "Correct ID:", value: obs.newid ?? "" },
    buttons,
  }).then(({ choice, input }) => {
    if (choice !== "confirm" && choice !== "remove") return;
    const now = selectedAnnotation();
    if (videoControl.getCurrentFrame() !== frame || !now || now.obs !== obs) {
      notify("warning", "wrongID not changed: the frame or the selected box changed.", { source: "alert" });
      return;
    }
    // A draft (a box being drawn) is not in the store: it is the box itself that is submitted
    const target = now.draft ? overlay.getActiveRect() : now;
    const fields = choice === "remove"
      ? WrongId.wrongidToggled(obs, false)
      : WrongId.wrongidConfirmed(obs, input.trim() === "" ? undefined : input);
    // a draft is submitted (and rebuilt) by submitDraft inside storeUnit
    if (storeUnit(target, fields, choice === "confirm")) refresh.rebuild();
  });
}
