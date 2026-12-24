import { expect, test } from 'bun:test';
import { collectWatchedOperations } from '../../system/modules/collect-watched-operations.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { tasksModule } from './tasks-module.ts';

test('it lists the tasks again when the next time of a quiet conversation moves', () => {
  expect(
    collectWatchedOperations(tasksModule.watches ?? [], 'conversation.quiet-armed'),
  ).toStrictEqual(['tasks.list']);
});

test.each(['agent.turn-ended', 'agent.input', 'threads.delivered'])(
  'it lists the tasks again on %s, which shows a task that you interrupted or that went on',
  (eventKind) => {
    expect(collectWatchedOperations(tasksModule.watches ?? [], eventKind)).toStrictEqual([
      'tasks.list',
    ]);
  },
);

test('it posts a message written on the page of a task to that task', async () => {
  const stub = buildStubNixie({
    'tasks.message': { kind: 'sent', messageID: 'message-1', woke: false, note: null },
  });

  const [send] = tasksModule.sends ?? [];

  await send?.post(
    stub.nixie.client,
    {
      about: { type: 'tasks.task', id: 'task-7' },
      text: 'Plant the beans first.',
      files: [],
      zone: 'Asia/Tokyo',
      writtenAtMs: 1_800_000_000_000,
    },
    'press-1',
  );

  expect({ operation: send?.operation, calls: stub.calls }).toStrictEqual({
    operation: 'tasks.message',
    calls: [
      {
        operation: 'tasks.message',
        input: { to: 'task-7', text: 'Plant the beans first.', zone: 'Asia/Tokyo' },
        clientActionID: 'press-1',
      },
    ],
  });
});
