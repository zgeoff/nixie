import { toMailAddress } from '@heynixie/mail-text';

// The one form in which nixie keeps the address of an account. One that nixie could not write to stays
// as Google gave it, in lower case.
export function toAccountAddress(email: string): string {
  return toMailAddress(email) ?? email.toLowerCase();
}
