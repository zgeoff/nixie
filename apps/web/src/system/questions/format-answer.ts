import { P, isMatching, match } from 'ts-pattern';
import { describeUnfinished } from '../errors/describe-request-error.ts';
import { DAMAGED_MAY_LEAVE_QUOTES_TEXT } from '../forget/constants.ts';
import { formatClosedState } from './format-closed-state.ts';
import { isBegunStop } from './is-begun-stop.ts';
import type { AnswerResult, AnsweredResult } from './types.ts';

// How an answered question ended, from the API's answer and never from a model. A result that ran
// after an approval can still end refused or denied, and the card says so. An approval that ran
// nothing, such as one a rule now refuses, says why.
export function formatAnswer(answer: AnswerResult, choice: string): string {
  return match(answer)
    .with({ kind: 'answered' }, (answered) => formatChoiceResult(answered.result, choice))
    .with({ kind: 'not-run' }, (notRun) =>
      isBegunStop(notRun.result)
        ? formatResult(notRun.result)
        : `${formatResult(notRun.result)} It still waits for your answer.`,
    )
    .with({ kind: 'held' }, () => formatHeld(choice))
    .with(
      { kind: 'later' },
      (later) => `Put off. nixie asks you again at ${formatLaterTime(later.untilMs)}.`,
    )
    .with({ kind: 'closed', result: P.not(null) }, (closed) =>
      closed.state.kind === 'answered'
        ? `It was already answered. ${formatResult(closed.result)}`
        : formatResult(closed.result),
    )
    .with({ kind: 'closed' }, (closed) => formatClosedState(closed.state))
    .with(
      { kind: 'stale' },
      () => 'This changed after you opened it, so nothing ran. Check it again, then answer.',
    )
    .with(
      { kind: 'invalid-edit' },
      (invalid) =>
        `nixie refused your change: ${invalid.issues.map((issue) => issue.message).join('; ')}.`,
    )
    .with({ kind: 'unknown' }, () => 'nixie has no record of it. It may be gone already.')
    .exhaustive();
}

// Trying a send again or dropping it approves nothing, so it never reads as an approval.
function formatChoiceResult(result: AnsweredResult, choice: string): string {
  return match(choice)
    .with('retry', () => 'nixie is trying it again. Activity shows the result when it comes.')
    .with('drop', () =>
      match(result)
        .with(
          { kind: 'sent', outcome: { kind: 'failed' } },
          (sent) => `Dropped. Sending it failed: ${sent.outcome.reason.replace(/\.$/u, '')}.`,
        )
        .otherwise(() => 'Dropped. nixie will not try to send it again.'),
    )
    .otherwise(() => formatResult(result));
}

function formatResult(result: AnsweredResult): string {
  return match(result)
    .with(
      { kind: 'done', value: { mayLeaveQuotes: true } },
      () => `Approved. nixie ran it. ${DAMAGED_MAY_LEAVE_QUOTES_TEXT}`,
    )
    .with({ kind: 'done' }, () => 'Approved. nixie ran it.')
    .with({ kind: 'rejected' }, () => 'Rejected. nixie did not run it.')
    .with(
      { kind: 'sending', heldBy: P.array() },
      () => 'Approved. nixie sends it once the hold ends.',
    )
    .with({ kind: 'sending' }, () => 'Approved. nixie is sending it.')
    .with({ kind: 'sent' }, (sent) =>
      match(sent.outcome)
        .with({ kind: 'done' }, () => 'Approved. nixie sent it.')
        .with(
          { kind: 'failed', mayHaveGone: true },
          { kind: 'failed', tooLate: true },
          { kind: 'abandoned', mayHaveGone: true },
          (outcome) => `Approved. ${describeUnfinished({ ...sent, outcome })}`,
        )
        .with(
          { kind: 'failed' },
          (failed) => `Approved, but sending it failed: ${formatReason(failed.reason)}.`,
        )
        .with(
          { kind: 'unknown' },
          () => 'Approved. Whether it went through is unknown. Check before you try it again.',
        )
        .with({ kind: 'abandoned' }, () => 'Approved, but nixie will not try to send it again.')
        .exhaustive(),
    )
    .with(
      { kind: 'failed' },
      (failed) => `Approved, but it failed when it ran: ${formatReason(failed.reason)}.`,
    )
    .with(
      { kind: 'invalid' },
      (invalid) =>
        `Approved, but its input was refused when it ran: ${formatReason(invalid.issues.map((issue) => issue.message).join('; '))}.`,
    )
    .with(
      { kind: 'refused' },
      (refused) => `Approved, but nixie refused it when it ran. ${describeUnfinished(refused)}`,
    )
    .with(
      { kind: 'denied' },
      (denied) =>
        `Approved, but a rule now refuses it: ${denied.reason.text || 'no reason given'}.`,
    )
    .with({ kind: 'stopped' }, (stopped) =>
      isMatching({ hasBegun: false }, stopped)
        ? 'nixie is stopping, so nothing ran yet. Try again in a moment.'
        : 'Approved, but nixie stopped partway through, so part of it may have run, and nixie will not run it again on its own. Check what it did.',
    )
    .with(
      { kind: 'diverged' },
      () => 'nixie did not run it, because the script that asked for it asked for something else.',
    )
    .otherwise((unfinished) => describeUnfinished(unfinished));
}

function formatReason(reason: string): string {
  return reason === '' ? 'no reason given' : reason.replace(/\.$/u, '');
}

function formatHeld(choice: string): string {
  return match(choice)
    .with('retry', () => 'nixie tries it again once the pause or the limit is lifted.')
    .with('drop', 'happened', () => 'nixie settles it once the pause or the limit is lifted.')
    .otherwise(() => 'Approved. nixie runs it once the pause or the limit is lifted.');
}

function formatLaterTime(atMs: number): string {
  return new Date(atMs).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
