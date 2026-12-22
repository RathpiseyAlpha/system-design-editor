"""Exercise Present run, the offline HTML file and Compose import in the built editor."""
import json
from pathlib import Path
import sys
import tempfile
import time

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from cdp import Page  # noqa: E402
from menu_js import LOOK_LABELS, THEME_LABELS, pick_menu  # noqa: E402

ARTIFACTS = HERE.parent / "artifacts" / "verification"
URL = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:4320/app/").rstrip("/")
OUTCOMES = []


def check(label, condition):
    OUTCOMES.append(bool(condition))
    print(("PASS " if condition else "FAIL ") + label, flush=True)


def wait(predicate):
    for _ in range(100):
        value = predicate()
        if value:
            return value
        time.sleep(0.15)
    return None


def read(page, expression):
    return page.js(f"return ({expression});")


def ready(page, selector):
    return wait(lambda: read(page, f"!!document.querySelector({json.dumps(selector)})"))


def click(page, selector):
    page.js(f"document.querySelector({json.dumps(selector)}).click();")


def key(page, selector, value, code):
    page.js(f"document.querySelector({json.dumps(selector)}).focus();")
    page.call("Input.dispatchKeyEvent", type="keyDown", key=value, code=value, windowsVirtualKeyCode=code)
    page.call("Input.dispatchKeyEvent", type="keyUp", key=value, code=value, windowsVirtualKeyCode=code)


def field(page, selector, value, event="change"):
    page.js(f"""const input = document.querySelector({json.dumps(selector)});
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, {json.dumps(str(value))});
      input.dispatchEvent(new Event({json.dumps(event)}, {{bubbles:true}}));""")


def send_file(page, selector, name, content):
    page.js(f"""const el = document.querySelector({json.dumps(selector)});
      const files = new DataTransfer();
      files.items.add(new File([{json.dumps(content)}], {json.dumps(name)}));
      el.files = files.files; el.dispatchEvent(new Event('change', {{bubbles:true}}));""")


def run(page, scenario):
    send_file(page, 'input[aria-label="Open scenario file"]', "checkout.scenario.json", json.dumps(scenario))
    if not wait(lambda: read(page, f"document.querySelector('.scn-file b')?.textContent==={json.dumps(scenario['title'])}")):
        raise RuntimeError(read(page, "document.querySelector('.scn-errors')?.textContent") or "Scenario rejected")
    wait(lambda: read(page, "document.querySelector('.runbar .btn--primary')?.textContent.trim()==='Run'"))
    click(page, ".runbar .btn--primary")
    if not wait(lambda: read(page, "!!document.querySelector('.verdict') && document.querySelector('button[aria-label=Present]')?.disabled===false")):
        raise RuntimeError(read(page, "document.querySelector('.scn-errors')?.textContent") or "Run did not complete")


def model():
    roles = [
        ("client", "Shoppers", 0, 5), ("api-gateway", "Gateway", 4, 5),
        ("service", "Checkout", 8, 3), ("relational-db", "Orders", 12, 3),
        ("queue", "Order events", 12, 7), ("service", "Order worker", 17, 7),
        ("service", "Search <results>", 8, 10),
    ]
    nodes = [{"id": f"n{i+1}", "role": role, "label": name, "x": x, "y": y}
             for i, (role, name, x, y) in enumerate(roles)]
    nodes[3]["notes"] = "PRIVATE-BLOCK-REVIEW-TEST"
    nodes[3]["sim"] = {"capacity": 100, "hourlyUsd": 0.2}
    nodes[5]["sim"] = {"instances": 0, "capacity": 10, "hourlyUsd": 0.05,
                      "autoscale": {"min": 0, "max": 6, "threshold": 0.8, "warmup": 6}}
    for node in nodes[2:6]:
        node["zone"] = "checkout"
    diagram = {
        "format": "archboard", "version": 1, "title": "Application review",
        "notes": "PRIVATE-DOCUMENT-REVIEW-TEST",
        "nodes": nodes,
        "zones": [{"id": "checkout", "kind": "subnet", "label": "Checkout subnet", "x": 6, "y": 1, "w": 14, "h": 8}],
        "edges": [{"id": f"e{i+1}", "from": f"n{a}", "to": f"n{b}", "kind": kind}
                  for i, (a, b, kind) in enumerate([(1, 2, "request"), (2, 3, "request"), (3, 4, "request"),
                                                   (3, 5, "async"), (5, 6, "async"), (2, 7, "request")])],
    }
    scenario = {
        "format": "archboard-scenario", "version": 1, "title": "Checkout traffic spike", "seed": 1, "duration": 110,
        "events": [{"at": 24, "type": "fail", "node": "n4"}, {"at": 28, "type": "recover", "node": "n4"}],
        "workloads": [
            {"id": "checkout", "flow": {"name": "Checkout", "edges": ["e1", "e2", "e3", "e4", "e5"], "background": ["e4"]},
             "load": [{"from": "n1", "rps": [[0, 5], [12, 40], [62, 1]]}]},
            {"id": "search", "flow": {"name": "Search", "edges": ["e1", "e6"]},
             "load": [{"from": "n1", "rps": [[0, 10]]}]},
        ],
    }
    return diagram, scenario


