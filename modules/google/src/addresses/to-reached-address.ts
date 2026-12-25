import { parseAddress } from '@heynixie/place-form';
import { toSentAddress } from './to-sent-address.ts';

// The one form of an address that Google can send to, which the rules, a card and a saved copy hold, or
// null for any other text. What is sent reads back as this same form, so nothing else is reached.
export function toReachedAddress(text: string): string | null {
  const address = parseAddress(text);
  const sent = address === null ? null : toSentAddress(address);

  return sent !== null && parseAddress(sent) === address ? address : null;
}
