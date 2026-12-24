import { domainToUnicode } from 'node:url';

// A part of an address, such as "sam@shop.", in the form of the whole one. Its domain may be cut off, so
// it takes that form label by label: the whole of "@163" would read as the number of a host, and a
// closing dot says where a label ends.
export function normalizeAddressPart(part: string): string {
  const lower = part.trim().normalize('NFC').toLowerCase().normalize('NFC');
  const at = lower.lastIndexOf('@');

  if (at === -1) {
    return lower;
  }

  const labels = lower.slice(at + 1).split(/[.\u{3002}\u{FF0E}\u{FF61}]/u);

  return `${lower.slice(0, at)}@${labels.map((label) => normalizeLabel(label)).join('.')}`;
}

const NEXT_LABEL = '.a';

// A number alone is read as a whole host, so the label is read with another after it. One that no domain
// can hold stays as it is written, as in a whole address.
function normalizeLabel(label: string): string {
  const read = domainToUnicode(`${label}${NEXT_LABEL}`);

  return read === '' ? label : read.slice(0, -NEXT_LABEL.length);
}
