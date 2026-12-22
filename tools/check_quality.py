"""Check the quality bar of SPEC section 9 on the production build: speed, accessibility, keyboard, motion, offline.

Start a preview of the editor first (port 4319), then:  python -I tools/check_quality.py [editor-url] [--perf-only | --ui-only]

- First paint under 1.5 s on a classroom laptop: Chrome with its CPU slowed 4x and a 20 Mbit/s, 20 ms network, cache empty.
- 150 blocks pan, zoom and drag smoothly at 1280 x 720: real mouse drags and wheel turns, CPU slowed 2x; frames are timed in the
  page. Smooth means the median frame is at most 20 ms and 95 % of frames at most 34 ms (30 frames a second).
- WCAG 2.2 AA in both themes and every screen (axe-core 4.10.3), every control reachable with Tab, focus visible on each.
- prefers-reduced-motion: no transitions and no glide in Present.
- No third-party requests, and the editor keeps working offline once loaded (text view, notes and auto-layout included).
"""
import json
import statistics
import sys
import time
from pathlib import Path
from urllib.parse import urljoin, urlsplit

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
from qa_look import open_page  # noqa: E402
from a11y_js import CANVAS_CONTRAST, PAGE_CONTRAST  # noqa: E402

args = [arg for arg in sys.argv[1:] if arg not in ("--perf-only", "--ui-only")]
URL = args[0] if args else "http://localhost:4319/app/"
AXE = (ROOT / "node_modules" / "axe-core" / "axe.min.js").read_text(encoding="utf-8")
ROLES = list(json.loads((ROOT / "packages" / "engine" / "src" / "roles.json").read_text(encoding="utf-8"))["roles"])
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""))


def big_diagram(n=150):
    """150 blocks in 6 subnets of 25 (two networks in one region), each block connected to the next."""
    zones = [{"id": "z1", "kind": "region", "label": "eu-west", "x": 0, "y": 0, "w": 47, "h": 32}]
    nodes, edges = [], []
    roles = [r for r in ROLES if r != "custom"]
    for net in range(2):
        nid = f"z{2 + net * 4}"
        zones.append({"id": nid, "kind": "network", "label": f"net-{net + 1}", "x": 0.5, "y": 0.5 + net * 15.5, "w": 46, "h": 15, "parent": "z1"})
        for s in range(3):
            sid = f"z{3 + net * 4 + s}"
            sx, sy = 1 + s * 15, 1 + net * 15.5
            zones.append({"id": sid, "kind": "subnet", "label": f"sub-{net + 1}{s + 1}", "access": "private", "x": sx, "y": sy, "w": 14, "h": 14, "parent": nid})
            for j in range(5):
                for i in range(5):
                    k = len(nodes) + 1
                    nodes.append({"id": f"n{k}", "role": roles[k % len(roles)], "label": f"b{k}", "x": sx + 1.5 + i * 2.75, "y": sy + 1.5 + j * 2.75, "zone": sid})
                    if i:
                        edges.append({"id": f"e{len(edges) + 1}", "from": f"n{k - 1}", "to": f"n{k}", "kind": "request"})
            if s:
                edges.append({"id": f"e{len(edges) + 1}", "from": f"n{len(nodes) - 25}", "to": f"n{len(nodes) - 49}", "kind": "async"})
    assert len(nodes) == n
    return {"format": "archboard", "version": 1, "title": "150 blocks", "show": "generic", "zones": zones, "nodes": nodes, "edges": edges}


def frames(p):
    """Time every frame from now on. Each run has its own generation, so a loop left over from the last run stops at once."""
    p.js("""window.__gen=(window.__gen||0)+1; const g=window.__gen; window.__f=[];
            const t=(ts)=>{ if(window.__gen!==g) return; window.__f.push(ts); requestAnimationFrame(t); }; requestAnimationFrame(t);""")


def stop_frames(p):
    f = p.js("window.__gen++; return window.__f;") or []
    time.sleep(0.1)
    gaps = [b - a for a, b in zip(f, f[1:])]
    if not gaps:
        return 999, 999, 0, 0
    span = (f[-1] - f[0]) / 1000
    gaps.sort()
    return statistics.median(gaps), gaps[max(0, int(len(gaps) * 0.95) - 1)], len(gaps), span


