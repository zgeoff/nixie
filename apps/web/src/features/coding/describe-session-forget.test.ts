import { expect, test } from 'bun:test';
import { describeSessionForget } from './describe-session-forget.ts';

test('it says what goes with a session and what the coding service keeps', async () => {
  const described = await describeSessionForget({ type: 'coding.session', id: 'session-1' });

  expect(described?.lines.map((line) => line.sentence)).toStrictEqual([
    'Its name, its brief, its notes, its answers and your messages to it go, also from the conversation.',
    'The coding service keeps its own copy.',
  ]);
});

test('it says nothing of a subject that is no session', async () => {
  const described = await describeSessionForget({ type: 'notebook.note', id: 'note-1' });

  expect(described).toBeNull();
});
