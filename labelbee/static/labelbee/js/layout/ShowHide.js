/*
 * ShowHide: shows or hides an element of the page (refactor slice 8 step 16j, ADR 0017; was an inline script of
 * labelbee_page.html). The handlers of the page call it as `page.toggleHidden`.
 */

export function toggleHidden(divID, show){
  if (show){
    $('#' + divID).removeClass("hidden");
  }
  else{
    $('#' + divID).addClass("hidden");
  }
}
