import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { CHAT_MIGRATIONS } from '../quiet/chat-migrations.ts';
import type { ChatTables } from '../types.ts';
import { STOPPED_PROJECTION } from './stopped-projection.ts';

test('it keeps each stopped send once, live and after a rebuild', async () => {
  const projection = await createProjectionStore({
    owner: buildOwner<ChatTables>('conversation', CHAT_MIGRATIONS),
    projection: STOPPED_PROJECTION,
    readRows: (db) =>
      db.selectFrom('conversation_stopped').selectAll().orderBy('send_id').execute(),
  });

  const sends = [
    { actionID: 'action-1', sendID: 'send-1' },
    { actionID: 'action-2', sendID: 'send-2' },
  ];

  for (const [index, stopped] of [sends, sends.slice(0, 1)].entries()) {
    await projection.append(
      {
        kind: 'conversation.stopped',
        subject: { type: 'conversation.stop', id: `stop-${index}` },
        clear: { sends: stopped },
      },
      1_800_000_000_000 + index,
    );
  }

  const kept = [
    { send_id: 'send-1', action_id: 'action-1' },
    { send_id: 'send-2', action_id: 'action-2' },
  ];

  const rows = await projection.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: kept, rebuilt: kept });
});
