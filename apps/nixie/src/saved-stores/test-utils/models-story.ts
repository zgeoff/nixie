import type { StoryPart } from './types.ts';

// The conversation, tasks and small requests each on a model of their own, with a task model removed
// again, and a provider that is connected twice, then disconnected.
export const MODELS_STORY: StoryPart = {
  feature: 'models',
  write: async (nixie) => {
    await nixie.act('models.connect', { provider: 'openrouter', key: 'the-first-orchard-key' });
    await nixie.act('models.connect', { provider: 'openrouter', key: 'the-second-orchard-key' });
    await nixie.act('models.disconnect', { provider: 'openrouter' });

    await nixie.act('models.choose', {
      conversation: { provider: 'home', model: 'orchard-large', effort: 'high', cacheFor: 'hour' },
      task: { provider: 'home', model: 'orchard-large', effort: 'low' },
      small: { provider: 'shed', model: 'orchard-small' },
      taskModels: {
        careful: {
          choice: { provider: 'home', model: 'orchard-large', effort: 'high' },
          about: 'For long research.',
          asksFirst: true,
        },
        quick: { choice: { provider: 'shed', model: 'orchard-small' }, about: 'For a short look.' },
      },
    });

    await nixie.act('models.choose', { taskModels: { quick: null } });
  },
  reads: [{ operation: 'models.read', input: {} }],
  dataKeys: ['payload.values.choices.taskModels'],
};
