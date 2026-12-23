import { z } from 'zod';
import type { Contact } from '../types.ts';
import type { ContactPlace } from './types.ts';

export type ParsedContact =
  | { readonly kind: 'parsed'; readonly place: ContactPlace }
  | { readonly kind: 'invalid'; readonly reason: string };

// A contact as every check compares it, so two ways to write one place are the same place.
export function parseContact(contact: Contact): ParsedContact {
  const written = typeof contact === 'string' ? contact : contact.origin;
  const origin = toOrigin(written);

  if (origin === null) {
    return {
      kind: 'invalid',
      reason: `${written} is not a contact: name a scheme, a host and a port, such as https://shop.example, with no path and no wildcard`,
    };
  }

  if (typeof contact === 'string') {
    return { kind: 'parsed', place: { origin, within: null } };
  }

  const within = toRange(contact.within);

  return within === null
    ? {
        kind: 'invalid',
        reason: `${contact.within} is not a range for ${origin}: name a network, such as 192.168.1.0/24`,
      }
    : { kind: 'parsed', place: { origin, within } };
}

const SCHEMES: ReadonlyMap<string, string> = new Map([
  ['https:', 'https'],
  ['wss:', 'https'],
  ['http:', 'http'],
  ['ws:', 'http'],
]);

function toOrigin(written: string): string | null {
  if (!/^[a-z]+:\/\/[^\s/?#@\\]+$/iu.test(written)) {
    return null;
  }

  const parsed = URL.parse(written);
  const scheme = parsed === null ? undefined : SCHEMES.get(parsed.protocol);

  // A host with a dot at its end is the same machine under another name, which no rule would match.
  if (
    parsed === null ||
    scheme === undefined ||
    parsed.hostname.includes('*') ||
    parsed.hostname.endsWith('.')
  ) {
    return null;
  }

  return `${scheme}://${parsed.host}`;
}

const RANGE = z.union([z.cidrv4(), z.cidrv6()]);

// An IPv6 range is written in its one short form, so two ways to write it are the same range.
function toRange(text: string): string | null {
  if (!RANGE.safeParse(text).success) {
    return null;
  }

  const [address = '', bits = ''] = text.split('/');

  return address.includes(':')
    ? `${new URL(`http://[${address}]`).hostname.slice(1, -1)}/${bits}`
    : text;
}
