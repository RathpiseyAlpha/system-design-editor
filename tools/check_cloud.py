"""Check accounts and online saving (SPEC section 8.4) in a real browser against the real cloud service.

Build the editor and the service, then start the service with test accounts, app accounts (decision 59), a sign-up code
and an empty database:
  PUBLIC_URL=http://localhost:4320/ PORT=4320 ARCHBOARD_DEV_LOGIN=1 ARCHBOARD_PASSWORDS=1 \
  ARCHBOARD_SIGNUP_CODE=check-code-2026 ARCHBOARD_DB=<new file> \
  ARCHBOARD_STATIC=apps/editor/dist node apps/cloud/dist/server.js
  ARCHBOARD_SIGNUP_CODE=check-code-2026 ARCHBOARD_DB=<the same file> python -I tools/check_cloud.py [http://localhost:4320/app/]

Give this script the same ARCHBOARD_SIGNUP_CODE as the service (none when the service has none), and the same
ARCHBOARD_DB to check the instructor's password reset (apps/cloud/dist/reset-password.js) too. Each Page is a new
browser profile: one Page is one computer, and two people in one Page share a computer.
"""
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
from qa_look import LOOK, open_page  # noqa: E402
from a11y_js import PAGE_CONTRAST  # noqa: E402
from menu_js import THEME_LABELS, pick_menu  # noqa: E402

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4320/app/"
SIGNIN = URL.split("/app/")[0] + "/signin/"
SIGNUP_CODE = os.environ.get("ARCHBOARD_SIGNUP_CODE", "")
PASS = "blue river paper lamp"
DB = os.environ.get("ARCHBOARD_DB", "")
AXE = (ROOT / "node_modules" / "axe-core" / "axe.min.js").read_text(encoding="utf-8")
ARTIFACTS = ROOT / "artifacts" / "verification"
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""))


def wait(p, cond, timeout=8.0):
    end = time.time() + timeout
    while time.time() < end:
        if p.js(cond):
            return True
        time.sleep(0.15)
    return False


def chip(p):
    return p.js("return document.querySelector('.topbar .chip')?.textContent || '';")


def pick(p, label, value):
    """Choose an option of a select (the account menu, New): the way React sees a person's choice."""
    p.js(f"""const s = document.querySelector('select[aria-label^="{label}"]');
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, {json.dumps(value)});
      s.dispatchEvent(new Event('change', {{bubbles: true}}));""")


def type_into(p, selector, text):
    p.js(f"""const i = document.querySelector({json.dumps(selector)}); i.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, {json.dumps(text)});
      i.dispatchEvent(new Event('input', {{bubbles: true}}));""")


def api(p, method, path, body=None):
    """Call the service from the page, as the signed-in person (same origin, the session cookie)."""
    b = "" if body is None else f", headers: {{'content-type': 'application/json'}}, body: JSON.stringify({json.dumps(body)})"
    return p.js(f"const r = await fetch('{path}', {{method: '{method}', credentials: 'same-origin'{b}}}); "
                "return {status: r.status, body: r.status === 204 ? null : await r.json().catch(() => null)};")


def sign_in(p, name):
    p.js("document.querySelector('.signin-btn').click();")
    wait(p, "return !!document.querySelector('#test-name');")
    type_into(p, "#test-name", name)
    p.js("document.querySelector('.local-signin').requestSubmit();")
    time.sleep(2.5)
    return wait(p, f"return document.querySelector('select[aria-label^=\"Account\"]')?.getAttribute('aria-label') === 'Account: {name}';")


def axe(p, tag):
    if not p.js("return !!window.axe;"):
        p.call("Runtime.evaluate", expression=AXE)
    r = p.js("""const r = await axe.run(document, {runOnly: {type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});
      return {bad: r.violations.map(v => ({id: v.id, where: v.nodes.slice(0,3).map(n => n.target.join(' ') + (n.any[0] ? ' | ' + n.any[0].message : ''))})),
              unsure: r.incomplete.filter(v => v.id === 'color-contrast').flatMap(v => v.nodes.filter(n => !n.target.join(' ').includes('svg')).map(n => n.target.join(' ')))};""")
    check(f"{tag}: no WCAG 2.2 AA problems found by axe", not r["bad"], json.dumps(r["bad"])[:700])
    if r["unsure"]:
        u = p.js("const SELECTORS = " + json.dumps(r["unsure"]) + ";" + PAGE_CONTRAST)
        check(f"{tag}: text axe could not decide reaches AA contrast", not u["bad"], "; ".join(u["bad"][:4]))


