// Traditional desktop menu bar (decision 58): File, Edit, View, Arrange, Labs, Help.
// Uses standard WAI-ARIA menubar/menu roles with full keyboard navigation (Arrow keys, Home/End, Escape, Tab-out),
// hover-to-switch when open, and click-outside dismissal. All styling comes from the shared 3-Look design tokens.
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Icon } from './Icon.tsx';

export type MenuEntry =
  | { kind: 'sep'; id: string }
  | { kind: 'label'; id: string; text: string }
  | {
      kind: 'item';
      id: string;
      label: string;
      shortcut?: string;
      disabled?: boolean;
      checked?: boolean;
      href?: string;
      onSelect?: () => void;
    };

export interface MenuGroup {
  id: string;
  label: string;
  items: MenuEntry[];
}

export function MenuBar({ menus }: { menus: MenuGroup[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openId) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setOpenId(null);
    };
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        const prev = openId;
        setOpenId(null);
        triggerRefs.current[prev]?.focus();
      }
    };
    const onFocusIn = (e: FocusEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setOpenId(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [openId]);

  const focusMenuItem = (which: 'first' | 'last') => {
    requestAnimationFrame(() => {
      const items = [...(panelRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled]), [role="menuitemradio"]:not([disabled])') ?? [])];
      if (!items.length) return;
      (which === 'first' ? items[0] : items[items.length - 1])?.focus();
    });
  };

  const stepTop = (index: number, delta: number, openNext: boolean) => {
    const next = menus[(index + delta + menus.length) % menus.length]!;
    if (openNext) setOpenId(next.id);
    triggerRefs.current[next.id]?.focus();
  };

  const onTriggerKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>, index: number, id: string) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      stepTop(index, 1, openId !== null);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepTop(index, -1, openId !== null);
    } else if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setOpenId(id);
      focusMenuItem('first');
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setOpenId(id);
      focusMenuItem('last');
    }
  };

  const onPanelKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>, index: number) => {
    const items = [...(panelRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled]), [role="menuitemradio"]:not([disabled])') ?? [])];
    const current = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(current + 1 + items.length) % items.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(current - 1 + items.length) % items.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1]?.focus();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      stepTop(index, 1, true);
      focusMenuItem('first');
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepTop(index, -1, true);
      focusMenuItem('first');
    } else if (e.key === 'Tab') {
      setOpenId(null);
    }
  };

  return (
    <div className="menubar" role="menubar" aria-label="Editor menu" ref={barRef}>
      {menus.map((menu, index) => {
        const isOpen = openId === menu.id;
        return (
          <div className="menu-slot" role="none" key={menu.id}>
            <button
              ref={(el) => { triggerRefs.current[menu.id] = el; }}
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={isOpen}
              className={`menu-trigger${isOpen ? ' is-open' : ''}`}
              onClick={() => setOpenId(isOpen ? null : menu.id)}
              onMouseEnter={() => { if (openId && openId !== menu.id) setOpenId(menu.id); }}
              onKeyDown={(e) => onTriggerKeyDown(e, index, menu.id)}
            >
              {menu.label}
            </button>
            {isOpen && (
              <div
                ref={panelRef}
                className="menu-dropdown"
                role="menu"
                aria-label={menu.label}
                onKeyDown={(e) => onPanelKeyDown(e, index)}
              >
                {menu.items.map((entry) => {
                  if (entry.kind === 'sep') return <div key={entry.id} className="menu-sep" role="separator" />;
                  if (entry.kind === 'label') {
                    return (
                      <div key={entry.id} className="menu-heading" role="presentation">
                        {entry.text}
                      </div>
                    );
                  }
                  const isRadio = entry.checked !== undefined;
                  if (entry.href) {
                    return (
                      <a
                        key={entry.id}
                        className="menu-item"
                        role="menuitem"
                        href={entry.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => setOpenId(null)}
                      >
                        <span className="menu-check" aria-hidden="true" />
                        <span className="menu-lbl">{entry.label}</span>
                        {entry.shortcut && <span className="menu-key">{entry.shortcut}</span>}
                      </a>
                    );
                  }
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      className="menu-item"
                      role={isRadio ? 'menuitemradio' : 'menuitem'}
                      aria-checked={isRadio ? entry.checked : undefined}
                      disabled={entry.disabled}
                      onClick={() => {
                        setOpenId(null);
                        entry.onSelect?.();
                      }}
                    >
                      <span className="menu-check" aria-hidden="true">
                        {entry.checked ? <Icon name="check" /> : null}
                      </span>
                      <span className="menu-lbl">{entry.label}</span>
                      {entry.shortcut && <span className="menu-key">{entry.shortcut}</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
