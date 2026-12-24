import { domainToASCII } from 'node:url';

// A host as a request carries it, so a rule that writes one host in another way meets the place. Text
// that holds more than a host, such as a path or a user name, stays as it is and matches nothing,
// because a URL would drop the rest of it.
export function normalizeHost(host: string): string {
  const lower = host.normalize('NFC').toLowerCase().replace(/\.$/u, '');

  if (/^\[[\da-f:.]+\]$/u.test(lower)) {
    return URL.parse(`https://${lower}`)?.hostname ?? lower;
  }

  const ascii = /[\s\p{Cc}/\\?#@%:[\]]/u.test(lower) ? '' : domainToASCII(lower);

  return ascii === '' ? lower : ascii.replace(/\.$/u, '');
}
