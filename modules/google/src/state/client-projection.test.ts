import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { GOOGLE_MIGRATIONS } from '../schema/google-migrations.ts';
import type { GoogleTables } from '../types.ts';
import { clientProjection } from './client-projection.ts';

async function setupTest() {
  const store = await createProjectionStore({
    owner: buildOwner<GoogleTables>('google', GOOGLE_MIGRATIONS),
    projection: clientProjection,
    readRows: async (db) => {
      const clients = await db.selectFrom('google_clients').selectAll().execute();
      const signIns = await db.selectFrom('google_sign_ins').selectAll().execute();

      return [{ clients, signIns }];
    },
  });

  const client = { type: 'google.client', id: 'client-1' };
  const account = { type: 'google.account', id: 'acc-1' };

  return {
    ...store,
    account,
    set: (secretRef: string) =>
      store.append(
        {
          kind: 'google.client-set',
          subject: client,
          clear: { secretRef },
          payload: { clientID: 'plots-1.apps.googleusercontent.com' },
        },
        1000,
      ),
    remove: () => store.append({ kind: 'google.client-removed', subject: client }, 5000),
    begin: (signIn: string) =>
      store.append(
        {
          kind: 'google.sign-in-begun',
          subject: client,
          clear: { signIn, actionID: 'act-1', expiresAtMs: 9000 },
        },
        2000,
      ),
    fail: (signIn: string) =>
      store.append({ kind: 'google.sign-in-failed', subject: client, clear: { signIn } }, 3000),
    finish: (signIn: string) =>
      store.append(
        {
          kind: 'google.signed-in',
          subject: account,
          clear: { signIn },
          payload: { address: 'robin@library.example' },
        },
        3000,
      ),
  };
}

test('it keeps the latest secret of the client, and the sign-ins that you may still finish', async () => {
  const ctx = await setupTest();

  await ctx.set('ref-1');

  const latest = await ctx.set('ref-2');

  await ctx.begin('failed');
  await ctx.begin('finished');
  await ctx.begin('open');
  await ctx.fail('failed');
  await ctx.finish('finished');

  const rows = await ctx.readLiveAndRebuilt();

  const expected = {
    clients: [{ subject_id: 'client-1', event_id: latest.eventID, secret_ref: 'ref-2' }],
    signIns: [{ sign_in: 'open', action_id: 'act-1', expires_at_ms: 9000 }],
  };

  expect(rows).toStrictEqual({ live: [expected], rebuilt: [expected] });
});

test('it opens no sign-in again for an account that you forgot', async () => {
  const ctx = await setupTest();

  await ctx.begin('finished');
  await ctx.finish('finished');
  await ctx.erase({ subject: ctx.account });

  const rows = await ctx.readLiveAndRebuilt();

  const expected = { clients: [], signIns: [] };

  expect(rows).toStrictEqual({ live: [expected], rebuilt: [expected] });
});

test('it keeps no client that you removed', async () => {
  const ctx = await setupTest();

  await ctx.set('ref-1');
  await ctx.remove();

  const rows = await ctx.readLiveAndRebuilt();

  const expected = { clients: [], signIns: [] };

  expect(rows).toStrictEqual({ live: [expected], rebuilt: [expected] });
});