def empty_point(p):
    """A point on the canvas over no block, zone tab or control: where a drag pans."""
    return p.js("""
      const c=document.querySelector('.canvas').getBoundingClientRect();
      for (let y=c.top+20; y<c.bottom-20; y+=17) for (let x=c.left+20; x<c.right-20; x+=23) {
        const e=document.elementFromPoint(x,y);
        if (e && e.closest('svg.iso') && !e.closest('[data-block], .zone, .tab, .wire, button')) return [x,y];
      }
      return null;""")


def run_axe(p, tag):
    if not p.js("return !!window.axe;"):
        p.call("Runtime.evaluate", expression=AXE)
    r = p.js("""const r = await axe.run(document, {runOnly: {type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});
              const short = (v) => ({id: v.id, n: v.nodes.length, where: v.nodes.slice(0,3).map(n => n.target.join(' ') + (n.any[0] ? ' | ' + n.any[0].message : ''))});
              return {bad: r.violations.map(short), unsure: r.incomplete.filter(v => v.id === 'color-contrast').flatMap(v => v.nodes.filter(n => !n.target.join(' ').includes('svg')).map(n => n.target.join(' ')))};""")
    check(f"{tag}: no WCAG 2.2 AA problems found by axe", not r["bad"], json.dumps(r["bad"])[:900])
    if r["unsure"]:
        m = p.js("const SELECTORS = " + json.dumps(r["unsure"]) + ";" + PAGE_CONTRAST)
        check(f"{tag}: text axe could not decide reaches AA contrast (measured here)", not m["bad"], f"{m['n']} texts; " + "; ".join(m["bad"][:5]))








def canvas_contrast(p, tag):
    r = p.js(CANVAS_CONTRAST)
    check(f"{tag}: every text on the canvas reaches AA contrast", r["n"] > 5 and not r["bad"], f"{r['n']} texts; " + "; ".join(r["bad"][:5]))


def wait_for(p, cond, tries=40, step=0.25):
    for _ in range(tries):
        if p.js(f"return !!({cond});"):
            return True
        time.sleep(step)
    return False


