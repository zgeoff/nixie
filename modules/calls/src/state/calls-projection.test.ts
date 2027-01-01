import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { CALL_KINDS } from '../constants.ts';
import { createCallsTables } from '../schema/create-calls-tables.ts';
import type { CallsTables } from '../types.ts';
import { CALLS_PROJECTION } from './calls-projection.ts';

test('it counts a forgotten outgoing call and keeps its end after a rebuild', async () => {
  const ctx = await createProjectionStore({
    owner: buildOwner<CallsTables>('calls', [{ name: 'create-calls', up: createCallsTables }]),
    projection: CALLS_PROJECTION,
    readRows: (db) =>
      db
        .selectFrom('calls_calls')
        .select([
          'state',
          'started_by',
          'ended_by',
          'parent_thread_id',
          'agent_id',
          'agent_inbox_id',
        ])
        .execute(),
  });

  const subject = { type: 'calls.call', id: 'call-1' };

  await ctx.append(
    {
      kind: CALL_KINDS.opened,
      subject,
      clear: {
        threadID: 'calls/one',
        startedBy: 'nixie',
        rungBy: 'thread-1',
        parentThreadID: 'thread-1',
        agentID: 'fern',
        agentInboxID: 'inbox-1',
        sessionID: null,
        tabID: null,
        model: 'model',
        voice: 'voice',
        dollarsPerMinute: null,
        ringEndsAtMs: 2000,
      },
      payload: { reason: 'A parcel arrived.' },
    },
    1000,
  );

  await ctx.append({ kind: CALL_KINDS.ended, subject, clear: { endedBy: 'missed' } }, 2000);
  await ctx.erase({ subject });

  const kept = [
    {
      state: 'ended',
      started_by: 'nixie',
      ended_by: 'missed',
      parent_thread_id: 'thread-1',
      agent_id: 'fern',
      agent_inbox_id: 'inbox-1',
    },
  ] as const;

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: kept, rebuilt: kept });
});
