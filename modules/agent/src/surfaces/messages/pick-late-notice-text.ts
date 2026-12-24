import type { ActionResult, LateNotice } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { pickHoldText } from '../render/pick-hold-text.ts';
import { renderWithNote } from '../render/render-with-note.ts';

// What the message is: news of what became of an action, or the user's word on a question.
type LateNoticeType = 'outcome' | 'approval';

export interface LateSettledText {
  readonly kind: 'settled';
  readonly status: 'done' | 'failed' | 'unknown';

  // Why the action failed: a name for the reason where it has one, and a sentence.
  readonly failure?: { readonly reason?: string; readonly sentence: string };

  // What the action or the far side said as it failed, which no reader may take for nixie's words.
  readonly detail?: string;

  // Whether the result follows, as the regular tools show it.
  readonly showsResult: boolean;

  // nixie gave the send up, and an attempt before that may have reached the far side.
  readonly mayHaveGone?: true;
}

// The words a thread reads; an end that reads as a settled action; a result that only the regular
// tools have words for; or a wait for an action that has not settled, which the outbox offers
// again.
export type LateNoticeText =
  | { readonly kind: 'text'; readonly text: string; readonly type: LateNoticeType }
  | LateSettledText
  | { readonly kind: 'result' }
  | { readonly kind: 'wait'; readonly reason: string };

export interface LateSettled {
  // The name the thread calls the operation by.
  readonly toolName: string;

  // The user's configured name.
  readonly ownerName: string;
  readonly result: ActionResult;

  // The question that closed last, as the kernel's late notice says.
  readonly question?: LateNotice['question'];

  // The user put the question off, as the kernel's late notice says.
  readonly later?: LateNotice['later'];
}

const WAIT: LateNoticeText = { kind: 'wait', reason: 'the action has not settled yet' };
const NOT_COMPLETED = 'it did not run to completion';

// What a thread reads when an action it started settles after the call returned.
export function pickLateNoticeText(
  settled: LateSettled,

  // A time as the thread reads it in a message.
  formatTime: (atMs: number) => string,
): LateNoticeText {
  const owner = settled.ownerName;
  const call = `Your call to ${settled.toolName} that waited for ${owner}`;
  const shortID = settled.question?.shortID;

  return match(settled.result)
    .returnType<LateNoticeText>()
    .with({ kind: 'done' }, () => ({ kind: 'settled', status: 'done', showsResult: true }))
    .with({ kind: 'sent' }, (sent) => pickSentText(sent.outcome, owner))
    .with({ kind: 'refused' }, () => ({
      ...buildFailed('the call was refused', 'refused'),
      showsResult: true,
    }))
    .with({ kind: 'denied' }, () => buildFailed('a rule denied it', 'rule_denied'))
    .with({ kind: 'failed' }, (failed) =>
      settled.question?.withdrawnBy === undefined
        ? { ...buildFailed(NOT_COMPLETED), detail: failed.reason }
        : pickWithdrawnText(call, settled.question.withdrawnBy, owner),
    )
    .with({ kind: 'rejected' }, (rejected) =>
      shortID === undefined
        ? outcome(
            renderWithNote(`${call} was rejected by ${owner}, so it did not run.`, rejected.note),
          )
        : approval(renderWithNote(`Declined \`${shortID}\`.`, rejected.note)),
    )
    .with({ kind: 'expired' }, (expired) => {
      const lapsed = `Your action ${shortID === undefined ? '' : `${shortID} `}(${settled.toolName}) lapsed.`;

      return expired.source === 'operation'
        ? approval(
            `${lapsed} The time it was for passed before ${owner} answered, so it did not run.`,
          )
        : approval(lapsed);
    })
    .with({ kind: 'asked' }, () => pickLaterText(settled.later, formatTime))
    .with({ kind: 'sending' }, (sending) =>
      outcome(
        `${call} was approved. ${pickStanding(sending, owner)} You hear how it went when it ends.`,
      ),
    )
    .with({ kind: 'invalid' }, () =>
      outcome(`${call} was approved, but its input was refused when it ran.`),
    )
    .with({ kind: 'withdrawn' }, (withdrawn) => pickWithdrawnText(call, withdrawn.by, owner))
    .with({ kind: 'stopped' }, () => WAIT)
    .with({ kind: 'unreachable' }, { kind: 'revoked' }, { kind: 'diverged' }, () => ({
      kind: 'result',
    }))
    .exhaustive();
}

