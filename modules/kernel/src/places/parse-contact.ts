import type { Contact } from '../types.ts';
import { parseRange } from './parse-range.ts';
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

  const within = parseRange(contact.within);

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
  // A client that dials port 0 takes the scheme's usual port, which nobody judged.
  if (
    parsed === null ||
    scheme === undefined ||
    parsed.port === '0' ||
    parsed.hostname.includes('*') ||
    parsed.hostname.endsWith('.')
  ) {
    return null;
  }

  return `${scheme}://${parsed.host}`;
}
