// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_LOOK, LOOK_KEY, LOOKS, useEditor } from './store.ts';

afterEach(() => {
  useEditor.getState().setLook(DEFAULT_LOOK);
  localStorage.clear();
});

/** A new visit: the store as a page load builds it from what this browser has saved. */
async function visit() {
  vi.resetModules();
  delete document.documentElement.dataset.look;
  return (await import('./store.ts')).useEditor.getState().look;
}

describe('look (decisions 46 and 62)', () => {
  it('starts on Stress lab when this browser never chose', () => {
    expect(useEditor.getState().look).toBe('stress-lab');
    expect(document.documentElement.dataset.look).toBe('stress-lab');
  });
  it('switches the tokens with data-look and remembers the choice', () => {
    useEditor.getState().setLook('transit-map');
    expect(document.documentElement.dataset.look).toBe('transit-map');
    expect(localStorage.getItem(LOOK_KEY)).toBe('transit-map');
    useEditor.getState().setLook('stress-lab');
    expect(document.documentElement.dataset.look).toBe('stress-lab');
  });
  it('Drafting is the bare tokens, and is saved like any other choice', () => {
    useEditor.getState().setLook('drafting');
    expect(document.documentElement.dataset.look).toBeUndefined();
    expect(localStorage.getItem(LOOK_KEY)).toBe('drafting');
  });
  it.each(LOOKS.map((l) => l.id))('opens again on %s after it was chosen', async (id) => {
    useEditor.getState().setLook(id);
    expect(await visit()).toBe(id);
    expect(document.documentElement.dataset.look).toBe(id === 'drafting' ? undefined : id);
  });
  it('shows the default for a saved value it does not know', async () => {
    localStorage.setItem(LOOK_KEY, 'no-such-look');
    expect(await visit()).toBe(DEFAULT_LOOK);
  });
});

describe('theme', () => {
  afterEach(() => { delete document.documentElement.dataset.theme; });
  /** The theme a new visit starts from, when the page shell put `shown` on the page. */
  const start = async (shown?: string) => {
    vi.resetModules();
    if (shown) document.documentElement.dataset.theme = shown;
    return (await import('./store.ts')).useEditor.getState().theme;
  };
  it.each(['light', 'dark'])('starts from %s when the page shows it', async (theme) => {
    expect(await start(theme)).toBe(theme);
  });
  it("follows the computer in a host's frame, whatever the editor saved", async () => {
    localStorage.setItem('archboard:theme', 'light');
    expect(await start()).toBe('system');
  });
});
