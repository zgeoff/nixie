import { expect, test } from 'bun:test';
import { collectWatchedOperations } from '../../system/modules/collect-watched-operations.ts';
import { triggersModule } from './triggers-module.ts';

test.each(['threads.wait-set', 'threads.wait-cleared', 'timers.repeat-armed'])(
  'it lists the triggers again on %s',
  (eventKind) => {
    expect(collectWatchedOperations(triggersModule.watches ?? [], eventKind)).toStrictEqual([
      'threads.list-waits',
    ]);
  },
);
