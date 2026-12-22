"""Connections and nameplates (decision 65) in the built editor: the arrow of every line can be seen, the words fit, and a
block under a line can still be pressed. Three looks, light and dark, 3D and flat, all four turns, Simulate, SVG export.

Start the preview first (from apps/editor):  node ../../node_modules/vite/bin/vite.js preview --port 4319 --strictPort
Then:  python -I tools/check_lines.py [url]        (about 40 s: the looks run side by side)
"""
import json
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cdp import Page  # noqa: E402
from menu_js import pick_menu  # noqa: E402

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4319/app/"
results, lock = [], threading.Lock()


def check(name, ok, detail=""):
    with lock:
        results.append((name, bool(ok)))
        print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""), flush=True)


def N(i, role, label, x, y, **more):
    return dict(id=i, role=role, label=label, x=x, y=y, **more)


def E(i, a, b, label=None, kind="request"):
    return {"id": i, "from": a, "to": b, "kind": kind, **({"label": label} if label else {})}


def Z(i, kind, label, x, y, w, h, **more):
    return dict(id=i, kind=kind, label=label, x=x, y=y, w=w, h=h, **more)


# Zones in zones with long names, a line for every kind, two ways between the same blocks, a gap too short for a line, many
# lines into one block, and a low block.
DIAGRAM = dict(format="archboard", version=1, title="Lines", show="aws", zones=[
    Z("r", "region", "Asia Pacific (Singapore) ap-southeast-1", 3, -4, 24, 22), Z("v", "network", "shop-vpc-production", 4, -3, 14, 20),
    Z("a", "zone", "us-east-1a", 5, -2, 12, 8), Z("b", "zone", "us-east-1b", 5, 7, 12, 9),
    Z("s1", "subnet", "private-subnet-accounts-1a", 11, -1, 3, 3, access="private"), Z("s2", "subnet", "public-subnet-1b", 6, 8, 5, 5, access="public"), Z("g", "group", "Database team", 20.5, 5, 3, 3)],
  nodes=[N("u", "client", "Buyers", 0, 6), N("lb", "load-balancer", "shop-alb", 7.5, 6.5), N("w1", "vm", "orders-api-server", 12.5, 0.5), N("w2", "vm", "shop-api-b", 12.5, 12.5),
         N("w3", "vm", "near", 14.7, 12.5), N("db", "relational-db", "shop-orders", 22, 6.5), N("q", "queue", "jobs", 22, 12.5), N("f", "function", "resize", 22, 0)],
  edges=[E("e1", "u", "lb", "HTTPS /api"), E("e2", "lb", "w1"), E("e3", "lb", "w2"), E("e4", "w1", "db", "orders"), E("e5", "w2", "w3"), E("e6", "w3", "db", "reads", "data"),
         E("e7", "db", "q", "changes", "async"), E("e8", "q", "db", "done", "data"), E("e9", "f", "db", "sizes")])

READ = """
  const scene = document.querySelector('svg.iso'), box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
  const hit = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const edges = [...scene.querySelectorAll('[data-edge]')], arrows = edges.map((e) => e.querySelector('polygon.wire-head, .chip-face')).filter(Boolean).map(box);
  const labels = [...scene.querySelectorAll('.line-label rect.face')].map(box);
  const plates = [...scene.querySelectorAll('[data-zone-tab]')].map((p) => {
    const t = p.querySelector('text').getBBox(), f = p.querySelector('rect.face').getBBox();
    return {id: p.dataset.zoneTab, spare: f.width - t.x - t.width, name: p.querySelector('text').textContent, aria: p.getAttribute('aria-label')};
  });
  // A nameplate leans with its edge in 3D: arrow points are turned into the plate's own space before they are compared.
  const under = [...scene.querySelectorAll('.plate rect.face')].flatMap((f) => {
    const m = f.getScreenCTM().inverse(), w = f.width.baseVal.value, h = f.height.baseVal.value;
    return edges.filter((e) => {
      const g = e.querySelector('polygon.wire-head'), c = e.querySelector('.chip-face'), s = (g ?? c).getScreenCTM();
      const at = g ? [...g.points].map((q) => [q.x, q.y]) : [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [9.5 * Math.cos(i * Math.PI / 4), 9.5 * Math.sin(i * Math.PI / 4)]);
      return at.some(([x, y]) => { const q = new DOMPoint(x, y).matrixTransform(s).matrixTransform(m); return q.x > .5 && q.x < w - .5 && q.y > .5 && q.y < h - .5; });
    }).map((e) => f.closest('[data-zone-tab]').dataset.zoneTab + ' over ' + e.dataset.edge);
  });
  const covered = [...scene.querySelectorAll('.plate rect.face')].map(box);
"""

