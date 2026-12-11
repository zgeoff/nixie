import type { LogRecord } from '@heynixie/log/records';
import { readRecordAttachmentSizes } from '@heynixie/log/records';
import { ownerMessageCodec } from '@heynixie/tasks/inbox';
import type { ApprovedReply } from '@heynixie/tools/run';
import { imageMediaTypes } from '@heynixie/wire/loop';
import { toBase64Length } from '../loop/to-base64-length';
import type { ImageTally } from '../types';
import { readActionImageSizes } from './read-action-result';
import type { InboxContext } from './read-inbox-messages';

// The images an inbox record shows the model, counted from the sizes of their bytes, so a reader
// checks them against an image limit before it reads or encodes any of them. It counts what the
// message that the inbox renders holds: your images, and an approved call's of a type it carries.
export async function readImageTally(
  context: InboxContext,
  record: LogRecord,
  reply: ApprovedReply | null,
): Promise<ImageTally> {
  const owned = await readOwnerImageSizes(context, record);
  const action = await readActionImageSizes(context, record, reply);

  const sizes = [
    ...owned,
    ...action.flatMap((image) =>
      imageMediaTypes.some((type) => type === image.mediaType) ? [image.bytes] : [],
    ),
  ];

  return {
    count: sizes.length,
    bytes: sizes.reduce((total, size) => total + toBase64Length(size), 0),
  };
}

async function readOwnerImageSizes(
  context: InboxContext,
  record: LogRecord,
): Promise<readonly number[]> {
  const images = ownerMessageCodec.tryDecodePartial(record.payload)?.images;

  if (record.erasable.status !== 'readable' || images === undefined) {
    return [];
  }

  const found = await readRecordAttachmentSizes(context.log, [record.sequence]);

  const sizes = found.get(record.sequence) ?? [];

  return images.flatMap((_image, index) => {
    const size = sizes[index];

    return size === undefined ? [] : [size];
  });
}