def fits(p):
    return p.js("""const de = document.documentElement, top = document.querySelector('.topbar');
      return {sideways: de.scrollWidth > de.clientWidth, topFits: top.scrollWidth <= top.clientWidth + 1};""")


# 1. One computer: work signed out, sign in, edit, reload, conflict, New, sign out; then a second person on it.
p = open_page(URL, 1280, 720)
try:
    p.js("localStorage.clear(); localStorage.setItem('archboard:theme','light');")
    p.goto(URL, wait=2.5)
    check("signed out: a Sign in button, and the work is kept in this browser", p.js("return !!document.querySelector('.signin-btn');") and chip(p) == "Saved", chip(p))
    m = fits(p)
    check("1280x720 signed out: the top bar fits", m["topFits"] and not m["sideways"], json.dumps(m))
    type_into(p, "input.doc-title", "Dara shop")
    time.sleep(1.0)
    check("signed-in-later work is in the browser's autosave", "Dara shop" in (p.js("return localStorage.getItem('archboard:autosave');") or ""))

    p.js("document.querySelector('.share-button').click();")
    check("guest can share", wait(p, "return !!document.querySelector('.share-panel .btn--primary:enabled');"))
    p.js("document.querySelector('.share-panel .btn--primary').click();")
    check("created a read-only link", wait(p, "return !!document.querySelector('.share-entry input');"))
    link = p.js("return document.querySelector('.share-entry input').value;")
    visitor = open_page(link, 1280, 720)
    try:
        check("reader sees the shared version", wait(visitor, "return document.querySelector('.app--shared b')?.textContent === 'Dara shop';"))
        check("view has no editor or autosave", visitor.js("return !document.querySelector('.topbar') && !localStorage.getItem('archboard:autosave');"))
        for action in ("Revoke link", "Confirm revocation"):
            p.js(f"Array.from(document.querySelectorAll('.share-entry button')).find(b => b.textContent === '{action}').click();")
        check("author revoked the link", wait(p, "return !document.querySelector('.share-entry');"))
        visitor.goto(link)
        check("revoked link is unavailable", wait(visitor, "return document.body.innerText.includes('revoked');"))
    finally:
        visitor.close()
    p.js("document.querySelector('dialog.modal button[aria-label=Close]').click();")

    ok = sign_in(p, "Dara")
    check("signing in with a test account comes back signed in, with the address cleaned", ok and "signin" not in p.js("return location.search;"), p.js("return location.href;"))
    check("the welcome message says who is signed in", "Signed in as Dara" in (p.js("return document.querySelector('.notice')?.textContent || '';") or ""))
    wait(p, "return document.querySelector('.topbar .chip')?.textContent === 'Saved online';")
    check("the chip says Saved online", chip(p) == "Saved online", chip(p))
    rows = (api(p, "GET", "/api/diagrams")["body"] or {}).get("diagrams", [])
    check("first sign-in: the diagram already here became an online diagram", [r["title"] for r in rows] == ["Dara shop"], json.dumps(rows)[:200])

    type_into(p, "input.doc-title", "Dara shop v2")
    saving = wait(p, "return document.querySelector('.topbar .chip')?.textContent.startsWith('Saving');", 3)
    wait(p, "return document.querySelector('.topbar .chip')?.textContent === 'Saved online';")
    rows = (api(p, "GET", "/api/diagrams")["body"] or {}).get("diagrams", [])
    check("an edit is saved online about a second later (Saving…, then Saved online)", saving and rows and rows[0]["title"] == "Dara shop v2" and rows[0]["version"] == 2, f"{saving}; {json.dumps(rows)[:200]}")

    # A change made just before the page closes is not lost: it is in this browser at once, and goes online on reopening.
    type_into(p, "input.doc-title", "Dara shop v3")
    p.goto(URL, wait=3.0)
    wait(p, "return document.querySelector('.topbar .chip')?.textContent === 'Saved online';")
    rows = (api(p, "GET", "/api/diagrams")["body"] or {}).get("diagrams", [])
    check("a change made right before a reload is kept and sent after it", p.js("return document.querySelector('input.doc-title').value;") == "Dara shop v3" and rows[0]["title"] == "Dara shop v3", json.dumps(rows)[:160])
    type_into(p, "input.doc-title", "Dara shop v2")
    wait(p, "return document.querySelector('.topbar .chip')?.textContent.startsWith('Saving');", 3)
    wait(p, "return document.querySelector('.topbar .chip')?.textContent === 'Saved online';")

    p.goto(URL, wait=3.0)
    check("reopened: still signed in, the same online diagram on screen",
          p.js("return document.querySelector('input.doc-title').value;") == "Dara shop v2" and chip(p) == "Saved online", chip(p))

    # My diagrams.
    pick_menu(p, "File", "My diagrams…")
    wait(p, "return document.querySelectorAll('.doc-list li').length === 1;")
    d = p.js("return {open: document.querySelector('dialog.modal')?.open, title: document.querySelector('#modal-title')?.textContent, rows: [...document.querySelectorAll('.doc-list li')].map(li => li.textContent), focus: !!document.activeElement.closest('dialog')};")
    check("Open lists the online diagrams in a dialog, the one on screen marked", d["open"] and d["title"] == "My diagrams" and "On screen" in d["rows"][0] and d["focus"], json.dumps(d))
    axe(p, "My diagrams dialog, light")
    p.call("Input.dispatchKeyEvent", type="keyDown", key="Escape", code="Escape", windowsVirtualKeyCode=27)
    p.call("Input.dispatchKeyEvent", type="keyUp", key="Escape", code="Escape", windowsVirtualKeyCode=27)
    time.sleep(0.3)
    check("Escape closes it", not p.js("return !!document.querySelector('dialog.modal');"))

    # A conflict: another tab saves first.
    doc_id = rows[0]["id"]
    cur = api(p, "GET", f"/api/diagrams/{doc_id}")["body"]
    other = dict(cur["diagram"], title="Saved in another tab")
    r = api(p, "PUT", f"/api/diagrams/{doc_id}", {"diagram": other, "base": cur["version"]})
    type_into(p, "input.doc-title", "Changed here")
    shown = wait(p, "return document.querySelector('#modal-title')?.textContent === 'This diagram changed somewhere else';", 6)
    check("a save over a newer version shows the conflict dialog, and the chip says so", shown and chip(p) == "Conflict", chip(p))
    axe(p, "conflict dialog")
    p.js("[...document.querySelectorAll('.modal-choices .btn')].find(b => b.textContent.includes('Keep this one')).click();")
    wait(p, "return document.querySelector('.topbar .chip')?.textContent === 'Saved online';")
    got = api(p, "GET", f"/api/diagrams/{doc_id}")["body"]
    check("Keep this one: this version replaces the other, knowingly", got["diagram"]["title"] == "Changed here" and got["version"] == cur["version"] + 2, json.dumps({"t": got["diagram"]["title"], "v": got["version"]}))

    pick_menu(p, "File", "Serverless API")
    time.sleep(2.0)
    rows = (api(p, "GET", "/api/diagrams")["body"] or {}).get("diagrams", [])
    check("New starts another online diagram; the first is untouched", len(rows) == 2 and any(x["title"] == "Changed here" for x in rows), json.dumps([x["title"] for x in rows]))

    # Offline: the change waits in this browser and goes when the connection returns.
    p.call("Network.enable")
    p.call("Network.emulateNetworkConditions", offline=True, latency=0, downloadThroughput=-1, uploadThroughput=-1)
    type_into(p, "input.doc-title", "Written offline")
    wait(p, "return document.querySelector('.topbar .chip')?.textContent === 'Offline';", 6)
    check("offline: the chip says Offline", chip(p) == "Offline", chip(p))
    p.call("Network.emulateNetworkConditions", offline=False, latency=0, downloadThroughput=-1, uploadThroughput=-1)
    back = wait(p, "return document.querySelector('.topbar .chip')?.textContent === 'Saved online';", 14)
    rows = (api(p, "GET", "/api/diagrams")["body"] or {}).get("diagrams", [])
    check("back online: the change is sent", back and rows[0]["title"] == "Written offline", f"{chip(p)}; {rows[0]['title'] if rows else None}")

    m = fits(p)
    check("1280x720 signed in: the top bar fits", m["topFits"] and not m["sideways"], json.dumps(m))
    axe(p, "signed in, light")
    p.shot(str(ROOT / "cloud-check-light.png"))

    # A second tab of the same browser (same origin, so this page can drive it), still signed in.
    t2 = p.tab(URL)
    check("a second tab of the same browser is signed in too", wait(t2, "return document.querySelector('.topbar .chip')?.textContent === 'Saved online';", 10))
    # Sign out on a shared computer: nothing of Dara's is left.
    pick(p, "Account", "out")
    wait(p, "return !!document.querySelector('.signin-btn');")
    # The other tab follows, and an edit there writes nothing of Dara's back into this browser.
    two = wait(t2, "return !!document.querySelector('.signin-btn');", 5)
    type_into(t2, "input.doc-title", "Typed in tab 2")
    time.sleep(2.0)
    kept = p.js("return {auto: localStorage.getItem('archboard:autosave') || '', online: localStorage.getItem('archboard:online')};")
    check("signing out in one tab signs the other tab out; its next edit keeps nothing of Dara's", two and "Dara" not in kept["auto"] and "Written offline" not in kept["auto"] and not kept["online"], json.dumps(kept)[:160])
    t2.close()
    p.js("localStorage.removeItem('archboard:autosave');")
    left = p.js("""return {autosave: localStorage.getItem('archboard:autosave'), online: localStorage.getItem('archboard:online'),
      title: document.querySelector('input.doc-title').value, undo: document.querySelector('button[aria-label=Undo]').disabled, chip: document.querySelector('.topbar .chip').textContent};""")
    check("signing out leaves nothing behind: no autosave, no link, another diagram, nothing to undo",
          not left["autosave"] and not left["online"] and "Dara" not in left["title"] and "offline" not in left["title"].lower() and left["undo"] and left["chip"] == "Saved", json.dumps(left))
    check("signed out, the service answers as no one", api(p, "GET", "/api/diagrams")["status"] == 401)

    ok = sign_in(p, "Sok")
    rows = (api(p, "GET", "/api/diagrams")["body"] or {}).get("diagrams", [])
    check("the next person on this computer gets nothing of Dara's", ok and rows == [] and "Dara" not in p.js("return document.querySelector('input.doc-title').value;"), json.dumps(rows)[:200])

    # Dark theme, signed in, the account menu.
    p.js("localStorage.setItem('archboard:theme','dark');")
    p.goto(URL, wait=3.0)
    axe(p, "signed in, dark")
    pick_menu(p, "File", "My diagrams…")
    wait(p, "return !!document.querySelector('.modal-empty, .doc-list');")
    axe(p, "My diagrams dialog, dark")
    p.shot(str(ROOT / "cloud-check-dark.png"))
    p.js("document.querySelector('dialog.modal button[aria-label=Close]').click();")

    pick(p, "Account", "delete")
    wait(p, "return document.querySelector('#modal-title')?.textContent === 'Delete your account?';")
    axe(p, "delete account dialog, dark")
    p.js("[...document.querySelectorAll('dialog.modal .btn')].find(b => b.textContent === 'Delete account').click();")
    wait(p, "return !!document.querySelector('.signin-btn');")
    me = api(p, "GET", "/api/me")["body"]
    check("Delete account signs out and the account is gone", me["user"] is None and p.js("return !!document.querySelector('.signin-btn');"))
