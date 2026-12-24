import { cleanMarkup } from './clean-markup.ts';
import { PAGE_BRIDGE_SCRIPT } from './page-bridge-script.ts';

export interface PageDocument {
  // the widget's own page, which goes in the body
  readonly html: string;
  readonly inputs: unknown;

  // The address of each declared picture, by the ID that the page names it. Read from the page's own.
  readonly pictures: Readonly<Record<string, string>>;

  // the addresses that nixie.data answers
  readonly sources: readonly string[];
}

// The document of a widget's page in its frame: a script that guards and talks for it, then the page.
export function buildPageDocument(page: PageDocument): string {
  const slot = formatScriptJSON({
    inputs: page.inputs,
    pictures: page.pictures,
    sources: page.sources,
  });

  const script = PAGE_BRIDGE_SCRIPT.replace('__PAGE__', () => slot);

  return [
    '<!doctype html><html><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<style>html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; }</style>',
    `<script>${script}</script></head><body>${cleanMarkup(page.html)}</body></html>`,
  ].join('');
}

// JSON that can sit inside a script element: no closing tag and no line separator ends it early.
function formatScriptJSON(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll('<', String.raw`\u003c`)
    .replaceAll('\u2028', String.raw`\u2028`)
    .replaceAll('\u2029', String.raw`\u2029`);
}
