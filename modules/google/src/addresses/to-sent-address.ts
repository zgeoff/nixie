import { domainToASCII } from 'node:url';
import { toMailAddress } from '@heynixie/mail-text';

// An address as a header or Google takes it, made from its one form: the same, with its domain in the
// ASCII form. Null for one that no header can carry, such as one with other letters before the @.
export function toSentAddress(address: string): string | null {
  const at = address.lastIndexOf('@');

  return toMailAddress(`${address.slice(0, at)}@${domainToASCII(address.slice(at + 1))}`);
}