finally:
    p.close()

# 2. Another computer: the same person finds their latest diagram.
p = open_page(URL, 1366, 768)
try:
    p.js("localStorage.clear();")
    p.goto(URL, wait=2.5)
    ok = sign_in(p, "Dara")
    check("on another computer, signing in opens the latest online diagram", ok and p.js("return document.querySelector('input.doc-title').value;") == "Written offline",
          p.js("return document.querySelector('input.doc-title').value;"))
finally:
    p.close()

# 3. Sizes: the top bar fits signed in at each supported size.
for w, h in ((1280, 720), (1366, 768), (1536, 864), (1920, 1080)):
    p = open_page(URL, w, h)
    try:
        p.js("localStorage.clear();")
        p.goto(URL, wait=2.0)
        signed = sign_in(p, "Dara")
        for theme in ("light", "dark"):
            pick_menu(p, "View", THEME_LABELS[theme])
            tag = f"{w}x{h} {LOOK or 'default'} {theme}"
            look_matches = not LOOK or p.js("return document.documentElement.dataset.look || 'drafting';") == LOOK
            m = fits(p)
            name = p.js("return Math.round(document.querySelector('input.doc-title').getBoundingClientRect().width);")
            check(f"{tag} signed in: the top bar fits with 140 px for the title", signed and look_matches and m["topFits"] and not m["sideways"] and name >= 140, json.dumps(m) + f" name {name}px")
            p.js("document.querySelector('button[aria-label=Simulate]').click();")
            time.sleep(0.4)
            m = fits(p)
            check(f"{tag} signed in, Simulate: the top bar fits", signed and m["topFits"] and not m["sideways"], json.dumps(m))
            if w == 1280 and LOOK:
                ARTIFACTS.mkdir(parents=True, exist_ok=True)
                p.shot(str(ARTIFACTS / f"signed-in-{LOOK}-{theme}.png"))
            p.js("document.querySelector('button[aria-label=Design]').click();")
    finally:
        p.close()

