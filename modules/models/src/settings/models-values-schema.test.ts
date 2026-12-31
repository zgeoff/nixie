import { expect, test } from 'bun:test';
import { modelsValuesSchema } from './models-values-schema.ts';

test('it reads the named models of an older settings event, which names them for tasks', () => {
  const result = modelsValuesSchema.shape.choices.safeParse({
    conversation: null,
    small: null,
    taskModels: {
      detailed: {
        choice: { provider: 'home', model: 'orchard-large', effort: 'high' },
        about: 'For detailed inventories.',
      },
    },
  });

  expect(result.data).toStrictEqual({
    conversation: null,
    small: null,
    agentModels: {
      detailed: {
        choice: { provider: 'home', model: 'orchard-large', effort: 'high' },
        about: 'For detailed inventories.',
      },
    },
  });
});
