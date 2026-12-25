import type { OutputOf } from '@heynixie/contract';
import { P, match } from 'ts-pattern';
import type { ActionRecord } from '../activity/types.ts';
import type { AnsweredResult } from './types.ts';

export interface FollowedReads {
  // what the answer to the card said, or null when this page has no answer of its own
  readonly first: AnsweredResult | null;

  // the action's result, or undefined until it loads and after a forget drops it
  readonly result: OutputOf<'kernel.result'>['result'] | undefined;
  readonly record: ActionRecord | undefined;
}

// How an approved action's send stands, or null when it sent nothing. A private, forgotten or expired
// result reads as failed, however the send ended, and one read as unknown stays so while nixie tries
// again. The record tells the difference, and holds no words of the action.
export function pickFollowedResult(reads: FollowedReads): AnsweredResult | null {
  const send = reads.record?.sends[0];

  if (send === undefined && reads.first?.kind !== 'sending') {
    return reads.first;
  }

  return match(reads.result)
    .returnType<AnsweredResult | null>()
    .with({ kind: 'sent', outcome: { kind: 'unknown' } }, (sent) =>
      send?.outcome === 'pending'
        ? { kind: 'sending', actionID: sent.actionID, sendID: send.sendID }
        : sent,
    )
    .with({ kind: P.union('sending', 'sent', 'done', 'refused') }, (readable) => readable)
    .otherwise((unreadable) =>
      reads.record === undefined || send === undefined
        ? reads.first
        : buildRecordedResult(reads.record, send, {
            first: reads.first,
            reason: pickHiddenReason(unreadable),
          }),
    );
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

// Why the reason of a failed send can't show.
function pickHiddenReason(result: FollowedReads['result']): string {
  return match(result)
    .with({ kind: 'failed', isPrivate: true }, () => 'The reason is private')
    .with({ kind: 'failed' }, (failed) => failed.reason)
    .otherwise(() => 'no reason given');
}
