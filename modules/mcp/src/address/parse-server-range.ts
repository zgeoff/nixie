import { parseContact } from '@heynixie/kernel';

export type ParsedServerRange =
  | { readonly kind: 'parsed'; readonly within: string }
  | { readonly kind: 'invalid'; readonly reason: string };

// The first bits of each network that no server of yours is in: this machine, a link's own addresses
// and no address at all. An IPv4 address can also be written inside an IPv6 one.
const REFUSED = [
  { family: 4, bits: '01111111' },
  { family: 4, bits: '1010100111111110' },
  { family: 4, bits: '0'.repeat(32) },
  { family: 6, bits: `${'0'.repeat(127)}1` },
  { family: 6, bits: '0'.repeat(128) },
  { family: 6, bits: '1111111010' },
  { family: 6, bits: `${'0'.repeat(80)}${'1'.repeat(16)}` },
] as const;

// The one reader of a range that the user typed, which gives the range in the form that is then kept,
// shown and used.
export function parseServerRange(origin: string, text: string): ParsedServerRange {
  const contact = parseContact({ origin, within: text.trim() });
  const within = contact.kind === 'parsed' ? contact.place.within : null;

  if (within === null) {
    return { kind: 'invalid', reason: 'write one private network, such as 192.168.1.0/24' };
  }

  const range = toRangeBits(within);

  const isRefused = REFUSED.some(
    (refused) =>
      refused.family === range.family &&
      (refused.bits.startsWith(range.bits) || range.bits.startsWith(refused.bits)),
  );

  return isRefused
    ? {
        kind: 'invalid',
        reason: 'write a network that holds no address of this machine or of a single link',
      }
    : { kind: 'parsed', within };
}

interface RangeBits {
  readonly family: 4 | 6;

  // The bits that every address of the range starts with.
  readonly bits: string;
}

// The range is in its one short form.
function toRangeBits(within: string): RangeBits {
  const [address = '', prefix = ''] = within.split('/');

  if (!address.includes(':')) {
    const bits = address.split('.').map((part) => Number(part).toString(2).padStart(8, '0'));

    return { family: 4, bits: bits.join('').slice(0, Number(prefix)) };
  }

  const [head = '', tail = ''] = address.split('::');
  const before = toGroups(head);
  const after = toGroups(tail);
  const zeros = Array.from({ length: 8 - before.length - after.length }, () => '0');

  const bits = [...before, ...zeros, ...after].map((group) =>
    Number.parseInt(group, 16).toString(2).padStart(16, '0'),
  );

  return { family: 6, bits: bits.join('').slice(0, Number(prefix)) };
}

function toGroups(text: string): readonly string[] {
  return text === '' ? [] : text.split(':');
}
