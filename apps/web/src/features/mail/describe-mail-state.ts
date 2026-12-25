import type { ListedMail } from './types.ts';

const STATE_WORDS: Readonly<Record<ListedMail['state'], string | null>> = {
  received: null,
  queued: 'nixie has not heard yet that it went.',
  sent: null,
  failed: 'It did not go.',
  unsure: 'Nobody can tell whether it went.',
};

// What a mail says of itself when it did not arrive or go as it should, or null.
export function describeMailState(state: ListedMail['state']): string | null {
  return STATE_WORDS[state];
}
