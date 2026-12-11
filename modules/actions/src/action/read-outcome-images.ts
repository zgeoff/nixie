import type { Log, LogRecord } from '@heynixie/log/records';
import { readRecordAttachmentSizes, readRecordAttachments } from '@heynixie/log/records';
import type { ToolImage } from '@heynixie/tools/definition';
import type { ApprovedReply } from '@heynixie/tools/run';
import { imageMediaTypes } from '@heynixie/wire/loop';
import { isJSONObject } from './is-json-object';

// The pictures that a connector's result carried: their media types sit in the outcome's fields and
// their bytes are its attachments. A forgotten or unreadable picture is left out, and so is one
// whose stored type the caller does not take, whose bytes are never read.
export async function readOutcomeImages(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  outcome: LogRecord,
  isTaken: (mediaType: string) => boolean = () => true,
): Promise<readonly ToolImage[]> {
  const types =
    outcome.erasable.status === 'readable' ? outcome.erasable.fields['imageTypes'] : null;

  if (!Array.isArray(types)) {
    return [];
  }

  const taken = types.flatMap((mediaType, position) =>
    typeof mediaType === 'string' && isTaken(mediaType) ? [{ mediaType, position }] : [],
  );

  const found = await readRecordAttachments(log, [outcome.sequence], {
    positions: taken.map((image) => image.position),
  });

  const attached = found.get(outcome.sequence);
  const bytes = attached?.status === 'readable' ? attached.attachments : [];

  return taken.flatMap((image, index): ToolImage[] => {
    const read = bytes[index];

    return read === undefined ? [] : [{ mediaType: image.mediaType, bytes: read }];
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

// What a connector's result shows the model: its result with its pictures of a type a model input
// carries, or null when it carried none. A picture of any other type is never read.
export async function readOutcomeReply(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  outcome: LogRecord,
): Promise<ApprovedReply | null> {
  const result = outcome.erasable.status === 'readable' ? outcome.erasable.fields['result'] : null;

  if (!isJSONObject(result)) {
    return null;
  }

  const images = await readOutcomeImages(log, outcome, isImageMediaType);

  return images.length === 0 ? null : { result, images };
}

function isImageMediaType(mediaType: string): boolean {
  return imageMediaTypes.some((type) => type === mediaType);
}
