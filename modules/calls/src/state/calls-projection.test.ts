import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { CALL_KINDS } from '../constants.ts';
import { CALLS_MIGRATIONS } from '../schema/calls-migrations.ts';
import type { CallsTables } from '../types.ts';
import { CALLS_PROJECTION } from './calls-projection.ts';

function setupTest() {
  return createProjectionStore({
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
          'provider',
          'origin',
          'summary_reason',
        ])
        .execute(),
  });
}

test('it keeps the end of a forgotten outgoing call without inventing an account on rebuild', async () => {
  const ctx = await setupTest();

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
      provider: null,
      origin: null,
      summary_reason: null,
    },
  ] as const;

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: kept, rebuilt: kept });
});

test('it rebuilds the original speech permission and the reason a call has no summary', async () => {
  const ctx = await setupTest();

  const subject = { type: 'calls.call', id: 'call-2' };

  await ctx.append(
    {
      kind: CALL_KINDS.opened,
      subject,
      clear: {
        threadID: 'calls/two',
        startedBy: 'you',
        rungBy: null,
        parentThreadID: 'thread-2',
        agentID: 'birch',
        agentInboxID: 'inbox-2',
        sessionID: 'session-2',
        tabID: 'tab-2',
        model: 'meadow',
        voice: 'lark',
        dollarsPerMinute: 0,
        ringEndsAtMs: null,
      },
    },
    1000,
  );

  await ctx.append(
    {
      kind: CALL_KINDS.bound,
      subject,
      clear: {
        connectionID: 'orchard',
        grantID: 'orchard-speech',
        provider: 'garden',
        origin: 'https://voice.garden.test',
      },
    },
    1100,
  );

  await ctx.append({ kind: CALL_KINDS.connected, subject, clear: { isFirst: true } }, 1200);
  await ctx.append({ kind: CALL_KINDS.ended, subject, clear: { endedBy: 'you' } }, 3000);

  await ctx.append(
    { kind: CALL_KINDS.noSummary, subject, clear: { reason: 'Allow call summaries.' } },
    3100,
  );

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows.live).toMatchObject([
    {
      state: 'ended',
      connection_id: 'orchard',
      grant_id: 'orchard-speech',
      provider: 'garden',
      origin: 'https://voice.garden.test',
      summary_reason: 'Allow call summaries.',
    },
  ]);

  expect(rows.rebuilt).toStrictEqual(rows.live);
});
