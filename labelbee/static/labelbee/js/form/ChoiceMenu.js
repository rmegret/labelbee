/*
 * ChoiceMenu: a small drop-down that shows a setting ("caption<br>value") and changes it (refactor ADR 0022). It knows
 * nothing of the application: the caller gives the options and stores the choice.
 */

/** Builds the menu inside `container` (its content is replaced). `options`: [{value, label, hint}].
 * `onSelect(value)` is called when the user picks one. Returns {setValue(value)}, which only changes what is shown. */
export function createChoiceMenu(container, { caption, options, value, onSelect }) {
  const current = $('<span class="choice-menu-value">');
  const toggle = $('<button type="button" class="btn btn-default btn-xs dropdown-toggle" data-toggle="dropdown">')
    .append(document.createTextNode(caption), "<br>", current, ' <span class="caret"></span>');
  const list = $('<ul class="dropdown-menu">');

  const setValue = (v) => {
    current.text(options.find((o) => o.value === v)?.label ?? String(v));
    list.children().each((i, li) => $(li).toggleClass("active", options[i].value === v));
  };

  for (const option of options) {
    const link = $('<a href="#">').attr("data-value", option.value)
      .append($("<b>").text(option.label), document.createTextNode(option.hint ? ": " + option.hint : ""))
      .on("click", (event) => {
        event.preventDefault();
        setValue(option.value);
        onSelect(option.value);
      });
    list.append($("<li>").append(link));
  }

  $(container).empty().addClass("dropdown choice-menu").append(toggle, list)
    .on("shown.bs.dropdown", () => {
      // Fixed to the window, so that no panel around the menu clips the list
      const at = toggle[0].getBoundingClientRect();
      const left = Math.max(0, Math.min(at.left, window.innerWidth - list.outerWidth()));
      list.css({ position: "fixed", top: at.bottom, left, right: "auto" });
    });
  setValue(value);
  return { setValue };
}
