import type { ActionResult } from '@heynixie/kernel';
import type { Answer, JsonValue } from '@heynixie/script-replay';
import type { OverLimit } from '@heynixie/threads';
import { match } from 'ts-pattern';

export interface CallAnswer {
  // done, sent, or the kind of the error that the program gets.
  readonly kind: string;
  readonly answer: Answer;
}

// What the program gets for what an action became, or null while the action waits. shown is the value
// or the refusal as a program reads it.
export function toAnswer(
  result: ActionResult | OverLimit,
  shown: JsonValue,
  ownerName: string,
): CallAnswer | null {
  return match(result)
    .returnType<CallAnswer | null>()
    .with({ kind: 'done' }, () => ({ kind: 'done', answer: { ok: true, value: shown } }))
    .with({ kind: 'asked' }, { kind: 'sending' }, () => null)
    .with({ kind: 'sent' }, (sent) =>
      match(sent.outcome)
        .returnType<CallAnswer>()
        .with({ kind: 'done' }, () => ({ kind: 'sent', answer: { ok: true, value: shown } }))
        .with({ kind: 'failed' }, (failed) =>
          fail('failed', `${failed.reason}${formatMayHaveGone(failed.mayHaveGone)}`),
        )
        .with({ kind: 'abandoned' }, (abandoned) =>
          fail(
            'withdrawn',
            `it was called off before it went out${formatMayHaveGone(abandoned.mayHaveGone)}`,
          ),
        )
        .with({ kind: 'unknown' }, () =>
          fail(
            'unknown',
            'nobody knows whether it happened. Check before you do it again. A message comes if it settles',
          ),
        )
        .exhaustive(),
    )
    .with({ kind: 'refused' }, (refused) => ({
      kind: 'refused',
      answer: {
        ok: false,
        kind: 'refused',
        reason: refused.sentence ?? JSON.stringify(shown),
        refusal: shown,
      },
    }))
    .with({ kind: 'denied' }, (denied) => fail('denied', denied.reason.text))
    .with({ kind: 'rejected' }, (rejected) =>
      fail(
        'rejected',
        [`${ownerName} said no`, ...(rejected.note === undefined ? [] : [rejected.note])].join(
          ': ',
        ),
      ),
    )
    .with({ kind: 'withdrawn' }, () => fail('withdrawn', 'the question about it was withdrawn'))
    .with({ kind: 'expired' }, () =>
      fail('expired', 'nobody answered the question about it in time'),
    )
    .with({ kind: 'failed' }, (failed) => fail('failed', failed.reason))
    .with({ kind: 'invalid' }, (invalid) => fail('invalid', formatIssues(invalid.issues)))
    .with({ kind: 'unreachable' }, () => fail('unreachable', 'this script may not use it now'))
    .with({ kind: 'over-limit' }, (over) =>
      fail('over-limit', `this work may use it ${String(over.max)} times, and has`),
    )
    .with({ kind: 'diverged' }, () => fail('failed', 'other input came under the same call'))
    .with({ kind: 'revoked' }, { kind: 'stopped' }, () => null)
    .exhaustive();
}

function fail(kind: string, reason: string): CallAnswer {
  return { kind, answer: { ok: false, kind, reason } };
}

function formatMayHaveGone(mayHaveGone: true | undefined): string {
  return mayHaveGone === true ? ', and an earlier try may have gone out' : '';
}

function formatIssues(
  issues: readonly { readonly path: readonly (string | number)[]; readonly message: string }[],
): string {
  return issues
    .map(
      (issue) =>
        `${issue.path.length === 0 ? 'the input' : issue.path.join('.')}: ${issue.message}`,
    )
    .join('; ');
}
