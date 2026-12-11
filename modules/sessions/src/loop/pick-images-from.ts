import type { LogRecord } from '@heynixie/log/records';
import { modelInputAddedCodec } from '@heynixie/models';

// The first record of the transcript whose images still go to the model: the `from` of the newest
// images record, or 0 when no images record leaves any out.
export function pickImagesFrom(transcript: readonly LogRecord[]): number {
  const record = transcript.findLast(
    (entry) =>
      entry.kind === modelInputAddedCodec.kind &&
      modelInputAddedCodec.decode(entry.payload).source === 'images',
  );

  return record === undefined ? 0 : (modelInputAddedCodec.decode(record.payload).from ?? 0);
}
