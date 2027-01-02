import { expect, mock, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { runRead } from '../../system/act/run-read.ts';
import { pickQuestionSource } from '../../system/questions/pick-question-source.ts';
import { pickSubjectNamer } from '../../system/subjects/pick-subject-namer.ts';
import { buildMockQuestion } from '../../system/test-utils/build-mock-question.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { conversationModule } from './conversation-module.tsx';
import { nameConversationSubject } from './name-conversation-subject.ts';
import { buildMockThreadRead } from './test-utils/build-mock-thread-read.ts';

test.each([
  { type: 'threads.message', id: 'message-1', expected: 'a message' },
  { type: 'conversation.message', id: 'message-1', expected: 'a message' },
])('it names a $type as $expected', async (row) => {
  const subject = { type: row.type, id: row.id };

  const named = await pickSubjectNamer([conversationModule], subject)?.name(subject, mock());

  expect(named).toBe(row.expected);
});

test('it names a stored question that holds only the inbox of a thread from before threads', async () => {
  const read = buildMockThreadRead();
  const stub = buildStubNixie({ 'conversation.read-thread': read });

  const source = pickQuestionSource(
    [conversationModule],
    buildMockQuestion({ cause: [{ type: 'threads.thread', id: 'conversation' }] }),
  );

  invariant(source !== null);

  const name = await nameConversationSubject(source, (operation, input) =>
    runRead(stub.nixie, operation, input),
  );

  expect(name).toBe('the thread “Conversation”');
});

test('it gives no name to an inbox that no thread shares its ID with', async () => {
  const stub = buildStubNixie({});

  stub.updateResult('conversation.read-thread', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'unknown-thread' },
    sentence: 'No thread has this ID.',
  });

  const name = await nameConversationSubject(
    { type: 'threads.thread', id: 'inbox-2' },
    (operation, input) => runRead(stub.nixie, operation, input),
  );

  expect(name).toBeNull();
});

test('it names what an agent of a thread asked after the subject of that thread', async () => {
  const read = buildMockThreadRead();

  const stub = buildStubNixie({
    'conversation.read-thread': { ...read, thread: { ...read.thread, subject: 'Order the seeds' } },
  });

  const source = pickQuestionSource(
    [conversationModule],
    buildMockQuestion({
      cause: [
        { type: 'threads.thread', id: 'inbox-2' },
        { type: 'conversation.membership', id: 'membership-2' },
        { type: 'conversation.thread', id: 'thread-2' },
      ],
    }),
  );

  invariant(source !== null);

  const name = await nameConversationSubject(source, (operation, input) =>
    runRead(stub.nixie, operation, input),
  );

  expect({ name, calls: stub.calls }).toStrictEqual({
    name: 'the thread “Order the seeds”',
    calls: [{ operation: 'conversation.read-thread', input: { threadID: 'thread-2' } }],
  });
});
