import type { StoryPart } from './types.ts';

const CONVERSATION = 'threads.conversation-1';

// A model request of an unknown price, then one with a price.
export const SPENDING_STORY: StoryPart = {
  feature: 'spending',
  write: async (nixie) => {
    await nixie.act('conversation.post', { text: 'What did the seeds cost?' });

    nixie.queueAnswers({ text: 'Four dollars.' });

    await nixie.runWorker(CONVERSATION);

    await nixie.act('models.choose', {
      conversation: { provider: 'shed', model: 'orchard-small' },
    });

    await nixie.act('conversation.post', { text: 'And the soil?' });

    nixie.queueAnswers({ text: 'Nine dollars.' });

    await nixie.runWorker(CONVERSATION);
  },
  reads: [
    { operation: 'spending.read', input: {} },
    { operation: 'spending.list-charges', input: { tool: 'web.search', period: 'month' } },
  ],
};
