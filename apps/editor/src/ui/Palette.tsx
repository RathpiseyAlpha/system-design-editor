import { useEffect, useMemo, useRef, useState } from 'react';
import { CATEGORIES, ROLES, roleInfo } from '@archboard/engine';
import { useEditor } from '../state/store.ts';
import { technologyChoices } from '../catalog/packs.ts';
import { CATEGORY_NAMES, searchPalette, ZONE_ITEMS, type PaletteItem, type PaletteSection } from '../catalog/search.ts';
import { ROLE_MIME } from '../canvas/Canvas.tsx';
import { Icon, ProductIcon } from './Icon.tsx';

export const PALETTE_SEARCH_ID = 'palette-search';

/** Before anything is typed: the zones and one neutral block per role. Named products come from the search. */
const START: PaletteSection[] = [
  { heading: 'Zones', items: ZONE_ITEMS },
  ...CATEGORIES.map((c) => ({
    heading: CATEGORY_NAMES[c],
    items: Object.keys(ROLES).filter((role) => role !== 'custom' && roleInfo(role).category === c)
      .map((role): PaletteItem => ({ ...technologyChoices(role)[0]!, type: 'block', role, heading: CATEGORY_NAMES[c], hint: '' })),
  })),
];
const nameOf = (item: PaletteItem) => (item.type === 'zone' ? `a ${item.name.replace(/^[A-Z](?=[a-z])/, (x) => x.toLowerCase())}` : item.shown.name);
/** What a dragged item carries; the canvas reads it in onDrop. */
const dragged = (item: PaletteItem) => (item.type === 'zone' ? `zone:${item.kind}:${item.access ?? ''}:${item.pack ?? ''}` : `technology:${item.role}:${item.key}`);

/** Ask the palette to open (on narrow screens it is a rail) and put the cursor in its search field. */
export const findService = () => window.dispatchEvent(new Event('archboard:find'));

/**
 * The services palette, grouped by category. Search reads every catalog: "s3", "minio" and "bucket" all find Object storage,
 * and every AWS service and part of one is there. The best match comes first, and Enter adds it. A click adds an item in the
 * middle of the view; dragging it onto the canvas drops it where it lands.
 */
export function Palette() {
  const add = useEditor((s) => s.add);
  const addZone = useEditor((s) => s.addZone);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // Focus the search field once the palette has rendered open (on a rail it is hidden until then). An effect, not a
  // requestAnimationFrame: animation frames do not run in a background or unfocused page.
  const [focusAsk, setFocusAsk] = useState(0);
  useEffect(() => {
    const onFind = () => { setOpen(true); setFocusAsk((n) => n + 1); };
    window.addEventListener('archboard:find', onFind);
    return () => window.removeEventListener('archboard:find', onFind);
  }, []);
  useEffect(() => { if (focusAsk) input.current?.focus(); }, [focusAsk]);
  const addItem = (item: PaletteItem) => {
    if (item.type === 'zone') addZone(item.kind, item.access, undefined, item.pack ? { pack: item.pack } : undefined);
    else add(item.role, undefined, item.technology);
    setOpen(false);
    setQ('');
  };
  const searching = q.trim() !== '';
  const sections = useMemo(() => (searching ? searchPalette(q) : START), [q, searching]);
  const first = searching ? sections[0]?.items[0] : sections[1]?.items[0];

  return (
    <aside
      className={`side side--l${open ? ' open' : ''}`}
      aria-label="Services"
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false); }}
    >
      <div className="side-head">
        <div className="search">
          <Icon name="search" />
          <input
            ref={input}
            id={PALETTE_SEARCH_ID}
            className="input"
            type="search"
            placeholder="Search technologies"
            aria-label="Search blocks or technology"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && first) addItem(first);
              if (e.key === 'Escape') { setOpen(false); (e.target as HTMLInputElement).blur(); }
            }}
          />
        </div>
        <button className="btn btn--icon search-btn" type="button" aria-label="Search blocks or technology" onClick={findService}>
          <Icon name="search" />
        </button>
      </div>
      <div className="side-body">
        {sections.length === 0 && <p className="empty">Nothing matches "{q}". Try a product name such as "postgres" or "s3". For anything else, add a block and choose Custom technology name in its details.</p>}
        {sections.map(({ heading, items }) => (
          <section key={heading} aria-label={heading}>
            <div className="cat-title"><span>{heading}</span><span>{items.length}</span></div>
            {items.map((item) => (
              <button
                key={item.type === 'zone' ? item.key : `${item.role}:${item.key}`}
                type="button"
                className="pal-item"
                title={`Add ${nameOf(item)}${item.hint ? `: ${item.hint}` : ''}`}
                aria-label={`Add ${nameOf(item)}`}
                draggable
                onDragStart={(e) => { e.dataTransfer.setData(ROLE_MIME, dragged(item)); e.dataTransfer.effectAllowed = 'copy'; }}
                onClick={() => addItem(item)}
              >
                {item.shown ? <ProductIcon s={item.shown} /> : item.type === 'zone' && <span className="ico zone-ico"><Icon name={item.icon} /></span>}
                <span className="pal-text"><b>{item.type === 'zone' ? item.name : item.shown.name}</b>{item.hint && <small>{item.hint}</small>}</span>
              </button>
            ))}
          </section>
        ))}
      </div>
    </aside>
  );
}
