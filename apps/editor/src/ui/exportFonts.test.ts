// An exported picture must carry the fonts of the look on screen: a report shows it as an <img>, which loads nothing.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CANVAS_FACES, facesFor, firstFamily } from './exportFonts.ts';

const read = (rel: string) => readFileSync(new URL(`../../../../design/${rel}`, import.meta.url), 'utf8');
const base = read('tokens.css');

describe('fonts in an exported picture', () => {
  it.each([['drafting', ''], ['stress-lab', read('looks/stress-lab.css')], ['transit-map', read('looks/transit-map.css')]])(
    'bundles every face the %s look writes on the canvas', (_, css) => {
      const token = (name: string): string => {
        const of = (text: string) => new RegExp(`${name}:\\s*([^;]+);`).exec(text)?.[1];
        const value = (of(css) ?? of(base))!;
        return value.replace(/var\((--[a-z0-9-]+)\)/g, (__, n: string) => token(n));
      };
      const font = (name: string) => {
        const [, weight, family] = /^(\d+) \S+ (.+)$/.exec(token(name))!;
        return { weight: Number(weight), family: firstFamily(family!) };
      };
      const label = firstFamily(token('--font-mono'));
      const used = [font('--t-block'), font('--t-block-sub'), { family: label, weight: 500 }, { family: label, weight: 600 }];
      for (const { family, weight } of used) {
        expect(CANVAS_FACES.some((f) => f.family === family && f.weight === weight), `${family} ${weight}`).toBe(true);
      }
    });
  it('takes each face once, the nearest weight when one is missing, and skips fonts we do not bundle', () => {
    const faces = facesFor([
      { family: '"Barlow Condensed", Barlow, sans-serif', weight: 700 },
      { family: '"Barlow Condensed", Barlow, sans-serif', weight: 800 },
      { family: 'Barlow, "Segoe UI"', weight: 500 },
      { family: 'system-ui', weight: 400 },
    ]);
    expect(faces.map((f) => `${f.family} ${f.weight}`)).toEqual(['Barlow Condensed 700', 'Barlow 500']);
  });
});
