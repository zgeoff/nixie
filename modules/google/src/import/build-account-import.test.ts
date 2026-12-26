import { expect, test } from 'bun:test';
import type { JsonObject } from '@heynixie/kernel';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { GOOGLE_MIGRATIONS } from '../schema/google-migrations.ts';
import { accountsProjection } from '../state/accounts-projection.ts';
import { parseSignedInPayload } from '../state/parse-signed-in-payload.ts';
import type { GoogleTables } from '../types.ts';
import { buildAccountImport } from './build-account-import.ts';
import type { AccountImport } from './build-account-import.ts';

async function setupTest() {
  const store = await createProjectionStore({
    owner: buildOwner<GoogleTables>('google', GOOGLE_MIGRATIONS),
    projection: accountsProjection,
    readRows: (db) => db.selectFrom('google_accounts').selectAll().execute(),
  });

  const account: AccountImport = {
    accountID: 'acc-1',
    shortID: 'plum7orchd',
    actorID: 'actor-owner',
    email: 'Robin@Library.example',
    signInRef: 'google/account/ref-1',
    identityDigest: 'digest-1',
    scopes: ['https://www.googleapis.com/auth/drive'],
    signedInAtMs: 1000,
    endsAtMs: 90_000,
    offAtMs: null,
    endedAtMs: 5000,
    lastWorkedAtMs: 4000,
  };

  return {
    account,
    build: (changed: Partial<AccountImport> = {}) =>
      buildAccountImport({ ...account, ...changed }, () => crypto.randomUUID()),

    // The rows that the feature keeps for the events, live and after a rebuild.
    readRows: async (records: ReturnType<typeof buildAccountImport>) => {
      for (const record of records) {
        const payload: JsonObject = record.content.kind === 'present' ? record.content.payload : {};

        await store.append(
          { kind: record.kind, subject: record.subject, clear: record.clear ?? {}, payload },
          record.atMs,
        );
      }

      return store.readLiveAndRebuilt();
    },
  };
}

test('it brings in an account whose sign-in has to be made again', async () => {
  const ctx = await setupTest();
  const rows = await ctx.readRows(ctx.build());

  const expected = {
    account_id: 'acc-1',
    event_id: expect.any(String),
    sign_in_ref: 'google/account/ref-1',
    identity_digest: 'digest-1',
    action_id: null,
    scopes: '["https://www.googleapis.com/auth/drive"]',
    ends_at_ms: 90_000,
    since_seq: 1,
    signed_in_seq: 1,
    is_off: 0 as const,
    state: 'ended' as const,
    why: null,
    broken_since_ms: 5000,
    failed_calls: 0,
    last_worked_at_ms: 4000,
    checked: null,
    checked_at_ms: null,
    connected_at_ms: 1000,
  };

  expect(rows).toStrictEqual({ live: [expected], rebuilt: [expected] });
});

test('it brings in an account that you turned off as off', async () => {
  const ctx = await setupTest();
  const rows = await ctx.readRows(ctx.build({ offAtMs: 3000 }));

  expect(rows.live).toMatchObject([{ is_off: 1, state: 'ended' }]);
});

test('it keeps the short ID, and holds the address only where it is sealed', async () => {
  const ctx = await setupTest();

  const [signedIn, ...rest] = ctx.build({ offAtMs: 3000 });
  const content = signedIn?.content;
  const payload = content?.kind === 'present' ? content.payload : {};
  const { content: _sealed, ...open } = signedIn ?? {};

  expect(signedIn?.shortID).toBe('plum7orchd');

  expect(parseSignedInPayload('google.signed-in', payload)).toStrictEqual({
    address: 'robin@library.example',
  });

  expect(JSON.stringify([open, rest]).toLowerCase()).not.toInclude('robin@library.example');
});
