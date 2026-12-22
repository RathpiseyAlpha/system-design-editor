"""Check the built visitor pages and local sign-in flow; pass the local cloud service's root URL.
Use a disposable database on a test port. Screenshots and a JSON report go to artifacts/verification/.
"""
import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
from a11y_js import CANVAS_CONTRAST
from qa_look import LOOK, open_page

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4321/').rstrip('/') + '/'
OUT = ROOT / 'artifacts' / 'verification'
OUT.mkdir(parents=True, exist_ok=True)
AXE = (ROOT / 'node_modules/axe-core/axe.min.js').read_text(encoding='utf-8')
results = []
SUFFIX = f"-{LOOK}" if LOOK else ""


def check(name, ok, detail=None):
    results.append({'name': name, 'pass': bool(ok), 'detail': detail})
    print(('PASS ' if ok else 'FAIL ') + name, flush=True)


def wait(p, js):
    for _ in range(60):
        if p.js(js):
            return True
        time.sleep(.15)
    return False


def fill(p, selector, value):
    p.js("const e = document.querySelector(" + json.dumps(selector) + "); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e," + json.dumps(value) + "); e.dispatchEvent(new Event('input',{bubbles:true}));")


p = open_page(BASE, 1280, 800)
try:
    check('home renders the real diagram and working navigation', p.js("return !!document.querySelector('h1') && document.querySelectorAll('.hero-canvas [data-block]').length === 7 && [...document.querySelectorAll('a.btn')].some(a=>a.pathname.endsWith('/app/'));"))
    check('landing shows a mixed stack without global pack tabs', p.js("const t=document.querySelector('.hero-canvas').textContent; return t.includes('EC2') && t.includes('PostgreSQL') && t.includes('Valkey') && !document.querySelector('[aria-label=\"Show the diagram as\"]');"))
    p.js("document.querySelector('a.tpl[href*=static-website]').click();")
    check('a template link opens that template in the editor', wait(p, "return document.querySelector('.doc-title')?.value === 'Static website';"))
    fill(p, '.doc-title', 'Carry this diagram')
    # Click home immediately: its handler must flush the pending autosave before navigation.
    p.js("document.querySelector('a.brand').click();")
    wait(p, "return !!document.querySelector('.hero');")
    saved = p.js("return localStorage.getItem('archboard:autosave');")
    check('leaving the editor immediately preserves the last edit', saved and json.loads(saved)['title'] == 'Carry this diagram')
    p.goto(BASE + 'signin/?signin=failed')
    check('failed OAuth return explains retry without losing the diagram', p.js("return document.querySelector('[role=alert]')?.textContent.includes('Signing in did not finish');") and p.js("return localStorage.getItem('archboard:autosave');") == saved)
    p.goto(BASE + 'signin/')
    if wait(p, "return !!document.querySelector('#test-name');"):
        fill(p, '#test-name', 'Pages QA')
        p.js("document.querySelector('.local-signin').requestSubmit();")
        signed = wait(p, "return document.querySelector('.account-select')?.getAttribute('aria-label') === 'Account: Pages QA';")
        check('local test sign-in returns to the editor with the existing diagram', signed and p.js("return document.querySelector('.doc-title').value;") == 'Carry this diagram')
        check('the carried diagram is saved online through root-relative APIs', wait(p, "const r=await fetch('/api/diagrams'); const j=await r.json(); return j.diagrams?.some(d=>d.title==='Carry this diagram');"))
        p.goto(BASE)
        check('signed-in landing page shows the account and My diagrams', wait(p, "return document.querySelector('.hero-copy').textContent.includes('Pages QA');") and p.js("return !!document.querySelector('a[href*=diagrams]');"))
    else:
        check('local test account is enabled for this test service', False)
finally:
    p.close()

# The logo in the browser tab: every page names an icon that this site serves as a picture.
p = open_page(BASE, 1280, 720)
try:
    found = {}
    for path in ('', 'signin/', 'app/', 'embed/?mode=view&origin=http://localhost:9'):
        p.goto(BASE + path)
        found['/' + path.split('?')[0]] = p.js('''return Promise.all([...document.querySelectorAll('link[rel=icon]')].map(async l => {
          const r = await fetch(l.href), i = new Image(); i.src = l.href; await i.decode().catch(() => {});
          return {type: r.headers.get('content-type'), ok: r.ok && new URL(l.href).origin === location.origin && i.naturalWidth > 0};
        }));''')
    check('every page shows the logo in the browser tab', all([i['ok'] and i['type'].split(';')[0] for i in icons] == ['image/png', 'image/svg+xml'] for icons in found.values()), found)
