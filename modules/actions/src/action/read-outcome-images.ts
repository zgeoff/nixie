import type { Log, LogRecord } from '@heynixie/log/records';
import { readRecordAttachmentSizes, readRecordAttachments } from '@heynixie/log/records';
import type { ToolImage } from '@heynixie/tools/definition';
import type { ApprovedReply } from '@heynixie/tools/run';
import { isJSONObject } from './is-json-object';

// The pictures that a connector's result carried: their media types sit in the outcome's fields and
// their bytes are its attachments. A forgotten or unreadable picture is left out.
export async function readOutcomeImages(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  outcome: LogRecord,
): Promise<readonly ToolImage[]> {
  const types =
    outcome.erasable.status === 'readable' ? outcome.erasable.fields['imageTypes'] : null;

  if (!Array.isArray(types)) {
    return [];
  }

  const found = await readRecordAttachments(log, [outcome.sequence]);

  const attached = found.get(outcome.sequence);
  const bytes = attached?.status === 'readable' ? attached.attachments : [];

  return types.flatMap((mediaType, index): ToolImage[] => {
    const image = bytes[index];

    return typeof mediaType === 'string' && image !== undefined
      ? [{ mediaType, bytes: image }]
      : [];
  });
}

export interface OutcomeImageSize {
  readonly mediaType: string;
  readonly bytes: number;
}

// The type and the count of bytes of each picture that a connector's result shows the model, from
// the sizes of the outcome's attachments, so a caller sizes the pictures without reading them.
export async function readOutcomeImageSizes(
  log: Pick<Log, 'writer'>,
  outcome: LogRecord,
): Promise<readonly OutcomeImageSize[]> {
  const fields = outcome.erasable.status === 'readable' ? outcome.erasable.fields : null;
  const types = fields?.['imageTypes'];

  if (!isJSONObject(fields?.['result']) || !Array.isArray(types)) {
    return [];
  }

  const found = await readRecordAttachmentSizes(log, [outcome.sequence]);

  const sizes = found.get(outcome.sequence) ?? [];

  return types.flatMap((mediaType, index): OutcomeImageSize[] => {
    const bytes = sizes[index];

    return typeof mediaType === 'string' && bytes !== undefined ? [{ mediaType, bytes }] : [];
  });
}

// What a connector's result shows the model: its result with its pictures, or null when it carried
// none.
export async function readOutcomeReply(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  outcome: LogRecord,
): Promise<ApprovedReply | null> {
  const result = outcome.erasable.status === 'readable' ? outcome.erasable.fields['result'] : null;

  if (!isJSONObject(result)) {
    return null;
  }

  const images = await readOutcomeImages(log, outcome);

  return images.length === 0 ? null : { result, images };
}
