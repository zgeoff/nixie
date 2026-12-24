import { ORPCError } from '@orpc/client';
import { P, match } from 'ts-pattern';
import { ActionFailureError } from '../act/action-failure-error.ts';
import { NoAnswerError } from '../act/no-answer-error.ts';
import { SendEndingError } from '../act/send-ending-error.ts';
import { TapEndError } from '../act/tap-end-error.ts';
import { describeLockClosed } from '../locked-secrets/describe-lock-closed.ts';
import type { UnfinishedResult } from '../types.ts';
import { pickField } from '../utils/pick-field.ts';

// A failed call in the owner's words, from the API's answer and never from a model. Each one says
// what the owner can do next.
export function describeCallError(error: unknown): string {
  if (error instanceof ActionFailureError) {
    return describeUnfinished(error.result);
  }

  if (error instanceof SendEndingError) {
    return describeSendEnding(error.ending);
  }

  if (error instanceof NoAnswerError) {
    return 'nixie did not answer, and may have done it. Press again within 2 minutes, and it still happens only once.';
  }

  if (error instanceof TapEndError) {
    return describeTapEnd(error.end);
  }

  if (!(error instanceof ORPCError)) {
    return 'nixie could not be reached. Check the connection, then try again.';
  }

  const data: unknown = error.data;

  return match(String(error.code))
    .with('STOPPED', () => 'nixie is stopping or has not started. Try again in a moment.')
    .with(
      'UNAUTHORIZED',
      () => 'Your session ended. Enrol this browser again with a code from nixie enrol-code.',
    )
    .with('SESSION_LOCKED', () => 'This browser is locked, so nothing changed.')
    .with('FORBIDDEN', () => 'This screen may not do that, so nothing changed.')
    .with(
      'ENROLMENT_CODE_INVALID',
      () => 'That code is unknown, used or lapsed. Run nixie enrol-code on the host for a new one.',
    )
    .with('CLIENT_ACTION_ID_REUSED', () => 'nixie holds another action under this ID. Start again.')
    .with('NOT_DONE', () => describeNotDone(data))
    .with('NOT_A_FILE', () => 'nixie has no file for this.')
    .with('NOT_FOUND', () => 'nixie has no record of it. It may be gone already.')
    .otherwise(() => 'nixie failed to answer. Try again.');
}

// Exported for the pages that show a result they hold as a value, such as an answered question.
export function describeUnfinished(result: UnfinishedResult): string {
  return match(result)
    .with({ kind: 'asked' }, () => 'It waits for your approval. Answer it in Approvals.')
    .with({ kind: 'denied' }, (denied) => `A rule refuses this: ${readText(denied.reason.text)}.`)
    .with(
      { kind: 'invalid' },
      (invalid) =>
        `nixie refused it: ${readText(invalid.issues.map((issue) => issue.message).join('; '))}.`,
    )
    .with({ kind: 'refused' }, (refused) =>
      refused.sentence === undefined || refused.sentence === ''
        ? `nixie refused it: ${readMessage(refused.refusal)}.`
        : refused.sentence,
    )
    .with({ kind: 'rejected' }, () => 'You rejected it, so nothing ran.')
    .with({ kind: 'withdrawn' }, () => 'It was withdrawn before it ran, so nothing changed.')
    .with({ kind: 'expired' }, () => 'Nobody answered it in time, so nothing ran.')
    .with({ kind: 'unreachable' }, () => 'This nixie runs no feature for this, so nothing changed.')
    .with({ kind: 'revoked' }, () => 'What it ran for was stopped, so nothing ran.')
    .with({ kind: 'failed' }, (failed) => `It failed when it ran: ${readText(failed.reason)}.`)
    .with({ kind: 'stopped' }, () => stoppedPartway)
    .with(
      { kind: 'sent', outcome: { kind: 'failed', mayHaveGone: true } },
      (sent) =>
        `It may have gone through, and nixie will not try to send it again: ${readText(sent.outcome.reason)}. Check before you try it again.`,
    )
    .with(
      { kind: 'sent', outcome: { kind: 'failed', tooLate: true } },
      () => 'The time to send it had passed, so it did not go through.',
    )
    .with(
      { kind: 'sent', outcome: { kind: 'failed' } },
      (sent) => `Sending it failed: ${readText(sent.outcome.reason)}.`,
    )
    .with(
      { kind: 'sent', outcome: { kind: 'unknown' } },
      () => 'Whether it went through is unknown. Check before you try it again.',
    )
    .with(
      { kind: 'sent', outcome: { kind: 'abandoned', mayHaveGone: true } },
      () => 'It may have gone through. nixie will not try to send it again.',
    )
    .with(
      { kind: 'sent', outcome: { kind: 'abandoned' } },
      () => 'It did not go through, and nixie will not try to send it again.',
    )
    .exhaustive();
}

// A send that gives the page no value: one that went through, or one whose result comes later.
function describeSendEnding(ending: 'sent' | 'sending'): string {
  return match(ending)
    .with('sent', () => 'nixie sent it. It has nothing to show here.')
    .with('sending', () => 'nixie is still sending it. Activity shows the result when it comes.')
    .exhaustive();
}

// Why no passkey tap allowed a press, which then did nothing.
function describeTapEnd(end: TapEndError['end']): string {
  return match(end)
    .with(
      { kind: 'needs-tap' },
      () => 'This takes your passkey, so nothing changed. Press again to use it.',
    )
    .with({ kind: 'tap-cancelled' }, () => 'You closed the passkey sheet, so nothing changed.')
    .with({ kind: 'no-passkey' }, () => 'This takes a passkey, so nothing changed. Add one first.')
    .with({ kind: 'lock-closed' }, (closed) => describeLockClosed(closed.why))
    .with(
      { kind: 'tap-refused', why: 'wrong-key' },
      () => 'The key of your passkey did not open it, so nothing changed. Press again.',
    )
    .with(
      { kind: 'tap-refused', why: P.union('lapsed', 'unknown-challenge') },
      () => 'The passkey tap came too late, so nothing changed. Press again.',
    )
    .with(
      { kind: 'tap-refused' },
      () => 'The passkey did not pass the check, so nothing changed. Press again.',
    )
    .exhaustive();
}

const stoppedPartway =
  'nixie stopped partway through, so part of it may have run. Check what it did; nixie will not run it again on its own.';

function describeNotDone(data: unknown): string {
  if (pickField(data, 'kind') === 'stopped') {
    return pickField(data, 'hasBegun') === false
      ? 'nixie is stopping or has not started. Try again in a moment.'
      : stoppedPartway;
  }

  return isUnfinished(data) ? describeUnfinished(data) : 'nixie failed to answer. Try again.';
}

const unfinishedKinds = new Set<string>([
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
]);

// The download error carries the action's result as its data, which the contract types loosely.
function isUnfinished(data: unknown): data is UnfinishedResult {
  const kind = pickField(data, 'kind');

  return typeof kind === 'string' && unfinishedKinds.has(kind);
}

function readText(text: string): string {
  return text === '' ? 'no reason given' : text;
}

function readMessage(refusal: unknown): string {
  const message = pickField(refusal, 'message');

  return typeof message === 'string' && message !== '' ? message : 'no reason given';
}
