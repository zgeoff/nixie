import type { LogRecord } from '@heynixie/log/records';
import { modelRequestEndedCodec, modelTranscriptOpenedCodec } from '@heynixie/models';
import { collectTranscript } from './collect-transcript';
import { isTurnRequest } from './is-turn-request';

export type OverflowNeed = 'rebuild' | 'wait';

// Takes the thread's records in sequence order. A newest turn request that the model API refused
// for its size asks for a rebuild. The first turn request on a transcript that a compaction or a
// rebuild opened would meet the same history again, so that overflow waits for you.
export function pickOverflow(records: readonly LogRecord[]): OverflowNeed | null {
  const transcript = collectTranscript(records);
  const [opening] = transcript;

  if (opening === undefined) {
    return null;
  }

  const turnRequests = transcript.filter((record) => isTurnRequest(record));
  const newest = turnRequests.at(-1);

  if (newest === undefined || !isOverflowed(transcript, newest.sequence)) {
    return null;
  }

  const reason = modelTranscriptOpenedCodec.decode(opening.payload).reason;
  const isRebuilt = reason === 'compaction' || reason === 'overflow';

  return isRebuilt && turnRequests.length === 1 ? 'wait' : 'rebuild';
}

function isOverflowed(transcript: readonly LogRecord[], request: number): boolean {
  return transcript.some((record) => {
    if (record.kind !== modelRequestEndedCodec.kind) {
      return false;
    }

    const ended = modelRequestEndedCodec.decode(record.payload);

    return ended.request === request && ended.error === 'overflow';
  });
}
