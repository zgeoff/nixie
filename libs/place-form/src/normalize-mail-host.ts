import { domainToASCII, domainToUnicode } from 'node:url';

// The domain of an address in the one form that a rule compares, as people read it: in lower case and
// composed letters, also when it was written in the xn-- form that a request carries, and with no dot at
// its end. Text that no domain can be only takes the lower case.
export function normalizeMailHost(text: string): string {
  const lower = toLower(text).replace(/\.$/u, '');

  if (/^\[[\da-f:.]+\]$/u.test(lower)) {
    return URL.parse(`https://${lower}`)?.hostname ?? lower;
  }

  // The parser reads a % as an escape and stops at the others, so each would name another domain.
  const ascii = /[\s\p{Cc}/\\?#@%:[\]]/u.test(lower) ? '' : domainToASCII(lower);
  const host = toLower(domainToUnicode(ascii)).replace(/\.$/u, '');

  // a letter that ASCII writes as * would become a wildcard that nobody wrote
  return host === '' || host.includes('*') ? lower : host;
}

function toLower(text: string): string {
  return text.normalize('NFC').toLowerCase().normalize('NFC');
}
