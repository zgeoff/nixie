import type { LogRecord } from '@heynixie/log/records';
import { modelRequestEndedCodec, modelRequestStartedCodec } from '@heynixie/models';
import invariant from 'tiny-invariant';
import { collectTranscript } from './collect-transcript';
import { isTurnRequest } from './is-turn-request';

export interface CompactionRefusal {
  readonly error: 'overflow' | 'invalid_request' | 'no_summary';

  // the sequence of the refused compaction's model.request_started
  readonly request: number;
}

// Takes the thread's records in sequence order. The compaction that the step would send again is
// one the model API refused for its size or as the caller's fault, or answered with no summary
// (usage on the failure), with no turn request after it.
export function pickCompactionRefusal(records: readonly LogRecord[]): CompactionRefusal | null {
  const transcript = collectTranscript(records);

  const refused = transcript.findLast((record) => {
    if (record.kind !== modelRequestEndedCodec.kind) {
      return false;
    }

    const ended = modelRequestEndedCodec.decode(record.payload);

    return pickRefusalError(ended) !== null && isCompactionRequest(transcript, ended.request);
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

  const error = pickRefusalError(ended);

  invariant(error !== null, 'the refused compaction was picked for its error');

  return { error, request: ended.request };
}

function pickRefusalError(
  ended: ReturnType<typeof modelRequestEndedCodec.decode>,
): CompactionRefusal['error'] | null {
  if (ended.error === 'overflow' || ended.error === 'invalid_request') {
    return ended.error;
  }

  return ended.error === 'unknown' && ended.usage !== undefined ? 'no_summary' : null;
}

function isCompactionRequest(transcript: readonly LogRecord[], request: number): boolean {
  const started = transcript.find((record) => record.sequence === request);

  return (
    started?.kind === modelRequestStartedCodec.kind &&
    modelRequestStartedCodec.decode(started.payload).purpose === 'compaction'
  );
}
