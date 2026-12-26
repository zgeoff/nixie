import type { PictureLimit } from '../../types.ts';
import { isWithinPictureLimit } from './is-within-picture-limit.ts';

export interface BatchFacts {
  readonly limit: PictureLimit;

  // The pictures that the turn already holds.
  readonly held: PictureLimit;

  // How many messages the turn takes whatever pictures it holds.
  readonly minimum: number;
}

export interface BatchSize {
  readonly count: number;

  // No later message joins the batch.
  readonly isFull: boolean;
}

// How many of the unread messages, oldest first, the turn reads now, from the pictures of each. The rest
// wait for the next turn, so that each turn's pictures fit one request. The order never changes, so a
// message behind one that waits waits too.
export function pickPictureBatch(tallies: readonly PictureLimit[], facts: BatchFacts): BatchSize {
  let held = facts.held;

  for (const [index, tally] of tallies.entries()) {
    const next = { count: held.count + tally.count, bytes: held.bytes + tally.bytes };
    const hasRoom = tally.count === 0 || isWithinPictureLimit(next, facts.limit);

    if (!hasRoom && index + 1 >= facts.minimum) {
      return { count: Math.max(index, facts.minimum), isFull: true };
    }

    held = next;
  }

  return { count: tallies.length, isFull: false };
}
