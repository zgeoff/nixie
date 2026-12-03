import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { createDeviceSession } from '../test-utils/create-device-session';
import { startTestAPI } from '../test-utils/start-test-api';
import type { APITables } from '../types';
import { defaultAPISettings } from '../utils/default-api-settings';
import { deriveSecretHash } from '../utils/derive-secret-hash';
import { writeSessionRevocation } from '../utils/write-session-revocation';
import { verifySessionToken } from './verify-session-token';

async function setupTest() {
  const readOnlyToken = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex');

  const api = await startTestAPI({
    ...defaultAPISettings,
    readOnlyTokenHashes: [deriveSecretHash(readOnlyToken)],
  });

  const db = api.writer.db.$extendTables<APITables>();

  return { ...api, db, readOnlyToken };
}

test('it resolves a live session to its row of the identity record', async () => {
  const ctx = await setupTest();
  const session = await createDeviceSession(ctx.context, 'laptop');
  const result = await verifySessionToken(ctx.context, session.token);

  expect(result).toStrictEqual({
    identityID: session.sessionID,
    channel: 'client',
    scope: 'full',
    label: 'laptop',
    pairedAt: 1_000_000,
    lastSeenAt: 1_000_000,
  });
});

test('it refuses a revoked session', async () => {
  const ctx = await setupTest();
  const session = await createDeviceSession(ctx.context, 'laptop');
  const caller = await verifySessionToken(ctx.context, session.token);

  if (caller === null) {
    throw new Error('the session failed to resolve');
  }

  await writeSessionRevocation(ctx.context, caller, {
    clientActionID: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60',
    sessionID: session.sessionID,
  });

  const result = await verifySessionToken(ctx.context, session.token);

  expect(result).toBeNull();
});

test('it refuses a session unused for more than 30 days', async () => {
  const ctx = await setupTest();
  const session = await createDeviceSession(ctx.context, 'laptop');

  ctx.clock.advance(30 * 24 * 60 * 60 * 1000 + 1);

  const result = await verifySessionToken(ctx.context, session.token);

  expect(result).toBeNull();
});

test('it keeps a session that is used within every 30 days', async () => {
  const ctx = await setupTest();
  const session = await createDeviceSession(ctx.context, 'laptop');

  ctx.clock.advance(20 * 24 * 60 * 60 * 1000);

  await verifySessionToken(ctx.context, session.token);

  ctx.clock.advance(20 * 24 * 60 * 60 * 1000);

  const result = await verifySessionToken(ctx.context, session.token);

  expect(result).toMatchObject({
    identityID: session.sessionID,
  });
});

test('it moves the last seen time at most once a minute', async () => {
  const ctx = await setupTest();
  const session = await createDeviceSession(ctx.context, 'laptop');

  ctx.clock.advance(30_000);

  await verifySessionToken(ctx.context, session.token);

  const row = await ctx.db
    .selectFrom('identities')
    .select('last_seen_at')
    .executeTakeFirstOrThrow();

  expect(row.last_seen_at).toBe(1_000_000);
});

test('it treats a call with no token as signed out and writes no refusal', async () => {
  const ctx = await setupTest();
  const caller = await verifySessionToken(ctx.context, undefined);

  const refusals = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['identity.refused'],
  });

  expect(caller).toBeNull();
  expect(refusals).toStrictEqual([]);
});

test('it writes a refusal for an unknown token under one shared ID, never the token', async () => {
  const ctx = await setupTest();

  await verifySessionToken(ctx.context, 'a-token-nixie-never-issued');

  const refusals = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['identity.refused'],
  });

  expect(refusals.map((read) => [read.record.payload, read.record.erasable.status])).toStrictEqual([
    [{ channel: 'client', externalID: 'unknown-token', refusedAt: 1_000_000 }, 'none'],
  ]);
});

test('it writes a refusal for a revoked session under its session ID', async () => {
  const ctx = await setupTest();
  const session = await createDeviceSession(ctx.context, 'laptop');
  const caller = await verifySessionToken(ctx.context, session.token);

  if (caller === null) {
    throw new Error('the session failed to resolve');
  }

  await writeSessionRevocation(ctx.context, caller, {
    clientActionID: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60',
    sessionID: session.sessionID,
  });

  await verifySessionToken(ctx.context, session.token);

  const refusals = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['identity.refused'],
  });

  expect(refusals.map((read) => read.record.payload)).toStrictEqual([
    { channel: 'client', externalID: session.sessionID, refusedAt: 1_000_000 },
  ]);
});

test('it writes one refusal an hour for every token nixie never issued', async () => {
  const ctx = await setupTest();

  await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      verifySessionToken(ctx.context, `a-random-token-${index}`),
    ),
  );

  ctx.clock.advance(59 * 60 * 1000);

  await verifySessionToken(ctx.context, 'another-random-token');

  ctx.clock.advance(60 * 1000);

  await verifySessionToken(ctx.context, 'a-last-random-token');

  const refusals = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['identity.refused'],
  });

  expect(refusals.map((read) => read.record.payload)).toStrictEqual([
    { channel: 'client', externalID: 'unknown-token', refusedAt: 1_000_000 },
    { channel: 'client', externalID: 'unknown-token', refusedAt: 1_000_000 + 60 * 60 * 1000 },
  ]);
});

test('it refuses a revoked session and an unknown token each under its own ID', async () => {
  const ctx = await setupTest();
  const session = await createDeviceSession(ctx.context, 'laptop');
  const caller = await verifySessionToken(ctx.context, session.token);

  if (caller === null) {
    throw new Error('the session failed to resolve');
  }

  await writeSessionRevocation(ctx.context, caller, {
    clientActionID: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60',
    sessionID: session.sessionID,
  });

  await verifySessionToken(ctx.context, 'a-token-nixie-never-issued');
  await verifySessionToken(ctx.context, session.token);

  const refusals = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['identity.refused'],
  });

  expect(refusals.map((read) => read.record.payload)).toStrictEqual([
    { channel: 'client', externalID: 'unknown-token', refusedAt: 1_000_000 },
    { channel: 'client', externalID: session.sessionID, refusedAt: 1_000_000 },
  ]);
});

test('it resolves a read-only token to the read-only caller', async () => {
  const ctx = await setupTest();
  const caller = await verifySessionToken(ctx.context, ctx.readOnlyToken);

  expect(caller).toStrictEqual({
    identityID: 'read-only-token',
    channel: 'client',
    scope: 'full',
    label: 'read-only token',
    pairedAt: 1_000_000,
    lastSeenAt: 1_000_000,
  });
});

test('it writes no identity row and no refusal for a read-only token', async () => {
  const ctx = await setupTest();

  await verifySessionToken(ctx.context, ctx.readOnlyToken);

  const identities = await ctx.db.selectFrom('identities').select('identity_id').execute();

  const refusals = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['identity.refused'],
  });

  expect({ identities, refusals }).toStrictEqual({ identities: [], refusals: [] });
});

test('it refuses a token whose hash the settings list no longer', async () => {
  const ctx = await setupTest();

  const token = ctx.readOnlyToken;

  const caller = await verifySessionToken(
    { ...ctx.context, settings: { ...ctx.context.settings, readOnlyTokenHashes: [] } },
    token,
  );

  expect(caller).toBeNull();
});
