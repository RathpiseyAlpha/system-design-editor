"""Exercise both scaling policies and their canvas animations using the actual simulator."""
import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
from cdp import Page  # noqa: E402
from menu_js import LOOK_LABELS, THEME_LABELS, pick_menu  # noqa: E402

artifacts = ROOT / "artifacts" / "verification"
artifacts.mkdir(parents=True, exist_ok=True)
url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:4320/app/"
p = Page(url + "?template=three-tier&simulate=1", 1366, 768)
checks = []


def check(label, value):
    checks.append(bool(value))
    print(("PASS " if value else "FAIL ") + label, flush=True)


def wait(f):
    for _ in range(45):
        if f():
            return True
        time.sleep(0.2)
    return False


def set_value(selector, value, select=False):
    return p.js(f"""const el = document.querySelector({json.dumps(selector)});
      Object.getOwnPropertyDescriptor({'HTMLSelectElement' if select else 'HTMLInputElement'}.prototype, 'value').set.call(el, {json.dumps(str(value))});
      el.dispatchEvent(new Event({'change' if select else 'input'!r}, {{bubbles:true}}));""")


def button(text):
    p.js(f"""[...document.querySelectorAll('.runbar button')].find(el => el.textContent.trim() === {json.dumps(text)}).click();""")


def seek(t):
    set_value(".timeline input", t)
    time.sleep(0.35)


def frame():
    return p.js("""const block = document.querySelector('[data-block=n3]'), scale = document.querySelector('[data-signs=n3] [data-scaling]');
      return {
        text: scale?.textContent, size: Number(block.querySelector('[data-capacity-size]')?.dataset.capacitySize ?? 1),
        height: (block.querySelector('.scale-body > .ol') ?? block.querySelector('.ol')).getBoundingClientRect().height,
        visible: [...document.querySelectorAll('[data-replica-owner=n3]:not([data-replica-state=empty])')].map(el => ({state:el.dataset.replicaState, zone:el.dataset.replicaZone})),
        nodes: document.querySelectorAll('[data-block]').length, edges: document.querySelectorAll('[data-edge]').length,
      };""")


try:
    check("opens the simulator with the three-tier template", wait(lambda: p.js("return !!document.querySelector('.runbar') && !!document.querySelector('[data-block=n3]');")))
    p.js("document.querySelector('[data-block=n3]').focus();")
    p.call("Input.dispatchKeyEvent", type="keyDown", key="Enter", code="Enter", windowsVirtualKeyCode=13)
    p.call("Input.dispatchKeyEvent", type="keyUp", key="Enter", code="Enter", windowsVirtualKeyCode=13)
    set_value("#cap-instances", 1)
    set_value("#cap-capacity", 100)
    set_value("#cap-as", "on", select=True)
    set_value("#cap-warmup", 10)
    set_value('input[aria-label="Requests per second"]', 400)
    button("Run")
    check("horizontal run displays live scaling state", wait(lambda: p.js("return !!document.querySelector('[data-scaling=horizontal]');")))
    seek(0)
    initial = frame()
    seek(29)
    warm = frame()
    check("horizontal warm-up adds two warming replicas in the original subnet",
          "1 ready" in warm["text"] and "+2 warming" in warm["text"] and warm["visible"] == [{"state": "warming", "zone": "z3"}] * 2)
    seek(39)
    ready = frame()
    check("the same replica slots become ready after warm-up",
          "3 ready" in ready["text"] and ready["visible"] == [{"state": "ready", "zone": "z3"}] * 2)
    check("the replica animation preserves the diagram nodes and connections",
          all(s["nodes"] == initial["nodes"] and s["edges"] == initial["edges"] for s in [warm, ready]))
    check("timeline records scale-up and readiness",
          p.js("""const marks = [...document.querySelectorAll('.timeline .mark')].map(m => m.title);
            return marks.some(m => m.includes('starting 2 more instances')) && marks.some(m => m.includes('3 ready instances'));"""))
    seek(29)
    p.js("document.querySelector('.notice button')?.click();")
    p.shot(str(artifacts / "horizontal-scaling-warmup.png"))
    seek(39)
    p.shot(str(artifacts / "horizontal-scaling-ready.png"))
    seek(0)
    check("scrubbing back hides replicas", not frame()["visible"])

    set_value("#cap-scaling-mode", "vertical", select=True)
    check("switching modes preserves warm-up", p.js("return document.querySelector('#cap-warmup').value === '10';"))
    button("Run")
    check("switching to vertical mode starts a new run", wait(lambda: p.js("return !!document.querySelector('[data-scaling=vertical]');")))
    seek(0)
    small = frame()
    seek(29)
    preparing = frame()
    check("vertical upgrade waits out warm-up at the original size",
          preparing["size"] == 1 and "+2" in preparing["text"] and not preparing["visible"])
    seek(39)
    large = frame()
    check("vertical upgrade enlarges the same block without replica cubes",
          large["size"] == 3 and large["height"] > small["height"] * 1.15 and not large["visible"])
    print("Vertical initial and resized geometry:", small, large)
    check("vertical scaling preserves diagram topology", large["nodes"] == initial["nodes"] and large["edges"] == initial["edges"])
    p.shot(str(artifacts / "vertical-scaling-ready.png"))
    seek(0)
    check("scrubbing back restores the original block size", abs(frame()["height"] - small["height"]) < 1)
    p.call("Emulation.setEmulatedMedia", features=[{"name": "prefers-reduced-motion", "value": "reduce"}])
    check("resize animation respects reduced motion", p.js("return getComputedStyle(document.querySelector('.scale-body')).transitionDuration === '0s';"))
    p.js("""document.querySelector('[aria-label="Flat view"]').click();""")
    seek(39)
    check("vertical capacity state is also visible in flat view", frame()["size"] == 3 and p.js("return !!document.querySelector('[data-block=n3].flat');"))
    pick_menu(p, "View", LOOK_LABELS["transit-map"])
    pick_menu(p, "View", THEME_LABELS["light"])
    check("changing look and theme preserves the paused capacity state", wait(lambda: p.js(
        "return document.documentElement.dataset.look === 'transit-map' && document.documentElement.dataset.theme === 'light';")) and frame()["size"] == 3)
    check("the saved diagram stores scaling mode and warm-up with its original topology", wait(lambda: p.js(
        """const data = JSON.parse(localStorage.getItem('archboard:autosave') ?? 'null');
        const settings = data?.nodes.find(n => n.id === 'n3')?.sim?.autoscale;
        return data?.nodes.length === 7 && data?.edges.length === 8 && settings?.mode === 'vertical' && settings?.warmup === 10;""")))
finally:
    p.close()

print(f"{sum(checks)}/{len(checks)} checks passed")
sys.exit(0 if all(checks) else 1)
