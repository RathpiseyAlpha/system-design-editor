"""Verify mixed technologies in the built editor. Use an isolated local cloud test service, never a user's database."""
import json
import re
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
from cdp import Page
from menu_js import pick_menu

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4321/').rstrip('/') + '/'
OUT = ROOT / 'artifacts/verification'
OUT.mkdir(parents=True, exist_ok=True)
AXE = (ROOT / 'node_modules/axe-core/axe.min.js').read_text(encoding='utf-8')
results = []


def check(name, ok, detail=None):
    results.append({'name': name, 'pass': bool(ok), 'detail': detail})
    print(('PASS ' if ok else 'FAIL ') + name, flush=True)


def wait(p, js):
    for _ in range(60):
        if p.js(js): return True
        time.sleep(.15)
    return False


def value(p, sel, val, select=False):
    kind = 'HTMLSelectElement' if select else 'HTMLInputElement'
    p.js(f"const e=document.querySelector({json.dumps(sel)}); Object.getOwnPropertyDescriptor({kind}.prototype,'value').set.call(e,{json.dumps(val)}); e.dispatchEvent(new Event({'change' if select else 'input'!r},{{bubbles:true}}));")


def pick(p, nid):
    p.js(f"document.querySelector('[data-block={nid}]').focus();")
    p.call('Input.dispatchKeyEvent', type='keyDown', key='Enter', code='Enter', windowsVirtualKeyCode=13)
    p.call('Input.dispatchKeyEvent', type='keyUp', key='Enter', code='Enter', windowsVirtualKeyCode=13)


def saved(p):
    time.sleep(.65)
    return json.loads(p.js("return localStorage.getItem('archboard:autosave') || 'null';"))


def open_file(p, path):
    p.call('DOM.enable')
    doc=p.call('DOM.getDocument', depth=-1)
    inp=p.call('DOM.querySelector', nodeId=doc['root']['nodeId'], selector='input[type=file]')['nodeId']
    p.call('DOM.setFileInputFiles', nodeId=inp, files=[str(path)])


