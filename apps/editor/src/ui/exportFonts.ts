// The font files an exported picture carries. Each look writes its blocks and labels in its own face (decision 46), and a
// picture shown as an <img> cannot load a font from anywhere, so the faces its text really uses go inside the file.
import barlow500 from '@fontsource/barlow/files/barlow-latin-500-normal.woff2?url';
import barlow600 from '@fontsource/barlow/files/barlow-latin-600-normal.woff2?url';
import condensed700 from '@fontsource/barlow-condensed/files/barlow-condensed-latin-700-normal.woff2?url';
import mono500 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff2?url';
import mono600 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-600-normal.woff2?url';
import mono700 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2?url';
import overpass500 from '@fontsource/overpass/files/overpass-latin-500-normal.woff2?url';
import overpass600 from '@fontsource/overpass/files/overpass-latin-600-normal.woff2?url';
import overpass700 from '@fontsource/overpass/files/overpass-latin-700-normal.woff2?url';

export interface Face { family: string; weight: number; url: string }

/** Every face text on the canvas is written in: block names (--t-block), products (--t-block-sub) and labels (600 and 500). */
export const CANVAS_FACES: readonly Face[] = [
  { family: 'JetBrains Mono', weight: 500, url: mono500 },
  { family: 'JetBrains Mono', weight: 600, url: mono600 },
  { family: 'JetBrains Mono', weight: 700, url: mono700 },
  { family: 'Barlow', weight: 500, url: barlow500 },
  { family: 'Barlow', weight: 600, url: barlow600 },
  { family: 'Barlow Condensed', weight: 700, url: condensed700 },
  { family: 'Overpass', weight: 500, url: overpass500 },
  { family: 'Overpass', weight: 600, url: overpass600 },
  { family: 'Overpass', weight: 700, url: overpass700 },
];

/** The first family of a CSS font-family list, without its quotes. */
export const firstFamily = (list: string) => list.split(',')[0]!.trim().replace(/^["']|["']$/g, '');

/** The faces for these texts, once each. A weight we do not bundle takes the nearest one of its family. */
export function facesFor(used: Iterable<{ family: string; weight: number }>): Face[] {
  const out = new Set<Face>();
  for (const { family, weight } of used) {
    const own = CANVAS_FACES.filter((face) => face.family === firstFamily(family));
    if (own.length) out.add(own.reduce((a, b) => (Math.abs(b.weight - weight) < Math.abs(a.weight - weight) ? b : a)));
  }
  return [...out];
}
