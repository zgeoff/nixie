import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { CALL_KINDS } from '../constants.ts';
import { CALLS_MIGRATIONS } from '../schema/calls-migrations.ts';
import type { CallsTables } from '../types.ts';
import { CALLS_PROJECTION } from './calls-projection.ts';

test('it keeps the end of a forgotten outgoing call without inventing an account on rebuild', async () => {
  const ctx = await createProjectionStore({
    owner: buildOwner<CallsTables>('calls', CALLS_MIGRATIONS),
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
          'connection_id',
          'grant_id',
          'summary_reason',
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
      connection_id: null,
      grant_id: null,
      summary_reason: null,
    },
  ] as const;

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: kept, rebuilt: kept });
});
