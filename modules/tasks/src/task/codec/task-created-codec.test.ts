import { expect, test } from 'bun:test';
import { taskCreatedCodec } from './task-created-codec';

test('it decodes the payload a writer encodes', () => {
  const payload = taskCreatedCodec.encode({
    taskID: 'task-1',
    isConversation: true,
    state: 'waiting',
  });

  expect(taskCreatedCodec.decode(payload)).toStrictEqual({
    taskID: 'task-1',
    isConversation: true,
    state: 'waiting',
  });
});

test('it decodes the task that started a task', () => {
  const payload = taskCreatedCodec.encode({
    taskID: 'k3x9m2p7qa',
    isConversation: false,
    state: 'ready',
    startedBy: 'conversation',
  });

  expect(taskCreatedCodec.decode(payload)).toStrictEqual({
    taskID: 'k3x9m2p7qa',
    isConversation: false,
    state: 'ready',
    startedBy: 'conversation',
  });
});

test('it decodes the ID of the message that holds the brief of a started task', () => {
  const payload = taskCreatedCodec.encode({
    taskID: 'k3x9m2p7qa',
    isConversation: false,
    state: 'ready',
    startedBy: 'conversation',
    briefMessageID: 'm7k2',
  });

  expect(taskCreatedCodec.decode(payload)).toStrictEqual({
    taskID: 'k3x9m2p7qa',
    isConversation: false,
    state: 'ready',
    startedBy: 'conversation',
    briefMessageID: 'm7k2',
  });
});

test('it refuses a state outside the task states', () => {
  expect(() =>
    taskCreatedCodec.decode({ taskID: 'task-1', isConversation: false, state: 'sleeping' }),
  ).toThrow(/"path": \[\s+"state"\s+\]/u);
});

test('it decodes the mark of a started task', () => {
  const payload = taskCreatedCodec.encode({
    taskID: 'k3x9m2p7qa',
    isConversation: false,
    state: 'ready',
    startedBy: 'conversation',
    disposable: true,
  });

  expect(taskCreatedCodec.decode(payload)).toStrictEqual({
    taskID: 'k3x9m2p7qa',
    isConversation: false,
    state: 'ready',
    startedBy: 'conversation',
    disposable: true,
  });
});

test('it partly decodes the creation payload of a started task that holds a brief message ID', () => {
  const decoded = taskCreatedCodec.tryDecodePartial({
    taskID: 't4m2',
    isConversation: false,
    state: 'ready',
    startedBy: 'conversation',
    startStep: 'conversation:1',
    options: {
      model: null,
      profile: null,
      persona: 'none',
      memory: 'none',
      tools: [],
      report: 'wake',
      limits: { turns: 25, dollars: 2 },
    },
    briefMessageID: 'm7k2',
  });

  expect(decoded?.taskID).toBe('t4m2');
});
