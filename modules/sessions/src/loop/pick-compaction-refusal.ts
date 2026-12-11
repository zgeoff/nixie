import type { LogRecord } from '@heynixie/log/records';
import { modelRequestEndedCodec, modelRequestStartedCodec } from '@heynixie/models';
import { collectTranscript } from './collect-transcript';
import { isTurnRequest } from './is-turn-request';

export interface CompactionRefusal {
  readonly error: 'overflow' | 'invalid_request';

  // the sequence of the refused compaction's model.request_started
  readonly request: number;
}

// Takes the thread's records in sequence order. A compaction sums its transcript from the opening
// up to the turn request it comes before, so a compaction that the model API refused for its size
// or as the caller's fault, with no turn request after it, is the one the step would send again.
export function pickCompactionRefusal(records: readonly LogRecord[]): CompactionRefusal | null {
  const transcript = collectTranscript(records);

  const refused = transcript.findLast((record) => {
    if (record.kind !== modelRequestEndedCodec.kind) {
      return false;
    }

    const ended = modelRequestEndedCodec.decode(record.payload);

    return (
      (ended.error === 'overflow' || ended.error === 'invalid_request') &&
      isCompactionRequest(transcript, ended.request)
    );
  });

  if (refused === undefined) {
    return null;
  }

  const ended = modelRequestEndedCodec.decode(refused.payload);

  const isTurnSent = transcript.some(
    (record) => record.sequence > ended.request && isTurnRequest(record),
  );

  if (isTurnSent) {
    return null;
  }

  return {
    error: ended.error === 'overflow' ? 'overflow' : 'invalid_request',
    request: ended.request,
  };
}

function isCompactionRequest(transcript: readonly LogRecord[], request: number): boolean {
  const started = transcript.find((record) => record.sequence === request);

  return (
    started?.kind === modelRequestStartedCodec.kind &&
    modelRequestStartedCodec.decode(started.payload).purpose === 'compaction'
  );
}