# 4. App accounts (decision 59): a username and a password, linking and unlinking (with test accounts standing in for
# GitHub and Google), a wrong password, the rate limit and deleting the account, in both themes at two sizes.
def account_label(p):
    return p.js("return document.querySelector('select[aria-label^=\"Account\"]')?.getAttribute('aria-label') || '';")


def open_signin(p, view="in"):
    p.goto(SIGNIN, wait=2.0)
    wait(p, "return !!document.querySelector('.auth-switch, .local-signin, .signin-unavailable');")
    if view == "up":
        p.js("[...document.querySelectorAll('.auth-switch button')].find(b => b.textContent === 'Create account').click();")
    elif view == "reset":
        p.js("[...document.querySelectorAll('.link-btn')].find(b => b.textContent.startsWith('Forgot')).click();")
    time.sleep(0.3)


def fill(p, **values):
    for key, value in values.items():
        type_into(p, f"#auth-{key}", value)


def submit_auth(p, error_wait=6.0):
    """Send the form on screen; True when it came back signed in (the editor), else the error the page shows."""
    p.js("document.querySelector('.auth-form').requestSubmit();")
    end = time.time() + error_wait
    while time.time() < end:
        if p.js("return location.pathname.startsWith('/app');") and wait(p, "return !!document.querySelector('select[aria-label^=\"Account\"]');", 8):
            return True
        err = p.js("return document.querySelector('.auth-error')?.textContent || '';")
        if err:
            return err
        time.sleep(0.15)
    return "nothing happened"


