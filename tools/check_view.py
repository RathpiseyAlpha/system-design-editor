"""Check Fit, Full screen and Present (SPEC decision 64) in every mode, with a real mouse and keyboard.

Build the editor, start the preview on port 4319 (see check_editor.py), then:
  python -I tools/check_view.py [http://localhost:4319/app/] [folder for screenshots]

Fit and Full screen are two buttons that cannot be taken for each other. Full screen keeps the editor working, fits the
diagram again only while the view is still the fitted one, and leaves with F or the button. Present is in the same place in
Design and in Simulate, where it replays the run and runs the scenario first when there is none.
"""
import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from qa_look import open_page  # noqa: E402

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4319/app/"
SHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
SIZES = [(1920, 1080), (1366, 768), (1280, 720), (390, 844)]
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""))


def wait(p, cond, timeout=8.0):
    end = time.time() + timeout
    while time.time() < end:
        if p.js(cond):
            return True
        time.sleep(0.1)
    return False


def click(p, selector):
    """A real mouse click: the browser gives full screen only to a person's own action."""
    at = p.js(f"const b = document.querySelector({json.dumps(selector)}); if (!b || b.disabled) return null; const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2];")
    if not at:
        return False
    for kind in ("mousePressed", "mouseReleased"):
        p.call("Input.dispatchMouseEvent", type=kind, x=at[0], y=at[1], button="left", clickCount=1)
    time.sleep(0.5)
    return True


def key(p, k):
    p.js("document.activeElement?.blur();")
    code = "Digit0" if k == "0" else "Key" + k.upper() if len(k) == 1 else k
    vk = ord(k.upper()) if len(k) == 1 else 27
    extra = {"text": k} if len(k) == 1 else {}
    p.call("Input.dispatchKeyEvent", type="keyDown", key=k, code=code, windowsVirtualKeyCode=vk, **extra)
    p.call("Input.dispatchKeyEvent", type="keyUp", key=k, code=code, windowsVirtualKeyCode=vk)
    time.sleep(0.5)


FULL = "return !!document.fullscreenElement;"
VIEW = "return document.querySelector('svg.iso > g').getAttribute('transform');"
FITTED = """const c = document.querySelector('.canvas-wrap').getBoundingClientRect();
  return [...document.querySelectorAll('[data-block]')].every(b => { const r = b.getBoundingClientRect(); return r.left >= c.left && r.right <= c.right && r.top >= c.top && r.bottom <= c.bottom; });"""
FULL_BTN, FIT_BTN, PRESENT = '.zoombar [aria-label="Full screen"]', '.zoombar [aria-label="Fit diagram"]', 'button[aria-label="Present"]'


def size(p, w, h):
    p.call("Emulation.setDeviceMetricsOverride", width=w, height=h, deviceScaleFactor=1, mobile=False)
    time.sleep(0.4)


def go(p, address, wait_s=1.5):
    p.goto(address, wait=wait_s)
    p.call("Page.bringToFront")  # Headless Chrome refuses full screen to a page that is not the active one.