def check_performance():
    # ------------------------------------------------------------------ 1. first paint on a classroom laptop
    p = open_page("about:blank", 1280, 720)
    try:
        p.call("Network.enable")
        p.call("Network.setCacheDisabled", cacheDisabled=True)
        p.call("Network.emulateNetworkConditions", offline=False, latency=20, downloadThroughput=20e6 / 8, uploadThroughput=5e6 / 8)
        p.call("Emulation.setCPUThrottlingRate", rate=4)
        p.call("Page.addScriptToEvaluateOnNewDocument", source="""
          new MutationObserver((_, o) => { if (document.querySelector('[data-block]')) { window.__drawn = performance.now(); o.disconnect(); } })
            .observe(document, {childList: true, subtree: true});""")
        runs = []
        for _ in range(3):
            p.goto(URL, wait=0.25)
            wait_for(p, "performance.getEntriesByType('paint').some(e => e.name === 'first-contentful-paint') && window.__drawn", 40, 0.25)
            m = p.js("return {fcp: performance.getEntriesByType('paint').find(e => e.name === 'first-contentful-paint')?.startTime ?? null, drawn: window.__drawn ?? null};")
            runs.append(m)
        fcp = statistics.median(r["fcp"] or 9e9 for r in runs)
        drawn = statistics.median(r["drawn"] or 9e9 for r in runs)
        check("first paint under 1.5 s (CPU 4x slower, 20 Mbit/s)", fcp < 1500, f"median of 3: first paint {fcp:.0f} ms")
        check("the diagram is drawn under 1.5 s (same conditions)", drawn < 1500, f"median of 3: blocks drawn {drawn:.0f} ms")
        res = p.js("return performance.getEntriesByType('resource').map(e => e.name).concat([location.href]);")
        foreign = [u for u in res if not u.startswith(("data:", "blob:")) and (urlsplit(u).scheme, urlsplit(u).netloc) != (urlsplit(URL).scheme, urlsplit(URL).netloc)]
        check("no third-party requests", not foreign, ", ".join(foreign[:4]))
        p.call("Emulation.setCPUThrottlingRate", rate=1)
        p.call("Network.emulateNetworkConditions", offline=False, latency=0, downloadThroughput=-1, uploadThroughput=-1)
        p.call("Network.setCacheDisabled", cacheDisabled=False)
    finally:
        p.close()

    # ------------------------------------------------------------------ 2. 150 blocks pan and zoom smoothly at 1280 x 720
    p = open_page(URL, 1280, 720)
    try:
        p.js(f"localStorage.clear(); localStorage.setItem('archboard:theme','light'); localStorage.setItem('archboard:autosave', {json.dumps(json.dumps(big_diagram()))});")
        p.goto(URL, wait=3.0)
        n = p.js("return document.querySelectorAll('[data-block]').length;")
        check("the 150-block diagram opens", n == 150, f"{n} blocks")
        p.call("Emulation.setCPUThrottlingRate", rate=2)
        pt = empty_point(p)
        where = "return JSON.stringify(JSON.parse(localStorage.getItem('archboard:autosave')).nodes.find(n => n.id === 'n63'));"
        before = p.js(where)
        drags = []
        for kind in ("pan", "zoom", "drag a block", "drag a block", "drag a block"):
            frames(p)
            t0 = time.time()
            if kind != "zoom":
                # A block in the middle of its subnet: every line, nameplate and label is placed again on each move.
                x, y = pt if kind == "pan" else p.js("const r = document.querySelector('[data-block=\"n63\"] .top').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2];")
                p.call("Input.dispatchMouseEvent", type="mousePressed", x=x, y=y, button="left", clickCount=1)
                for i in range(60):
                    p.call("Input.dispatchMouseEvent", type="mouseMoved", x=x + (i % 30) * 6 - (90 if i >= 30 else 0), y=y + (i % 30) * 3, button="left", buttons=1)
                    time.sleep(1 / 60)
                end = (x, y) if kind == "pan" else (x + 84, y + 87)
                p.call("Input.dispatchMouseEvent", type="mouseReleased", x=end[0], y=end[1], button="left", clickCount=1)
            else:
                cx, cy = 640, 380
                for i in range(40):
                    p.call("Input.dispatchMouseEvent", type="mouseWheel", x=cx, y=cy, deltaX=0, deltaY=-60 if i < 20 else 60)
                    time.sleep(1 / 60)
            time.sleep(0.2)
            med, p95, count, span = stop_frames(p)
            # One loop only: no more frames than the display can show (60 a second), so the timing is real.
            honest = med > 8 and count <= span * 62 + 2
            if kind == "drag a block":
                # The first drag after opening is slower while the browser compiles the code: the middle of three counts.
                drags.append((p95, med, honest, count, span))
                time.sleep(0.4)
                if len(drags) < 3:
                    continue
                honest = all(d[2] for d in drags)
                p95, med, _, count, span = sorted(drags)[1]
            check(f"150 blocks: {kind} is smooth (CPU 2x slower)", honest and med <= 20 and p95 <= 34, f"{count} frames in {span:.1f} s, median {med:.1f} ms, 95% {p95:.1f} ms")
        time.sleep(1.2)  # autosave
        check("the drag moved the block", p.js(where) != before)
        moved = p.js("return document.querySelector('svg.iso g[transform]')?.getAttribute('transform') || '';")
        check("the drags and wheel turns moved the view", "translate" in moved or "matrix" in moved, moved[:60])
        p.call("Emulation.setCPUThrottlingRate", rate=1)
    finally:
        p.close()


if "--ui-only" not in sys.argv[1:]:
    check_performance()

if "--perf-only" in sys.argv[1:]:
    print(f"\n{sum(results)} of {len(results)} checks passed")
    sys.exit(0 if all(results) else 1)

