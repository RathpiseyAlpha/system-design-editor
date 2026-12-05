"""Exercise concurrent flows, failure policies and billing in the actual editor."""
import json
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
ARTIFACTS = ROOT / "artifacts" / "verification"
sys.path.insert(0, str(HERE))
from cdp import Page  # noqa: E402

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:4320/app/"
checks = []


def check(label, value):
    checks.append({"label": label, "pass": bool(value)})
    print(("PASS " if value else "FAIL ") + label, flush=True)


def wait(predicate):
    for _ in range(70):
        if predicate():
            return True
        time.sleep(0.15)
    return False


def click(page, selector, label):
    return page.js(f"""const el = [...document.querySelectorAll({json.dumps(selector)})].find(el => el.textContent.trim() === {json.dumps(label)});
      if (!el) return false; el.click(); return true;""")


def field(page, selector, value, select=False):
    return page.js(f"""const el = document.querySelector({json.dumps(selector)});
      if (!el) return false;
      Object.getOwnPropertyDescriptor({('HTMLSelectElement' if select else 'HTMLInputElement')}.prototype, 'value').set.call(el, {json.dumps(str(value))});
      el.dispatchEvent(new Event({('change' if select else 'input')!r}, {{bubbles:true}}));
      el.blur(); return true;""")


def labelled(page, scope, label, value, select=False):
    selector = page.js(f"""const scope = document.querySelector({json.dumps(scope)});
      const control = [...scope.querySelectorAll('label')].find(el => el.textContent.trim().startsWith({json.dumps(label)}))?.querySelector('input,select');
      if (!control) return null; control.dataset.policyTest = 'field'; return '[data-policy-test=field]';""")
    if not selector:
        return False
    done = field(page, selector, value, select)
    page.js("document.querySelector('[data-policy-test=field]')?.removeAttribute('data-policy-test');")
    return done


def select_canvas(page, selector):
    page.js(f"document.querySelector({json.dumps(selector)}).focus();")
    page.call("Input.dispatchKeyEvent", type="keyDown", key="Enter", code="Enter", windowsVirtualKeyCode=13)
    page.call("Input.dispatchKeyEvent", type="keyUp", key="Enter", code="Enter", windowsVirtualKeyCode=13)


def set_connections(page, exclude):
    return page.js(f"""const labels = {json.dumps(exclude)};
      for (const label of labels) {{
        const el = [...document.querySelectorAll('.scn-check')].find(el => el.textContent.trim().startsWith(label));
        if (!el) return false; const toggle=el.querySelector('input'); if (toggle.checked) toggle.click();
      }} return true;""")


def summary(page):
    return page.js("return JSON.parse(document.querySelector('.sim-results')?.dataset.summary ?? '{}');")


