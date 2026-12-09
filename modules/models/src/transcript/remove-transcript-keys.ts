import type { Log } from '@heynixie/log/records';
import { removeThreadKindKeys } from '@heynixie/log/records';

// The 4 transcript kinds that hold erasable fields. model.request_started holds none.
const transcriptKinds = [
  'model.transcript_opened',
  'model.input_added',
  'model.message',
  'model.request_ended',
] as const;

// Removes the key of every transcript record on the thread before the sequence, or of every one
// when the sequence is null, and answers how many keys it removed.
export function removeTranscriptKeys(
  log: Pick<Log, 'writer'>,
  thread: string,
  beforeSequence: number | null,
): Promise<number> {
  return removeThreadKindKeys(log, { thread, kinds: transcriptKinds, beforeSequence });
}
