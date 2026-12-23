import { domainToUnicode } from 'node:url';

// The host of an address as a lookup gets it, and with its letters outside ASCII written out. Empty
// for a text that is no address.
export function buildHostTexts(address: string): readonly string[] {
  const host = URL.parse(address)?.hostname ?? '';

  return host === '' ? [] : [host, domainToUnicode(host)];
}
