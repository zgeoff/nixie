import type { LogRecord } from '@heynixie/log/records';
import { modelRequestEndedCodec, modelRequestStartedCodec } from '@heynixie/models';

// Takes the thread's records in sequence order. When the newest request that the model API refused
// as the caller's fault sent this input, gives that request's sequence, so a step that a kill cut
// names the same request. Gives null for any other input.
export function pickRefusedRequest(
  records: readonly LogRecord[],
  inputHash: string,
): number | null {
  const refused = records.findLast(
    (record) =>
      record.kind === modelRequestEndedCodec.kind &&
      modelRequestEndedCodec.decode(record.payload).error === 'invalid_request',
  );

  if (refused === undefined) {
    return null;
  }

  const request = modelRequestEndedCodec.decode(refused.payload).request;
  const started = records.find((record) => record.sequence === request);

  if (
    started === undefined ||
    modelRequestStartedCodec.decode(started.payload).inputHash !== inputHash
  ) {
    return null;
  }

  return request;
}
