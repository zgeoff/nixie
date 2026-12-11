import type { LogRecord } from '@heynixie/log/records';
import {
  inputAddedFieldsSchema,
  modelInputAddedCodec,
  modelTranscriptOpenedCodec,
} from '@heynixie/models';
import type { ImageBlock } from './types';

// The image blocks of an opening or an input record, in block order. A record with no readable
// fields holds none the step could send.
export function collectImageBlocks(record: LogRecord): readonly ImageBlock[] {
  if (
    record.erasable.status !== 'readable' ||
    (record.kind !== modelTranscriptOpenedCodec.kind && record.kind !== modelInputAddedCodec.kind)
  ) {
    return [];
  }

  const fields = inputAddedFieldsSchema.parse(record.erasable.fields);

  return fields.messages.flatMap((message) =>
    message.content.filter((block): block is ImageBlock => block.type === 'image'),
  );
}