CONTRAST = """
  const c = document.createElement('canvas').getContext('2d', {willReadFrequently: true});
  const rgb = (v) => { c.clearRect(0, 0, 1, 1); c.fillStyle = v; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const lum = (v) => { const [r, g, b] = rgb(v).map((x) => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
  const root = getComputedStyle(document.documentElement), v = (n) => root.getPropertyValue(n).trim();
"""


def look_run(look):
    p = Page("about:blank", 1366, 768)
    try:
        p.goto(URL, wait=1.0)
        p.js(f"localStorage.clear(); localStorage.setItem('archboard:look', '{look}'); localStorage.setItem('archboard:theme', 'light'); localStorage.setItem('archboard:autosave', {json.dumps(json.dumps(DIAGRAM))});")
        p.goto(URL, wait=1.6)
        p.js("await document.fonts.ready;")
        missing, over, hides, cut, odd, count = [], [], [], [], [], 0
        for flat in (False, True):
            p.js(f"document.querySelector('[aria-label=\"{'Flat' if flat else '3D'} view\"]').click();")
            for turn in range(4):
                time.sleep(0.25)
                r = p.js(READ + "return {edges: edges.length, arrows: arrows.length, on: labels.flatMap((l, i) => arrows.filter((a) => hit(l, a) > 12).map(() => i)).length, under, plates};")
                where, count = f"{'flat' if flat else '3D'} turn {turn}", count + 1
                if r["arrows"] != r["edges"] or r["edges"] != len(DIAGRAM["edges"]):
                    missing.append(f"{where}: {r['arrows']} of {r['edges']}")
                if r["on"]:
                    over.append(where)
                hides += [f"{where}: {x}" for x in r["under"]]
                cut += [f"{where}: {x['name']} {x['spare']:.0f}" for x in r["plates"] if x["spare"] < 2]
                odd += [f"{where}: {x['name']} {x['spare']:.0f}" for x in r["plates"] if x["spare"] > 34]
                if len(r["plates"]) != len(DIAGRAM["zones"]) or any(not x["name"].strip() for x in r["plates"]):
                    missing.append(f"{where}: a zone has no nameplate")
                p.call("Input.dispatchKeyEvent", type="keyDown", key="r", code="KeyR", windowsVirtualKeyCode=82, text="r")
                p.call("Input.dispatchKeyEvent", type="keyUp", key="r", code="KeyR", windowsVirtualKeyCode=82)
        check(f"{look}: every line has one arrow and every zone a nameplate, 3D and flat, all four turns", not missing, "; ".join(missing) or f"{count} views")
        check(f"{look}: no label covers an arrow", not over, ", ".join(over))
        check(f"{look}: no nameplate covers an arrow", not hides, "; ".join(hides[:5]))
        check(f"{look}: the words fit on their nameplates, without much left over", not cut and not odd, "; ".join((cut + odd)[:5]))
        for theme in ("light", "dark"):
            p.js(f"document.documentElement.dataset.theme = '{theme}';")
            m = p.js(CONTRAST + """
              const floors = ['--paper', '--zone-vpc', '--zone-public', '--zone-private', '--zone-region'], tags = ['--tag-vpc', '--tag-region', '--tag-zone', '--tag-public', '--tag-private', '--bad']; // --bad: a zone that is down
              const wire = getComputedStyle(document.querySelector('.edge .wire')).stroke, rim = getComputedStyle(document.querySelector('.blk .ol')).stroke, zone = [...document.querySelectorAll('.z-ol')].map((e) => getComputedStyle(e).stroke);
              return {line: Math.min(...floors.map((f) => ratio(v('--wire'), v(f)))), plate: Math.min(...tags.map((t) => ratio(v(t), v('--tag-ink')))), chip: ratio(v('--wire'), v('--wire-ink')),
                      own: String(rgb(wire)) === String(rgb(v('--wire'))) && String(rgb(wire)) !== String(rgb(rim)) && !zone.some((z) => String(rgb(z)) === String(rgb(wire)))};""")
            check(f"{look}, {theme}: a line stands out on every floor (3:1), its colour is its own, and plate words reach 4.5:1", m["line"] >= 3 and m["chip"] >= 3 and m["plate"] >= 4.5 and m["own"], f"line {m['line']:.1f}, round arrow {m['chip']:.1f}, plates {m['plate']:.1f}")
    finally:
        p.close()