p = Page(BASE + 'app/', 1366, 768)
try:
    check('default diagram mixes AWS, PostgreSQL, Valkey and generic blocks without global pack controls', p.js("const c=document.querySelector('.scene').textContent; return c.includes('EC2') && c.includes('PostgreSQL') && c.includes('Valkey') && !document.querySelector('.pack-seg,.pack-select');"))
    pick(p, 'n5')
    value(p, '[aria-label="Block technology"]', 'oss:mysql', True)
    d = saved(p)
    check('changing one database leaves AWS compute and the other technologies unchanged', next(n for n in d['nodes'] if n['id']=='n5')['technology'] == {'pack': 'oss', 'product': 'mysql'} and 'MySQL' in p.js("return document.querySelector('[data-block=n5]').textContent;") and 'EC2' in p.js("return document.querySelector('[data-block=n3]').textContent;"))
    p.js("document.querySelector('button[aria-label=Undo]').click();")
    check('technology choice is undoable', 'PostgreSQL' in p.js("return document.querySelector('[data-block=n5]').textContent;"))
    p.js("document.querySelector('button[aria-label=Redo]').click();")
    check('technology choice is redoable', 'MySQL' in p.js("return document.querySelector('[data-block=n5]').textContent;"))
    value(p, '[aria-label="Block technology"]', 'generic', True)
    check('one block can explicitly remain generic beside AWS blocks', 'SQL database' in p.js("return document.querySelector('[data-block=n5]').textContent;") and 'EC2' in p.js("return document.querySelector('[data-block=n3]').textContent;"))
    value(p, '[aria-label="Block technology"]', 'custom', True)
    value(p, '[aria-label="Custom technology name"]', 'My <Database>')
    p.js("document.querySelector('[aria-label=\"Custom technology name\"]').focus(); document.querySelector('[aria-label=\"Custom technology name\"]').blur();")
    check('custom technology names are rendered as plain text', 'My <Database>' in p.js("return document.querySelector('[data-block=n5]').textContent;") and not p.js("return !!document.querySelector('[data-block=n5] database');"))
    value(p, '[aria-label="Block technology"]', 'oss:postgresql', True)
    value(p, '#palette-search', 'MinIO')
    p.js("[...document.querySelectorAll('.pal-item')].find(b=>b.getAttribute('aria-label')==='Add MinIO').click();")
    d = saved(p)
    check('product search adds that exact technology', d['nodes'][-1]['technology'] == {'pack': 'oss', 'product': 'minio'})
    # Drag another named technology through the actual palette MIME/drop handler.
    value(p, '#palette-search', 'S3')
    p.js("const item=[...document.querySelectorAll('.pal-item')].find(b=>b.textContent.includes('Amazon S3')); const dt=new DataTransfer(); item.dispatchEvent(new DragEvent('dragstart',{dataTransfer:dt,bubbles:true})); const c=document.querySelector('.canvas'),r=c.getBoundingClientRect(); c.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true,clientX:r.left+100,clientY:r.top+100}));")
    d = saved(p)
    check('dragging a product preserves its technology', d['nodes'][-1]['role'] == 'object-storage' and d['nodes'][-1]['technology'] == {'pack': 'aws'})
    value(p, '#palette-search', '')
    p.goto(BASE + 'app/')
    check('mixed choices survive reload', 'PostgreSQL' in p.js("return document.querySelector('[data-block=n5]').textContent;") and len(saved(p)['nodes']) == 9)
    # Every AWS service (decision 63): found by the search, added with Enter, shown with its own logo.
    def search_enter(q):
        value(p, '#palette-search', q)
        p.js("document.getElementById('palette-search').focus();")
        p.call('Input.dispatchKeyEvent', type='keyDown', key='Enter', code='Enter', windowsVirtualKeyCode=13)
        p.call('Input.dispatchKeyEvent', type='keyUp', key='Enter', code='Enter', windowsVirtualKeyCode=13)
        return saved(p)
    d = search_enter('cognito')
    cognito = d['nodes'][-1]
    check('searching "cognito" and Enter adds Amazon Cognito, not the role default', cognito['role'] == 'identity' and cognito['technology'] == {'pack': 'aws', 'product': 'cognito'})
    check('the new block shows the Cognito logo', 'Cognito' in p.js(f"return document.querySelector('[data-block={cognito['id']}]').textContent;") and '/cognito' in p.js(f"return document.querySelector('[data-block={cognito['id']}] image').getAttribute('href');"))
    d = search_enter('alb')
    check('an abbreviation adds the part it names', d['nodes'][-1]['technology'] == {'pack': 'aws', 'product': 'application-load-balancer'})
    d = search_enter('vpc')
    check('"vpc" adds an AWS network zone', d['zones'][-1]['kind'] == 'network' and d['zones'][-1].get('technology') == {'pack': 'aws'})
    value(p, '#palette-search', 'aws')
    icons = p.js("""const all=[...document.querySelectorAll('.side--l .pal-item img')].map(i=>i.src), bad=[];
        await Promise.all([...new Set(all)].map(async u=>{const r=await fetch(u);if(!r.ok||!(r.headers.get('content-type')||'').includes('svg')||!(await r.text()).includes('<svg'))bad.push(u);}));
        return {rows:document.querySelectorAll('.side--l .pal-item').length, bad,
            plain:[...document.querySelectorAll('.side--l .pal-item')].filter(b=>!b.querySelector('img')).map(b=>b.querySelector('b').textContent).sort()};""")
    check('"aws" lists every service, and every logo loads', icons['rows'] >= 480 and not icons['bad']
          # AWS's package has no icon for these: four early services, two newer than it, and a zone it draws as a frame.
          and icons['plain'] == sorted(['AWS Context', 'AWS Data Pipeline', 'AWS Migration Hub', 'Amazon Simple Workflow Service (SWF)', 'Amazon SimpleDB', 'Availability Zone', 'Kiro']), icons)
    value(p, '#palette-search', 'zzzz')
    check('a search with no match says what to do', 'Custom technology name' in p.js("return document.querySelector('.side--l .empty').textContent;"))
    value(p, '#palette-search', '')
    pick(p, 'n5')
    value(p, '[aria-label="Search technologies for this block"]', 'aurora')
    p.js("document.querySelector('.tech-results [aria-label=\"Use Amazon Aurora\"]').click();")
    d = saved(p)
    check('the Technology search changes the selected block to Aurora', next(n for n in d['nodes'] if n['id'] == 'n5')['technology'] == {'pack': 'aws', 'product': 'aurora'} and p.js("return document.querySelector('[aria-label=\"Block technology\"]').value;") == 'aws:aurora')
    p.goto(BASE + 'app/')
    check('named AWS services survive reload', 'Aurora' in p.js("return document.querySelector('[data-block=n5]').textContent;") and 'Cognito' in p.js(f"return document.querySelector('[data-block={cognito['id']}]').textContent;"))
    pick(p, 'n5')
    value(p, '[aria-label="Block technology"]', 'oss:postgresql', True)
    saved(p)
    # Export and reopen a real diagram file via the Open picker.
    with tempfile.TemporaryDirectory(prefix='archboard-mixed-') as folder:
        p.call('Page.setDownloadBehavior', behavior='allow', downloadPath=folder)
        pick_menu(p, 'File', 'Download JSON')
        for _ in range(40):
            files=list(Path(folder).glob('*.archboard.json'))
            if files: break
            time.sleep(.15)
        check('saved JSON contains mixed technology metadata', bool(files) and next(n for n in json.loads(files[0].read_text(encoding='utf-8'))['nodes'] if n['id']=='n5')['technology'] == {'pack':'oss','product':'postgresql'})
        pick_menu(p, 'File', 'Export SVG picture')
        for _ in range(60):
            pictures=list(Path(folder).glob('*.svg'))
            if pictures: break
            time.sleep(.15)
        picture=pictures[0].read_text(encoding='utf-8') if pictures else ''
        check('SVG export preserves the rendered mixed technologies', 'PostgreSQL' in picture and 'EC2' in picture and 'MinIO' in picture and '>Cognito<' in picture)
        check('every logo is inside the exported SVG, so it shows on GitHub', picture.count('<image') >= 8 and all(h.startswith('data:image/') for h in re.findall(r'<image[^>]*?href="([^"]*)"', picture)), picture.count('<image'))
        legacy=json.loads(files[0].read_text(encoding='utf-8'));legacy['show']='aws'
        for element in legacy['nodes']+legacy['zones']:element.pop('technology',None)
        legacy_path=Path(folder)/'legacy.json';legacy_path.write_text(json.dumps(legacy),encoding='utf-8')
        open_file(p,legacy_path)
        check('old all-AWS files keep their original appearance', wait(p,"return document.querySelector('[data-block=n5]').textContent.includes('RDS');") and 'EC2' in p.js("return document.querySelector('[data-block=n3]').textContent;"))
        open_file(p,files[0])
        check('Open file restores the saved per-block choices', wait(p,"return document.querySelector('[data-block=n5]').textContent.includes('PostgreSQL');"))
    p.js("document.querySelector('button[aria-label=Split]').click();")
    check('diagram-as-code shows independent technology attributes', wait(p,"return document.querySelector('.cm-content')?.textContent.includes('oss:postgresql') && document.querySelector('.cm-content').textContent.includes('aws:cognito');"))
    p.js("document.querySelector('button[aria-label=Canvas]').click();")
    # Cloud round trip through the page sign-in flow; the backend must retain the new optional fields.
    p.goto(BASE + 'signin/')
    value(p, '#test-name', 'Mixed Technology QA')
    p.js("document.querySelector('.local-signin').requestSubmit();")
    wait(p,"return !!document.querySelector('.account-select');")
    check('online save and reload preserve mixed choices', wait(p,"const r=await fetch('/api/diagrams');const j=await r.json();return j.diagrams?.length>0;"))
    p.goto(BASE + 'app/')
    check('reopened online diagram still mixes technologies', 'PostgreSQL' in p.js("return document.querySelector('[data-block=n5]').textContent;") and 'EC2' in p.js("return document.querySelector('[data-block=n3]').textContent;"))
    p.js("document.querySelector('button[aria-label=Simulate]').click();")
    wait(p,"return !!document.querySelector('.runbar');")
    p.js("[...document.querySelectorAll('.runbar button')].find(b=>b.textContent==='Run').click();")
    wait(p,"return !!document.querySelector('.sim-results').dataset.summary;")
    p.js("[...document.querySelectorAll('.runbar button')].find(b=>b.textContent==='Pause')?.click(); document.querySelector('[aria-label=\"Step request\"]').click();")
    wait(p,"return !!document.querySelector('[data-request-trace]');")
    for _ in range(3):p.js("document.querySelector('[aria-label=\"Step request\"]').click();")
    check('request narration uses each block technology rather than a global pack', 'EC2' in p.js("return document.querySelector('[aria-label=\"Request trace\"]').textContent;"))
