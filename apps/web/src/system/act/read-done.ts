import type { ActAnswerOf, OperationName, OutputOf, ResultOf } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { P, match } from 'ts-pattern';
import type { UnfinishedResult } from '../types.ts';
import { ActionFailureError } from './action-failure-error.ts';
import { NoAnswerError } from './no-answer-error.ts';
import { SendEndingError } from './send-ending-error.ts';
import { TapEndError } from './tap-end-error.ts';
import type { PressEnd } from './types.ts';

// A send that went through carries no value, and a send still out has none yet.
export type ActionEnding<Value> =
  | { readonly kind: 'ran'; readonly value: Value }
  | { readonly kind: 'sent' }
  | { readonly kind: 'sending' }
  | { readonly kind: 'stopped' }
  | { readonly kind: 'unfinished'; readonly result: UnfinishedResult };

// How an action that nixie took ended: with its value, as a send that went through, or as a send
// still out.
export type ActDone<Value> = Extract<ActionEnding<Value>, { kind: 'ran' | 'sent' | 'sending' }>;

// The value of an action that ran. A read needs a value, so a send's ending throws, and nothing
// retries it, because a retry would send again.
export function readDone<Name extends OperationName>(
  operation: Name,
  result: ActAnswerOf<Name> | PressEnd<Name>,
): OutputOf<Name> {
  return match(pickActDone(operation, result))
    .with({ kind: 'ran' }, (ran) => ran.value)
    .with({ kind: P.union('sent', 'sending') }, (ended) => {
      throw new SendEndingError(operation, ended.kind);
    })
    .exhaustive();
}

// How an action that nixie took ended. A stop before the action began throws the same error a 503
// throws, so reads retry and the session stays; every other ending throws its result, for the page
// to say what happened, and nothing retries it on its own.
export function pickActDone<Name extends OperationName>(
  operation: Name,
  result: ActAnswerOf<Name> | PressEnd<Name>,
): ActDone<OutputOf<Name>> {
  if (result.kind === 'no-answer') {
    throw new NoAnswerError(operation);
  }

  if (
    result.kind === 'needs-tap' ||
    result.kind === 'tap-refused' ||
    result.kind === 'tap-cancelled' ||
    result.kind === 'lock-closed' ||
    result.kind === 'no-passkey'
  ) {
    throw new TapEndError(operation, result);
  }

  return match(pickActionEnding<Name>(result))
    .with({ kind: P.union('ran', 'sent', 'sending') }, (done) => done)
    .with({ kind: 'stopped' }, () => {
      throw new ORPCError('STOPPED');
    })
    .with({ kind: 'unfinished' }, (unfinished) => {
      throw new ActionFailureError(operation, unfinished.result);
    })
    .exhaustive();
}

export function pickActionEnding<Name extends OperationName>(
  result: ResultOf<Name>,
): ActionEnding<OutputOf<Name>> {
  return match<ResultOf<Name>, ActionEnding<OutputOf<Name>>>(result)
    .with({ kind: 'done' }, (ran) => ({ kind: 'ran', value: ran.value }))
    .with({ kind: 'sending' }, () => ({ kind: 'sending' }))
    .with({ kind: 'sent', outcome: { kind: 'done' } }, () => ({ kind: 'sent' }))
    .with(
      { kind: 'sent', outcome: { kind: P.union('failed', 'unknown', 'abandoned') } },
      (sent) => ({
        kind: 'unfinished',
        result: sent,
      }),
    )
    .with({ kind: 'stopped', hasBegun: false }, () => ({ kind: 'stopped' }))
    .with({ kind: 'stopped' }, () => ({
      kind: 'unfinished',
      result: { kind: 'stopped', hasBegun: true },
    }))
    .with(
      {
        kind: P.union(
          'asked',
          'denied',
          'invalid',
          'refused',
          'rejected',
          'withdrawn',
          'expired',
          'unreachable',
          'revoked',
          'failed',
        ),
      },
      (unfinished) => ({ kind: 'unfinished', result: unfinished }),
    )
    .exhaustive();
}
