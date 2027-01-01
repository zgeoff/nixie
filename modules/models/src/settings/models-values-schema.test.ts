import { expect, test } from 'bun:test';
import { modelsValuesSchema } from './models-values-schema.ts';

test('it reads the saved conversation, small and named model choices', () => {
  const choice = {
    provider: 'orchard',
    model: 'pear-1',
    effort: 'high',
    cacheFor: 'hour',
    upstream: 'hedge',
  } as const;

  const saved = {
    conversation: choice,
    small: null,
    agentModels: { careful: { choice, about: 'For counting seed packets.' } },
  };

  expect(modelsValuesSchema.shape.choices.parse(saved)).toStrictEqual(saved);
});

test.each([
  { title: 'the named models are missing', fields: {} },
  { title: 'the task model map remains', fields: { agentModels: {}, taskModels: {} } },
  { title: 'the default task choice remains', fields: { agentModels: {}, task: null } },
])('it rejects a saved choice when $title', (row) => {
  const parsed = modelsValuesSchema.shape.choices.safeParse({
    conversation: null,
    small: null,
    ...row.fields,
  });

  expect(parsed.success).toBe(false);
});

test('it keeps an explicitly empty map of named models', () => {
  const saved = { conversation: null, small: null, agentModels: {} };

  expect(modelsValuesSchema.shape.choices.parse(saved)).toStrictEqual(saved);
});

test('it rejects a saved context window for the retired task role', () => {
  const parsed = modelsValuesSchema.shape.contextWindows.safeParse({
    conversation: 12_000,
    task: 24_000,
  });

  expect(parsed.success).toBe(false);
});
