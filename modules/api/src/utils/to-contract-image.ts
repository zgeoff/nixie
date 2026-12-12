import type { ViewImage } from '@heynixie/memory';

export function toContractImage(image: ViewImage | null) {
  return image === null
    ? null
    : { thread: image.thread, sequence: image.messageSequence, position: image.image - 1 };
}