def press(p, x, y, to=None):
    p.call("Input.dispatchMouseEvent", type="mousePressed", x=x, y=y, button="left", clickCount=1)
    if to:
        for i in range(1, 9):
            p.call("Input.dispatchMouseEvent", type="mouseMoved", x=x + (to[0] - x) * i / 8, y=y + (to[1] - y) * i / 8, button="left", buttons=1)
        x, y = to
    p.call("Input.dispatchMouseEvent", type="mouseReleased", x=x, y=y, button="left", clickCount=1)
    time.sleep(0.25)


def saved(p):
    time.sleep(0.8)  # autosave runs half a second after the last change
    return json.loads(p.js("return localStorage.getItem('archboard:autosave');"))


def hands():
    """Mouse and keyboard on the lines, at 1280 x 720."""
    p = Page("about:blank", 1280, 720)
    try:
        p.goto(URL, wait=1.0)
        p.js(f"localStorage.clear(); localStorage.setItem('archboard:theme', 'light'); localStorage.setItem('archboard:autosave', {json.dumps(json.dumps(DIAGRAM))});")
        p.goto(URL, wait=1.8)
        chosen = "return {edge: document.querySelector('.edge.selected')?.dataset.edge ?? null, block: document.querySelector('.blk[aria-pressed=\"true\"]')?.dataset.block ?? null};"
        middle = lambda sel: p.js(f"const r = document.querySelector({json.dumps(sel)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2];")
        along = lambda e: p.js(f"const h = document.querySelector('[data-edge=\"{e}\"] .wire-hit'), q = h.getPointAtLength(h.getTotalLength() * .4), m = h.getScreenCTM(); return [q.x * m.a + m.e, q.y * m.d + m.f];")
        # In flat and in 3D the arrowhead of e4 or e6 lies over or beside its block.
        base = p.js("const b = document.querySelector('[data-edge=\"e8\"] polygon.wire-head').getBoundingClientRect(), t = document.querySelector('[data-block=\"db\"]').getBoundingClientRect(); return [(b.x + b.width / 2) + (t.x + t.width / 2 - b.x - b.width / 2) * .25, b.y + b.height / 2];")
        press(p, *base)
        r = p.js(chosen)
        check("a press on a block where an arrow ends selects the block", r["block"] == "db" and not r["edge"], json.dumps(r))
        x, y = base
        before = next(n for n in saved(p)["nodes"] if n["id"] == "db")
        press(p, x, y, (x + 60, y + 30))
        after = next(n for n in saved(p)["nodes"] if n["id"] == "db")
        check("a block can be dragged by a part that lies under a line", (after["x"], after["y"]) != (before["x"], before["y"]), f"{before['x']}, {before['y']} to {after['x']}, {after['y']}")
        p.call("Input.dispatchKeyEvent", type="keyDown", key="z", code="KeyZ", modifiers=2, windowsVirtualKeyCode=90)
        p.call("Input.dispatchKeyEvent", type="keyUp", key="z", code="KeyZ", modifiers=2, windowsVirtualKeyCode=90)
        time.sleep(0.3)
        press(p, *along("e4"))
        r = p.js(chosen + "")
        look = p.js("const e = document.querySelector('.edge.selected .wire'); return e ? parseFloat(getComputedStyle(e).strokeWidth) : 0;")
        check("a press on a line selects it, and it is drawn thicker", r["edge"] == "e4" and look >= 5, json.dumps(r))
        press(p, *middle('[data-edge="e5"] .chip-face'))
        r = p.js(chosen)
        check("two blocks with no room between them get a round arrow, which can be selected", r["edge"] == "e5", json.dumps(r))
        p.js("document.activeElement?.blur(); document.querySelector('[data-edge=\"e5\"]').focus();")
        p.call("Input.dispatchKeyEvent", type="keyDown", key="Tab", code="Tab", modifiers=8, windowsVirtualKeyCode=9)
        p.call("Input.dispatchKeyEvent", type="keyUp", key="Tab", code="Tab", modifiers=8, windowsVirtualKeyCode=9)
        p.call("Input.dispatchKeyEvent", type="keyDown", key="Tab", code="Tab", windowsVirtualKeyCode=9)
        p.call("Input.dispatchKeyEvent", type="keyUp", key="Tab", code="Tab", windowsVirtualKeyCode=9)
        ring = p.js("const e = document.activeElement; return [e.dataset.edge, parseFloat(getComputedStyle(e.querySelector('.chip-case') || e).strokeWidth), getComputedStyle(e.querySelector('.chip-case') || e).stroke];")
        check("the keyboard reaches a round arrow, with a ring to see", ring[0] == "e5" and ring[1] >= 3 and ring[2] != "none", str(ring))
        # A new connection dropped where a line and its arrowhead lie over the block.
        press(p, *middle('[data-block="f"] .top'))
        port = middle('[data-port="f"]')
        drop = p.js("const b = document.querySelector('[data-edge=\"e3\"] polygon.wire-head').getBoundingClientRect(), t = document.querySelector('[data-block=\"w2\"]').getBoundingClientRect(); return [(b.x + b.width / 2 + t.x + t.width / 2) / 2, (b.y + b.height / 2 + t.y + t.height / 2) / 2];")
        press(p, *port, tuple(drop))
        new = [e for e in saved(p)["edges"] if e["from"] == "f" and e["to"] == "w2"]
        check("a connection can be drawn from a port and dropped on a block that a line runs over", len(new) == 1, json.dumps(new))
        zone = lambda: next(z for z in saved(p)["zones"] if z["id"] == "s1")
        z0 = zone()
        x, y = middle('[data-zone-tab="s1"] rect.face')
        press(p, x, y, (x + 70, y + 40))
        z1 = zone()
        check("a nameplate is the handle of its zone", (z0["x"], z0["y"]) != (z1["x"], z1["y"]), f"{z0['x']}, {z0['y']} to {z1['x']}, {z1['y']}")
        check("a cut name is whole in its tooltip and for a screen reader", p.js("const z = document.querySelector('[data-zone-tab=\"s1\"]'); return z.querySelector('text').textContent.includes('…') && [z.getAttribute('aria-label'), z.querySelector('title').textContent].every((t) => t.startsWith('private-subnet-accounts-1a, '));"))
    finally:
        p.close()


