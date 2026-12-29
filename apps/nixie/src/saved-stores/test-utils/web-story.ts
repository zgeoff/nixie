import type { StoryNixie, StoryPart } from './types.ts';

// A conversation that searched starts afresh, which drops its links. In the next one the assistant
// searches, reads a page that it found, follows a link to one that is gone, and searches again with a
// key that the provider refuses, which gives the charge back.
export const WEB_STORY: StoryPart = {
  feature: 'web',
  write: async (nixie) => {
    await nixie.act('web.connect', { key: 'pear-pear-pear-pear' });
    await nixie.act('conversation.post', { text: 'When do marrows come up?' });

    nixie.queueAnswers(
      { toolUses: [{ name: 'web_search', input: { query: 'when marrows come up' } }] },
      { text: 'They come up in June.' },
    );

    await nixie.runWorker('threads.conversation-1');
    await nixie.act('conversation.start-fresh', {});

    await writeReading(nixie);

    await nixie.act('conversation.post', { text: 'Set up web search with a replacement key.' });

    nixie.queueAnswers(
      { toolUses: [{ name: 'web_connect', input: { key: 'plum-plum-plum-plum' } }] },
      { text: 'The connection card is ready.' },
    );

    await nixie.runWorker('threads.conversation-1');
  },
  reads: [
    { operation: 'web.connection', input: {} },
    { operation: 'spending.list-charges', input: { tool: 'web.search', period: 'month' } },
  ],
};

async function writeReading(nixie: StoryNixie): Promise<void> {
  await nixie.act('conversation.post', { text: 'And how do I sow them?' });

  nixie.queueAnswers(
    { toolUses: [{ name: 'web_search', input: { query: 'how to sow marrows' } }] },
    { toolUses: [{ name: 'web_fetch', input: { linkID: 'L1' } }] },
    { toolUses: [{ name: 'web_fetch', input: { linkID: 'L2' } }] },
    { toolUses: [{ name: 'web_search', input: { query: 'when leeks come up' } }] },
    { text: 'Sow each one in May.' },
  );

  await nixie.runWorker('threads.conversation-1');
}
