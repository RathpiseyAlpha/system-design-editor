"""Run the actual named-flow, report and look switch workflow in Chrome."""
import json
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
from cdp import Page  # noqa: E402

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:4320/app/"
ARTIFACTS = ROOT / "artifacts" / "verification"
ARTIFACTS.mkdir(parents=True, exist_ok=True)
AXE = (ROOT / "node_modules" / "axe-core" / "axe.min.js").read_text(encoding="utf-8")
ENGINE = "sim-10"
checks = []


def check(label, value):
    checks.append({"label": label, "pass": bool(value)})
    print(("PASS " if value else "FAIL ") + label, flush=True)


def wait(predicate):
    for _ in range(45):
        if predicate():
            return True
        time.sleep(0.2)
    return False


def change(page, selector, value, element="HTMLInputElement", event="input"):
    return page.js(f"""const el = document.querySelector({json.dumps(selector)});
      if (!el) return false;
      Object.getOwnPropertyDescriptor({element}.prototype, 'value').set.call(el, {json.dumps(str(value))});
      el.dispatchEvent(new Event({json.dumps(event)}, {{bubbles: true}})); return true;""")


def click(page, selector, label):
    return page.js(f"""const button = [...document.querySelectorAll({json.dumps(selector)})].find(el => el.textContent.trim() === {json.dumps(label)});
      if (!button) return false; button.click(); return true;""")


def summary(page):
    return page.js("return JSON.parse(document.querySelector('.sim-results')?.dataset.summary || '{}');")


