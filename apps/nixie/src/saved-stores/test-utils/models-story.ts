import type { StoryPart } from './types.ts';

// A profile with prices for the conversation and one without for tasks, and one removed again.
export const MODELS_STORY: StoryPart = {
  feature: 'models',
  write: async (nixie) => {
    await nixie.act('models.set-profile', {
      profileID: 'greenhouse',
      model: 'orchard-large',
      effort: 'high',
      cacheLifetime: 'long',
      maxTokens: 8000,
      contextWindow: 200_000,
      prices: {
        input: 1,
        cache_write: 2,
        cache_write_1h: 3,
        cached_input: 0.5,
        output: 4,
        long_prompt: {
          over_tokens: 100_000,
          input: 2,
          cache_write: 4,
          cache_write_1h: 6,
          cached_input: 1,
          output: 8,
        },
      },
    });

    await nixie.act('models.set-profile', {
      profileID: 'potting-shed',
      model: 'orchard-small',
      effort: 'low',
      contextWindow: 100_000,
      prices: null,
    });

    await nixie.act('models.set-profile', {
      profileID: 'compost-heap',
      model: 'orchard-small',
      effort: 'low',
      contextWindow: 100_000,
      prices: null,
    });

    await nixie.act('models.set-roles', { conversation: 'greenhouse', task: 'compost-heap' });
    await nixie.act('models.set-roles', { task: null });
    await nixie.act('models.remove-profile', { profileID: 'compost-heap' });
    await nixie.act('models.set-roles', { task: 'potting-shed' });
  },
  reads: [{ operation: 'models.read', input: {} }],
  dataKeys: ['payload.values.profiles'],
};
