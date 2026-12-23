import { domainToASCII } from 'node:url';

// A host as a request carries it, so a rule and a place that write one host in two ways agree.
export function normalizeHost(host: string): string {
  const lower = host.normalize('NFC').toLowerCase().replace(/\.$/u, '');
  const ascii = /^[ -~]*$/u.test(lower) ? lower : domainToASCII(lower);

  return ascii === '' ? lower : ascii;
}
