/*
 * Csrf: every jQuery request of the page that changes something carries the CSRF token of the server (refactor slice 8
 * step 16j, ADR 0017; was an inline script of labelbee_page.html). Started by the bridge, before anything can send one.
 */

export function initCsrf() {
  var csrftoken = $('meta[name=csrf-token]').attr('content')

  $.ajaxSetup({
    beforeSend: function (xhr, settings) {
      if (!/^(GET|HEAD|OPTIONS|TRACE)$/i.test(settings.type)) {
        xhr.setRequestHeader("X-CSRFToken", csrftoken)
      }
    }
  })
}
