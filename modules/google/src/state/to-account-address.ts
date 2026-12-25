import { parseAddress } from '@heynixie/place-form';

// The one form in which nixie keeps the address of an account. One that has none stays as Google gave
// it, in lower case.
export function toAccountAddress(email: string): string {
  return parseAddress(email) ?? email.toLowerCase();
}
