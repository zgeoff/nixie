import { z } from 'zod';

const RANGE = z.union([z.cidrv4(), z.cidrv6()]);

// A network in its one short form, with no bits past its prefix, so two ways to write one range are
// the same text. Null for anything else.
export function parseRange(text: string): string | null {
  if (!RANGE.safeParse(text).success) {
    return null;
  }

  const [address = '', bits = ''] = text.split('/');
  const prefix = Number(bits);

  if (!address.includes(':')) {
    const parts = address.split('.').map(Number);

    return `${maskParts(parts, 8, prefix).join('.')}/${prefix}`;
  }

  const [head = '', tail] = toShortIPv6(address).split('::');
  const before = toGroups(head);
  const after = toGroups(tail ?? '');
  const zeros = Array.from({ length: 8 - before.length - after.length }, () => 0);
  const masked = maskParts([...before, ...zeros, ...after], 16, prefix);

  return `${toShortIPv6(masked.map((group) => group.toString(16)).join(':'))}/${prefix}`;
}

function maskParts(parts: readonly number[], width: number, prefix: number): readonly number[] {
  return parts.map((part, index) => {
    const kept = Math.min(Math.max(prefix - index * width, 0), width);
    const step = 2 ** (width - kept);

    return part - (part % step);
  });
}

function toShortIPv6(address: string): string {
  return new URL(`http://[${address}]`).hostname.slice(1, -1);
}

function toGroups(text: string): readonly number[] {
  return text === '' ? [] : text.split(':').map((group) => Number.parseInt(group, 16));
}
