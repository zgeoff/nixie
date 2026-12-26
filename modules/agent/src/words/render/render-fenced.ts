import invariant from 'tiny-invariant';

export interface FencedText {
  readonly tag: string;
  readonly attributes: Readonly<Record<string, string>>;
  readonly text: string;

  // A fresh random ID, so text written before the block can't guess it and close the block early.
  readonly fence: string;
}

// Wraps text that came from outside nixie. The random fence stops the text from closing the element
// early, so it can't pass as nixie's own words. It doesn't authenticate the element.
export function renderFenced(fenced: FencedText): string {
  invariant(!('fence' in fenced.attributes), 'fenced attributes already hold the fence');

  const attributes = Object.entries({ ...fenced.attributes, fence: fenced.fence });
  const open = `<${[fenced.tag, ...attributes.map(([name, value]) => `${name}="${escapeAttribute(value)}"`)].join(' ')}>`;
  const close = `</${fenced.tag} fence="${escapeAttribute(fenced.fence)}">`;

  invariant(!fenced.text.includes(close), 'fenced text holds its own closing tag');

  return [open, fenced.text, close].join('\n');
}

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
}
