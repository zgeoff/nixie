import { parseAddress, parseHost, parseNumber } from '@heynixie/place-form';
import type { ReachedPlace } from '../types.ts';

// Reads text as the one place it names: a URL, an address, a number, or a host with an optional port.
// Null for text that names none.
export function parseReachedPlace(text: string): ReachedPlace | null {
  const address = parseAddress(text);

  if (address !== null) {
    return { kind: 'address', address };
  }

  const number = parseNumber(text);

  if (number !== null) {
    return { kind: 'number', number };
  }

  const host = parseHost(text);

  return host === null ? null : { kind: 'site', host, hasSubdomains: false };
}