COMPOSE = """name: checkout-compose
services:
  api:
    image: ghcr.io/example/checkout-api:1.0
    cpus: 1.5
    mem_limit: 768m
    networks: [front, back]
    depends_on:
      database: { condition: service_healthy }
      cache: { condition: service_started }
    environment:
      PASSWORD: PRIVATE-COMPOSE-TEST
  database:
    image: postgres:17
    networks: [back]
  cache:
    image: redis:7
    networks: [back]
  worker:
    build: .
    depends_on: [database]
networks:
  front: {}
  back: {}
"""


def asset(page, path):
    page.shot(str(ARTIFACTS / path))


with tempfile.TemporaryDirectory(prefix="archboard-review-") as temp:
    downloads = Path(temp)
    page = Page(URL + "/", 1280, 720)
    try:
        page.call("Page.setDownloadBehavior", behavior="allow", downloadPath=temp)
        diagram, scenario = model()
        page.js(f"localStorage.setItem('archboard:autosave', {json.dumps(json.dumps(diagram))});")
        page.goto(URL + "/?simulate=1")
        check("the review diagram loads in Simulate", ready(page, '[data-block="n7"]'))
        run(page, {**scenario, "title": "Checkout baseline", "events": []})
        page.js("document.querySelector('.experiment').open=true;")
        click(page, ".experiment-actions button")
        run(page, scenario)
        warm_marker = read(page, "[...document.querySelectorAll('.timeline .mark')].find(el=>el.title.includes('Order worker is starting'))?.title")
        minute, second = map(int, warm_marker.split(' ', 1)[0].split(':')) if warm_marker else (0, 0)
        field(page, '.timeline input', 24, "input")
        snap = read(page, "document.querySelector('.sim-flow-results li span').textContent")
        click(page, "button[aria-label=Present]")
        check("Present opens with Checkout focused and Search available", ready(page, ".app--review") and read(page, """document
          .querySelector('.review-select select').value==='checkout' &&
          document.querySelector('[data-edge=e2]').classList.contains('trace-edge') &&
          document.querySelector('[data-edge=e6]').classList.contains('excluded')"""))
        slider = 'input[aria-label="Review time"]'
        field(page, slider, 24, "input")
        editor_metrics = read(page, "document.querySelector('.review-readout p').textContent")
        check("the recorded database fault and Checkout metrics match Simulate",
              editor_metrics.startswith(snap) and read(page, "document.querySelector('.review-readout').textContent.includes('goes down')"))
        field(page, slider, 15, "input")
        check("the checkout spike builds a visible queue", read(page, "document.querySelector('.review-readout').textContent.includes('queued and growing')"))
        field(page, slider, 100, "input")
        check("later playback shows ready workers and a cleared queue", read(page, """document.querySelector('.review-readout')
          .textContent.includes('ready') && !document.querySelector('.review-readout').textContent.includes('queued and growing')"""))
        field(page, slider, minute * 60 + second, "input")
        check("rewinding to the simulator's warm-up marker shows the worker warming", warm_marker and
              read(page, "document.querySelector('.review-readout').textContent.includes('warming')"))
        field(page, slider, 15, "input")
        field(page, ".review-select:nth-of-type(2) select", 1)
        check("presentation can drill into the Checkout subnet", read(page, "document.querySelectorAll('.review-select select')[1].value==='1'"))
        field(page, ".review-select:nth-of-type(2) select", 0)
        key(page, slider, "ArrowRight", 39)
        check("the review slider responds to the keyboard", read(page, "document.querySelector('[data-review-second]').dataset.reviewSecond==='16'"))
        field(page, slider, 15, "input")
        asset(page, "architecture-review-desktop.png")
        field(page, ".review-select select", "search")
        check("switching paths keeps playback time and follows Search", read(page, """document.querySelector('[data-review-second]').dataset.reviewSecond==='15'
          && document.querySelector('[data-edge=e6]').classList.contains('trace-edge')"""))
        for width, height in [(1280, 720), (1366, 768), (1536, 864), (1920, 1080), (390, 844)]:
            page.call("Emulation.setDeviceMetricsOverride", width=width, height=height, deviceScaleFactor=1, mobile=False)
            check(f"review controls fit at {width} × {height}", read(page, """document.documentElement.scrollWidth===innerWidth &&
              document.querySelector('.review-deck').getBoundingClientRect().bottom<=innerHeight"""))
        check("the overview refits its blocks into the phone viewport", wait(lambda: read(page, """[...document.querySelectorAll('[data-block]')].every(block=>{
          const rect=block.getBoundingClientRect(), canvas=document.querySelector('.canvas').getBoundingClientRect();
          return rect.left>=-1 && rect.right<=innerWidth+1 && rect.top>=-1 && rect.bottom<=canvas.bottom+1;
        })""")))
        asset(page, "architecture-review-mobile.png")
        page.call("Emulation.setDeviceMetricsOverride", width=1280, height=720, deviceScaleFactor=1, mobile=False)
        page.js("document.querySelector('.review-header button').click();")
        check("exiting returns to the original topology", ready(page, ".simgrid") and read(page, "document.querySelectorAll('[data-edge]').length") == len(diagram["edges"]))
        page.js("document.querySelector('.experiment').open=true; document.querySelector('.review-export').open=true;")
        comparison = read(page, "[...document.querySelectorAll('.experiment dl dd')].map(x=>x.textContent)")
        click(page, ".review-export button")
        review = wait(lambda: next(downloads.glob("*.html"), None))
        check("the editor downloads the HTML review", review is not None)
        if not review:
            raise RuntimeError("Review download missing")

        offline = Page("about:blank", 1280, 720)
        try:
            offline.call("Network.enable")
            offline.call("Network.emulateNetworkConditions", offline=True, latency=0, downloadThroughput=-1, uploadThroughput=-1)
            offline.goto(review.as_uri())
            check("the review opens directly from disk with the network off", ready(offline, "#clock") and read(offline, "document.querySelector('#clock').textContent.includes('109')"))
            field(offline, "#time", 24, "input")
            check("offline playback matches the recorded checkout metrics", read(offline, "document.querySelector('#metrics').textContent") == editor_metrics
                  and read(offline, "document.querySelector('#notes').textContent.includes('goes down')"))
            check("comparison values match the editor", read(offline, "[...document.querySelectorAll('#comparison dd')].map(x=>x.textContent)") == comparison)
            check("private notes are absent and markup renders as text", read(offline, "document.querySelector('[data-block=n7] title').textContent.includes('<results>')") and
                  "PRIVATE-" not in review.read_text(encoding="utf-8") and read(offline, "document.querySelector('results')===null"))
            asset(offline, "architecture-review-offline.png")
        finally:
            offline.close()
        review.unlink()
        page.js("[...document.querySelectorAll('.experiment-actions button')].find(b=>b.textContent==='Clear baseline').click();")
        click(page, ".review-export button")
        review = wait(lambda: next(downloads.glob("*.html"), None))
        check("a review can export with no pinned baseline", review and "No baseline pinned" in review.read_text(encoding="utf-8"))
        if review:
            review.unlink()
        click(page, ".experiment-actions button")
        key(page, "[data-block=n2]", "Enter", 13)
        if not ready(page, ".resource-settings"):
            raise RuntimeError("Gateway settings did not open")
        page.js("""document.querySelector('.resource-settings').open = true;
          [...document.querySelectorAll('.resource-settings label')].find(el=>el.textContent.includes('Price per unit-hour'))
          .querySelector('input').dataset.testPrice = '';""")
        field(page, "[data-test-price]", "0.1", "input")
        run(page, scenario)
        page.js("document.querySelector('.experiment').open=true; document.querySelector('.review-export').open=true;")
        check("comparison flags that the two runs price different items",
              read(page, "document.querySelector('.experiment dl').textContent.includes('Priced items differ')"))
        click(page, ".review-export button")
        review = wait(lambda: next(downloads.glob("*.html"), None))
        check("the HTML review carries the same pricing comparison flag", review and 'Priced items differ' in review.read_text(encoding="utf-8"))

        for look in ("drafting", "stress-lab", "transit-map"):
            pick_menu(page, "View", LOOK_LABELS[look])
            for theme in ("light", "dark"):
                pick_menu(page, "View", THEME_LABELS[theme])
                page.call("Emulation.setEmulatedMedia", features=[{"name": "prefers-reduced-motion", "value": "reduce"}])
                click(page, "button[aria-label=Present]")
                ready(page, ".app--review")
                before = read(page, "document.querySelector('svg.iso > g').getAttribute('transform')")
                field(page, ".review-select:nth-of-type(2) select", 1)
                changed = wait(lambda: read(page, f"document.querySelector('svg.iso > g').getAttribute('transform')!=={json.dumps(before)}"))
                fitted = read(page, "document.querySelector('svg.iso > g').getAttribute('transform')")
                time.sleep(0.5)
                check(f"{look} in {theme} fits the review zone without animating in reduced motion",
                      changed and fitted == read(page, "document.querySelector('svg.iso > g').getAttribute('transform')"))
                click(page, ".review-header button")
        click(page, 'button[aria-label="Design"]')
        pick_menu(page, "File", "Import Docker Compose…")
        check("the New menu opens the Compose preview", ready(page, ".compose-import[open]"))
        send_file(page, ".compose-import input[type=file]", "compose.yaml", "services: [invalid")
        check("invalid YAML gives a scoped error", ready(page, ".compose-import [role=alert]")
              and read(page, "document.querySelector('.compose-import [role=alert]').textContent.includes('line')"))
        send_file(page, ".compose-import input[type=file]", "compose.yaml", COMPOSE)
        check("Compose preview shows four services, two networks and explicit limits", ready(page, ".compose-list") and
              read(page, """document.querySelectorAll('.compose-list li').length===4 &&
                document.querySelector('.compose-list').textContent.includes('front, back') &&
                document.querySelector('.compose-list').textContent.includes('1.5 vCPU') &&
                document.querySelector('.compose-list').textContent.includes('0.75 GiB RAM')"""))
        check("startup dependencies are excluded until confirmed", read(page, """[...document.querySelectorAll('.compose-dependencies select')]
          .every(el=>el.value==='') && document.querySelectorAll('.compose-dependencies select').length===3"""))
        field(page, ".compose-dependencies select", "request")
        asset(page, "architecture-compose-preview.png")
        click(page, ".compose-import .btn--primary")
        check("confirmed draft opens with four distinct, editable blocks and one request edge", wait(lambda: read(page, """!document
          .querySelector('.compose-import') && document.querySelectorAll('[data-block]').length===4 &&
          document.querySelectorAll('[data-edge]').length===1""")))
        saved = wait(lambda: read(page, "(localStorage.getItem('archboard:autosave') ?? '').includes('checkout-compose') && JSON.parse(localStorage.getItem('archboard:autosave'))"))
        check("draft saves hardware with opt-in calibration, preserves network membership, and omits credentials", saved and
              saved["nodes"][0]["sim"]["resource"]["vcpus"] == 1.5 and not saved["nodes"][0]["sim"]["resource"]["useForCapacity"] and
              "front, back" in saved["nodes"][0]["notes"] and "PRIVATE-COMPOSE-TEST" not in json.dumps(saved))
    finally:
        page.close()

print(f"{sum(OUTCOMES)}/{len(OUTCOMES)} checks passed.")
sys.exit(0 if all(OUTCOMES) else 1)
