import { expect, test } from 'bun:test';
import { buildMockConversionContext } from './build-mock-conversion-context.ts';

test('it builds a context with one imported task, for the assistant', () => {
  const context = buildMockConversionContext();

  expect({
    tasks: [...context.taskIDs],
    operations: [...context.effects.keys()],
    assistantID: context.assistantID,
  }).toStrictEqual({
    tasks: [['tidy-notes', 'task-tidy']],
    operations: ['notebook.write', 'notebook.read', 'mail.send', 'mail.read', 'reminders.set'],
    assistantID: 'assistant',
  });
});

test('it takes overrides on top', () => {
  expect(buildMockConversionContext({ assistantID: 'helper' }).assistantID).toBe('helper');
});
