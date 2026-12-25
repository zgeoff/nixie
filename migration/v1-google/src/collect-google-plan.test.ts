import { expect, test } from 'bun:test';
import { collectGooglePlan } from './collect-google-plan.ts';
import type { V1GoogleConnection, V1GoogleSource } from './types.ts';

function setupTest() {
  const connection: V1GoogleConnection = {
    connectionID: 'c-1',
    shortID: 'plum7orchd',
    status: 'active',
    statusSinceMs: 2000,
    lastWorkedAtMs: 4000,
    createdAtMs: 1000,
    isHeld: true,
    isFinished: true,
    offAtMs: null,
    endsAtMs: 90_000,
    scopes: ['drive'],
    clientID: 'sprouts-1.apps.googleusercontent.com',
    account: { googleID: '1001', email: 'robin@library.example' },
    refreshToken: 'refresh-kale-1',
  };

  const source: V1GoogleSource = {
    connections: [connection],
    rows: {
      connections: { google: 1, other: 0 },
      connection_addresses: { google: 0, other: 0 },
      oauth_clients: { google: 1, other: 0 },
    },
    headAtMs: 9000,
  };

  return {
    source,
    collectOf: (changed: Partial<V1GoogleConnection>) =>
      collectGooglePlan({ ...source, connections: [{ ...connection, ...changed }] }),
  };
}

test('it plans an account that worked to the end as one whose sign-in ended with v1', () => {
  const ctx = setupTest();

  expect(ctx.collectOf({}).accounts).toStrictEqual([
    {
      accountID: 'c-1',
      shortID: 'plum7orchd',
      googleID: '1001',
      email: 'robin@library.example',
      refreshToken: 'refresh-kale-1',
      clientID: 'sprouts-1.apps.googleusercontent.com',
      scopes: ['https://www.googleapis.com/auth/drive'],
      signedInAtMs: 1000,
      endsAtMs: 90_000,
      offAtMs: null,
      endedAtMs: 9000,
      lastWorkedAtMs: 4000,
    },
  ]);
});

test.each(['failing', 'needs_consent'] as const)(
  'it keeps since when an account that was %s in v1 is broken',
  (status) => {
    const ctx = setupTest();

    expect(ctx.collectOf({ status }).accounts.map((account) => account.endedAtMs)).toStrictEqual([
      2000,
    ]);
  },
);

test.each([
  ['forgotten', { status: 'forgotten' }, 'you forgot it in v1'],
  ['being forgotten', { isHeld: false }, 'you forgot it in v1'],
  ['unfinished', { isFinished: false }, 'its sign-in was never finished in v1'],
  ['closed', { account: null }, "what v1 kept of it can't be read. Connect it again in v2"],
  [
    'with no address',
    { account: { googleID: '1001', email: null } },
    "what v1 kept of it can't be read. Connect it again in v2",
  ],
  [
    'with no sign-in',
    { refreshToken: null },
    "what v1 kept of it can't be read. Connect it again in v2",
  ],
  [
    'with no client',
    { clientID: null },
    "what v1 kept of it can't be read. Connect it again in v2",
  ],
] as const)('it leaves out an account that is %s, by its ID', (_name, changed, reason) => {
  const ctx = setupTest();
  const plan = ctx.collectOf(changed);

  expect({ accounts: plan.accounts, first: plan.excluded[0] }).toStrictEqual({
    accounts: [],
    first: { table: 'connections', rows: 1, reason: `Google account plum7orchd: ${reason}` },
  });
});

test('it accounts for every row of the tables that hold more than Google', () => {
  const ctx = setupTest();

  const plan = collectGooglePlan({
    ...ctx.source,
    rows: {
      connections: { google: 1, other: 2 },
      connection_addresses: { google: 3, other: 4 },
      oauth_clients: { google: 5, other: 6 },
    },
  });

  expect(plan.excluded.map((entry) => [entry.table, entry.rows])).toStrictEqual([
    ['connection_addresses', 3],
    ['oauth_clients', 5],
    ['connections', 2],
    ['connection_addresses', 4],
    ['oauth_clients', 6],
  ]);
});

test('it still says to set the client when no account comes over', () => {
  const ctx = setupTest();

  expect(ctx.collectOf({ isFinished: false }).byHand).toStrictEqual([
    "In Google's console, add https://<your nixie>/sign-in/return to the return addresses of your client.",
    "Set your Google client on nixie's Google page. The import never brings it over.",
  ]);
});