def sign_up(p, username, code=None):
    open_signin(p, "up")
    fill(p, username=username, password=PASS)
    if p.js("return !!document.querySelector('#auth-code');"):
        fill(p, code=SIGNUP_CODE if code is None else code)
    return submit_auth(p)


def password_in(p, username, password=PASS):
    open_signin(p, "in")
    fill(p, username=username, password=password)
    return submit_auth(p)


def test_in(p, name):
    """Sign in with a test account from the sign-in page; the label of the account menu that comes back."""
    open_signin(p, "in")
    type_into(p, "#test-name", name)
    p.js("document.querySelector('.local-signin').requestSubmit();")
    time.sleep(2.0)
    wait(p, "return !!document.querySelector('select[aria-label^=\"Account\"]');")
    return account_label(p)


def sign_out(p):
    pick(p, "Account", "out")
    return wait(p, "return !!document.querySelector('.signin-btn');")


def methods(p):
    pick(p, "Account", "methods")
    return wait(p, "return document.querySelector('#modal-title')?.textContent === 'Sign-in methods';")


def test_row(p):
    return p.js("""const li = [...document.querySelectorAll('.methods-list li')].find(li => li.querySelector('.methods-name')?.textContent === 'Test account');
      const b = li?.querySelector('button[aria-label="Unlink Test account"]');
      return li ? {linked: !!li.querySelector('.chip--ok'), unlink: b ? !b.disabled : null} : null;""")


