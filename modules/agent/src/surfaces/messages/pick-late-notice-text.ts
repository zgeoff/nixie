import type { ActionResult, LateNotice } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { formatHeldBack } from '../../words/render/format-held-back.ts';
import { toSentenceStart } from '../../words/render/to-sentence-start.ts';
import { pickHoldText } from '../render/pick-hold-text.ts';
import { renderWithNote } from '../render/render-with-note.ts';

// What the message is: news of what became of an action, or the user's word on a question.
type LateNoticeType = 'outcome' | 'approval';

export interface LateSettledText {
  readonly kind: 'settled';
  readonly status: 'done' | 'failed' | 'unknown';

  // Why the action failed, as a clause. Left out when only the detail says why.
  readonly failure?: string;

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
  | {
      readonly kind: 'text';
      readonly text: string;
      readonly type: LateNoticeType;

      // Whether the result follows, as the regular tools show it.
      readonly showsResult?: true;
    }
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
const FAILED = { kind: 'settled', status: 'failed', showsResult: false } as const;

// What a thread reads when an action it started settles after the call returned.
export function pickLateNoticeText(
  settled: LateSettled,

  // A time as the thread reads it in a message.
  formatTime: (atMs: number) => string,
): LateNoticeText {
  const owner = settled.ownerName;
  const ownerAtStart = toSentenceStart(owner);
  const call = `your call to ${settled.toolName}`;
  const shortID = settled.question?.shortID;

  const proposal =
    shortID === undefined ? call : `your proposal \`${shortID}\` (${settled.toolName})`;

  return match(settled.result)
    .returnType<LateNoticeText>()
    .with({ kind: 'done' }, () => ({ kind: 'settled', status: 'done', showsResult: true }))
    .with({ kind: 'sent' }, (sent) => pickSentText(sent.outcome, owner))
    .with({ kind: 'refused' }, () => ({
      ...buildFailed('the tool refused it'),
      showsResult: true,
    }))
    .with({ kind: 'denied' }, () => ({ ...buildFailed('a rule refused it'), showsResult: true }))
    .with({ kind: 'failed' }, (failed) =>
      settled.question?.withdrawnBy === undefined
        ? { ...FAILED, detail: failed.reason }
        : pickWithdrawnText(proposal, settled.question.withdrawnBy),
    )
    .with({ kind: 'rejected' }, (rejected) => {
      const text = renderWithNote(
        `${ownerAtStart} declined ${proposal}, so it did not run.`,
        rejected.note,
      );

      return shortID === undefined ? outcome(text) : approval(text);
    })
    .with({ kind: 'expired', source: 'operation' }, () =>
      approval(`The time ${proposal} was for passed before ${owner} answered, so it did not run.`),
    )
    .with({ kind: 'expired' }, () =>
      approval(`${ownerAtStart} did not answer ${proposal} in time, so it did not run.`),
    )
    .with({ kind: 'asked' }, () => pickLaterText(settled.later, ownerAtStart, formatTime))
    .with({ kind: 'sending' }, (sending) =>
      outcome(
        `${ownerAtStart} approved ${proposal}${pickStanding(sending, owner)} A message tells you how it went.`,
      ),
    )
    .with({ kind: 'invalid' }, () => ({
      kind: 'text',
      text: `${ownerAtStart} approved ${proposal}, but its input no longer fits.`,
      type: 'outcome',
      showsResult: true,
    }))
    .with({ kind: 'withdrawn' }, (withdrawn) => pickWithdrawnText(proposal, withdrawn.by))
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
      ...FAILED,
      status: 'unknown',
      detail: failed.reason,
      mayHaveGone: true,
    }))
    .with({ kind: 'failed', tooLate: true }, () =>
      buildFailed('the time to send it had passed, so it was not sent'),
    )
    .with({ kind: 'failed' }, (failed) => ({ ...FAILED, detail: failed.reason }))
    .with({ kind: 'unknown' }, () => ({ kind: 'settled', status: 'unknown', showsResult: true }))
    .with({ kind: 'abandoned', mayHaveGone: true }, (abandoned) => ({
      ...pickAbandonedText(abandoned.by, ownerName),
      status: 'unknown',
      mayHaveGone: true,
    }))
    .with({ kind: 'abandoned', by: 'ruling' }, () => buildFailed(formatHeldBack(ownerName)))
    .with({ kind: 'abandoned' }, (abandoned) => pickAbandonedText(abandoned.by, ownerName))
    .exhaustive();
}

function buildFailed(failure: string): LateSettledText {
  return { ...FAILED, failure };
}

type AbandonedBy = Extract<SentOutcome, { readonly kind: 'abandoned' }>['by'];

function pickAbandonedText(by: AbandonedBy, ownerName: string): LateSettledText {
  return match(by)
    .returnType<LateSettledText>()
    .with('owner', () => buildFailed(`${ownerName} dropped it`))
    .with('ruling', () => buildFailed('a rule refused it'))
    .with('stop', () => buildFailed('the work it belonged to stopped'))
    .with('forget', () => buildFailed('something it was about was forgotten'))
    .exhaustive();
}

type WithdrawnBy = Extract<ActionResult, { readonly kind: 'withdrawn' }>['by'];

function pickWithdrawnText(proposal: string, by: WithdrawnBy): LateNoticeText {
  return match(by)
    .with({ kind: 'changed' }, () =>
      outcome(
        `What ${proposal} acts on changed, so it did not run. Look at it again, and make a new call if you still want it.`,
      ),
    )
    .with({ kind: 'forget' }, () =>
      outcome(`Something ${proposal} was about was forgotten, so it did not run.`),
    )
    .with({ kind: 'stop' }, { kind: 'asker' }, () =>
      outcome(`${toSentenceStart(proposal)} was withdrawn, so it did not run.`),
    )
    .exhaustive();
}

function outcome(text: string): LateNoticeText {
  return { kind: 'text', text, type: 'outcome' };
}

function approval(text: string): LateNoticeText {
  return { kind: 'text', text, type: 'approval' };
}

// The words for a question the user put off, and for its return.
function pickLaterText(
  later: LateNotice['later'],
  ownerAtStart: string,
  formatTime: (atMs: number) => string,
): LateNoticeText {
  if (later === undefined) {
    return WAIT;
  }

  if (later.isBack) {
    return approval(`Your proposal \`${later.shortID}\` is waiting for an answer again.`);
  }

  const until = formatTime(later.untilMs);

  return approval(
    renderWithNote(
      `${ownerAtStart} put off your proposal \`${later.shortID}\` until ${until}. It is not answered yet.`,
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
    ? ', and nixie is still sending it.'
    : `. It waits, because ${why}, and nixie goes on with it once that ends.`;
}