type SentOutcome = Extract<ActionResult, { readonly kind: 'sent' }>['outcome'];

function pickSentText(sent: SentOutcome, ownerName: string): LateSettledText {
  return match(sent)
    .returnType<LateSettledText>()
    .with({ kind: 'done' }, () => ({ kind: 'settled', status: 'done', showsResult: true }))
    .with({ kind: 'failed', mayHaveGone: true }, (failed) => ({
      ...buildFailed(NOT_COMPLETED),
      status: 'unknown',
      detail: failed.reason,
      mayHaveGone: true,
    }))
    .with({ kind: 'failed', tooLate: true }, () =>
      buildFailed('the time to send it had passed, so it was not sent', 'too_late'),
    )
    .with({ kind: 'failed' }, (failed) => ({
      ...buildFailed(NOT_COMPLETED),
      detail: failed.reason,
    }))
    .with({ kind: 'unknown' }, () => ({ kind: 'settled', status: 'unknown', showsResult: true }))
    .with({ kind: 'abandoned', mayHaveGone: true }, (abandoned) => ({
      ...pickAbandonedText(abandoned.by, ownerName),
      status: 'unknown',
      showsResult: false,
      mayHaveGone: true,
    }))
    .with({ kind: 'abandoned' }, (abandoned) => pickAbandonedText(abandoned.by, ownerName))
    .exhaustive();
}

function buildFailed(sentence: string, reason?: string): LateSettledText {
  return {
    kind: 'settled',
    status: 'failed',
    failure: { sentence, ...(reason === undefined ? {} : { reason }) },
    showsResult: false,
  };
}

type AbandonedBy = Extract<SentOutcome, { readonly kind: 'abandoned' }>['by'];

function pickAbandonedText(by: AbandonedBy, ownerName: string): LateSettledText {
  return match(by)
    .returnType<LateSettledText>()
    .with('owner', () => buildFailed(`${ownerName} dropped it`, 'dropped'))
    .with('ruling', () => buildFailed('a rule denied it', 'rule_denied'))
    .with('stop', 'forget', () => ({ ...buildFailed(NOT_COMPLETED), showsResult: true }))
    .exhaustive();
}

type WithdrawnBy = Extract<ActionResult, { readonly kind: 'withdrawn' }>['by'];

function pickWithdrawnText(call: string, by: WithdrawnBy, ownerName: string): LateNoticeText {
  return match(by)
    .with({ kind: 'changed' }, () =>
      outcome(
        `${call} no longer waits: what it acts on changed first, so it did not run. Look at it again, and call afresh if you still want to.`,
      ),
    )
    .with({ kind: 'forget' }, () =>
      outcome(
        `${call} no longer waits: something it was about was forgotten first, so it did not run.`,
      ),
    )
    .with({ kind: 'stop' }, { kind: 'asker' }, () =>
      outcome(
        `${call} no longer waits: it was withdrawn before ${ownerName} decided, so it did not run.`,
      ),
    )
    .exhaustive();
}

function outcome(text: string): LateNoticeText {
  return { kind: 'text', text, type: 'outcome' };
}

function approval(text: string): LateNoticeText {
  return { kind: 'text', text, type: 'approval' };
}

// The words for a question the owner deferred, and for its return.
function pickLaterText(
  later: LateNotice['later'],
  formatTime: (atMs: number) => string,
): LateNoticeText {
  if (later === undefined) {
    return WAIT;
  }

  if (later.isBack) {
    return approval(`The deferred proposal \`${later.shortID}\` is waiting for an answer again.`);
  }

  const until = formatTime(later.untilMs);

  return approval(
    renderWithNote(
      `Deferred \`${later.shortID}\` until ${until}. It is not answered yet.`,
      later.note,
    ),
  );
}

function pickStanding(
  sending: Extract<ActionResult, { readonly kind: 'sending' }>,
  ownerName: string,
): string {
  const why = pickHoldText(sending.heldBy ?? [], ownerName);

  return why === null
    ? 'It is still being sent.'
    : `It waits, because ${why}, and nixie goes on with it once that ends.`;
}