p = open_page(URL, 1280, 720)
try:
    p.js("localStorage.clear(); localStorage.setItem('archboard:theme', 'light');")
    go(p, URL, 2.0)

    # Design
    marks = p.js("return [...document.querySelectorAll('.zoombar button')].map(b => [b.getAttribute('aria-label'), b.querySelector('use').getAttribute('href'), b.textContent.trim()]);")
    check("Fit has its own icon and its name; Full screen has the corner brackets",
          ["Fit diagram", "#i-fit", "Fit"] in marks and ["Full screen", "#i-fullscreen", ""] in marks, json.dumps(marks))
    check("both new icons are drawn", p.js("return ['i-fit', 'i-fullscreen', 'i-fullscreen-exit'].every(id => !!document.getElementById(id)?.innerHTML);"))
    fitted = p.js(VIEW)
    click(p, '.zoombar [aria-label="Zoom in"]')
    zoomed = p.js(VIEW)
    click(p, FIT_BTN)
    check("Fit brings the whole diagram back and does not go full screen", zoomed != fitted and p.js(VIEW) == fitted and not p.js(FULL))

    check("the button goes full screen", click(p, FULL_BTN) and p.js(FULL))
    check("full screen keeps the whole editor", p.js("return !!document.querySelector('.topbar') && !!document.querySelector('.search input') && !document.querySelector('.app--present');"))
    check("the button now leaves full screen", p.js("return document.querySelector('.zoombar [aria-label=\"Exit full screen\"] use')?.getAttribute('href');") == "#i-fullscreen-exit")
    check("the diagram is still whole in full screen", p.js(FITTED))
    click(p, "[data-block] .top")
    check("a block can be selected in full screen", p.js("return !!document.querySelector('.insp-head');") and p.js(FULL))
    key(p, "p")
    check("Present works from full screen", p.js("return !!document.querySelector('.app--present');") and p.js(FULL))
    click(p, ".present-bar .btn--sm")
    check("leaving Present goes back to the full-screen editor", p.js("return !!document.querySelector('.topbar');") and p.js(FULL))
    key(p, "p")
    p.js("await document.exitFullscreen();")  # What Esc does: the browser takes the key and leaves full screen itself.
    time.sleep(0.4)
    check("Esc in a presentation from full screen leaves both at once", not p.js(FULL) and p.js("return !!document.querySelector('.topbar') && !document.querySelector('.app--present');"))
    key(p, "f")
    on = p.js(FULL)
    key(p, "f")
    check("F turns full screen on and off", on and not p.js(FULL))
    click(p, '.zoombar [aria-label="Zoom in"]')
    mine = p.js(VIEW)
    key(p, "f")
    check("full screen keeps a view the person chose", p.js(FULL) and p.js(VIEW) == mine)
    key(p, "f")
    key(p, "0")
    check("0 fits", p.js(FITTED) and p.js(VIEW) != mine)
    # The size a real screen gives before, and then after, the browser says that it changed.
    size(p, 1600, 900)
    small = p.js(VIEW)
    key(p, "f")
    larger = p.js(VIEW)
    size(p, 1920, 1080)
    check("full screen fits the diagram to the larger window", len({small, larger, p.js(VIEW)}) == 3 and p.js(FITTED))
    time.sleep(1.0)
    size(p, 1280, 720)
    key(p, "f")
    key(p, "0")
    key(p, "a")  # Opens the block search, which is folded away at this width.
    p.call("Input.dispatchKeyEvent", type="keyDown", key="f", code="KeyF", windowsVirtualKeyCode=70, text="f")
    p.call("Input.dispatchKeyEvent", type="keyUp", key="f", code="KeyF", windowsVirtualKeyCode=70)
    time.sleep(0.3)
    check("typing f in the search box is only a letter", not p.js(FULL) and p.js("return document.querySelector('.search input').value;") == "f",
          json.dumps(p.js("return [!!document.fullscreenElement, document.querySelector('.search input').value, document.activeElement?.tagName];")))

    # Simulate
    go(p, URL + "?simulate=1")
    check("Simulate has Fit, Full screen and Present", p.js(f"return [{FULL_BTN!r}, {FIT_BTN!r}, {PRESENT!r}].every(s => !!document.querySelector(s));"))
    check("full screen in Simulate keeps its panels", click(p, FULL_BTN) and p.js(FULL) and p.js("return !!document.querySelector('.runbar') && !!document.querySelector('.sim-results');"))
    key(p, "f")
    check("nothing has run yet", not p.js("return !!document.querySelector('.verdict');"))
    click(p, PRESENT)
    check("Present with no run yet runs the scenario and replays it", wait(p, "return !!document.querySelector('.app--review [data-review-second]');"))
    check("the replay is full screen", wait(p, FULL, 2))
    if SHOTS:
        p.shot(str(SHOTS / "present-run.png"))
    p.js("document.querySelector('.review-header .btn').click();")
    check("Exit returns to Simulate with the results, out of full screen", wait(p, "return !!document.querySelector('.verdict') && !document.querySelector('.app--review') && !document.fullscreenElement;"))
    verdicts = p.js("return document.querySelector('.verdict').textContent;")
    key(p, "p")
    check("P presents the same run again", wait(p, "return !!document.querySelector('.app--review');"))
    key(p, "Escape")
    check("Esc leaves the replay, the results unchanged", wait(p, "return !document.querySelector('.app--review') && !!document.querySelector('.verdict');") and p.js("return document.querySelector('.verdict').textContent;") == verdicts)
    check("Present is offered once in Simulate", p.js("return [...document.querySelectorAll('button')].filter(b => b.textContent.trim().startsWith('Present')).length;") == 1)

    # The bar stays inside the canvas at every size, in both modes and themes.
    for mode, address in (("design", URL), ("simulate", URL + "?simulate=1")):
        for theme in ("light", "dark"):
            p.js(f"localStorage.setItem('archboard:theme', '{theme}');")
            p.goto(address, wait=1.0)
            for w, h in SIZES:
                size(p, w, h)
                if w < 800 and mode == "design":
                    continue  # The canvas is below the panels on a phone; check_layout covers that page.
                m = p.js("""const z = document.querySelector('.zoombar').getBoundingClientRect(), c = document.querySelector('.canvas-wrap').getBoundingClientRect(), r = document.querySelector('.runbar')?.getBoundingClientRect();
                  const bar = document.querySelector('.toolbar-row'), de = document.documentElement;
                  return {inside: z.left >= c.left && z.right <= c.right && z.bottom <= c.bottom, clear: !r || z.bottom <= r.top, tools: bar.scrollWidth <= bar.clientWidth + 1, sideways: de.scrollWidth > de.clientWidth, width: Math.round(z.width)};""")
                check(f"{mode} {theme} {w}x{h}: the zoom bar and the tool strip fit", m["inside"] and m["clear"] and m["tools"] and not m["sideways"], json.dumps(m))
                if SHOTS:
                    p.shot(str(SHOTS / f"view-{mode}-{theme}-{w}.png"))
    size(p, 1280, 720)

    # A host's frame: the button is there only when the host allows full screen.
    for allow in ("", "fullscreen"):
        p.goto(URL, wait=0.8)
        p.js(f"""document.body.innerHTML = '<iframe id="f" allow="fullscreen {"*" if allow else "&#39;none&#39;"}" style="position:fixed;inset:0;width:100%;height:100%" src="' + new URL('../embed/', location.href) + '?mode=view&origin=' + location.origin + '"></iframe>';""")
        time.sleep(1.5)
        seen = p.js("const d = document.getElementById('f').contentDocument; return [!!d.querySelector('.zoombar'), !!d.querySelector('.zoombar [aria-label=\"Full screen\"]')];")
        check(f"a host's frame {'that allows' if allow else 'without'} full screen {'offers' if allow else 'does not offer'} it", seen == [True, bool(allow)], json.dumps(seen))

    # The theme button of an editable embed goes by what is on screen, not by a theme saved in the editor (which a host's
    # frame does not use): one click always changes the page. /app/?mode=edit is the same embed from the editor's own page.
    diagram = json.loads((HERE.parent / "challenges" / "shop-survives-a-zone.solution.json").read_text(encoding="utf-8"))
    FRAME = "const w = document.getElementById('f').contentWindow, d = w.document; "
    DARK = FRAME + "return w.getComputedStyle(d.querySelector('.topbar')).backgroundColor.match(/[\\d.]+/g).slice(0, 3).reduce((a, b) => a + +b, 0) < 384;"
    for page in ("../embed/", "../app/"):
        for computer, saved in (("dark", "light"), ("light", "dark"), ("dark", None)):
            p.call("Emulation.setEmulatedMedia", features=[{"name": "prefers-color-scheme", "value": computer}])
            p.js("localStorage.removeItem('archboard:theme');" if saved is None else f"localStorage.setItem('archboard:theme', '{saved}');")
            go(p, URL, 0.6)
            p.js(f"""document.body.innerHTML = '<iframe id="f" style="position:fixed;inset:0;width:100%;height:100%" src="' + new URL('{page}', location.href) + '?mode=edit&origin=' + location.origin + '"></iframe>';""")
            tag = f"embed {page[2:]}, computer {computer}, {saved or 'nothing'} saved"
            wait(p, "return !!document.getElementById('f').contentDocument?.querySelector('.canvas-wrap');")
            time.sleep(0.4)
            p.js("document.getElementById('f').contentWindow.postMessage({type: 'load', v: 1, diagram: " + json.dumps(diagram) + "}, location.origin);")
            if not wait(p, "return !!document.getElementById('f').contentDocument.querySelector('.theme-btn');"):
                check(f"{tag}: the editor opens", False)
                continue
            seen = [p.js(DARK)]
            for _ in range(2):
                p.js(FRAME + "d.querySelector('.theme-btn').click();")
                time.sleep(0.3)
                seen.append(p.js(DARK))
            check(f"{tag}: each click changes the theme", seen[0] != seen[1] and seen[1] != seen[2], json.dumps(seen))
finally:
    p.close()

print(f"\n{sum(results)} of {len(results)} checks passed")
sys.exit(0 if all(results) else 1)
