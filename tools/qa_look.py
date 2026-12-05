"""Launch browser checks with an optional look applied before each page's first paint."""
import json
import os

from cdp import Page

LOOK = os.environ.get("ARCHBOARD_QA_LOOK", "")
if LOOK and LOOK not in ("drafting", "stress-lab", "transit-map"):
    raise ValueError("ARCHBOARD_QA_LOOK must name an editor look")


def open_page(url, width, height):
    if not LOOK:
        return Page(url, width, height)
    page = Page("about:blank", width, height)
    try:
        page.call("Page.addScriptToEvaluateOnNewDocument", source=(
            "try { localStorage.setItem('archboard:look', " + json.dumps(LOOK) + "); } catch {}"
        ))
        if url != "about:blank":
            page.goto(url)
        return page
    except Exception:
        page.close()
        raise
