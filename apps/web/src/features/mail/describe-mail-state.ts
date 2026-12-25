import type { ListedMail } from './types.ts';

const STATE_WORDS: Readonly<Record<NonNullable<ListedMail['state']>, string | null>> = {
  queued: 'nixie has not heard yet that it went.',
  sent: null,
  failed: 'It did not go.',
  unsure: 'Nobody can tell whether it went.',
};

// What a sent mail says of itself when it did not go as it should, or null. A mail that arrived has no
// state.
export function describeMailState(state: ListedMail['state']): string | null {
  return state === undefined ? null : STATE_WORDS[state];
}
