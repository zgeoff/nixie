import { ORPCError } from '@orpc/client';
import { P, match } from 'ts-pattern';
import { ActionFailureError } from '../act/action-failure-error.ts';
import { isUnanswered } from '../act/is-unanswered.ts';
import { SendEndingError } from '../act/send-ending-error.ts';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { FORGOTTEN_REASON, LOST_REASONS } from './constants.ts';

export type SendOutcome =
  | { readonly status: 'unanswered' }

  // The posting action was forgotten, so the browser drops the pending message.
  | { readonly status: 'forgotten' }
  | { readonly status: 'refused'; readonly reason: string; readonly isHeld: boolean }
  | { readonly status: 'unknown'; readonly reason: string }
  | { readonly status: 'signed-out' };

// A send that nixie never answered is safe to repeat, because the same key posts once. An action
// that ended without posting stays until the owner acts. A send that may have posted, or did,
// never repeats on its own.
export function pickSendOutcome(error: unknown): SendOutcome {
  if (isFailedAs(error, [FORGOTTEN_REASON])) {
    return { status: 'forgotten' };
  }

  if (isMaybePosted(error)) {
    return { status: 'unknown', reason: describeRequestError(error) };
  }

  if (error instanceof ActionFailureError) {
    return {
      status: 'refused',
      reason: describeRequestError(error),
      isHeld: error.result.kind === 'asked',
    };
  }

  if (error instanceof ORPCError && error.code === 'UNAUTHORIZED') {
    return { status: 'signed-out' };
  }

  // A lock may have kept the answer of a posted one. Under its ID the message goes out again once the
  // browser is open, and posts once.
  const isLocked = error instanceof ORPCError && error.code === 'SESSION_LOCKED';

  if (isLocked || isUnanswered(error)) {
    return { status: 'unanswered' };
  }

  return { status: 'refused', reason: describeRequestError(error), isHeld: false };
}

function isFailedAs(error: unknown, reasons: readonly string[]): boolean {
  return (
    error instanceof ActionFailureError &&
    error.result.kind === 'failed' &&
    reasons.includes(error.result.reason)
  );
}

function isMaybePosted(error: unknown): boolean {
  if (error instanceof SendEndingError || isFailedAs(error, LOST_REASONS)) {
    return true;
  }

  if (!(error instanceof ActionFailureError)) {
    return false;
  }

  return match(error.result)
    .with({ kind: 'stopped' }, () => true)
    .with({ kind: 'sent', outcome: { kind: 'unknown' } }, () => true)
    .with({ kind: 'sent', outcome: { mayHaveGone: true } }, () => true)
    .with(
      { kind: 'sent' },
      { kind: P.union('refused', 'denied', 'rejected', 'asked', 'withdrawn', 'expired') },
      { kind: P.union('invalid', 'unreachable', 'revoked', 'failed') },
      () => false,
    )
    .exhaustive();
}
