import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../../system/test-utils/build-mock-action-record.ts';
import { collectSentMessages } from './collect-sent-messages.ts';

test('it gives each message its task, and the time it came to the task after a card', () => {
  const allow = { kind: 'allow', reason: { text: 'Your rules allow it.', credits: [] } } as const;

  const messages = collectSentMessages([
    buildMockActionRecord({ id: 'action-1' }),
    buildMockActionRecord({
      id: 'action-2',
      operation: 'tasks.message',
      cause: [{ type: 'threads.thread', id: 'conversation' }],
      atMs: 1000,
      rulings: [
        { check: 'new', phase: 'before-prepare', ruling: allow, atMs: 1000 },
        { check: 'answer', phase: 'commit', ruling: allow, atMs: 9000 },
      ],
      summary: {
        sentence: 'Message a task',
        fields: [
          { label: 'Task', value: 'Moss watch' },
          { label: 'Message', value: 'Is the moss dry?' },
        ],
      },
      sources: [
        { type: 'threads.message', id: 'message-1' },
        { type: 'tasks.task', id: 'task-9' },
        { type: 'threads.thread', id: 'tasks/task-9/quiet' },
      ],
    }),
  ]);

  expect(messages).toStrictEqual([
    {
      actionID: 'action-2',
      atMs: 1000,
      taskID: 'task-9',
      taskName: 'Moss watch',
      sentAtMs: 9000,
      messageID: 'message-1',
      threadID: 'tasks/task-9/quiet',
    },
  ]);
});

test("it gives a message that waits for the task's next start no place", () => {
  const messages = collectSentMessages([
    buildMockActionRecord({
      operation: 'tasks.message',
      cause: [{ type: 'threads.thread', id: 'conversation' }],
      summary: { sentence: 'Message a task', fields: [{ label: 'Task', value: 'Moss watch' }] },
      sources: [{ type: 'tasks.task', id: 'task-9' }],
    }),
  ]);

  expect(messages).toStrictEqual([
    {
      actionID: 'action-1',
      atMs: 1_800_000_000_000,
      taskID: 'task-9',
      taskName: 'Moss watch',
      sentAtMs: 1_800_000_000_000,
      messageID: null,
      threadID: null,
    },
  ]);
});

test.each([
  { title: 'that the task refused', overrides: { result: 'refused' as const } },
  { title: 'that you rejected', overrides: { result: 'rejected' as const } },
  { title: 'whose words were forgotten', overrides: { summary: null } },
  { title: 'that names no task', overrides: { sources: 'untraced' as const } },
  { title: 'that you sent on a page', overrides: { cause: [] } },
  {
    title: 'that another subject with the ID of the conversation caused',
    overrides: { cause: [{ type: 'garden.bed', id: 'conversation' }] },
  },
])('it leaves out a message $title', (row) => {
  const messages = collectSentMessages([
    buildMockActionRecord({
      operation: 'tasks.message',
      cause: [{ type: 'threads.thread', id: 'conversation' }],
      summary: { sentence: 'Message a task', fields: [{ label: 'Task', value: 'Moss watch' }] },
      sources: [{ type: 'tasks.task', id: 'task-9' }],
      ...row.overrides,
    }),
  ]);

  expect(messages).toStrictEqual([]);
});
