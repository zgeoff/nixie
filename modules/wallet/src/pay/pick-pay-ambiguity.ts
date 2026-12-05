import type { ComputerReply } from '@heynixie/wire/computer';
import { pickPayStatus } from './pick-pay-status';

type FilledReply = Extract<ComputerReply, { kind: 'filled' }>;

// Why nobody knows whether a submitted payment went through, or null when it did. The attempt ends
// as an unknown outcome for the user to answer, because only the bank's side says whether the money
// moved.
export function pickPayAmbiguity(
  reply: Pick<FilledReply, 'bankCheck' | 'hasCardField'>,
): string | null {
  const status = pickPayStatus(reply);

  if (status.status === 'paid') {
    return null;
  }

  return status.reason === 'bank_check_timeout'
    ? 'the bank’s check stayed open past the wait, so nobody knows whether the payment went through'
    : 'the page still asks for a card after the submit, so nobody knows whether the payment went through';
}
