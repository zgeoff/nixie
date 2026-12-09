import { expect, test } from 'bun:test';
import { modelRequestStartedCodec } from './model-request-started-codec';

test('it decodes the payload a writer encodes', () => {
  const payload = modelRequestStartedCodec.encode({
    model: 'claude-test-1',
    profile: 'chat-direct',
    purpose: 'turn',
    stepKey: 'task-1:step-3',
    inputHash: 'ef'.repeat(32),
    inputBytes: 18_204,
  });

  expect(modelRequestStartedCodec.decode(payload)).toStrictEqual({
    model: 'claude-test-1',
    profile: 'chat-direct',
    purpose: 'turn',
    stepKey: 'task-1:step-3',
    inputHash: 'ef'.repeat(32),
    inputBytes: 18_204,
  });
});

test('it refuses the input text in the payload', () => {
  expect(() =>
    modelRequestStartedCodec.parse({
      model: 'claude-test-1',
      profile: 'chat-direct',
      purpose: 'turn',
      stepKey: 'task-1:step-3',
      inputHash: 'ef'.repeat(32),
      inputBytes: 18_204,
      input: 'How is bed 3?',
    }),
  ).toThrow(/input/u);
});
