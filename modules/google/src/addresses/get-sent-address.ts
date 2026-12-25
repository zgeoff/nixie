import { SendRefusedError } from '@heynixie/kernel';
import { toSentAddress } from './to-sent-address.ts';

// The address as an attempt sends it, made from the one form that the rules allowed. It throws a refusal
// for one that no header can carry.
export function getSentAddress(address: string): string {
  const sent = toSentAddress(address);

  if (sent === null) {
    throw new SendRefusedError('An address in it can go in no mail.', { changed: 'nothing' });
  }

  return sent;
}
