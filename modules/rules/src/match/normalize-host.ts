import { domainToASCII } from 'node:url';

// A host as a request carries it, so a rule that writes one host in another way meets the place. Text
// that holds more than a host, such as a path or a user name, stays as it is and matches nothing,
// because a URL would drop the rest of it.
export function normalizeHost(host: string): string {
  const lower = host.normalize('NFC').toLowerCase().replace(/\.$/u, '');

  if (/^\[[\da-f:.]+\]$/u.test(lower)) {
    return URL.parse(`https://${lower}`)?.hostname ?? lower;
  }

  // Punycode mixes the letters of a label, so a * inside one would stand for other names.
  const hasOpenLabel = lower.split('.').some((label) => /\*/u.test(label) && /[^ -~]/u.test(label));
  const ascii = hasOpenLabel || /[\s\p{Cc}/\\?#@%:[\]]/u.test(lower) ? '' : domainToASCII(lower);

  // A letter that ASCII writes as * would become a wildcard that nobody wrote.
  const isWidened = ascii.split('*').length > lower.split('*').length;

  return ascii === '' || isWidened ? lower : ascii.replace(/\.$/u, '');
}
