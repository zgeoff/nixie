import type { ActAnswerOf } from '@heynixie/contract';
import { P, match } from 'ts-pattern';
import { describeUnfinished } from '../errors/describe-request-error.ts';
import type { LockRefusal } from './types.ts';

type LockEnd =
  | { readonly kind: 'done' }

  // nixie stopped first, so the lock goes out again
  | { readonly kind: 'stopped' }
  | { readonly kind: 'refused'; readonly refusal: LockRefusal };

// What nixie's answer to a lock you pressed means for the page.
export function pickLockEnd(answer: ActAnswerOf<'devices.lock'>): LockEnd {
  return match(answer)
    .returnType<LockEnd>()
    .with({ kind: 'done' }, () => ({ kind: 'done' }))
    .with({ kind: 'stopped' }, () => ({ kind: 'stopped' }))
    .with({ kind: 'refused', refusal: { kind: 'no-passkey' } }, () => ({
      kind: 'refused',
      refusal: { kind: 'no-passkey' },
    }))
    .with({ kind: P.union('sending', 'sent', 'needs-tap', 'tap-refused') }, () => ({
      kind: 'refused',
      refusal: { kind: 'other', reason: 'nixie answered nothing it could use.' },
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
      (unfinished) => ({
        kind: 'refused',
        refusal: { kind: 'other', reason: describeUnfinished(unfinished) },
      }),
    )
    .exhaustive();
}
