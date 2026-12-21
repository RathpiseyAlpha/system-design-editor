import { describe, expect, it } from 'vitest';
import { LIMITS, serializeDiagram } from './format.ts';
import { fromTemplate } from './templates.ts';
import { SVG_FILE_BYTES, diagramTextFromSvg, embedDiagramInSvg, looksLikeSvg, parseDiagramFile } from './svgfile.ts';

const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" width="10" height="10"><style>text{fill:#000}</style><rect width="10" height="10"/></svg>';

const hostile = () => {
  const d = fromTemplate('three-tier');
  d.title = 'Shop <b>&</b> "quotes" \u0027apos\u0027';
  d.nodes[0]!.label = ']]> </metadata> <script>x</script>';
  d.nodes[1]!.label = 'ហាងអនឡាញ & café';
  d.notes = '# Notes\n\n<img src=x onerror=alert(1)> &amp; &lt;';
  return d;
};

describe('an SVG picture that carries its diagram', () => {
  it('round-trips the exact file text, whatever the labels hold', () => {
    const d = hostile();
    const svg = embedDiagramInSvg(PICTURE, d);
    expect(diagramTextFromSvg(svg)).toBe(serializeDiagram(d));
    const r = parseDiagramFile(svg);
    expect(r.ok).toBe(true);
    if (r.ok) expect(serializeDiagram(r.diagram)).toBe(serializeDiagram(d));
  });

  it('keeps the picture itself unchanged and puts nothing raw in the markup', () => {
    const svg = embedDiagramInSvg(PICTURE, hostile());
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" width="10" height="10"><metadata id="archboard-diagram"')).toBe(true);
    expect(svg.endsWith('<style>text{fill:#000}</style><rect width="10" height="10"/></svg>')).toBe(true);
    const inside = svg.slice(svg.indexOf('<metadata'), svg.indexOf('</metadata>'));
    expect(inside).not.toContain('<script');
    expect(inside).not.toContain(']]>');
    expect((svg.match(/<\/metadata>/g) ?? []).length).toBe(1);
  });

  it('reads the diagram when a drawing program rewrote it as CDATA', () => {
    const text = serializeDiagram(fromTemplate('three-tier'));
    const svg = `<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"><metadata data-format="archboard" id='archboard-diagram'>\n<![CDATA[${text}]]>\n</metadata></svg>`;
    expect(diagramTextFromSvg(svg)).toBe(text);
    expect(parseDiagramFile(svg).ok).toBe(true);
  });

  it('reads CDATA that a writer split around a "]]>" and that holds "</metadata>" in a label', () => {
    const text = serializeDiagram(hostile());
    const split = text.split(']]>').join(']]]]><![CDATA[>');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><metadata id="archboard-diagram">\n<![CDATA[${split}]]>\n</metadata><rect/></svg>`;
    expect(diagramTextFromSvg(svg)).toBe(text);
  });

  it('decodes numeric character references', () => {
    const svg = '<svg><metadata id="archboard-diagram">&#123;&#x22;a&#x22;:1&#125;</metadata></svg>';
    expect(diagramTextFromSvg(svg)).toBe('{"a":1}');
  });

  it('handles a self-closing root element', () => {
    const svg = embedDiagramInSvg('<svg xmlns="http://www.w3.org/2000/svg"/>', fromTemplate('three-tier'));
    expect(svg.endsWith('</metadata></svg>')).toBe(true);
    expect(parseDiagramFile(svg).ok).toBe(true);
  });

  it('tells a picture-only SVG apart, with a message that says how to get one that opens', () => {
    const r = parseDiagramFile(PICTURE);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toMatch(/picture only/);
  });

  it('still opens JSON files, BOM and all', () => {
    const text = serializeDiagram(fromTemplate('three-tier'));
    expect(looksLikeSvg(text)).toBe(false);
    expect(parseDiagramFile(text).ok).toBe(true);
    expect(looksLikeSvg('\uFEFF  <svg/>')).toBe(true);
  });

  it('applies the file limits to the diagram inside, and a size cap to the picture', () => {
    const huge = `<svg><metadata id="archboard-diagram">${'x'.repeat(LIMITS.bytes + 10)}</metadata></svg>`;
    const r1 = parseDiagramFile(huge);
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.errors[0]).toMatch(/KB/);
    const r2 = parseDiagramFile(`<svg>${' '.repeat(SVG_FILE_BYTES)}</svg>`);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.errors[0]).toMatch(/MB/);
    const r3 = parseDiagramFile('<svg><metadata id="archboard-diagram">{"format":"archboard","version":1,"title":"x","nodes":[{"id":"n1","role":"no-such-role","label":"a","x":0,"y":0}],"zones":[],"edges":[]}</metadata></svg>');
    expect(r3.ok).toBe(false);
  });

  it('refuses text with no svg element', () => {
    expect(() => embedDiagramInSvg('<html></html>', fromTemplate('three-tier'))).toThrow();
  });
});
