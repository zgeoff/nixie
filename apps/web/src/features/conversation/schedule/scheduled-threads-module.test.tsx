import { expect, test } from 'bun:test';
import { collectWatchedOperations } from '../../../system/modules/collect-watched-operations.ts';
import { scheduledThreadsModule } from './scheduled-threads-module.ts';

test.each(['conversation.schedule-held', 'conversation.schedule-opened', 'timers.repeat-armed'])(
  'it reads schedules again on %s',
  (eventKind) => {
    expect(collectWatchedOperations(scheduledThreadsModule.watches ?? [], eventKind)).toStrictEqual(
      ['conversation.list-schedules'],
    );
  },
);
