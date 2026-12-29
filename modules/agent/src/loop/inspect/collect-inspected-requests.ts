import type { LoopRecord } from '../state/types.ts';
import { pickRequestOutcome } from './pick-request-outcome.ts';
import type { InspectedRequest } from './types.ts';

export function collectInspectedRequests(
  records: readonly LoopRecord[],
  turnID: string,
): readonly InspectedRequest[] {
  return records.flatMap((record) => {
    if (record.kind !== 'request-started' || record.turnID !== turnID || record.erased) {
      return [];
    }

    const answer = records.findLast(
      (other) => other.kind === 'message' && other.requestID === record.requestID,
    );

    return [
      {
        requestID: record.requestID,
        turnID,
        startedAtMs: record.atMs,
        purpose: record.purpose,
        outcome: pickRequestOutcome(records, record.requestID),
        provider: record.choice.provider,
        model: record.choice.model,
        replyID: answer?.kind === 'message' ? (answer.reply?.id ?? null) : null,
      },
    ];
  });
}
