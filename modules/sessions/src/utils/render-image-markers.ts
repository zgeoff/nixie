import type { LogRecord } from '@heynixie/log/records';
import { ownerMessageCodec } from '@heynixie/tasks/inbox';
import { mintBlockID } from '@heynixie/wire/text';

export function renderImageMarkers(
  record: LogRecord,
  mint: () => string = mintBlockID,
): readonly string[] {
  const images = ownerMessageCodec.tryDecodePartial(record.payload)?.images;

  if (record.erasable.status !== 'readable' || images === undefined) {
    return [];
  }

  return images.map((_image, index) => `<dropped-image id="${mint()}" n="${index + 1}"/>`);
}
