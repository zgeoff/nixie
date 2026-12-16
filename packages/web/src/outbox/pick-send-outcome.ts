import { readErrorStatus } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { describeCallError } from '../errors/describe-call-error.ts';

export type SendOutcome =
  | { readonly status: 'unanswered' }
  | { readonly status: 'refused'; readonly reason: string; readonly isHeld: boolean }
  | { readonly status: 'signed-out' };

// A send that nixie never answered is safe to repeat, because the same client message ID posts
// once. A refusal stays until the owner acts, since a repeat gets the same answer.
export function pickSendOutcome(error: unknown): SendOutcome {
  if (error instanceof ORPCError && error.code === 'UNAUTHORIZED') {
    return { status: 'signed-out' };
  }

  const status = readErrorStatus(error);

  if (status === undefined || status >= 500 || status === 408 || status === 429) {
    return { status: 'unanswered' };
  }

  return {
    status: 'refused',
    reason: describeCallError(error),
    isHeld: error instanceof ORPCError && error.code === 'HELD',
  };
}
