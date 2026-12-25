import { cleanMarkup } from './clean-markup.ts';
import { formatScriptJSON } from './format-script-json.ts';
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

    // A browser may look up the host of a link before anybody follows it. Once a document turns that
    // off, nothing later in it can turn it back on.
    '<meta http-equiv="x-dns-prefetch-control" content="off">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<style>html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; }</style>',
    `<script>${script}</script></head><body>${cleanMarkup(page.html)}</body></html>`,
  ].join('');
}
