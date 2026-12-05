import type { ComputerReply } from '@heynixie/wire/computer';

export type PayStatus =
  | { readonly status: 'paid' }
  | {
      readonly status: 'unknown';
      readonly reason: 'bank_check_timeout' | 'bank_check_unclear';
    };

type FilledReply = Extract<ComputerReply, { kind: 'filled' }>;

// What the page says of a payment after the submit. The payment is paid only when the page holds no
// card field and no bank check. A check that stayed past the wait, or a page that still asks for a
// card, leaves the user to tell from the bank whether the money moved.
export function pickPayStatus(reply: Pick<FilledReply, 'bankCheck' | 'hasCardField'>): PayStatus {
  if (reply.bankCheck === 'timeout') {
    return { status: 'unknown', reason: 'bank_check_timeout' };
  }

  return reply.hasCardField
    ? { status: 'unknown', reason: 'bank_check_unclear' }
    : { status: 'paid' };
}
