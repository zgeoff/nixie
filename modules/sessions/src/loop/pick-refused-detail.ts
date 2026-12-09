import type { LogRecord } from '@heynixie/log/records';
import {
  modelRequestEndedCodec,
  modelRequestStartedCodec,
  requestEndedFieldsSchema,
} from '@heynixie/models';

export interface RefusedInput {
  // the reason the API gave, or undefined once a forget took it
  readonly detail: string | undefined;
}

// Takes the thread's records in sequence order. When the newest request that the model API refused
// as the caller's fault sent this input, gives the reason the API gave, which the refused end
// keeps, so a step that a kill cut reports the same reason. Gives null for any other input.
export function pickRefusedDetail(
  records: readonly LogRecord[],
  inputHash: string,
): RefusedInput | null {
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

  const fields =
    refused.erasable.status === 'readable'
      ? requestEndedFieldsSchema.safeParse(refused.erasable.fields).data
      : undefined;

  return { detail: fields?.detail };
}