# ------------------------------------------------------------------ 3. accessibility: axe on every screen, both themes
p = open_page(URL, 1280, 720)
try:
    for theme in ("light", "dark"):
        p.js(f"localStorage.clear(); localStorage.setItem('archboard:theme','{theme}');")
        p.goto(URL, wait=2.5)
        run_axe(p, f"{theme}, editor")
        canvas_contrast(p, f"{theme}, 3D canvas")
        p.js("document.querySelector('[data-block=\"n5\"]').dispatchEvent(new MouseEvent('click', {bubbles: true}));")
        p.js("document.querySelector('[data-block=\"n5\"]').focus();")
        time.sleep(0.4)
        run_axe(p, f"{theme}, a block selected")
        p.js("document.querySelector('button[aria-label=\"Flat view\"]').click();")
        time.sleep(0.5)
        run_axe(p, f"{theme}, flat view")
        canvas_contrast(p, f"{theme}, flat canvas")
        p.js("document.querySelector('button[aria-label=\"3D view\"]').click();")
        p.js("document.querySelector('button[aria-label=\"Split\"]').click();")
        wait_for(p, "document.querySelector('.cm-content')")
        run_axe(p, f"{theme}, split view with the text")
        p.js("[...document.querySelectorAll('.side-tabs button')].find(b => b.textContent.trim() === 'Notes').click();")
        wait_for(p, "document.querySelector('.notes-input')")
        p.js("document.querySelector('.notes-input').focus();")
        p.call("Input.insertText", text="# Why\nTwo **app** servers. [docs](https://example.org)")
        run_axe(p, f"{theme}, notes")
        p.js("[...document.querySelectorAll('.notes-panel button')].find(b => b.textContent.trim() === 'Preview').click();")
        time.sleep(0.3)
        run_axe(p, f"{theme}, notes preview")
        p.js("document.querySelector('button[aria-label=\"Canvas\"]').click();")
        time.sleep(0.4)
        p.js("document.querySelector('button[aria-label=Present]').click();")
        time.sleep(0.8)
        run_axe(p, f"{theme}, present")
        p.js("document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));")
        time.sleep(0.4)
        p.js("document.getElementById('palette-search')?.focus();")
        p.call("Input.insertText", text="data")
        time.sleep(0.3)
        run_axe(p, f"{theme}, palette search")
    p.goto(urljoin(URL, "../embed/?mode=view&origin=http://localhost:8765"), wait=2.0)
    run_axe(p, "embed, waiting for a diagram")
finally:
    p.close()

# ------------------------------------------------------------------ 4. keyboard: every control reachable with Tab, focus visible
p = open_page(URL, 1280, 720)
try:
    p.js("localStorage.clear(); localStorage.setItem('archboard:theme','light');")
    p.goto(URL, wait=2.5)
    p.js("document.activeElement?.blur(); window.__seen = new Set(); window.__bad = [];")
    for i in range(160):
        p.call("Input.dispatchKeyEvent", type="keyDown", key="Tab", code="Tab", windowsVirtualKeyCode=9)
        p.call("Input.dispatchKeyEvent", type="keyUp", key="Tab", code="Tab", windowsVirtualKeyCode=9)
        done = p.js("""
          const e = document.activeElement; if (!e || e === document.body) return false;
          if (window.__seen.has(e)) return true; window.__seen.add(e);
          const s = getComputedStyle(e), shadow = s.boxShadow !== 'none', outline = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2;
          // On the canvas the ring is drawn on the shape itself: a block's outline (.ol), a zone tab's face, a connection's line.
          const ol = e.closest('svg') && e.querySelector('.ol, .pill rect.face, .wire'), ring = !!ol && parseFloat(getComputedStyle(ol).strokeWidth) >= 3;
          if (!(shadow || outline || ring)) window.__bad.push((e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 30));
          return false;""")
        if done:
            break
    kb = p.js("""
      const vis = (el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
      const all = [...document.querySelectorAll('button, input, select, textarea, a[href], [tabindex]')].filter(e => vis(e) && !e.disabled);
      // A member of a roving group (toolbar, radio group, list, tree) is reached through the group's one tab stop.
      const group = (e) => e.closest('[role=toolbar], [role=radiogroup], [role=listbox], [role=tablist], [role=tree], [role=menu], svg.iso');
      const missed = all.filter(e => !window.__seen.has(e) && !(group(e) && [...window.__seen].some(s => group(s) === group(e))) && e.tabIndex !== -1 ? true : false)
                        .filter(e => !window.__seen.has(e) && !(group(e) && [...window.__seen].some(s => group(s) === group(e))));
      return {stops: window.__seen.size, bad: window.__bad, missed: missed.map(e => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 30))};""")
    check("every control is reachable with Tab", not kb["missed"], f"{kb['stops']} tab stops; missed: {kb['missed'][:6]}")
    check("focus is visible on every tab stop", not kb["bad"], f"no ring on: {kb['bad'][:6]}")
finally:
    p.close()

