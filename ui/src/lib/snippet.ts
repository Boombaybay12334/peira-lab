export interface Part { text: string; mark: boolean }

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", "#x27": "'", apos: "'", nbsp: " " };
const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|#39|#x27|apos|nbsp);/g, (_, k: string) => ENTITIES[k]!);

/**
 * Splits snippet_html into plain and marked runs. Only a bare <mark> is honoured; every other
 * tag stays as literal text, which React then escapes. Nothing is ever set as HTML.
 */
export function snippetParts(html: string): Part[] {
  const parts: Part[] = [];
  let mark = false;
  for (const piece of html.split(/(<\/?mark>)/i)) {
    if (/^<mark>$/i.test(piece)) mark = true;
    else if (/^<\/mark>$/i.test(piece)) mark = false;
    else if (piece) parts.push({ text: decode(piece), mark });
  }
  return parts;
}
