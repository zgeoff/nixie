import type { Address } from '../types.ts';
import { parseHost } from './parse-host.ts';

// A name that a mailbox can have without quotes. Everything else could hide who a message goes to: a
// space, a bracket or a quote of a display name, a second @, and a character that doesn't show.
const LOCAL_PART = /^[^\s\p{C}<>()[\]\\,;:"@/*]+$/u;

// An address in the one form nixie keeps, or null for text that is none. Its domain is read as a host
// is, so an address written in capitals, with a dot at its end, or with the domain in its own letters
// or in xn-- form is one address.
export function parseAddress(text: string): Address | null {
  const lower = text.trim().normalize('NFC').toLowerCase().normalize('NFC');
  const at = lower.indexOf('@');
  const local = lower.slice(0, at);
  const domain = parseMailHost(lower.slice(at + 1));

  return at > 0 && LOCAL_PART.test(local) && domain !== null
    ? { kind: 'address', local, host: domain }
    : null;
}

// The domain of an address, which has no port and is no IP address in brackets.
export function parseMailHost(text: string): string | null {
  return /[:[\]]/u.test(text) ? null : parseHost(text);
}
