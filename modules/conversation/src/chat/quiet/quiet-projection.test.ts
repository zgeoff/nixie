import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { CONVERSATION_MIGRATION } from '../conversation-migration.ts';
import type { ChatTables } from '../types.ts';
import { QUIET_PROJECTION } from './quiet-projection.ts';

async function setupTest() {
  const projection = await createProjectionStore({
    owner: buildOwner<ChatTables>('conversation', [CONVERSATION_MIGRATION]),
    projection: QUIET_PROJECTION,
    readRows: (db) => db.selectFrom('conversation_quiet').selectAll().orderBy('wait_id').execute(),
  });

  return {
    ...projection,
    arm: (waitID: string, timerKey: string) =>
      projection.append(
        {
          kind: 'conversation.quiet-armed',
          subject: { type: 'conversation.window', id: waitID },
          clear: { timerKey, afterMs: 1_800_000_000_000 },
        },
        1_800_000_000_000,
      ),
    clear: (waitID: string) =>
      projection.append(
        {
          kind: 'conversation.quiet-cleared',
          subject: { type: 'conversation.window', id: waitID },
        },
        1_800_000_001_000,
      ),
  };
}

test('it keeps the newest timer of each wait that has one, live and after a rebuild', async () => {
  const ctx = await setupTest();

  await ctx.arm('wait-1', 'wait-1/first');
  await ctx.arm('wait-1', 'wait-1/second');
  await ctx.arm('wait-2', 'wait-2/first');
  await ctx.clear('wait-2');

  const rows = await ctx.readLiveAndRebuilt();

  const kept = [{ wait_id: 'wait-1', timer_key: 'wait-1/second', after_ms: 1_800_000_000_000 }];

  expect(rows).toStrictEqual({ live: kept, rebuilt: kept });
});