p = Page(URL + "?template=microservices&simulate=1", 1366, 768)
temporary = tempfile.TemporaryDirectory(prefix="archboard-flow-")
downloads = Path(temporary.name)
try:
    p.call("Page.setDownloadBehavior", behavior="allow", downloadPath=str(downloads))
    check("simulator microservices template is open", wait(lambda: p.js("return !!document.querySelector('.runbar') && !!document.querySelector('[data-block=n10]');")))
    click(p, ".scn-details > summary", "Flows and traffic")
    p.js("""[...document.querySelectorAll('.scn-option')].find(el => el.textContent.includes('Use a named flow')).querySelector('input').click();
      [...document.querySelectorAll('summary')].find(el => el.textContent.startsWith('Connections (')).click();""")
    # Keep the checkout path. Removing an upstream call while retaining its child yields a preflight error.
    def switch_edge(label):
        return p.js(f"""const el = [...document.querySelectorAll('.scn-option')].find(el => el.textContent.trim() === {json.dumps(label)});
          if (!el) return false; el.querySelector('input').click(); return true;""")

    switch_edge("gateway \u2192 catalog")
    check("preflight catches disconnected calls while editing the flow", wait(lambda: p.js("return document.querySelector('.side--scn').textContent.includes('unreachable');")))
    switch_edge("catalog \u2192 catalog-db")
    switch_edge("gateway \u2192 accounts")
    switch_edge("accounts \u2192 accounts-db")
    click(p, ".scn-details summary", "Call shares and background")
    check("checkout can require the database write before publishing",
          change(p, 'select[aria-label^="orders \u2192 order-events"][aria-label$="prerequisite"]', "e5", "HTMLSelectElement", "change"))
    change(p, 'input[aria-label="Users requests per second"]', 100)
    click(p, ".runbar button", "Run")
    check("checkout runs with its own load and included connections", wait(lambda: summary(p).get("offered") == 30000)
          and p.js("""return !!document.querySelector('[data-edge=e3].excluded')
          && !document.querySelector('[data-edge=e3] .dot');"""))
    click(p, ".runbar button", "Step")
    check("Step opens an independent checkout request", wait(lambda: p.js(f"""const data = document.querySelector('[data-request-trace]')?.dataset.requestTrace;
      if (!data) return false; const trace = JSON.parse(data);
      return trace.engine === {json.dumps(ENGINE)} && trace.served && !trace.steps.some(s => ['n4', 'n5'].includes(s.node));""")))
    click(p, ".experiment > summary", "Compare and export")
    click(p, ".experiment button", "Pin baseline")
    p.js("""[...document.querySelectorAll('.scn-pick')].find(el => el.textContent.includes('Block fails')).querySelector('input').click();""")
    change(p, 'select[aria-label="Block"]', "n6", "HTMLSelectElement", "change")
    click(p, ".runbar button", "Run")
    compare_ready = wait(lambda: summary(p).get("errorRate") == 0.6)
    p.js("document.querySelector('.experiment').open = true;")
    check("elevated errors can be compared with the pinned baseline", compare_ready
          and p.js("return document.querySelector('.experiment dl').innerText.includes('+60 pp');"))
    check("the failed write prevents new order events",
          any(q["node"] == "n9" and q["enqueued"] == 12000 for q in summary(p).get("queues", [])))
    click(p, ".experiment button", "Export report")
    report = downloads / "archboard-experiment.json"
    check("experiment file downloads", wait(report.is_file))
    if report.is_file():
        data = json.loads(report.read_text(encoding="utf-8"))
        check("report includes replayable diagram, flow, assumptions and both results",
              data["format"] == "archboard-experiment" and data["current"]["engine"] == ENGINE and data["baseline"]["summary"]["errorRate"] == 0
              and data["current"]["scenario"]["flow"]["name"] == "Checkout" and len(data["current"]["timeline"]) == 300 and "preflight" in data["current"])
    p.js("""document.querySelector('button[aria-label="Save scenario"]').click();""")
    check("saved scenario keeps named flow and source rate", wait(lambda: any(downloads.glob("*.scenario.json")))
          and next(downloads.glob("*.scenario.json")).read_text(encoding="utf-8").find('"Checkout"') >= 0)

    # Switch looks during the same run, pause on a fault, and exercise both projections.
    change(p, ".timeline input", 150)
    p.js(AXE)
    for look, sign in [("stress-lab", ".stress-gauge"), ("transit-map", ".station-sign"), ("drafting", ".blk")]:
        change(p, 'select[aria-label="Look"]', look, "HTMLSelectElement", "change")
        check(f"{look} switches canvas appearance and preserves the result", wait(lambda: p.js(f"return !!document.querySelector('{sign}');"))
              and summary(p).get("errorRate") == 0.6)
        for theme in ["light", "dark"]:
            change(p, 'select[aria-label="Theme"]', theme, "HTMLSelectElement", "change")
            for w, h in [(1280, 720), (1366, 768), (1536, 864), (1920, 1080)]:
                p.call("Emulation.setDeviceMetricsOverride", width=w, height=h, deviceScaleFactor=1, mobile=False)
                fit = p.js("""const bar = document.querySelector('.runbar').getBoundingClientRect();
                  const canvas = document.querySelector('.canvas').getBoundingClientRect(), top = document.querySelector('.topbar');
                  return document.documentElement.scrollWidth <= innerWidth && top.scrollWidth <= top.clientWidth + 1
                    && bar.left >= canvas.left - 1 && bar.right <= canvas.right + 1 && bar.bottom <= canvas.bottom + 1;""")
                check(f"{look} {theme} {w}x{h} fits", fit)
                if w == 1280:
                    violations = p.js("""const result = await axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});
                      return result.violations.map(v => v.id + ' ' + v.nodes.map(n => n.target.join(',')).join(' '));""")
                    check(f"{look} {theme} passes the accessibility scan" + (f" ({violations})" if violations else ""), not violations)
                if theme == "light" and w == 1366:
                    p.js("""document.querySelector('.notice button')?.click();
                      document.querySelector('[aria-label="Fit to screen"]').click(); await document.fonts.ready;""")
                    p.js("document.querySelector('.sim-results').scrollTop = 0;")
                    p.shot(str(ARTIFACTS / f"{ENGINE}-{look}.png"))
        p.js("""document.querySelector('[aria-label="Flat view"]').click();""")
        check(f"{look} works in flat view", p.js(f"return !!document.querySelector('.blk.flat') && !!document.querySelector('{sign}');"))
        p.js("""document.querySelector('[aria-label="3D view"]').click();""")
        if look == "transit-map":
            p.call("Emulation.setEmulatedMedia", features=[{"name": "prefers-reduced-motion", "value": "reduce"}])
            change(p, ".timeline input", 151)
            check("Transit Map keeps train markers still with reduced motion",
                  p.js("return !!document.querySelector('.train') && !document.querySelector('.train animateMotion');"))
            p.call("Emulation.setEmulatedMedia", features=[])

    change(p, 'select[aria-label="Look"]', 'transit-map', "HTMLSelectElement", "change")
    p.goto(URL)
    check("look and light/dark choice persist on reload", p.js("return document.documentElement.dataset.look === 'transit-map' && document.documentElement.dataset.theme === 'dark';"))
finally:
    p.close()
    assert downloads.resolve().is_relative_to(Path(tempfile.gettempdir()).resolve())
    temporary.cleanup()

(ARTIFACTS / f"{ENGINE}-browser-report.json").write_text(json.dumps(checks, indent=2), encoding="utf-8")
print(f"{sum(item['pass'] for item in checks)}/{len(checks)} checks passed")
sys.exit(0 if all(item["pass"] for item in checks) else 1)
