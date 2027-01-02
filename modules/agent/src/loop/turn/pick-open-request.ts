import type { SentTo } from '../../types.ts';
import { toRequestAccount } from '../state/to-request-account.ts';
import type { LoopRecord, RequestPurpose } from '../state/types.ts';

export interface OpenRequest {
  readonly requestID: string;
  readonly purpose: RequestPurpose;
  readonly startedAtMs: number;
  readonly startedSeq: number;
  readonly sentTo: SentTo;
}

// The last request of these records that has a start and no end yet, or null.
export function pickOpenRequest(records: readonly LoopRecord[]): OpenRequest | null {
  const started = records.findLast((record) => record.kind === 'request-started');

  if (started === undefined || started.kind !== 'request-started') {
    return null;
  }

  const isClosed = records.some(
    (record) =>
      (record.kind === 'message' ||
        record.kind === 'request-ended' ||
        record.kind === 'compacted') &&
      record.requestID === started.requestID,
  );

  if (isClosed) {
    return null;
  }

  const choice = started.choice;

  return {
    requestID: started.requestID,
    purpose: started.purpose,
    startedAtMs: started.atMs,
    startedSeq: started.seq,
    sentTo: { provider: choice.provider, model: choice.model, ...toRequestAccount(choice) },
  };
}
