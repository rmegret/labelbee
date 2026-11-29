/*
 * IdChangeDialog: changes the id of the selected box, asking or telling first when the new id is taken on the frame,
 * according to `labelForm.config.existingIdPolicy` (refactor ADR 0022; the change itself is annotation/IdConflict.js).
 */
import { videoControl, overlay, labelForm } from "../core/PageObjects.js";
import { events } from "../annotation/AnnotationStore.js";
import { planIdChange, applyIdChange } from "../annotation/IdConflict.js";
import { selection } from "../annotation/SelectionModelBridge.js";
import { refresh } from "../annotation/RefreshBridge.js";
import { notify, logging } from "../core/Notifier.js";
import { askDialog } from "./ChoiceDialog.js";

const OK = [{ value: "ok", label: "OK", style: "primary", primary: true }];
const CONFIRM_CANCEL = [
  { value: "cancel", label: "Cancel" },
  { value: "confirm", label: "Confirm", style: "primary", primary: true },
];

/* The dialog of each kind of plan that needs one */
const QUESTIONS = {
  refuse: (frame, { oldId, newId }) => ({
    title: "ID not changed",
    lines: [`Bee ${newId} already exists in frame ${frame}.`, `The selected box keeps ID ${oldId}.`],
    buttons: OK,
  }),
  swap: (frame, { oldId, newId }) => ({
    title: "Swap IDs?",
    lines: [`Bee ${newId} already exists in frame ${frame}.`,
      `The selected box ${oldId} will become ${newId}, and the other box ${newId} will become ${oldId}.`],
    buttons: CONFIRM_CANCEL,
  }),
  replace: (frame, { oldId, newId, displacedId }) => ({
    title: "Replace ID?",
    lines: [`Bee ${newId} already exists in frame ${frame}. The existing box will get a new ID.`,
      `Selected box: ${oldId} will become ${newId}.`,
      `Existing box: ${newId} will become ${displacedId}.`,
      `${displacedId} is the smallest ID not used in this frame. It may be another bee in other frames.`],
    buttons: CONFIRM_CANCEL,
  }),
};

const DONE = {
  free: () => "ID changed succesfully!",
  swap: ({ oldId, newId }) => `IDs ${oldId} and ${newId} swapped.`,
  replace: ({ oldId, newId, displacedId }) => `ID ${oldId} changed to ${newId}; the previous ${newId} is now ${displacedId}.`,
};

function apply(frame, box, plan) {
  if (applyIdChange(events, frame, plan)) {
    box.id = plan.newId;
    selection.select(frame, plan.newId);
    notify("success", DONE[plan.kind](plan));
  } else {
    notify("warning", "ID not changed");
  }
  refresh.rebuild();
}

/** `box`: the selected rectangle (not a draft); `newId`: the id typed in the form */
export function requestIdChange(box, newId) {
  const frame = videoControl.getCurrentFrame();
  const oldId = box.id;
  const makePlan = () => planIdChange(events.frameIds(frame), oldId, newId, labelForm.config.existingIdPolicy);
  const plan = makePlan();
  if (logging.keyEvents) console.log("requestIdChange: frame=", frame, "plan=", plan);

  const question = QUESTIONS[plan.kind];
  if (!question) return apply(frame, box, plan); // "free", or "unchanged"

  return askDialog(question(frame, plan)).then(({ choice }) => {
    if (plan.kind === "refuse") {
      notify("error", `ID not changed: bee ${newId} already exists in frame ${frame}.`, { shownInline: true });
    } else if (choice !== "confirm") {
      notify("warning", "ID not changed");
    } else if (videoControl.getCurrentFrame() !== frame || overlay.getActiveRect() !== box
        || JSON.stringify(makePlan()) !== JSON.stringify(plan)) {
      notify("warning", "ID not changed: the frame or the selected box changed.", { source: "alert" });
    } else {
      return apply(frame, box, plan);
    }
    labelForm.update(); // the field shows the current ID again
  });
}