def link_test(p, name):
    type_into(p, "input[aria-label='Test account name']", name)
    p.js("document.querySelector('.methods-test').requestSubmit();")
    wait(p, "return !!document.querySelector('dialog.modal .modal-done, dialog.modal .modal-error');")
    return p.js("return document.querySelector('dialog.modal .modal-done, dialog.modal .modal-error')?.textContent || '';")


def reset_code(username):
    """The instructor's reset tool, run on this computer against the service's database: the one-time code it prints."""
    r = subprocess.run(["node", "--disable-warning=ExperimentalWarning", str(ROOT / "apps" / "cloud" / "dist" / "reset-password.js"), username],
                       capture_output=True, text=True, timeout=60, env={**os.environ, "ARCHBOARD_DB": DB})
    m = re.search(r"\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b", r.stdout)
    return m.group(0) if m else None


def page_fits(p):
    return p.js("""const de = document.documentElement, card = document.querySelector('.auth-card, dialog.modal')?.getBoundingClientRect();
      return {sideways: de.scrollWidth > de.clientWidth, vertical: de.scrollHeight > de.clientHeight,
        inside: !!card && card.left >= 0 && card.right <= de.clientWidth && card.top >= 0 && card.bottom <= de.clientHeight,
        scrollH: de.scrollHeight, clientH: de.clientHeight};""")


# The password fields show only when the service says app accounts are on: here /api/me is changed to say they are off.
probe = open_page(URL, 1280, 720)
try:
    ACCOUNTS_ON = bool(((api(probe, "GET", "/api/me")["body"] or {}).get("accounts") or {}).get("passwords"))
finally:
    probe.close()
check("the service has app accounts on (start it with ARCHBOARD_PASSWORDS=1 to check them)", ACCOUNTS_ON)
p = open_page("about:blank", 1280, 720)
try:
    p.call("Page.addScriptToEvaluateOnNewDocument", source="""const f = window.fetch.bind(window);
      window.fetch = async (...a) => { const r = await f(...a); if (!String(a[0]).includes('api/me')) return r;
        const j = await r.clone().json(); j.accounts = {passwords: false, signUp: 'off'};
        return new Response(JSON.stringify(j), {status: r.status, headers: r.headers}); };""")
    open_signin(p, "in")
    off = p.js("""return {pw: !!document.querySelector('input[type=password]'), sw: !!document.querySelector('.auth-switch'), test: !!document.querySelector('#test-name'),
      keep: document.querySelector('.keep p')?.textContent || ''};""")
    check("app accounts off: no password fields or Create account on the sign-in page; test accounts still offered",
          not off["pw"] and not off["sw"] and off["test"] and "No email address or password" in off["keep"], json.dumps(off)[:200])
finally:
    p.close()

