// An SVG picture that carries its diagram (decision 59): the exported SVG shows the diagram anywhere a picture shows
// (a README on a code host, a Markdown preview, a browser) and holds the diagram file itself in a <metadata> element,
// so the same file opens again in the editor. Pure string functions, no DOM: the browser, Node and tests share them.
import { LIMITS, parseDiagramText, serializeDiagram, type Diagram, type ParseResult } from './format.ts';

/** The id of the <metadata> element that holds the diagram. */
export const SVG_DIAGRAM_ID = 'archboard-diagram';
/** An SVG file is scanned for its diagram only up to this size (embedded fonts and icons make pictures larger than diagrams). */
export const SVG_FILE_BYTES = 8 * 1024 * 1024;

const escapeText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function unescapeText(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|lt|gt|amp|quot|apos);/g, (_, ref: string) => {
    if (ref === 'lt') return '<';
    if (ref === 'gt') return '>';
    if (ref === 'amp') return '&';
    if (ref === 'quot') return '"';
    if (ref === 'apos') return "'";
    const code = ref[1] === 'x' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

/** Put the diagram's file text into an SVG document (as escaped text, right after the root start tag). */
export function embedDiagramInSvg(svgText: string, diagram: Diagram): string {
  const start = svgText.search(/<svg[\s>]/);
  const end = start < 0 ? -1 : svgText.indexOf('>', start);
  if (end < 0) throw new Error('The picture has no <svg> element.');
  const meta = `<metadata id="${SVG_DIAGRAM_ID}" data-format="archboard">${escapeText(serializeDiagram(diagram))}</metadata>`;
  // A self-closing root (<svg/>) has nothing to show; it still gets the diagram, inside a proper element.
  if (svgText[end - 1] === '/') return `${svgText.slice(0, end - 1)}>${meta}</svg>${svgText.slice(end + 1)}`;
  return svgText.slice(0, end + 1) + meta + svgText.slice(end + 1);
}

/** The diagram file text inside an SVG document, or null when the SVG carries none. */
export function diagramTextFromSvg(svgText: string): string | null {
  // The body is escaped text (no "<" in it) or CDATA, which may hold "</metadata>" in a label.
  const m = new RegExp(`<metadata\\b[^>]*\\bid\\s*=\\s*["']${SVG_DIAGRAM_ID}["'][^>]*>(\\s*<!\\[CDATA\\[[\\s\\S]*?\\]\\]>\\s*|[^<]*)</metadata>`).exec(svgText);
  if (!m) return null;
  // A drawing program may rewrite the text as CDATA; both forms hold the same file.
  const cdata = /^\s*<!\[CDATA\[([\s\S]*)\]\]>\s*$/.exec(m[1]!);
  // A writer splits CDATA around a "]]>" in the text: join the sections again.
  return cdata ? cdata[1]!.split(']]><![CDATA[').join('') : unescapeText(m[1]!);
}

/** Does this text look like an SVG (or other XML) document rather than a JSON file? */
export const looksLikeSvg = (text: string) => /^\uFEFF?\s*</.test(text);

/**
 * Read a diagram from a file the person opened: a diagram JSON file, or an SVG exported by the editor. The SVG is
 * size-checked before it is scanned, and the diagram inside goes through the same schema and limits as any file.
 */
export function parseDiagramFile(text: string): ParseResult {
  if (!looksLikeSvg(text)) return parseDiagramText(text);
  if (new TextEncoder().encode(text).length > SVG_FILE_BYTES) return { ok: false, errors: [`The picture is larger than ${SVG_FILE_BYTES / 1024 / 1024} MB.`] };
  const inner = diagramTextFromSvg(text);
  if (inner === null) {
    return { ok: false, errors: ['This SVG is a picture only: it has no diagram inside. An SVG exported from this editor (File, Export SVG picture) opens again.'] };
  }
  if (new TextEncoder().encode(inner).length > LIMITS.bytes) return { ok: false, errors: [`The diagram inside the picture is larger than ${LIMITS.bytes / 1024} KB.`] };
  return parseDiagramText(inner);
}