with tempfile.TemporaryDirectory(prefix="archboard-policies-") as downloads:
    page = Page(URL + "?template=microservices&simulate=1", 1366, 768)
    try:
        page.call("Page.setDownloadBehavior", behavior="allow", downloadPath=downloads)
        check("opens Microservices in Simulate", wait(lambda: page.js("return !!document.querySelector('[data-block=n10]');")))
        click(page, ".scn-details > summary", "Flows and traffic")
        page.js("""[...document.querySelectorAll('.scn-option')].find(el => el.textContent.includes('Use a named flow')).querySelector('input').click();
          [...document.querySelectorAll('summary')].find(el => el.textContent.startsWith('Connections (')).click();""")
        check("sets distinct connections and traffic for Checkout", set_connections(page, [
            "gateway → catalog", "gateway → accounts", "catalog → catalog-db", "accounts → accounts-db",
        ]) and field(page, 'input[aria-label="Users requests per second"]', 100))
        click(page, ".flow-actions button", "Add flow")
        check("adds a separately editable Search flow", field(page, 'input[aria-label="Flow name"]', "Search")
              and set_connections(page, ["gateway → orders", "gateway → accounts", "orders → orders-db", "accounts → accounts-db",
                  "orders → order-events", "order-events → notify"])
              and field(page, 'input[aria-label="Users requests per second"]', 100))
        select_canvas(page, "[data-block=n2]")
        page.js("document.querySelector('.request-policy').open = true;")
        check("configures rate limit and parallel waits from the inspector", labelled(page, ".request-policy", "Rate limit", 150)
              and labelled(page, ".request-policy", "Wait for independent calls", "parallel", True))
        click(page, ".runbar button", "Run")
        check("both flows contend for the same enforced gateway limit", wait(lambda: summary(page).get("served") == 45000)
              and [(f["name"], f["offered"], f["served"]) for f in summary(page)["flows"]] == [
                  ("Checkout", 30000, 22500), ("Search", 30000, 22500)])
        page.js("document.querySelector('.notice button')?.click(); document.querySelector('.sim-flow-results').scrollIntoView({block:'start'});")
        page.shot(str(ARTIFACTS / "concurrent-flows.png"))
        field(page, ".sim-flow-results select", "flow-2", True)
        click(page, ".runbar button", "Step")
        check("Step can trace only the selected named flow", wait(lambda: page.js("""
          const trace = JSON.parse(document.querySelector('[data-request-trace]')?.dataset.requestTrace ?? 'null');
          return trace?.flow === 'Search' && !trace.steps.some(step => step.node === 'n3');""")))
        page.js("""document.querySelector('button[aria-label="Save scenario"]').click();""")
        files = lambda: list(Path(downloads).glob("*.scenario.json"))
        check("saves both flow configurations and both traffic schedules", wait(files) and
              [w["flow"]["name"] for w in json.loads(files()[0].read_text(encoding="utf-8"))["workloads"]] == ["Checkout", "Search"])
        select_canvas(page, "[data-edge=e6]")
        check("connection inspector supports a response timeout", labelled(page, ".cap", "Response timeout", 1))
        page.js("""const retry = document.querySelector('.flow-retry');
          retry.open = true; retry.querySelector('input[type=checkbox]').click();""")
        click(page, ".runbar button", "Run")
        check("Search timeouts generate delayed retries while Checkout remains independent", wait(lambda:
              summary(page).get("retries", {}).get("attempts", 0) > 0) and
              summary(page)["flows"][1]["served"] == 0 and summary(page)["flows"][0]["served"] > 0
              and summary(page)["retries"]["exhausted"] > 0)

        page.goto(URL + "?template=microservices&simulate=1")
        wait(lambda: page.js("return !!document.querySelector('[data-block=n10]');"))
        select_canvas(page, "[data-block=n10]")
        field(page, "#cap-capacity", 100)
        field(page, "#cap-instances", 0)
        field(page, "#cap-as", "on", True)
        field(page, "#cap-min", 0)
        field(page, "#cap-max", 3)
        field(page, "#cap-warmup", 5)
        field(page, 'input[aria-label="Requests per second"]', 40)
        click(page, ".runbar button", "Run")
        check("backlogged messages wake a worker scaled to zero and are eventually completed", wait(lambda:
              any(q["node"] == "n9" and q["completed"] >= 10000 for q in summary(page).get("queues", []))))
        field(page, ".timeline input", 30)
        check("worker warm-up appears on the playback timeline", page.js("""
          return [...document.querySelectorAll('.timeline .mark')].some(el => el.title.includes('notify') && el.title.includes('starting'));"""))

        page.goto(URL + "?template=three-tier&simulate=1")
        check("opens the VM capacity scenario", wait(lambda: page.js("return !!document.querySelector('[data-block=n3]');")))
        select_canvas(page, "[data-block=n3]")
        page.js("""document.querySelector('.resource-settings').open = true;""")
        labelled(page, ".resource-settings", "Instance type", "t3.small", True)
        page.js("""document.querySelector('.cpu-credit-settings').open = true;""")
        check("sets AWS Unlimited mode explicitly", labelled(page, ".cpu-credit-settings", "Burst policy", "unlimited", True))
        page.js("""document.querySelector('.usage-settings').open = true; document.querySelector('.transfer-tiers').open = true;""")
        labelled(page, ".usage-settings", "Outbound data", 1)
        labelled(page, ".usage-settings", "Outbound transfer price", 0.02)
        labelled(page, ".usage-settings", "Included outbound", 100)
        click(page, ".transfer-tiers button", "Add price tier")
        check("sets an allowance and graduated egress tier", labelled(page, ".transfer-tiers", "Tier 1 price", 0.01))
        field(page, 'input[aria-label="Requests per second"]', 400)
        click(page, ".runbar button", "Run")
        expected = 15.257 + 14.6 + 1 + (200 * 730 * 3600 / 1024**2 - 200) * 0.02
        check("billing combines VM, net surplus CPU and tiered egress while the burst handles traffic", wait(lambda:
              summary(page).get("served") == 120000) and abs(summary(page)["cost"]["monthlyUsd"] - expected) < 1e-6)
        page.js("""document.querySelector('.notice button')?.click();
          const cost = document.querySelector('.resource-cost'); cost.open = true; cost.scrollIntoView({block:'start'});""")
        check("cost panel identifies surplus CPU and charged transfer", page.js("""
          const labels = document.querySelector('.resource-cost').innerText;
          return labels.includes('surplus CPU') && labels.includes('outbound') && labels.includes('$36.88');"""))
        page.shot(str(ARTIFACTS / "credits-and-tiered-cost.png"))
    finally:
        page.close()

(ARTIFACTS / "sim-10-policies-browser-report.json").write_text(json.dumps(checks, indent=2), encoding="utf-8")
print(f"{sum(c['pass'] for c in checks)}/{len(checks)} checks passed")
sys.exit(0 if all(c["pass"] for c in checks) else 1)