def pictures():
    """Every screen size shows the same drawing; an exported SVG is the drawing on the canvas."""
    p = Page("about:blank", 1920, 1080)
    try:
        p.goto(URL, wait=1.0)
        p.js(f"localStorage.clear(); localStorage.setItem('archboard:theme', 'dark'); localStorage.setItem('archboard:autosave', {json.dumps(json.dumps(DIAGRAM))});")
        p.goto(URL, wait=1.8)
        bad = []
        for w, h in ((1920, 1080), (1536, 864), (1366, 768), (1280, 720)):
            p.call("Emulation.setDeviceMetricsOverride", width=w, height=h, deviceScaleFactor=1, mobile=False)
            time.sleep(0.4)
            p.js("document.querySelector('[aria-label=\"Fit diagram\"]').click();")
            time.sleep(0.5)
            out = p.js(READ + "const c = box(scene), all = [...arrows, ...labels, ...covered]; return all.filter((b) => b[0] < c[0] || b[1] < c[1] || b[2] > c[2] || b[3] > c[3]).length;")
            if out:
                bad.append(f"{w}x{h}: {out}")
        check("Fit shows every arrow, label and nameplate at 1920, 1536, 1366 and 1280", not bad, ", ".join(bad))
        with tempfile.TemporaryDirectory() as dl:
            p.call("Browser.setDownloadBehavior", behavior="allow", downloadPath=dl)
            pick_menu(p, "File", "Export SVG picture")
            svg = ""
            for _ in range(40):
                time.sleep(0.2)
                done = list(Path(dl).glob("*.svg"))
                if done:
                    time.sleep(0.2)
                    svg = done[0].read_text("utf-8")
                    break
        r = p.js("const text = " + json.dumps(svg) + """;
          const doc = new DOMParser().parseFromString(text, 'image/svg+xml'), wire = getComputedStyle(document.querySelector('.edge .wire')).stroke;
          const n = (root, sel, test) => [...root.querySelectorAll(sel)].filter(test).length;
          return {lines: n(doc, 'path', (e) => (e.getAttribute('style') || '').includes(`stroke:${wire}`)), here: document.querySelectorAll('.edge .wire, .edge .chip').length,
                  heads: n(doc, 'polygon', (e) => (e.getAttribute('style') || '').includes(`fill:${wire}`)), hereHeads: document.querySelectorAll('polygon.wire-head').length,
                  ports: /wire-hit|data-port/.test(text), error: !!doc.querySelector('parsererror')};""")
        check("an exported SVG has the same lines and arrowheads, in the same colour", svg and not r["error"] and r["heads"] == r["hereHeads"] and r["lines"] >= r["hereHeads"] and not r["ports"], json.dumps(r))
    finally:
        p.close()


