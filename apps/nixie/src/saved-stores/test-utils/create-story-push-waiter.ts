import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { StoryNixie } from './types.ts';

type StoryReader = Pick<StoryNixie, 'act'>;

const sendSchema = z.object({ outcome: z.string() });

const record = z.object({
  id: z.string(),
  operation: z.string(),
  sends: z.array(sendSchema),
});

const activity = z.object({ hasMore: z.boolean(), records: z.array(record) });

export async function createStoryPushWaiter(
  nixie: StoryReader,
): Promise<(expected: number) => Promise<void>> {
  // A send that finishes moves its action to the front. Keep open actions out of both
  // the count and the choice of a stable boundary.
  const read = await nixie.act('kernel.activity', { state: 'open' });

  const open = activity.parse(read);

  invariant(!open.hasMore, 'too many open actions to identify prior pushes');

  const prior = new Set(open.records.map((action) => action.id));

  const before = await readThroughAction(nixie, 1, (id) => !prior.has(id));

  invariant(before !== null, 'no stable action in the newest 200 actions');

  return async (expected) => {
    const count = await waitFor(async () => {
      await waitForQuiet();

      const page = await readThroughAction(nixie, 8, (id) => id === before.boundary);

      if (page === null || page.boundary !== before.boundary) {
        return null;
      }

      const completed = new Set<string>();

      for (const action of page.records) {
        if (prior.has(action.id) || action.operation !== 'notifications.push') {
          continue;
        }

        invariant(!action.sends.some((send) => send.outcome === 'pending'), 'a push is pending');

        if (action.sends.some((send) => send.outcome === 'done')) {
          completed.add(action.id);
        }
      }

      invariant(completed.size >= expected, 'a push has no outcome yet');

      return completed.size;
    });

    invariant(count !== null, 'the push boundary is missing from the newest 200 actions');
    invariant(count === expected, `expected ${expected} completed pushes, saw ${count}`);
  };
}

const MAX_ACTIVITY = 200;

// Every request goes into the saved store. Its recorded shapes cover newest-first reads
// with a limit, so expand the page until it includes the boundary.
async function readThroughAction(
  nixie: StoryReader,
  initial: number,
  matches: (id: string) => boolean,
) {
  let limit = initial;

  for (;;) {
    const read = await nixie.act('kernel.activity', { newestFirst: true, limit });

    const page = activity.parse(read);
    const index = page.records.findIndex((action) => matches(action.id));

    if (index !== -1) {
      return { boundary: page.records[index]?.id, records: page.records.slice(0, index) };
    }

    if (!page.hasMore) {
      return { boundary: undefined, records: page.records };
    }

    if (limit === MAX_ACTIVITY) {
      return null;
    }

    limit = Math.min(limit * 2, MAX_ACTIVITY);
  }
}
