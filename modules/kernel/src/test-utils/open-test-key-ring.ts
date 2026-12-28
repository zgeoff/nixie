import { openLocalKeyRing } from '@heynixie/events';

export function openTestKeyRing() {
  return openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 1));
}
