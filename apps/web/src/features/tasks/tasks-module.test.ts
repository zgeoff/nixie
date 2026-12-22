import { expect, test } from 'bun:test';
import { collectWatchedOperations } from '../../system/modules/collect-watched-operations.ts';
import { tasksModule } from './tasks-module.ts';

test.each(['agent.turn-ended', 'agent.input'])(
  'it lists the tasks again on %s, which shows a task that you interrupted or that went on',
  (eventKind) => {
    expect(collectWatchedOperations(tasksModule.watches ?? [], eventKind)).toStrictEqual([
      'tasks.list',
    ]);
  },
);
