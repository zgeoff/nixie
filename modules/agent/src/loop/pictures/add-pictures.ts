import type { ModelMessage, ModelPicture } from '../../types.ts';
import type { RecordPicture } from './collect-pictures.ts';
import type { PicturePlan } from './plan-pictures.ts';

export interface RequestPictures extends PicturePlan {
  // The base64 bytes by file ID, for each picture that could be read.
  readonly data: ReadonlyMap<string, string>;
}

// Every picture as its marker.
export const NO_PICTURES: RequestPictures = {
  shown: new Map(),
  oversized: new Set(),
  notices: new Map(),
  data: new Map(),
};

type Pictured = Extract<ModelMessage, { readonly text: string }>;

// Puts a record's pictures beside its words. A picture that doesn't go leaves its marker in them.
export function addPictures<Message extends Pictured>(
  message: Message,
  eventID: string,
  pictures: readonly RecordPicture[],
  request: RequestPictures,
): Message {
  const isMarked = message.role === 'user';
  const isShown = request.shown.has(eventID);
  const shown: ModelPicture[] = [];
  const markers: string[] = [];

  for (const picture of pictures) {
    const data = isShown ? request.data.get(picture.fileID) : undefined;

    if (data === undefined) {
      markers.push(picture.marker);
    } else {
      shown.push({
        ...(isMarked ? { marker: picture.marker } : {}),
        mediaType: picture.mediaType,
        data,
      });
    }
  }

  return {
    ...message,
    text: [message.text, ...markers].join('\n'),
    ...(shown.length === 0 ? {} : { pictures: shown }),
  };
}
