"""What the former inline scripts of the labelbee page did (ADR 0017 step 16j)."""


def test_x1_ajax_post_carries_the_csrf_token(ui):
    """Every non-GET jQuery request sends the token of the page's `meta[name=csrf-token]` (io/Csrf.js), a GET does not."""
    ui.open(hash="#video_id=1")
    sent = {}

    def keep(route):
        sent[route.request.method] = route.request.headers.get("x-csrftoken")
        route.fulfill(status=200, body="ok")

    ui.page.route("**/csrf_probe", keep)
    token = ui.js("$('meta[name=csrf-token]').attr('content')")
    ui.js("Promise.all([$.ajax({url: '/csrf_probe', type: 'POST'}), $.ajax({url: '/csrf_probe', type: 'GET'})]).then(() => true)")
    assert token
    assert sent == {"POST": token, "GET": None}


def test_x2_the_page_has_no_inline_script(ui):
    """Page code lives in modules: every `<script>` of the labelbee page loads a file."""
    ui.open(hash="#video_id=1")
    assert ui.js("[...document.scripts].filter((s) => !s.src).map((s) => s.textContent.slice(0, 80))") == []