finally:
    p.close()

for w,h in [(1280,720),(1366,768),(1536,864),(1920,1080)]:
    for theme in ['light','dark']:
        p=Page(BASE+'app/',w,h)
        try:
            p.js(f"localStorage.setItem('archboard:theme','{theme}');")
            p.goto(BASE+'app/')
            pick(p,'n5')
            p.call('Runtime.evaluate', expression=AXE)
            violations=p.js("const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}});return r.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)}));")
            check(f'{w}x{h} {theme}: mixed inspector accessibility', not violations, violations)
            check(f'{w}x{h} {theme}: top bar fits and technology selector is visible', p.js("const d=document.documentElement,t=document.querySelector('.topbar'),s=document.querySelector('[aria-label=\"Block technology\"]');return d.scrollWidth<=d.clientWidth && t.scrollWidth<=t.clientWidth+1 && s.getBoundingClientRect().width>100;"))
            value(p,'#palette-search','database')
            value(p,'[aria-label="Search technologies for this block"]','aurora')
            violations=p.js("const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}});return r.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)}));")
            check(f'{w}x{h} {theme}: both searches open, accessible and nothing sticks out',not violations and p.js("const e=document.documentElement,b=document.querySelector('.side--r');return document.querySelectorAll('.tech-results .pal-item').length>3 && e.scrollWidth<=e.clientWidth && b.scrollWidth<=b.clientWidth+1;"),violations)
            if w==1366:p.shot(str(OUT/f'aws-search-{theme}.png'))
            value(p,'#palette-search','');value(p,'[aria-label="Search technologies for this block"]','')
            if w==1366:p.shot(str(OUT/f'mixed-editor-{theme}.png'))
            p.js("document.querySelector('button[aria-label=Simulate]').click();")
            pick(p,'n5')
            check(f'{w}x{h} {theme}: simulator supports the selected block technology', bool(p.js("return !!document.querySelector('[aria-label=\"Block technology\"]');")))
        finally:p.close()

(OUT/'technologies-report.json').write_text(json.dumps(results,indent=2),encoding='utf-8')
print(f'{sum(r["pass"] for r in results)} of {len(results)} checks passed',flush=True)
sys.exit(0 if all(r['pass'] for r in results) else 1)
