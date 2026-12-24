import { expect, test } from 'bun:test';
import { collectWatchedOperations } from '../../system/modules/collect-watched-operations.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { tasksModule } from './tasks-module.tsx';

test('it lists the tasks again when the next time of a quiet conversation moves', () => {
  expect(collectWatchedOperations(tasksModule.watches ?? [], 'conversation.quiet-armed')).toContain(
    'tasks.list',
  );
});

test.each(['agent.turn-ended', 'agent.input', 'threads.delivered'])(
  'it reads the tasks and their threads again on %s, which shows a task that you interrupted or that went on',
  (eventKind) => {
    expect(collectWatchedOperations(tasksModule.watches ?? [], eventKind)).toIncludeAllMembers([
      'tasks.list',
      'tasks.read',
      'threads.read',
      'agent.turns',
    ]);
  },
);

test('it posts a message written on the page of a task to that task', async () => {
  const stub = buildStubNixie({
    'tasks.post': { kind: 'sent', messageID: 'message-1', woke: false, note: null },
  });

  const [send] = tasksModule.sends ?? [];

  await send?.post(
    stub.nixie.client,
    {
      about: { type: 'tasks.task', id: 'task-7' },
      text: 'Plant the beans first.',
      pasted: [],
      files: [],
      zone: 'Asia/Tokyo',
      writtenAtMs: 1_800_000_000_000,
    },
    'press-1',
  );

  expect({ operation: send?.operation, calls: stub.calls }).toStrictEqual({
    operation: 'tasks.post',
    calls: [
      {
        operation: 'tasks.post',
        input: { to: 'task-7', text: 'Plant the beans first.', zone: 'Asia/Tokyo' },
        clientActionID: 'press-1',
      },
    ],
  });
});