finally:
    p.close()

# The default look (decision 62): a new visitor sees Stress lab on every page, also when the browser blocks storage, and
# any look they choose, Drafting included, is still there on the next page.
if not LOOK:
    LOOK_NOW = "return document.documentElement.dataset.look || 'drafting';"
    PATHS = ('', 'signin/', 'app/', 'embed/?mode=view&origin=http://localhost:9')
    for blocked in (False, True):
        p = open_page('about:blank', 1280, 720)
        try:
            if blocked:
                p.call('Page.addScriptToEvaluateOnNewDocument', source="Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } });")
            seen = {}
            for path in PATHS:
                p.goto(BASE + path)
                seen['/' + path.split('?')[0]] = p.js(LOOK_NOW)
            check('a new visitor sees Stress lab on every page' + (' with storage blocked' if blocked else ''), set(seen.values()) == {'stress-lab'}, seen)
            if not blocked:
                for name, look in (('Drafting', 'drafting'), ('Transit Map', 'transit-map'), ('Stress Lab', 'stress-lab')):
                    p.goto(BASE)
                    p.js("[...document.querySelectorAll('.look-col')].find(b => b.querySelector('b').textContent === " + json.dumps(name) + ").click();")
                    seen = {'chosen': p.js(LOOK_NOW)}
                    for path in PATHS:
                        p.goto(BASE + path)
                        seen['/' + path.split('?')[0]] = p.js(LOOK_NOW)
                    check(f'{name} chosen on the home page stays on every page', set(seen.values()) == {look}, seen)
        finally:
            p.close()

# The text in the two pictures (axe cannot judge text inside an SVG): readable in every look, light and dark.
p = open_page(BASE, 1280, 800)
try:
    for look in ([LOOK] if LOOK else ['drafting', 'stress-lab', 'transit-map']):
        for theme in ['light', 'dark']:
            p.js(f"localStorage.setItem('archboard:look','{look}');localStorage.setItem('archboard:theme','{theme}');")
            for path, name, least in [('', 'home', 15), ('signin/', 'signin', 4)]:
                p.goto(BASE + path)
                # The picture is inert, and an inert shape cannot be found by position, which is how its colour is read.
                m = p.js("document.querySelectorAll('[inert]').forEach(e => e.removeAttribute('inert')); document.querySelector('.demo-art').scrollIntoView({block:'center'}); await document.fonts.ready;" + CANVAS_CONTRAST)
                check(f'{name} picture in {look} {theme}: every text reaches AA contrast', m['n'] >= least and not m['bad'], m)
finally:
    p.close()

for width, height, size in [(1280, 800, 'desktop'), (390, 844, 'mobile')]:
    for theme in ['light', 'dark']:
        for path, name in [('', 'home'), ('signin/', 'signin')]:
            p = open_page(BASE + path, width, height)
            try:
                p.js(f"localStorage.setItem('archboard:theme','{theme}');")
                p.goto(BASE + path)
                metrics = p.js("const d=document.documentElement; return {overflow:d.scrollWidth>d.clientWidth, vertical:d.scrollHeight>d.clientHeight, scrollH:d.scrollHeight, clientH:d.clientHeight, missing:[...document.querySelectorAll('img')].filter(i=>!i.complete||i.naturalWidth===0).length};")
                check(f'{name} {size} {theme}: no horizontal overflow or broken images', not metrics['overflow'] and not metrics['missing'], metrics)
                if name == 'signin' and size == 'desktop':
                    check(f'{name} {size} {theme}: fits in the viewport without vertical scrolling', not metrics['vertical'], metrics)
                p.call('Runtime.evaluate', expression=AXE)
                violations = p.js("const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}}); return r.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)}));")
                check(f'{name} {size} {theme}: axe accessibility checks', not violations, violations)
                p.shot(str(OUT / f'{name}-{size}-{theme}{SUFFIX}.png'))
            finally:
                p.close()

(OUT / f'pages-report{SUFFIX}.json').write_text(json.dumps(results, indent=2), encoding='utf-8')
print(f'{sum(r["pass"] for r in results)} of {len(results)} checks passed', flush=True)
sys.exit(0 if all(r['pass'] for r in results) else 1)
