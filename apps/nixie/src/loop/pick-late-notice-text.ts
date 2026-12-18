import type { LateNotice } from '@heynixie/kernel';
import { match } from 'ts-pattern';

// The words a thread reads; a result the regular tools word as they would at once; or a wait for an
// action that has not settled, which the outbox offers again.
export type LateNoticeText =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'result' }
  | { readonly kind: 'wait'; readonly reason: string };

export interface LateNoticeWords {
  readonly ownerName: string | null;
  readonly formatTime: (atMs: number) => string;
}

const WAIT: LateNoticeText = { kind: 'wait', reason: 'the action has not settled yet' };

// What a thread reads when an action it started settles after the call returned. A call that
// waited for the owner gets one sentence naming its operation and what came of it; a send that
// ends later reads as its result would have read.
export function pickLateNoticeText(
  notice: Pick<LateNotice, 'operation' | 'result' | 'later'>,
  words: LateNoticeWords,
): LateNoticeText {
  const operation = notice.operation;
  const call = `Your call to ${operation} that waited for the owner`;

  return match(notice.result)
    .returnType<LateNoticeText>()
    .with({ kind: 'sending' }, () =>
      text(`${call} was approved. It is still being sent. You hear how it went when it ends.`),
    )
    .with({ kind: 'failed' }, () => text(`${call} was approved, but it failed when it ran.`))
    .with({ kind: 'invalid' }, () =>
      text(`${call} was approved, but its input was refused when it ran.`),
    )
    .with({ kind: 'denied' }, () =>
      text(`${call} was approved, but the owner's rules now refuse it, so it did not run.`),
    )
    .with({ kind: 'rejected' }, (rejected) =>
      text(withNote(`${call} was rejected by the owner, so it did not run.`, rejected.note)),
    )
    .with({ kind: 'withdrawn' }, () =>
      text(
        `${call} no longer waits: it was withdrawn before the owner decided, so it did not run.`,
      ),
    )
    .with({ kind: 'expired' }, () =>
      text(
        `Your call to ${operation} expired before ${words.ownerName ?? 'the owner'} decided, so it did not run.`,
      ),
    )
    .with({ kind: 'asked' }, (asked) => pickLaterText(asked.shortID, notice.later, words))
    .with({ kind: 'stopped' }, () => WAIT)
    .with(
      { kind: 'done' },
      { kind: 'sent' },
      { kind: 'refused' },
      { kind: 'unreachable' },
      { kind: 'revoked' },
      { kind: 'diverged' },
      () => ({ kind: 'result' }),
    )
    .exhaustive();
}

function text(value: string): LateNoticeText {
  return { kind: 'text', text: value };
}

function withNote(sentence: string, note: string | undefined): string {
  return note === undefined ? sentence : `${sentence} ${note}`;
}

// v1's words for a proposal the owner deferred, and for its return.
function pickLaterText(
  shortID: string,
  later: LateNotice['later'],
  words: LateNoticeWords,
): LateNoticeText {
  if (later === undefined) {
    return WAIT;
  }

  return later.isBack
    ? text(`The deferred proposal \`${shortID}\` is waiting for an answer again.`)
    : text(
        withNote(
          `Deferred \`${shortID}\` until ${words.formatTime(later.untilMs)}. It is not answered yet.`,
          later.note,
        ),
      );
}
