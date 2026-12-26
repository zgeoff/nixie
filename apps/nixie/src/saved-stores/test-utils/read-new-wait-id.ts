import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { StoryNixie } from './types.ts';

const subject = z.object({ type: z.string(), id: z.string() });
const record = z.object({ reads: z.array(subject) });
const activityPage = z.object({ records: z.tuple([record]) });

// The ID of the wait that the newest action set. Only the record of that action names it.
export async function readNewWaitID(nixie: StoryNixie): Promise<string> {
  const page = await nixie.act('kernel.activity', { newestFirst: true, limit: 1 });

  const [newest] = activityPage.parse(page).records;
  const wait = newest.reads.find((read) => read.type === 'threads.wait');

  invariant(wait, 'the newest action set a wait');

  return wait.id;
}
