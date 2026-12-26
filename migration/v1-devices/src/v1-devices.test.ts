import { expect, onTestFinished, test } from 'bun:test';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import { listOwnerSchemas } from '@heynixie/kernel';
import { createTestIDs } from '@heynixie/kernel/test-utils';
import { createTestStore } from '@heynixie/storage/test-utils';
import type { StagedStore } from '@heynixie/v1-import/extension';
import { createNoFiles, createV1TestSource } from '@heynixie/v1-import/test-utils';
import invariant from 'tiny-invariant';
import { buildMockV1Passkey } from './test-utils/build-mock-v1-passkey.ts';
import { buildV1PasskeyContents } from './test-utils/build-v1-passkey-contents.ts';
import type { V1Passkey } from './types.ts';
import { v1Devices } from './v1-devices.ts';

async function setupTest() {
  const store = await createTestStore(listOwnerSchemas([]));

  const ids = createTestIDs();

  const log = openEventLog({
    keyRing: openLocalKeyRing(ids.bytes(32)),
    ids,
    projections: [],
    inMemory: [],
  });

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  const target: StagedStore = {
    write: (work) => store.withWriteTransaction((tx) => work(tx, log)),
    read: (work) => store.withReadTransaction((tx) => work(tx, log)),
    eventIDOf: (sequence) => `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
    fingerprint: () => '',
    files: createNoFiles(),
    actors: { ownerID: 'person', assistantID: 'assistant', systemID: 'system/history' },
  };

  return {
    target,
    importer: v1Devices(),

    openSource: (passkeys: readonly V1Passkey[], extraSQL: readonly string[] = []) => {
      const contents = buildV1PasskeyContents(passkeys);

      const created = createV1TestSource({
        ...contents,
        extraSQL: [...contents.extraSQL, ...extraSQL],
      });

      onTestFinished(() => {
        created.close();
      });

      return created.source;
    },

    // Every event of the staged store, with its payload.
    readEvents: () =>
      target.read(async (tx, opened) => {
        const events = await opened.read(tx, { limit: 100 });

        return Promise.all(
          events.map(async (event) => {
            const payload = await opened.readPayload(tx, event.eventID);

            invariant(payload.kind === 'present', 'an imported event keeps its payload');

            return {
              kind: event.kind,
              atMs: event.atMs,
              actorID: event.actorID,
              subject: event.subject,
              references: event.references,
              payload: payload.payload,
            };
          }),
        );
      }),
  };
}

test('it brings a used passkey over under its v1 ID, with its key, address, times and record', async () => {
  const ctx = await setupTest();

  const source = ctx.openSource([
    buildMockV1Passkey({
      passkeyID: 'aaaaaaaa-0000-4000-8000-0000000000c1',
      credentialID: 'c2hlZC1rZXk',
      publicKey: new Uint8Array([165, 1, 2, 250]),
      origin: 'https://nixie.example',
      signCount: 7,
      isBackedUp: true,
      label: "Rosa's phone",
      authorizedBy: 'code',
      registeredAtMs: 1000,
      lastUsedAtMs: 5000,
      registeredSequence: 3,
    }),
  ]);

  await ctx.importer.run(source, ctx.target);

  const events = await ctx.readEvents();

  const subject = { type: 'devices.passkey', id: 'aaaaaaaa-0000-4000-8000-0000000000c1' };

  expect(events).toStrictEqual([
    {
      kind: 'devices.passkey-added',
      atMs: 1000,
      actorID: 'person',
      subject,
      references: [
        { role: 'cause', target: { type: 'event', id: '00000000-0000-4000-8000-000000000003' } },
      ],
      payload: {
        credentialID: 'c2hlZC1rZXk',
        publicKey: 'pQEC-g',
        counter: 7,
        origin: 'https://nixie.example',
        label: "Rosa's phone",
        isSynced: true,
        actionDigest: 'imported/aaaaaaaa-0000-4000-8000-0000000000c1',
        allowedBy: {
          kind: 'host-code',
          codeID: 'imported/aaaaaaaa-0000-4000-8000-0000000000c1',
        },
      },
    },
    {
      kind: 'devices.passkey-used',
      atMs: 5000,
      actorID: 'person',
      subject,
      references: [],
      payload: { counter: 7 },
    },
  ]);
});

test.each([
  ['from a signed-in browser', { revokedBy: 'identity-1', actorID: 'person' }],
  ['from the host', { revokedBy: 'host', actorID: 'system/history' }],
])('it brings over a passkey removed %s as ended, with who ended it', async (_case, row) => {
  const ctx = await setupTest();

  const source = ctx.openSource([
    buildMockV1Passkey({
      registeredSequence: 3,
      revokedAtMs: Date.parse('2026-02-01T09:00:00Z'),
      revokedSequence: 9,
      revokedBy: row.revokedBy,
    }),
  ]);

  await ctx.importer.run(source, ctx.target);

  const events = await ctx.readEvents();

  expect(events.at(-1)).toStrictEqual({
    kind: 'devices.passkey-ended',
    atMs: Date.parse('2026-02-01T09:00:00Z'),
    actorID: row.actorID,
    subject: { type: 'devices.passkey', id: 'aaaaaaaa-0000-4000-8000-0000000000c1' },
    references: [
      { role: 'cause', target: { type: 'event', id: '00000000-0000-4000-8000-000000000009' } },
    ],
    payload: { how: 'revoked', by: row.actorID },
  });
});

test('it names the passkey whose tap allowed another one', async () => {
  const ctx = await setupTest();

  const source = ctx.openSource([buildMockV1Passkey({ authorizedBy: 'first-passkey' })]);

  await ctx.importer.run(source, ctx.target);

  const events = await ctx.readEvents();

  expect(events[0]?.payload['allowedBy']).toStrictEqual({
    kind: 'passkey',
    passkeyID: 'first-passkey',
  });
});

test('it accounts for every row, and finds nothing wrong with what it wrote', async () => {
  const ctx = await setupTest();

  const source = ctx.openSource([
    buildMockV1Passkey({ passkeyID: 'live', credentialID: 'bGl2ZQ', lastUsedAtMs: 5000 }),
    buildMockV1Passkey({ passkeyID: 'removed', credentialID: 'cmVtb3ZlZA', revokedAtMs: 9000 }),
  ]);

  const report = await ctx.importer.run(source, ctx.target);
  const mismatches = await ctx.importer.verify(source, ctx.target);

  expect({ report, mismatches }).toStrictEqual({
    report: {
      counts: { live: 1, removed: 1 },
      excluded: [],
      accounted: {
        passkeys: { kind: 'rows', imported: 2, skipped: 0, pending: 0, unrepresentable: 0 },
      },
    },
    mismatches: [],
  });
});

test('it reports a passkey that the store lacks, holds changed, or holds alone', async () => {
  const ctx = await setupTest();

  const stored = ctx.openSource([
    buildMockV1Passkey({ passkeyID: 'changed', credentialID: 'YQ', label: 'Phone' }),
    buildMockV1Passkey({ passkeyID: 'unknown', credentialID: 'Yg' }),
  ]);

  await ctx.importer.run(stored, ctx.target);

  const source = ctx.openSource([
    buildMockV1Passkey({ passkeyID: 'changed', credentialID: 'YQ', label: 'Tablet' }),
    buildMockV1Passkey({ passkeyID: 'missing', credentialID: 'Yw' }),
  ]);

  const mismatches = await ctx.importer.verify(source, ctx.target);

  expect(mismatches.map((mismatch) => mismatch.what)).toStrictEqual([
    'passkey changed',
    'passkey missing',
    'passkey unknown',
  ]);
});

test('it takes a source whose passkeys can be read', async () => {
  const ctx = await setupTest();
  const refusals = await ctx.importer.check(ctx.openSource([buildMockV1Passkey()]));

  expect(refusals).toStrictEqual([]);
});

test('it refuses a source that lists a passkey as live after v1 recorded its end', async () => {
  const ctx = await setupTest();

  const source = ctx.openSource([
    buildMockV1Passkey({
      passkeyID: 'lost-phone',
      revokedAtMs: null,
      revokedSequence: 5,
      revokedBy: 'host',
    }),
  ]);

  const refusals = await ctx.importer.check(source);

  expect(refusals).toStrictEqual([
    { code: 'source-damaged', detail: expect.stringContaining('passkey lost-phone ended') },
  ]);
});

test.each([
  ['with no passkeys table', 'drop table passkeys'],
  ['with a passkey that has no public key', "update passkeys set public_key = x''"],
])('it refuses a source %s as damaged', async (_case, statement) => {
  const ctx = await setupTest();
  const refusals = await ctx.importer.check(ctx.openSource([buildMockV1Passkey()], [statement]));

  expect(refusals).toStrictEqual([{ code: 'source-damaged', detail: expect.any(String) }]);
});