# ------------------------------------------------------------------ 5. reduced motion
p = open_page("about:blank", 1280, 720)
try:
    p.call("Emulation.setEmulatedMedia", features=[{"name": "prefers-reduced-motion", "value": "reduce"}])
    p.goto(URL, wait=0.5)
    p.js("localStorage.clear(); localStorage.setItem('archboard:theme','light');")
    p.goto(URL, wait=2.5)
    moving = p.js("""return [...document.querySelectorAll('*')].filter(e => { const s = getComputedStyle(e);
        const t = s.transitionDuration.split(',').some(d => parseFloat(d) > 0.01), a = s.animationName !== 'none' && s.animationDuration.split(',').some(d => parseFloat(d) > 0.01);
        return t || a; }).map(e => e.className?.baseVal ?? e.className).slice(0, 6);""")
    check("reduced motion: no transitions or animations", not moving, json.dumps(moving))
    p.js("document.querySelector('button[aria-label=Present]').click();")
    time.sleep(0.6)
    view = "return document.querySelector('svg.iso g[transform]')?.getAttribute('transform');"
    start = p.js(view)
    a = p.js("""document.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true}));
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        """ + view)
    time.sleep(0.6)
    b = p.js(view)
    check("reduced motion: Present jumps to the next step with no glide", start != a and a == b, f"{start} -> {a} -> {b}")
finally:
    p.close()

# ------------------------------------------------------------------ 6a. no offline copy (no service worker), network gone
p = open_page("about:blank", 1280, 720)
try:
    p.call("Network.enable")
    p.call("Network.setBypassServiceWorker", bypass=True)
    p.call("Network.setCacheDisabled", cacheDisabled=True)
    p.goto(URL, wait=0.5)
    p.js("localStorage.clear(); localStorage.setItem('archboard:theme','light');")
    p.goto(URL, wait=3.0)
    p.call("Network.emulateNetworkConditions", offline=True, latency=0, downloadThroughput=-1, uploadThroughput=-1)
    # The installing offline worker can warm Chrome's HTTP cache even when page requests bypass it.
    # Block the lazy chunk explicitly so this check always exercises the load-failure path.
    p.call("Network.setBlockedURLs", urls=["*CodePanel-*.js*"])
    p.js("document.querySelector('button[aria-label=\"Split\"]').click();")
    alert = wait_for(p, "[...document.querySelectorAll('[role=alert]')].some(a => /could not be loaded/.test(a.textContent))", 20)
    canvas = p.js("return document.querySelectorAll('[data-block]').length > 0 && !!document.querySelector('.topbar');")
    check("a panel that cannot load says so with Retry, and the canvas keeps working", alert and canvas)
    p.call("Network.emulateNetworkConditions", offline=False, latency=0, downloadThroughput=-1, uploadThroughput=-1)
    p.call("Network.setBlockedURLs", urls=[])
    p.js("[...document.querySelectorAll('[role=alert] button')].find(b => b.textContent.trim() === 'Retry').click();")
    check("Retry loads the panel once the network is back", wait_for(p, "document.querySelector('.cm-content')", 20))
finally:
    p.close()

# ------------------------------------------------------------------ 6. offline once loaded
p = open_page(URL, 1280, 720)
try:
    p.js("localStorage.clear(); localStorage.setItem('archboard:theme','light');")
    p.goto(URL, wait=3.0)
    offline_ready = wait_for(p, "navigator.serviceWorker.controller", 60)
    p.call("Network.enable")
    p.call("Network.emulateNetworkConditions", offline=True, latency=0, downloadThroughput=-1, uploadThroughput=-1)
    p.js("document.querySelector('button[aria-label=\"Split\"]').click();")
    check("offline: the text view opens", wait_for(p, "document.querySelector('.cm-content')", 20))
    p.js("[...document.querySelectorAll('.side-tabs button')].find(b => b.textContent.trim() === 'Notes')?.click();")
    check("offline: the notes open", wait_for(p, "document.querySelector('.notes-input')", 20))
    p.js("document.querySelector('button[aria-label=\"Canvas\"]').click();")
    time.sleep(0.4)
    before = p.js("return localStorage.getItem('archboard:autosave');")
    p.js("document.querySelector('button[aria-label=\"Auto-layout\"]').click();")
    changed = wait_for(p, f"localStorage.getItem('archboard:autosave') !== {json.dumps(before)}", 40)
    err = p.js("return document.querySelector('[role=alert], .toast')?.textContent || '';")
    check("offline: auto-layout runs", changed, err[:80])
    p.js("document.querySelector('[data-block]').focus();")
    p.goto(URL, wait=3.0)
    reopened = wait_for(p, "document.querySelectorAll('[data-block]').length > 0 && document.querySelector('.topbar')", 20)
    check("offline: the page opens again from its saved copy", offline_ready and reopened)
finally:
    p.close()

print(f"\n{sum(results)} of {len(results)} checks passed")
sys.exit(0 if all(results) else 1)