def simulate():
    p = Page("about:blank", 1536, 864)
    try:
        p.goto(URL, wait=1.0)
        p.js(f"localStorage.clear(); localStorage.setItem('archboard:theme', 'light'); localStorage.setItem('archboard:autosave', {json.dumps(json.dumps(DIAGRAM))});")
        p.goto(URL, wait=1.8)
        p.js("document.querySelector('button[aria-label=Simulate]').click();")
        time.sleep(0.6)
        p.js("[...document.querySelectorAll('button')].find((b) => /^Run/.test(b.textContent.trim())).click();")
        for _ in range(30):  # the run is computed in a worker
            time.sleep(0.2)
            if p.js("return !!document.querySelector('.dot');"):
                break
        r = p.js(READ + """
          const signs = [...scene.querySelectorAll('.signs rect.face')].map(box);
          const middle = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
          return {labels: labels.length, onArrow: labels.filter((l) => arrows.some((a) => hit(l, a) > 12)).length, onSign: labels.filter((l) => signs.some((s) => hit(l, s) > 60)).length, signs: signs.length, dots: document.querySelectorAll('.dot').length};""")
        check("Simulate: every rate is shown clear of the arrows and of the signs on blocks, and traffic moves", r["labels"] >= 8 and not r["onArrow"] and not r["onSign"] and r["dots"] > 0, json.dumps(r))
        # Dots that stand still (reduced motion) are where moving dots pass: none may lie on its arrowhead.
        p.call("Emulation.setEmulatedMedia", features=[{"name": "prefers-reduced-motion", "value": "reduce"}])
        p.js("document.querySelector('[aria-label=\"Flat view\"]').click();")
        time.sleep(0.3)
        p.js("document.querySelector('[aria-label=\"3D view\"]').click();")
        time.sleep(0.4)
        r = p.js("""const k = document.querySelector('svg.iso > g').getScreenCTM().a; let near = 99, n = 0;
          for (const g of document.querySelectorAll('[data-dots]')) for (const dot of g.querySelectorAll('circle')) {
            const head = document.querySelector(`[data-edge="${g.dataset.dots}"] polygon.wire-head`); if (!head) continue; n++;
            for (const q of head.points) near = Math.min(near, Math.hypot(q.x - dot.cx.baseVal.value, q.y - dot.cy.baseVal.value));
          }
          return {n, near};""")
        check("Simulate: no traffic dot lies on an arrowhead", r["n"] > 0 and r["near"] >= 4, json.dumps(r))
    finally:
        p.close()


with ThreadPoolExecutor(3) as pool:
    jobs = [pool.submit(look_run, look) for look in ("stress-lab", "drafting", "transit-map")] + [pool.submit(f) for f in (hands, pictures, simulate)]
    for j in jobs:
        try:
            j.result()
        except Exception as e:  # noqa: BLE001 (a part that breaks is a failed check, and the other parts still run)
            check("a part of the check ran to its end", False, f"{type(e).__name__}: {e}"[:300])
bad = [n for n, ok in results if not ok]
print(f"\n{len(results) - len(bad)} of {len(results)} passed")
sys.exit(1 if bad else 0)
