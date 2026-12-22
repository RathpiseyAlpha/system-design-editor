"""Check the page of a shared diagram (/share/<id>) in a real browser: its theme, its bar, contrast and fit.

Build the editor and the service (apps/cloud), start the service with a new database, then run this:
  PUBLIC_URL=http://localhost:4320/ PORT=4320 ARCHBOARD_DB=<new file> ARCHBOARD_STATIC=apps/editor/dist node apps/cloud/dist/server.js
  python -I tools/check_share.py [http://localhost:4320/] [folder for screenshots]

A shared page follows the computer's setting until the reader chooses a theme, there or in the editor, and has a button to
change it. A host's frame (/embed/) stays with the host's choice. Making, reading and revoking links is in check_cloud.py.
"""
import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
from qa_look import open_page  # noqa: E402
from a11y_js import PAGE_CONTRAST  # noqa: E402

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4320/"
SHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
AXE = (ROOT / "node_modules" / "axe-core" / "axe.min.js").read_text(encoding="utf-8")
DIAGRAM = json.loads(next((ROOT / "challenges").glob("*.solution.json")).read_text(encoding="utf-8"))
SIZES = [(1920, 1080), (1366, 768), (1280, 720), (375, 812)]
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


def computer(p, scheme):
    p.call("Emulation.setEmulatedMedia", features=[{"name": "prefers-color-scheme", "value": scheme}])


def dark(p):
    """Is the page dark on screen? Read the bar's own colour, not the attribute, so a page that ignores it is caught."""
    return p.js("""const c = document.createElement('canvas').getContext('2d', {willReadFrequently: true});
      c.fillStyle = getComputedStyle(document.querySelector('.app--shared .lab-strip')).backgroundColor; c.fillRect(0, 0, 1, 1);
      const [r, g, b] = c.getImageData(0, 0, 1, 1).data; return (r + g + b) / 3 < 128;""")


def visit(p, link):
    p.goto(link, wait=0.3)
    return wait(p, "return !!document.querySelector('.app--shared .blk');")


def saved(p, theme):
    p.js("localStorage.removeItem('archboard:theme');" if theme is None else f"localStorage.setItem('archboard:theme', '{theme}');")


def press(p):
    """Click the theme button with the mouse, the way a reader does. False when the page has none."""
    at = p.js("const b = document.querySelector('.app--shared .theme-btn'); if (!b) return null; const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2];")
    if not at:
        return False
    for kind in ("mousePressed", "mouseReleased"):
        p.call("Input.dispatchMouseEvent", type=kind, x=at[0], y=at[1], button="left", clickCount=1)
    time.sleep(0.3)
    return True


p = open_page(BASE + "app/", 1280, 720)
try:
    made = p.js(f"""await fetch('/api/shares');
      const r = await fetch('/api/shares', {{method: 'POST', headers: {{'content-type': 'application/json'}}, body: JSON.stringify({{diagram: {json.dumps(DIAGRAM)}}})}});
      return {{status: r.status, body: await r.json()}};""")
    link = BASE + "share/" + made["body"]["id"]

    for scheme in ("light", "dark"):
        computer(p, scheme)
        saved(p, None)
        check(f"computer {scheme}, no choice yet: the shared diagram opens", visit(p, link))
        check(f"computer {scheme}, no choice yet: the page is {scheme}", dark(p) == (scheme == "dark"))
        for theme in ("light", "dark"):
            saved(p, theme)
            visit(p, link)
            check(f"computer {scheme}, {theme} chosen in the editor: the shared page is {theme}", dark(p) == (theme == "dark"))

        other = "light" if scheme == "dark" else "dark"
        saved(p, None)
        visit(p, link)
        check(f"computer {scheme}: a theme button in the bar", press(p))
        check(f"computer {scheme}: one click makes the page {other}", dark(p) == (other == "dark"))
        visit(p, link)
        check(f"computer {scheme}: still {other} after a reload", dark(p) == (other == "dark"))
        press(p)
        check(f"computer {scheme}: a second click goes back to {scheme}", dark(p) == (scheme == "dark"))

    computer(p, "dark")
    saved(p, "light")
    p.goto(BASE + "embed/?mode=view&origin=http://localhost:9", wait=1.0)
    check("a host's frame does not take the reader's saved theme", p.js("return document.documentElement.dataset.theme === undefined;"))

    for w, h in SIZES:
        p.call("Emulation.setDeviceMetricsOverride", width=w, height=h, deviceScaleFactor=1, mobile=False)
        for theme in ("light", "dark"):
            tag = f"{w}x{h} {theme}"
            saved(p, theme)
            visit(p, link)
            m = p.js("""const de = document.documentElement, bar = document.querySelector('.app--shared .lab-strip'), b = bar.querySelector('.theme-btn');
              const r = b?.getBoundingClientRect(), s = bar.getBoundingClientRect();
              return {sideways: de.scrollWidth > de.clientWidth, bar: Math.round(s.height), button: r ? [Math.round(r.width), Math.round(r.height)] : null,
                      inside: !!r && r.left >= s.left && r.right <= s.right && r.top >= s.top && r.bottom <= s.bottom};""")
            check(f"{tag}: the bar fits with its button inside", m["inside"] and not m["sideways"], json.dumps(m))
            if w < 800:
                check(f"{tag}: the theme button is a 44 px touch target", bool(m["button"]) and min(m["button"]) >= 44, json.dumps(m["button"]))
            if not p.js("return !!window.axe;"):
                p.call("Runtime.evaluate", expression=AXE)
            r = p.js("""const r = await axe.run(document, {runOnly: {type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});
              return {bad: r.violations.map(v => v.id + ': ' + v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(', ')),
                      unsure: r.incomplete.filter(v => v.id === 'color-contrast').flatMap(v => v.nodes.filter(n => !n.target.join(' ').includes('svg')).map(n => n.target.join(' ')))};""")
            check(f"{tag}: no WCAG 2.2 AA problems found by axe", not r["bad"], "; ".join(r["bad"])[:500])
            if r["unsure"]:
                u = p.js("const SELECTORS = " + json.dumps(r["unsure"]) + ";" + PAGE_CONTRAST)
                check(f"{tag}: text axe could not decide reaches AA contrast", not u["bad"], "; ".join(u["bad"][:4]))
            if SHOTS:
                p.shot(str(SHOTS / f"shared-{w}x{h}-{theme}.png"))
finally:
    p.close()

print(f"\n{sum(results)} of {len(results)} checks passed")
sys.exit(0 if all(results) else 1)
