"""Every name an inline `on*=` handler of the labelbee page uses exists on the running page (ADR 0017 step 16h): a mistyped
or renamed function otherwise fails only when someone clicks. The handlers are read from the sources: the attributes of the
template (every name, calls and arguments) and the HTML that the modules build in strings (the leading call of the
attribute; what follows is data pasted into the string)."""
import re
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
TEMPLATE = REPO / "labelbee/blueprints/labelbee/templates/labelbee_page.html"
JS = REPO / "labelbee/static/labelbee/js"

# Handlers that were broken before this test (the name does not exist on the page): kept as they are, to be fixed apart
KNOWN_BROKEN = {"videoCache.onVideoCacheParamsChanged"}   # `videoCache` is only a console debug global (DebugGlobals.js)

TOKEN = re.compile(r"""'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"          # a string: skipped
                    |(?<![\w$.])[A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*|\[\s*'[^']*'\s*\])*   # a name and its members
                    |.""", re.X | re.S)
NOT_GLOBALS = {"if", "else", "return", "this", "event", "true", "false", "null", "undefined", "new", "typeof", "var", "let"}


def names_of(code):
    for m in TOKEN.finditer(code):
        t = m.group(0)
        if (t[0].isalpha() or t[0] in "_$") and re.split(r"[.\[\s]", t)[0] not in NOT_GLOBALS:
            yield re.sub(r"\s", "", t)


def template_handlers():
    html = re.sub(r"<!--.*?-->", "", TEMPLATE.read_text(), flags=re.S)
    return [(TEMPLATE.name, m.group(1)) for m in re.finditer(r"""\son[a-z]+\s*=\s*"([^"]*)\"""", html)]


def generated_handlers():
    out = []
    for f in sorted(JS.rglob("*.js")):
        if "extern" in f.parts:
            continue
        src = re.sub(r"/\*.*?\*/", "", f.read_text(errors="replace"), flags=re.S)
        for line in src.splitlines():
            if line.lstrip().startswith("//"):
                continue
            for m in re.finditer(r"""\son[a-z]+\s*=\s*\\?["']\s*([A-Za-z_$][\w$.]*)\s*\(""", line):
                out.append((f.name, m.group(1) + "()"))
    return out


# the first missing segment of `a.b['c'].d` on window, or null
MISSING_JS = r"""(names) => names.filter((name) => {
  let o = window;
  for (const m of name.matchAll(/([A-Za-z_$][\w$]*)|\['([^']*)'\]/g)) {
    const k = m[1] || m[2];
    if (o === null || o === undefined || !(k in Object(o))) return true;
    o = o[k];
  }
  return false;
})"""


def test_w1_every_handler_name_resolves(ui):
    ui.open(hash="#video_id=1")
    ui.wait_video()
    handlers = template_handlers() + generated_handlers()
    assert len(template_handlers()) > 150 and len(generated_handlers()) > 10     # the extraction still sees them
    names = sorted({n for _, code in handlers for n in names_of(code)})
    missing = set(ui.page.evaluate(MISSING_JS, names))
    assert missing == KNOWN_BROKEN, {n: sorted({f + ": " + c.strip() for f, c in handlers if n in set(names_of(c))}) for n in missing ^ KNOWN_BROKEN}


# In an inline handler the properties of the element, of its form and of the document are looked up before the globals
SHADOWED_JS = r"""(roots) => {
  const tags = ["a", "area", "button", "canvas", "details", "dialog", "div", "form", "iframe", "img", "input", "label", "li", "object",
                "option", "output", "select", "span", "table", "td", "textarea", "tr", "ul", "video"];
  const scopes = [document, ...tags.map((t) => document.createElement(t))];
  return roots.filter((r) => scopes.some((o) => r in o));
}"""


def test_w2_no_handler_root_is_hidden_by_an_element_property(ui):
    ui.open(hash="#video_id=1")
    roots = sorted({re.split(r"[.\[]", n)[0] for _, code in template_handlers() + generated_handlers() for n in names_of(code)})
    assert ui.page.evaluate(SHADOWED_JS, roots) == []
    assert ui.page.evaluate(SHADOWED_JS, ["files", "form", "labels", "list"]) == ["files", "form", "labels", "list"]  # the check sees them
