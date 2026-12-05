// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { LOOK_KEY, useEditor } from './store.ts';

afterEach(() => useEditor.getState().setLook('drafting'));

describe('look (decision 46)', () => {
  it('starts on Drafting, with no data-look', () => {
    expect(useEditor.getState().look).toBe('drafting');
    expect(document.documentElement.dataset.look).toBeUndefined();
  });
  it('switches the tokens with data-look and remembers the choice', () => {
    useEditor.getState().setLook('transit-map');
    expect(document.documentElement.dataset.look).toBe('transit-map');
    expect(localStorage.getItem(LOOK_KEY)).toBe('transit-map');
    useEditor.getState().setLook('stress-lab');
    expect(document.documentElement.dataset.look).toBe('stress-lab');
  });
  it('Drafting clears both, so the bare tokens apply', () => {
    useEditor.getState().setLook('stress-lab');
    useEditor.getState().setLook('drafting');
    expect(document.documentElement.dataset.look).toBeUndefined();
    expect(localStorage.getItem(LOOK_KEY)).toBeNull();
  });
});