for w, h in ((1280, 720), (1920, 1080)) if ACCOUNTS_ON else ():
    for theme in ("light", "dark"):
        tag = f"{w}x{h} {theme}"
        user, test_name, solo = f"stu-{w}-{theme}", f"Linked {w} {theme}", f"Solo {w} {theme}"
        p = open_page(SIGNIN, w, h)
        try:
            p.js(f"localStorage.clear(); localStorage.setItem('archboard:theme', '{theme}');")
            open_signin(p, "in")
            mi = page_fits(p)
            check(f"{tag}: the sign-in page fits without scrolling", mi["inside"] and not mi["sideways"] and not mi["vertical"], json.dumps(mi))
            if w == 1280:
                ARTIFACTS.mkdir(parents=True, exist_ok=True)
                p.shot(str(ARTIFACTS / f"app-accounts-signin-{theme}.png"))
            open_signin(p, "up")
            shown = p.js("return {pw: !!document.querySelector('#auth-password[type=password]'), code: !!document.querySelector('#auth-code'), title: document.querySelector('h1').textContent};")
            check(f"{tag}: app accounts on: Create an account asks for a username and password (and the sign-up code when the service wants one)",
                  shown["pw"] and shown["code"] == bool(SIGNUP_CODE) and shown["title"] == "Create an account", json.dumps(shown))
            m = page_fits(p)
            check(f"{tag}: the create-account page fits without scrolling", m["inside"] and not m["sideways"] and not m["vertical"], json.dumps(m))
            axe(p, f"{tag} create-account page")
            if w == 1280:
                ARTIFACTS.mkdir(parents=True, exist_ok=True)
                p.shot(str(ARTIFACTS / f"app-accounts-signup-{theme}.png"))
            if SIGNUP_CODE:
                r = sign_up(p, user, code="not-the-code")
                check(f"{tag}: a wrong sign-up code makes no account", isinstance(r, str) and "sign-up code is not right" in r, str(r))

            # Someone with only a test account (standing in for GitHub or Google): their last way in cannot be unlinked;
            # they can add a username and password, and then they can.
            check(f"{tag}: a test-account-only person signs in", test_in(p, solo) == f"Account: {solo}", account_label(p))
            methods(p)
            row = test_row(p)
            check(f"{tag}: the last way to sign in cannot be unlinked", row == {"linked": True, "unlink": False}, json.dumps(row))
            type_into(p, "dialog.modal input[name=username]", f"solo-{w}-{theme}")
            type_into(p, "dialog.modal input[name=password]", PASS)
            p.js("document.querySelector('.methods-password').requestSubmit();")
            wait(p, "return (document.querySelector('dialog.modal .modal-done')?.textContent || '').includes('Password added');")
            row = test_row(p)
            check(f"{tag}: a test-account-only person adds a username and password; Unlink is then allowed",
                  f"solo-{w}-{theme}" in p.js("return document.querySelector('.methods-user')?.textContent || '';") and row == {"linked": True, "unlink": True}, json.dumps(row))
            p.js("document.querySelector('dialog.modal button[aria-label=Close]').click();")
            sign_out(p)

            r = sign_up(p, user)
            check(f"{tag}: sign up with a username: back in the editor, signed in as that username", r is True and account_label(p) == f"Account: {user}", f"{r}; {account_label(p)}")
            wait(p, "return document.querySelector('.topbar .chip')?.textContent === 'Saved online';")
            check(f"{tag}: the new account saves online", chip(p) == "Saved online", chip(p))

            check(f"{tag}: the account menu opens Sign-in methods", methods(p))
            row = test_row(p)
            check(f"{tag}: Sign-in methods shows the username and a test account not linked yet",
                  user in p.js("return document.querySelector('.methods-user')?.textContent || '';") and row == {"linked": False, "unlink": None}, json.dumps(row))
            axe(p, f"{tag} sign-in methods dialog")
            said = link_test(p, solo)
            check(f"{tag}: linking a test account that signs in someone else is refused", "someone else" in said and test_row(p)["linked"] is False, said)
            said = link_test(p, test_name)
            row = test_row(p)
            check(f"{tag}: link a test account (standing in for GitHub or Google): linked, and Unlink allowed with two ways in",
                  "linked" in said.lower() and row == {"linked": True, "unlink": True}, f"{said}; {json.dumps(row)}")
            m = page_fits(p)
            check(f"{tag}: the Sign-in methods dialog fits, no sideways scroll", m["inside"] and not m["sideways"], json.dumps(m))
            if w == 1280:
                p.shot(str(ARTIFACTS / f"app-accounts-methods-{theme}.png"))
            p.js("document.querySelector('dialog.modal button[aria-label=Close]').click();")

            # Coming back from GitHub or Google after linking (the provider sends the browser to app/?link=...): the
            # editor says how it went, opens Sign-in methods and cleans the address.
            for result, words in (("taken", "Not linked: that account already signs in someone else here."), ("ok", "Linked. It now signs you in to this account too.")):
                p.goto(URL + f"?link={result}", wait=0.5)
                wait(p, f"return (document.querySelector('.notice')?.textContent || '').includes({json.dumps(words)}) && !!document.querySelector('#modal-title');", 8)
                back = p.js("""return {notice: document.querySelector('.notice')?.textContent || '', dialog: document.querySelector('#modal-title')?.textContent || '',
                  search: location.search};""")
                check(f"{tag}: back from linking ({result}): the editor says so, shows Sign-in methods and cleans the address",
                      words in back["notice"] and back["dialog"] == "Sign-in methods" and "link" not in back["search"], json.dumps(back))
                p.js("document.querySelector('dialog.modal button[aria-label=Close]')?.click();")
            check(f"{tag}: sign out", sign_out(p))

            a = password_in(p, user, "not my password at all")
            b = password_in(p, f"nobody-{w}-{theme}", PASS)
            check(f"{tag}: a wrong password and an unknown username get the same message, and nobody is signed in",
                  a == b == "Wrong username or password." and "/signin" in p.js("return location.pathname;"), f"{a} | {b}")
            axe(p, f"{tag} sign-in page with an error")
            r = password_in(p, user)
            check(f"{tag}: sign in with the username and password", r is True and account_label(p) == f"Account: {user}", f"{r}; {account_label(p)}")
            sign_out(p)
            check(f"{tag}: the linked test account signs in to the same account", test_in(p, test_name) == f"Account: {user}", account_label(p))
            methods(p)
            p.js("document.querySelector('button[aria-label=\"Unlink Test account\"]').click();")
            wait(p, "return (document.querySelector('dialog.modal .modal-done')?.textContent || '').includes('unlinked');")
            row = test_row(p)
            check(f"{tag}: unlink the test account", row == {"linked": False, "unlink": None}, json.dumps(row))
            p.js("document.querySelector('dialog.modal button[aria-label=Close]').click();")

            if DB:
                # Forgot the password: the instructor's one-time code from the reset tool sets a new one.
                sign_out(p)
                code = reset_code(user)
                open_signin(p, "reset")
                mr = page_fits(p)
                check(f"{tag}: the reset-password page fits without scrolling", mr["inside"] and not mr["sideways"] and not mr["vertical"], json.dumps(mr))
                axe(p, f"{tag} reset page")
                fill(p, username=user, code="AAAA-BBBB-CCCC", password="a new river password")
                bad = submit_auth(p)
                open_signin(p, "reset")
                fill(p, username=user, code=(code or "").lower(), password="a new river password")
                ok = submit_auth(p)
                check(f"{tag}: Forgot your password: a wrong code is refused; the instructor's one-time code sets a new password and signs in",
                      code and isinstance(bad, str) and bad.startswith("That reset code is wrong") and ok is True and account_label(p) == f"Account: {user}", f"{code}; {bad}; {ok}")

            pick(p, "Account", "delete")
            wait(p, "return document.querySelector('#modal-title')?.textContent === 'Delete your account?';")
            p.js("[...document.querySelectorAll('dialog.modal .btn')].find(b => b.textContent === 'Delete account').click();")
            gone = wait(p, "return !!document.querySelector('.signin-btn');")
            me = api(p, "GET", "/api/me")["body"]
            r = password_in(p, user)
            check(f"{tag}: delete account: signed out, and the username and password sign no one in", gone and me["user"] is None and r == "Wrong username or password.", str(r))

            # Deleting the person with a password and a linked test account removes both.
            r = password_in(p, f"solo-{w}-{theme}")
            pick(p, "Account", "delete")
            wait(p, "return document.querySelector('#modal-title')?.textContent === 'Delete your account?';")
            p.js("[...document.querySelectorAll('dialog.modal .btn')].find(b => b.textContent === 'Delete account').click();")
            wait(p, "return !!document.querySelector('.signin-btn');")
            after = password_in(p, f"solo-{w}-{theme}")
            test_in(p, solo)
            fresh = (api(p, "GET", "/api/me")["body"] or {}).get("user") or {}
            check(f"{tag}: deleting an account removes its password and its linked sign-ins (the test name now makes a new account)",
                  r is True and after == "Wrong username or password." and fresh.get("username") is None and fresh.get("linked") == ["dev"], f"{r}; {after}; {json.dumps(fresh)[:160]}")
            sign_out(p)

            # Ten tries for one username, then a wait; the page says so.
            codes = [api(p, "POST", "/auth/password/sign-in", {"username": f"rate-{w}-{theme}", "password": f"guess number {i}"})["status"] for i in range(10)]
            r = password_in(p, f"rate-{w}-{theme}", "guess number 11")
            check(f"{tag}: the rate limit: ten tries for one username, then the page asks to wait", codes == [401] * 10 and isinstance(r, str) and r.startswith("Too many tries"), f"{codes}; {r}")
        finally:
            p.close()

print(f"\n{sum(results)}/{len(results)} passed")
sys.exit(0 if all(results) else 1)
