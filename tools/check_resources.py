"""Exercise resource calibration, its effect on traffic, cost, and report export in Chrome."""
import json
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ARTIFACTS = HERE.parent / "artifacts" / "verification"
ARTIFACTS.mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(HERE))
from cdp import Page  # noqa: E402

url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:4320/app/"
checks = []


def check(label, value):
    checks.append({"label": label, "pass": bool(value)})
    print(("PASS " if value else "FAIL ") + label, flush=True)


def wait(predicate):
    for _ in range(60):
        if predicate():
            return True
        time.sleep(0.2)
    return False


def field(page, label, value, select=False):
    page.js(f"""const el = [...document.querySelectorAll('label')].find(label => label.textContent.trim().startsWith({json.dumps(label)}))?.querySelector('input, select') ?? document.querySelector({json.dumps(f'input[aria-label="{label}"]')});
      if (!el) throw new Error('Field not found');
      Object.getOwnPropertyDescriptor({('HTMLSelectElement' if select else 'HTMLInputElement')}.prototype, 'value').set.call(el, {json.dumps(str(value))});
      el.dispatchEvent(new Event({('change' if select else 'input')!r}, {{bubbles: true}}));""")


def click(page, label):
    return page.js(f"""const button = [...document.querySelectorAll('button')].find(el => el.textContent.trim() === {json.dumps(label)});
      if (!button) return false;
      button.click();
      return true;""")


def summary(page):
    return page.js("return JSON.parse(document.querySelector('.sim-results')?.dataset.summary || '{}');")


def select_block(page, node):
    page.js(f"document.querySelector('[data-block={node}]').focus();")
    page.call("Input.dispatchKeyEvent", type="keyDown", key="Enter", code="Enter", windowsVirtualKeyCode=13)
    page.call("Input.dispatchKeyEvent", type="keyUp", key="Enter", code="Enter", windowsVirtualKeyCode=13)
    page.js("document.querySelector('.resource-settings').open = true;")


