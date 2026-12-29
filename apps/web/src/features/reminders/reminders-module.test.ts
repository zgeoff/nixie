import { expect, test } from 'bun:test';
import { collectWatchedOperations } from '../../system/modules/collect-watched-operations.ts';
import { remindersModule } from './reminders-module.ts';

test.each(['reminders.edited', 'reminders.delivered', 'reminders.held', 'timers.repeat-armed'])(
  'it lists the reminders again on %s',
  (eventKind) => {
    expect(collectWatchedOperations(remindersModule.watches ?? [], eventKind)).toStrictEqual([
      'reminders.list',
    ]);
  },
);
