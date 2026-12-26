import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { StoryNixie } from './types.ts';

const actionRecord = z.object({ id: z.string(), operation: z.string() });
const activity = z.object({ records: z.array(actionRecord) });
const pageResult = z.object({ value: z.object({ viewID: z.string() }) });
const openedPage = z.object({ result: pageResult });

// The conversation opens the page, and the record of that action holds the ID of what it saw.
export async function openStoryPage(
  nixie: Pick<StoryNixie, 'act' | 'queueAnswers' | 'runWorker'>,
  url: string,
): Promise<string> {
  await nixie.act('conversation.post', { text: 'Go to the orchard shop.' });

  nixie.queueAnswers(
    { toolUses: [{ name: 'computer_browser_open', input: { url } }] },
    { text: 'The page is open.' },
  );

  await nixie.runWorker('threads.conversation-1');

  const listed = await nixie.act('kernel.activity', { limit: 200 });

  const opened = activity
    .parse(listed)
    .records.findLast((record) => record.operation === 'computer.browser-open');

  invariant(opened, 'the conversation opened the page');

  const shown = await nixie.act('kernel.result', { actionID: opened.id });

  return openedPage.parse(shown).result.value.viewID;
}