with tempfile.TemporaryDirectory(prefix="archboard-calibration-") as directory:
    page = Page(url + "?template=three-tier&simulate=1", 1366, 768)
    try:
        page.call("Page.setDownloadBehavior", behavior="allow", downloadPath=directory)
        check("opens the simulator", wait(lambda: page.js("return !!document.querySelector('.runbar') && !!document.querySelector('[data-block=n3]');")))
        select_block(page, "n3")
        field(page, "Instance type", "custom", select=True)
        check("2 vCPU and 2 GiB custom API estimates 350 req/s", page.js(
            "return document.querySelector('.resource-estimate b').textContent === '350 req/s';"))
        field(page, "Instance type", "t3.small", select=True)
        check("t3.small sets the documented hardware, baseline and estimate", page.js("""return document.querySelector('.resource-estimate b').textContent === '100 req/s'
          && document.querySelector('.resource-settings').textContent.includes('20% sustained CPU baseline');"""))
        check("preset price is populated and its region shown", page.js("""return [...document.querySelectorAll('.resource-settings label')].find(el => el.textContent.includes('Price per unit-hour')).querySelector('input').value === '0.0209'
          && document.querySelector('.resource-settings').textContent.includes('N. Virginia');"""))
        page.js("document.querySelector('.notice button')?.click();")
        page.shot(str(ARTIFACTS / "resource-calibration.png"))
        field(page, "Requests per second", 400)
        click(page, "Run")
        check("calibrated block constrains the actual run to 300 of 400 req/s", wait(lambda: summary(page).get("served") == 90000))
        price = summary(page)["cost"]
        check("pricing reports hourly and monthly costs and flags unknown prices", abs(price["monthlyUsd"] - 15.257) < 1e-8
              and abs(price["peakHourlyUsd"] - 0.0209) < 1e-8 and "n4" in price["unpriced"] and "n1" not in price["unpriced"])
        page.js("""const results = document.querySelector('.resource-cost');
          document.querySelector('.resource-settings').open = false;
          results.open = true;
          results.scrollIntoView({block:'center'});""")
        page.shot(str(ARTIFACTS / "resource-cost.png"))
        page.js("document.querySelector('.experiment').open = true;")
        click(page, "Pin baseline")
        page.js("""document.querySelector('.resource-settings').open = true;
          document.querySelector('.resource-workload').open = true;""")
        field(page, "CPU ms per request", 2)
        field(page, "Price per unit-hour", 0.03)
        check("measured CPU service time updates the preview and marks the old run stale", page.js("""
          return document.querySelector('.resource-estimate b').textContent === '200 req/s' && !!document.querySelector('.learn-stale');"""))
        click(page, "Run")
        check("after tuning, the full load is served and the custom price is used", wait(lambda: summary(page).get("served") == 120000)
              and abs(summary(page)["cost"]["monthlyUsd"] - 21.9) < 1e-8)
        page.js("document.querySelector('.experiment').open = true;")
        check("baseline comparison shows like-for-like resource costs", page.js(
            "return document.querySelector('.experiment').textContent.includes('$15.26 → $21.90');"))
        click(page, "Export report")
        exported = Path(directory) / "archboard-experiment.json"
        check("experiment report downloads", wait(exported.exists))
        payload = json.loads(exported.read_text(encoding="utf-8")) if exported.exists() else {}
        current = payload.get("current", {})
        settings = next((n.get("sim", {}) for n in current.get("diagram", {}).get("nodes", []) if n["id"] == "n3"), {})
        check("report includes inputs, effective pricing and baseline", settings.get("resource", {}).get("cpuMs") == 2
              and settings.get("hourlyUsd") == 0.03 and abs(current.get("summary", {}).get("cost", {}).get("monthlyUsd", 0) - 21.9) < 1e-8
              and payload.get("baseline", {}).get("summary", {}).get("cost", {}).get("monthlyUsd", 0) > 0)
        check("resource and price persist in the autosaved diagram", wait(lambda: page.js("""
          const sim = JSON.parse(localStorage.getItem('archboard:autosave') ?? 'null')?.nodes.find(n => n.id === 'n3')?.sim;
          return sim?.resource?.cpuMs === 2 && sim?.hourlyUsd === 0.03;""")))
        for width, height in [(1280, 720), (1366, 768), (1536, 864), (1920, 1080)]:
            page.call("Emulation.setDeviceMetricsOverride", width=width, height=height, deviceScaleFactor=1, mobile=False)
            for theme in ("light", "dark"):
                page.js(f"""const select = document.querySelector('select[aria-label=Theme]');
                  select.value = {json.dumps(theme)}; select.dispatchEvent(new Event('change', {{bubbles: true}}));""")
                check(f"resource settings fit at {width}×{height} in {theme}", page.js("""
                  const container = document.querySelector('.resource-settings');
                  return container.scrollWidth <= container.clientWidth + 1
                    && document.documentElement.scrollWidth <= innerWidth;"""))
        page.call("Emulation.setDeviceMetricsOverride", width=1366, height=768, deviceScaleFactor=1, mobile=False)
        field(page, "Instance type", "digitalocean/s-2vcpu-2gb", select=True)
        check("switching from EC2 to a Droplet clears the EC2 CPU baseline and loads DigitalOcean pricing", page.js("""
          const area = document.querySelector('.resource-settings');
          return area.querySelector('.resource-estimate b').textContent === '700 req/s'
            && area.textContent.includes('Shared CPU performance varies')
            && [...area.querySelectorAll('input[type=number]')].some(el => el.value === '0.02679')
            && [...area.querySelectorAll('input[type=number]')].some(el => el.value === '18')
            && !area.textContent.includes('sustained CPU baseline');"""))
        page.js("""document.querySelector('.resource-workload').open = false;
          document.querySelector('.resource-settings').scrollIntoView({block:'start'});""")
        page.shot(str(ARTIFACTS / "droplet-calibration.png"))
        select_block(page, "n4")
        field(page, "Instance type", "linode/g6-standard-1", select=True)
        check("Linode has its own per-block CPU capacity and regional price basis", page.js("""
          const area = document.querySelector('.resource-settings');
          return area.querySelector('.resource-estimate b').textContent === '175 req/s'
            && area.textContent.includes('Akamai Linode')
            && area.textContent.includes('regional rates vary');"""))
        click(page, "Run")
        check("mixed VPS run uses both estimates and both monthly caps", wait(lambda: summary(page).get("served") == 112500)
              and summary(page)["cost"]["monthlyUsd"] == 30 and len(summary(page)["cost"]["nodes"]) == 2)
        page.js("""const costs = document.querySelector('.resource-cost');
          document.querySelector('.resource-settings').open = false;
          costs.open = true; costs.scrollIntoView({block:'start'});""")
        check("cost breakdown shows the provider and monthly cap for each block", page.js("""
          const items = [...document.querySelectorAll('.resource-line-items li')];
          return items.length === 2 && items[0].innerText.includes('DigitalOcean')
            && items[1].innerText.includes('Akamai Linode')
            && items.every(el => el.innerText.includes('monthly cap per unit'));"""))
        page.shot(str(ARTIFACTS / "mixed-vps-cost.png"))
        check("mixed provider presets and rates stay independent in the autosaved diagram", wait(lambda: page.js("""
          const nodes = JSON.parse(localStorage.getItem('archboard:autosave') ?? 'null')?.nodes;
          const a = nodes?.find(n => n.id === 'n3'), b = nodes?.find(n => n.id === 'n4');
          return a?.sim?.resource?.profile === 'digitalocean/s-2vcpu-2gb' && a?.sim?.monthlyUsdCap === 18
            && b?.sim?.resource?.profile === 'linode/g6-standard-1' && b?.sim?.monthlyUsdCap === 12
            && a.role === 'vm' && b.role === 'vm' && a.technology === undefined && b.technology === undefined;""")))
        select_block(page, "n3")
        page.js("document.querySelector('.usage-settings').open = true;")
        field(page, "Allocated storage", 20)
        click(page, "Run")
        check("partial storage inputs are flagged and leave existing costs unchanged", wait(lambda:
            bool(summary(page).get("cost", {}).get("usage", {}).get("incomplete")))
            and summary(page)["cost"]["monthlyUsd"] == 30)
        field(page, "Storage price", 0.10)
        select_block(page, "n4")
        page.js("document.querySelector('.usage-settings').open = true;")
        field(page, "Outbound data", 1)
        field(page, "Outbound transfer price", 0.02)
        page.js("document.querySelector('.usage-settings').scrollIntoView({block:'start'});")
        page.shot(str(ARTIFACTS / "usage-cost-settings.png"))
        click(page, "Run")
        expected_gib = 175 * 730 * 3600 / (1024 ** 2)
        check("storage and transfer follow their own bases while preserving traffic", wait(lambda:
            len(summary(page).get("cost", {}).get("usage", {}).get("nodes", [])) == 2)
            and summary(page)["served"] == 112500
            and abs(summary(page)["cost"]["monthlyUsd"] - (30 + 2 + expected_gib * 0.02)) < 1e-6)
        page.js("""const costs = document.querySelector('.resource-cost');
          costs.open = true; costs.scrollIntoView({block:'start'});""")
        check("cost breakdown shows storage and transfer amounts separately", page.js("""
          const list = document.querySelector('ul[aria-label="Storage and transfer cost"]');
          return list?.innerText.includes('app-1 storage') && list?.innerText.includes('app-2 outbound')
            && list?.innerText.includes('20 GiB allocated') && list?.innerText.includes('GiB projected');"""))
        page.shot(str(ARTIFACTS / "usage-cost-breakdown.png"))
        check("usage assumptions persist on their respective blocks", wait(lambda: page.js("""
          const nodes = JSON.parse(localStorage.getItem('archboard:autosave') ?? 'null')?.nodes;
          const app1 = nodes?.find(n => n.id === 'n3')?.sim, app2 = nodes?.find(n => n.id === 'n4')?.sim;
          return app1?.usage?.storageGiB === 20 && app1.usage.storageUsdPerGiBMonth === 0.1
            && app2?.usage?.egressKiB === 1 && app2.usage.egressUsdPerGiB === 0.02;""")))
    finally:
        page.close()

(ARTIFACTS / "sim-10-resource-browser-report.json").write_text(json.dumps(checks, indent=2), encoding="utf-8")
print(f"{sum(item['pass'] for item in checks)}/{len(checks)} checks passed")
sys.exit(0 if all(item["pass"] for item in checks) else 1)
