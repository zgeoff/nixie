import { parseAddress } from '@heynixie/place-form';

// Printable ASCII alone, with an ASCII domain, because the headers of a mail go out as they are. A domain
// with other letters comes in its xn-- form. The signs / and * are left out, because no list of places
// holds an address with one, so no rule could tell whether you blocked it.
export const MAIL_ADDRESS_PATTERN =
  /^[A-Za-z0-9!#$%&'+=?^_`{|}~.-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})+$/u;

// The longest that a mail service takes.
export const MOST_ADDRESS_CHARS = 254;

// The one form of an address, which every check, card and header uses, or null for a text that is no
// address that nixie can write to.
export function toMailAddress(text: string): string | null {
  const isWritable =
    text.length <= MOST_ADDRESS_CHARS &&
    parseAddress(text) !== null &&
    MAIL_ADDRESS_PATTERN.test(text);

  if (!isWritable) {
    return null;
  }

  const address = text.toLowerCase();
  const domain = address.slice(address.lastIndexOf('@') + 1);

  // A URL parser reads some names as another, such as 1.2.3 as 1.2.0.3, and some, such as broken
  // punycode, as none. A list of places reads a domain with one.
  return URL.parse(`http://${domain}`)?.hostname === domain ? address : null;
}
