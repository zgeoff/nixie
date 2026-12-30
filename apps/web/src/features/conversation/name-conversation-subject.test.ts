import { expect, mock, test } from 'bun:test';
import { pickSubjectNamer } from '../../system/subjects/pick-subject-namer.ts';
import { conversationModule } from './conversation-module.tsx';

test.each([
  { type: 'threads.thread', id: 'conversation', expected: 'the conversation' },
  { type: 'threads.message', id: 'message-1', expected: 'a message' },
  { type: 'conversation.message', id: 'message-1', expected: 'a message' },
])('it names a $type as $expected', async (row) => {
  const subject = { type: row.type, id: row.id };

  const named = await pickSubjectNamer([conversationModule], subject)?.name(subject, mock());

  expect(named).toBe(row.expected);
});
