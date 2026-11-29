/*
 * ChoiceDialog: a modal question with buttons and at most one text field, answered through a promise (refactor ADR
 * 0022). It knows nothing of the application: the caller gives the texts and acts on the answer.
 */

let isOpen = false;

/**
 * `spec`: {title, lines: [text], field?: {label, value}, buttons: [{value, label, style?, primary?}]}. All texts are
 * plain text. `style` is a Bootstrap button style ("primary", "danger", ...). The `primary` button has the focus, and
 * Enter in the field presses it.
 * Resolves, once the window is closed, to {choice, input}: `choice` is the `value` of the pressed button, null when the
 * window was closed another way (Escape, the cross, outside click) or when another ChoiceDialog is open.
 */
export function askDialog({ title, lines = [], field, buttons }) {
  if (isOpen) return Promise.resolve({ choice: null, input: "" });
  isOpen = true;
  const opener = document.activeElement;

  const dialog = $(`<div class="modal fade choice-dialog" role="dialog" tabindex="-1">
    <div class="modal-dialog"><div class="modal-content">
      <div class="modal-header"><button type="button" class="close" data-dismiss="modal">&times;</button>
        <h4 class="modal-title"></h4></div>
      <div class="modal-body"></div>
      <div class="modal-footer"></div>
    </div></div></div>`);
  dialog.find(".modal-title").text(title);
  for (const line of lines) dialog.find(".modal-body").append($("<p>").text(line));
  let input = null;
  if (field) {
    input = $('<input type="text" size="8" class="choice-dialog-input" enterkeyhint="done">').val(field.value ?? "");
    dialog.find(".modal-body").append($("<label>").text(field.label + " ").append(input));
  }

  let choice = null;
  let primary = null;
  for (const b of buttons) {
    const button = $('<button type="button" class="btn">').addClass("btn-" + (b.style || "default"))
      .attr("data-choice", b.value).text(b.label)
      .on("click", () => {
        choice = b.value;
        dialog.modal("hide");
      });
    if (b.primary) primary = button;
    dialog.find(".modal-footer").append(button);
  }
  if (input) {
    input.on("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      if (primary) primary.trigger("click");
    });
  }

  return new Promise((resolve) => {
    dialog
      .on("shown.bs.modal", () => (input || primary || dialog).trigger("focus"))
      .on("hidden.bs.modal", () => {
        const value = input ? input.val() : "";
        dialog.remove();
        isOpen = false;
        if (opener && opener.isConnected) opener.focus({ preventScroll: true }); // keyboard shortcuts keep working
        resolve({ choice, input: value });
      })
      .appendTo(document.body)
      .modal("show");
  });
}
