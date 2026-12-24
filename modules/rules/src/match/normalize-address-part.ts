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

// A label that is a number becomes a whole host with dots, so it keeps its own digits, in ASCII.
function normalizeLabel(label: string): string {
  const read = domainToUnicode(label);

  return read === '' || read.includes('.') ? label.normalize('NFKC') : read;
}
