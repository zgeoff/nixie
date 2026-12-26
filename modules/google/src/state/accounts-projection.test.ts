import { expect, test } from 'bun:test';
import type { JsonObject } from '@heynixie/kernel';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { GOOGLE_MIGRATIONS } from '../schema/google-migrations.ts';
import type { GoogleTables } from '../types.ts';
import { accountsProjection } from './accounts-projection.ts';

async function setupTest() {
  const store = await createProjectionStore({
    owner: buildOwner<GoogleTables>('google', GOOGLE_MIGRATIONS),
    projection: accountsProjection,
    readRows: async (db) => {
      const accounts = await db.selectFrom('google_accounts').selectAll().execute();
      const runs = await db.selectFrom('google_told_runs').selectAll().execute();

      return [{ accounts, runs }];
    },
  });

  const subject = { type: 'google.account', id: 'acc-1' };

  const write = (kind: string, atMs: number, clear: JsonObject) =>
    store.append({ kind, subject, clear }, atMs);

  return {
    ...store,
    subject,
    write,
    signIn: (signInRef: string, atMs: number) =>
      store.append(
        {
          kind: 'google.signed-in',
          subject,
          clear: {
            signIn: `sign-in-${signInRef}`,
            signInRef,
            identityDigest: 'digest-1',
            actionID: 'act-1',
            scopes: ['openid'],
            endsAtMs: null,
          },
          payload: { address: 'robin@library.example' },
        },
        atMs,
      ),
    change: (now: string, atMs: number) =>
      write('google.account-changed', atMs, { now, why: null, lastWorkedAtMs: 900 }),
  };
}

test('it counts a break from its start, with the calls and the task runs in it', async () => {
  const ctx = await setupTest();
  const signedIn = await ctx.signIn('ref-1', 1000);

  await ctx.change('failing', 2000);
  await ctx.write('google.call-failed', 2500, {});
  await ctx.change('ended', 3000);
  await ctx.write('google.call-failed', 3500, {});
  await ctx.write('google.run-told', 3600, { runID: 'run-1', isBroken: true });
  await ctx.change('off', 4000);

  const rows = await ctx.readLiveAndRebuilt();

  const expected = {
    accounts: [
      {
        account_id: 'acc-1',
        event_id: signedIn.eventID,
        sign_in_ref: 'ref-1',
        identity_digest: 'digest-1',
        action_id: 'act-1',
        scopes: '["openid"]',
        ends_at_ms: null,
        since_seq: signedIn.seq,
        connected_at_ms: 1000,
        signed_in_seq: signedIn.seq,
        is_off: 1 as const,
        state: 'ended' as const,
        why: null,
        broken_since_ms: 2000,
        failed_calls: 2,
        last_worked_at_ms: 900,
        checked: null,
        checked_at_ms: null,
      },
    ],
    runs: [{ run_id: 'run-1', account_id: 'acc-1', is_broken: 1 as const, at_ms: 3600 }],
  };

  expect(rows).toStrictEqual({ live: [expected], rebuilt: [expected] });
});

test('it starts an account afresh once you sign in again, and leaves it off', async () => {
  const ctx = await setupTest();
  const first = await ctx.signIn('ref-1', 1000);

  await ctx.change('ended', 2000);
  await ctx.write('google.call-failed', 2500, {});
  await ctx.change('off', 2600);

  const again = await ctx.signIn('ref-2', 3000);
  const rows = await ctx.readLiveAndRebuilt();

  const account = {
    sign_in_ref: 'ref-2',
    since_seq: first.seq,
    connected_at_ms: 1000,
    signed_in_seq: again.seq,
    is_off: 1,
    state: 'working',
    broken_since_ms: null,
    failed_calls: 0,
  };

  expect(rows).toMatchObject({
    live: [{ accounts: [account] }],
    rebuilt: [{ accounts: [account] }],
  });
});

test('it finds the latest sign-in of an account that you signed in to twice and then forgot', async () => {
  const ctx = await setupTest();

  await ctx.signIn('ref-1', 1000);
  await ctx.signIn('ref-2', 2000);
  await ctx.erase({ subject: ctx.subject });

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows.live).toStrictEqual(rows.rebuilt);
  expect(rows.live).toMatchObject([{ accounts: [{ event_id: null, sign_in_ref: 'ref-2' }] }]);
});

test('it keeps only how to find the sign-in of an account that you forgot', async () => {
  const ctx = await setupTest();

  await ctx.signIn('ref-1', 1000);
  await ctx.change('failing', 2000);
  await ctx.write('google.run-told', 2100, { runID: 'run-1', isBroken: true });
  await ctx.change('off', 2200);
  await ctx.erase({ subject: ctx.subject });

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows.live).toStrictEqual(rows.rebuilt);

  expect(rows.live).toMatchObject([
    { accounts: [{ event_id: null, sign_in_ref: 'ref-1', state: 'working', is_off: 0 }], runs: [] },
  ]);
});
