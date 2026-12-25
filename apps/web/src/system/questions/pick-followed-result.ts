import type { OutputOf } from '@heynixie/contract';
import { P, match } from 'ts-pattern';
import type { ActionRecord } from '../activity/types.ts';
import { hasSend } from './has-send.ts';
import type { AnsweredResult } from './types.ts';

export interface FollowedReads {
  // what the answer to the card said, or null when this page has no answer of its own
  readonly first: AnsweredResult | null;

  // the action's result, or undefined until it loads and after a forget drops it
  readonly result: OutputOf<'kernel.result'>['result'] | undefined;

  // whether nixie failed to read the result again, so it can be from before the send ended
  readonly isResultOld: boolean;
  readonly record: ActionRecord | undefined;
}

const PRIVATE_REASON = 'The reason is private';

// How an approved action's send stands, or null when it sent nothing. A private, forgotten or expired
// result reads as failed, however the send ended, and one read as unknown stays so while nixie tries
// again. The record tells the difference, and holds no words of the action.
export function pickFollowedResult(reads: FollowedReads): AnsweredResult | null {
  const send = reads.record?.sends[0];

  if (send === undefined && !hasSend(reads.first)) {
    return reads.first;
  }

  // only a record can say more than an old result
  const isReplaced = reads.isResultOld && send !== undefined && canStillEnd(reads.result);
  const result = isReplaced ? undefined : reads.result;

  return match(result)
    .returnType<AnsweredResult | null>()
    .with({ kind: 'sent', outcome: { kind: 'unknown' } }, (sent) =>
      send?.outcome === 'pending'
        ? { kind: 'sending', actionID: sent.actionID, sendID: send.sendID }
        : sent,
    )
    .with({ kind: 'sent', isPrivate: true, outcome: { kind: 'failed' } }, (sent) => ({
      ...sent,
      outcome: { ...sent.outcome, reason: PRIVATE_REASON },
    }))
    .with({ kind: 'refused', isPrivate: true }, (refused) => ({
      kind: 'refused',
      actionID: refused.actionID,
      refusal: null,
    }))
    .with({ kind: P.union('sending', 'sent', 'done', 'refused') }, (readable) => readable)
    .otherwise((unreadable) =>
      reads.record === undefined || send === undefined
        ? dropGoneReason(reads.first, unreadable)
        : buildRecordedResult(reads.record, send, {
            first: reads.first,
            reason: pickHiddenReason(unreadable),
          }),
    );
}

// Whether the send can still end otherwise: it is under way, or nobody knows yet whether it went.
function canStillEnd(result: FollowedReads['result']): boolean {
  return (
    result?.kind === 'sending' || (result?.kind === 'sent' && result.outcome.kind === 'unknown')
  );
}

// The answer without the reason it gave, once nixie says that the action holds none any more.
function dropGoneReason(
  first: AnsweredResult | null,
  result: FollowedReads['result'],
): AnsweredResult | null {
  return first?.kind === 'sent' && first.outcome.kind === 'failed' && result?.kind === 'failed'
    ? { ...first, outcome: { ...first.outcome, reason: pickHiddenReason(result) } }
    : first;
}

// Why the reason of a failed send can't show.
function pickHiddenReason(result: FollowedReads['result']): string {
  return match(result)
    .with({ kind: 'failed', isPrivate: true }, () => PRIVATE_REASON)
    .with({ kind: 'failed' }, (failed) => failed.reason)
    .otherwise(() => 'no reason given');
}

type SendRecord = ActionRecord['sends'][number];

interface RecordedWords {
  readonly first: AnsweredResult | null;
  readonly reason: string;
}

function buildRecordedResult(
  record: ActionRecord,
  send: SendRecord,
  words: RecordedWords,
): AnsweredResult {
  const actionID = record.id;

  // the service's answer became the action's own result
  if (record.result === 'done') {
    return { kind: 'done', actionID, value: null };
  }

  if (record.result === 'refused') {
    return { kind: 'refused', actionID, refusal: null };
  }

  const marks = {
    ...(send.mayHaveGone === true ? { mayHaveGone: true as const } : {}),
    ...(send.tooLate === true ? { tooLate: true as const } : {}),
  };

  return match(send.outcome)
    .returnType<AnsweredResult>()
    .with('pending', () =>
      words.first?.kind === 'sending'
        ? words.first
        : { kind: 'sending', actionID, sendID: send.sendID },
    )
    .with('done', () => ({
      kind: 'sent',
      actionID,
      outcome: { kind: 'done', sent: null, confirmedBy: null },
    }))
    .with('failed', () => ({
      kind: 'sent',
      actionID,
      outcome: { kind: 'failed', reason: words.reason, ...marks },
    }))
    .with('unknown', () => ({
      kind: 'sent',
      actionID,
      outcome: { kind: 'unknown', attempts: 0 },
    }))
    .with('abandoned', () => ({
      kind: 'sent',
      actionID,
      outcome: {
        kind: 'abandoned',
        by: 'owner',
        ...(send.mayHaveGone === true ? { mayHaveGone: true } : {}),
      },
    }))
    .exhaustive();
}
