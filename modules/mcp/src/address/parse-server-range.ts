import { parseContact } from '@heynixie/kernel';

export type ParsedServerRange =
  | { readonly kind: 'parsed'; readonly within: string }
  | { readonly kind: 'invalid'; readonly reason: string };

// The first bits of each network that a server of yours can be in: those of a home or an office, of a
// provider that shares its addresses, and of a private IPv6 network. The rest is the internet, this
// machine and a link's own addresses.
const PRIVATE = [
  { family: 4, bits: '00001010' },
  { family: 4, bits: '101011000001' },
  { family: 4, bits: '1100000010101000' },
  { family: 4, bits: '0110010001' },
  { family: 6, bits: '1111110' },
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

  const isPrivate = PRIVATE.some(
    (network) => network.family === range.family && range.bits.startsWith(network.bits),
  );

  return isPrivate
    ? { kind: 'parsed', within }
    : {
        kind: 'invalid',
        reason: 'write a network of your own, inside 10.0.0.0/8, 172.16.0.0/12 or 192.168.0.0/16',
      };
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
