import type { StoryPart } from './types.ts';

// A provider connected twice then disconnected, a model that the user typed in, a model of its own for
// the conversation and small requests, a named model removed again, and a smaller window.
export const MODELS_STORY: StoryPart = {
  feature: 'models',
  write: async (nixie) => {
    await nixie.act('models.connect', { provider: 'openrouter', key: 'the-first-orchard-key' });
    await nixie.act('models.connect', { provider: 'openrouter', key: 'the-second-orchard-key' });
    await nixie.act('models.disconnect', { provider: 'openrouter' });

    await nixie.act('models.set-model', {
      provider: 'home',
      id: 'orchard-new',
      model: {
        contextWindow: 256_000,
        efforts: ['high', 'low'],
        prices: {
          input: 1.5,
          output: 6,
          longPrompt: { input: 3, output: 12, overTokens: 128_000 },
        },
        pictures: null,
      },
    });

    await nixie.act('models.choose', {
      conversation: { provider: 'home', model: 'orchard-large', effort: 'high', cacheFor: 'hour' },
      small: { provider: 'shed', model: 'orchard-small' },
      agentModels: {
        careful: {
          choice: { provider: 'home', model: 'orchard-large', effort: 'high' },
          about: 'For long research.',
        },
        quick: { choice: { provider: 'shed', model: 'orchard-small' }, about: 'For a short look.' },
      },
      contextWindows: { conversation: 150_000 },
    });

    await nixie.act('models.choose', { agentModels: { quick: null } });
  },
  reads: [
    {
      operation: 'models.read',
      input: {},
      fields: ['conversation', 'small', 'agentModels', 'contextWindows'],
    },
  ],
  dataKeys: [
    'payload.values.choices.taskModels',
    'payload.values.choices.agentModels',
    'input.agentModels',
  ],
};
