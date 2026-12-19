import type { ActionResult, LateNotice } from '@heynixie/kernel';
import { match } from 'ts-pattern';

// The words a thread reads; a result the regular tools word as they would at once; or a wait for an
// action that has not settled, which the outbox offers again.
export type LateNoticeText =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'result' }
  | { readonly kind: 'wait'; readonly reason: string };

export interface LateSettled {
  readonly result: ActionResult;

  // Whether the action sent, so its done result carries the answer the send recorded.
  readonly hasSend: boolean;

  // The user put the question off, as the kernel's late notice says.
  readonly later?: LateNotice['later'];
}

export interface LateNoticeWords {
  // The owner's configured name, or null when none is set.
  readonly ownerName: string | null;

  // A time as the thread reads it in a message.
  readonly formatTime: (atMs: number) => string;
}

const WAIT: LateNoticeText = { kind: 'wait', reason: 'the action has not settled yet' };

// What a thread reads when an action it started settles after the call returned: one sentence for
// a call that waited for the owner, with the owner's note word for word, v1's words for a question
// put off, and a late send's result as the regular tools word it.
export function pickLateNoticeText(
  operation: string,
  settled: LateSettled,
  words: LateNoticeWords,
): LateNoticeText {
  const call = `Your call to ${operation} that waited for the owner`;

  if (settled.result.kind === 'done' && !settled.hasSend) {
    return text(`${call} was approved, and it ran.`);
  }

  return match(settled.result)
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
    .with({ kind: 'asked' }, () => pickLaterText(settled.later, words))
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
function pickLaterText(later: LateNotice['later'], words: LateNoticeWords): LateNoticeText {
  if (later === undefined) {
    return WAIT;
  }

  if (later.isBack) {
    return text(`The deferred proposal \`${later.shortID}\` is waiting for an answer again.`);
  }

  const until = words.formatTime(later.untilMs);

  return text(
    withNote(`Deferred \`${later.shortID}\` until ${until}. It is not answered yet.`, later.note),
  );
}
