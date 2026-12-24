import { domainToUnicode } from 'node:url';
import { normalizeHost } from './normalize-host.ts';

// An address in the one form that rules compare, so a rule and an action that write one person in two
// ways meet: lower case, composed letters, and the domain as people read it, also when it was written
// in the ASCII form that a request carries. A pattern takes the same form.
export function normalizeAddress(address: string): string {
  const lower = toLower(address);
  const at = lower.lastIndexOf('@');

  if (at === -1) {
    return lower;
  }

  const host = normalizeHost(lower.slice(at + 1));
  const domain = domainToUnicode(host);

  return `${lower.slice(0, at)}@${domain === '' ? host : toLower(domain)}`;
}

function toLower(text: string): string {
  return text.trim().normalize('NFC').toLowerCase().normalize('NFC');
}
