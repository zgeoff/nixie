import type { LiveRecord } from './use-live-records';

// The records of the loop harness that hold what the model was sent and answered. Each copies text
// that another record shows, so the log leaves them out unless its switch is on.
const transcriptKinds: ReadonlySet<string> = new Set([
  'model.transcript_opened',
  'model.input_added',
  'model.request_started',
  'model.message',
  'model.request_ended',
]);

export function isTranscriptRecord(record: LiveRecord): boolean {
  return transcriptKinds.has(record.kind);
}
