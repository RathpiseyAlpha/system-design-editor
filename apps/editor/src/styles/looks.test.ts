// Every look must set every colour token of design/tokens.css, in light and in dark (decision 46), so no part of the
// editor falls back to Drafting's colours by accident.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK } from '../state/store.ts';

const read = (rel: string) => readFileSync(new URL(`../../../../design/${rel}`, import.meta.url), 'utf8');
const names = (css: string) => new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
// The first :root block of tokens.css is Drafting's light palette: the colour tokens every look must set.
const colours = names(/:root\s*\{([^}]*)\}/.exec(read('tokens.css'))![1]!);

describe.each(['stress-lab', 'transit-map'])('look %s', (look) => {
  const css = read(`looks/${look}.css`);
  const block = (selector: string) => {
    const at = css.indexOf(selector);
    expect(at, selector).toBeGreaterThanOrEqual(0);
    return css.slice(at, css.indexOf('}', at));
  };
  it.each([
    ['light', `:root[data-look="${look}"] {`],
    ['dark (OS setting)', `:root[data-look="${look}"]:not([data-theme="light"]) {`],
    ['dark (chosen)', `:root[data-look="${look}"][data-theme="dark"] {`],
  ])('sets every colour token in %s', (_, selector) => {
    const set = names(block(selector));
    expect([...colours].filter((n) => !set.has(n))).toEqual([]);
  });
});

// With storage blocked, or in an embed on another site, the page itself must already show the default (decision 62).
describe('page shells', () => {
  it.each(['index.html', 'app/index.html', 'signin/index.html', 'embed/index.html'])('%s names the default look before any script runs', (page) => {
    expect(read(`../apps/editor/${page}`)).toContain(`<html lang="en" data-look="${DEFAULT_LOOK}">`);
  });
  it.each(['index.html', 'app/index.html', 'signin/index.html', 'embed/index.html'])('%s shows the logo in the browser tab', (page) => {
    const icons = [...read(`../apps/editor/${page}`).matchAll(/<link rel="icon"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
    expect(icons).toEqual(['/src/ui/icon.png', '/src/ui/icon.svg']);
  });
});
