import type { ActionResult } from '@heynixie/kernel';
import { match } from 'ts-pattern';

// The words a thread reads; a result the regular tools word as they would at once; or a wait for an
// action that has not settled, which the outbox offers again.
export type LateNoticeText =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'result' }
  | { readonly kind: 'wait'; readonly reason: string };

// What a thread reads when an action it started settles after the call returned. A call that
// waited for the owner gets one sentence naming its operation and what came of it; a send that
// ends later reads as its result would have read.
export function pickLateNoticeText(
  operation: string,
  resultKind: ActionResult['kind'],
  ownerName: string | null,
): LateNoticeText {
  const call = `Your call to ${operation} that waited for the owner`;

  return match(resultKind)
    .returnType<LateNoticeText>()
    .with('done', () => text(`${call} was approved, and it ran.`))
    .with('sending', () =>
      text(`${call} was approved. It is still being sent. You hear how it went when it ends.`),
    )
    .with('failed', () => text(`${call} was approved, but it failed when it ran.`))
    .with('invalid', () => text(`${call} was approved, but its input was refused when it ran.`))
    .with('denied', () =>
      text(`${call} was approved, but the owner's rules now refuse it, so it did not run.`),
    )
    .with('rejected', () => text(`${call} was rejected by the owner, so it did not run.`))
    .with('withdrawn', () =>
      text(
        `${call} no longer waits: it was withdrawn before the owner decided, so it did not run.`,
      ),
    )
    .with('expired', () =>
      text(
        `Your call to ${operation} expired before ${ownerName ?? 'the owner'} decided, so it did not run.`,
      ),
    )
    .with('asked', 'stopped', () => ({
      kind: 'wait',
      reason: 'the action has not settled yet',
    }))
    .with('sent', 'refused', 'unreachable', 'revoked', 'diverged', () => ({ kind: 'result' }))
    .exhaustive();
}

function text(value: string): LateNoticeText {
  return { kind: 'text', text: value };
}
