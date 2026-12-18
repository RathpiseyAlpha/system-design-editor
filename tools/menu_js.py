"""Click an item inside the editor's traditional desktop MenuBar (File, Edit, View, Arrange, Labs, Help)."""
import json

LOOK_LABELS = {"drafting": "Drafting", "stress-lab": "Stress lab", "transit-map": "Transit map"}
THEME_LABELS = {"system": "System", "light": "Light", "dark": "Dark"}


def pick_menu(page, menu_label, item_label):
    ok = page.js(f"""
      const trigger = [...document.querySelectorAll('.menu-trigger')].find(b => b.textContent.trim() === {json.dumps(menu_label)});
      if (!trigger) return 'no-menu:' + {json.dumps(menu_label)};
      if (trigger.getAttribute('aria-expanded') !== 'true') trigger.click();
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const item = [...document.querySelectorAll('.menu-dropdown [role^="menuitem"]')].find(
        el => el.querySelector('.menu-lbl')?.textContent.trim() === {json.dumps(item_label)}
      );
      if (!item) return 'no-item:' + {json.dumps(item_label)};
      item.click();
      return 'ok';
    """)
    if ok != "ok":
        raise RuntimeError(f"pick_menu({menu_label!r}, {item_label!r}) failed: {ok}")
