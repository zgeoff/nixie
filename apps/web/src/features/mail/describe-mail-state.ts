import type { ListedMail } from './types.ts';

const STATE_WORDS: Readonly<Record<NonNullable<ListedMail['state']>, string | null>> = {
  queued: 'Queued',
  sent: 'Sent',
  failed: 'Not sent',
  unsure: 'Delivery unknown',
};

// What a sent mail says of itself when it did not go as it should, or null. A mail that arrived has no
// state.
export function describeMailState(state: ListedMail['state']): string | null {
  return state === undefined ? null : STATE_WORDS[state];
}
