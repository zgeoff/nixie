import { expect, test } from 'bun:test';
import { pickLeftBehindText } from './pick-left-behind-text.ts';

test.each([
  {
    name: "a call of the assistant's",
    record: {
      operation: 'notebook.write',
      actorID: 'assistant',
      cause: [{ type: 'threads.thread', id: 'conversation' }],
    },
    text: 'What nixie wrote to make this call stays in its own record of the conversation.',
  },
  {
    name: 'a code run',
    record: {
      operation: 'code.run',
      actorID: 'assistant',
      cause: [{ type: 'threads.thread', id: 'conversation' }],
    },
    text: "The program stays in nixie's own record of the conversation, and the caption of each file it sent stays too.",
  },
  {
    name: 'an action it could not read',
    record: null,
    text: 'What nixie wrote to make this call stays in its own record of the conversation.',
  },
  {
    name: 'your own action in a thread',
    record: {
      operation: 'conversation.post',
      actorID: 'you',
      cause: [{ type: 'threads.thread', id: 'conversation' }],
    },
    text: null,
  },
  {
    name: 'an action outside every thread',
    record: { operation: 'devices.enrol', actorID: 'sign-in', cause: [] },
    text: null,
  },
])('it says what a forget leaves of $name', (row) => {
  expect(pickLeftBehindText(row.record, 'you', [{ programOperations: ['code.run'] }])).toBe(
    row.text,
  );
});
