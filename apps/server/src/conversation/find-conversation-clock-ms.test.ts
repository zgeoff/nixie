import { expect, test } from 'bun:test';
import { buildTestModelsConfig } from '../test-utils/build-test-models-config';
import { findConversationClockMs } from './find-conversation-clock-ms';

test('it returns the clock interval for a loop conversation', () => {
  const models = buildTestModelsConfig({ modelURL: 'https://models.example.test' });

  expect(findConversationClockMs({ models, conversation: { wake_after: 900_000 } })).toBe(900_000);
});

test('it leaves the clock off when the conversation section is absent', () => {
  const models = buildTestModelsConfig({ modelURL: 'https://models.example.test' });

  expect(findConversationClockMs({ models })).toBeUndefined();
});

test('it ignores the clock interval for an Agent SDK conversation', () => {
  const models = buildTestModelsConfig({
    modelURL: 'https://models.example.test',
    harness: 'agent-sdk',
  });

  expect(
    findConversationClockMs({ models, conversation: { wake_after: 900_000 } }),
  ).toBeUndefined();
});
