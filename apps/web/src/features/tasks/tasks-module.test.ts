import { expect, test } from 'bun:test';
import { collectWatchedOperations } from '../../system/modules/collect-watched-operations.ts';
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
