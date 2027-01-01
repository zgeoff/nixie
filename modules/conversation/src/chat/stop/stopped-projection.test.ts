import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { CONVERSATION_MIGRATION } from '../conversation-migration.ts';
import type { ChatTables } from '../types.ts';
import { STOPPED_PROJECTION } from './stopped-projection.ts';

test('it keeps each stopped send once, live and after a rebuild', async () => {
  const projection = await createProjectionStore({
    owner: buildOwner<ChatTables>('conversation', [CONVERSATION_MIGRATION]),
    projection: STOPPED_PROJECTION,
    readRows: (db) =>
      db.selectFrom('conversation_stopped').selectAll().orderBy('send_id').execute(),
  });

  for (const [index, sendIDs] of [['send-1', 'send-2'], ['send-1'], []].entries()) {
    await projection.append(
      {
        kind: 'conversation.stopped',
        subject: { type: 'conversation.stop', id: `stop-${index}` },
        clear: { sendIDs },
      },
      1_800_000_000_000 + index,
    );
  }

  const kept = [{ send_id: 'send-1' }, { send_id: 'send-2' }];

  const rows = await projection.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: kept, rebuilt: kept });
});
