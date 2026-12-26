import { expect, onTestFinished, test } from 'bun:test';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import { listOwnerSchemas } from '@heynixie/kernel';
import { createTestIDs } from '@heynixie/kernel/test-utils';
import { MCP_KINDS } from '@heynixie/mcp/import';
import { createTestStore } from '@heynixie/storage/test-utils';
import type { StagedStore } from '@heynixie/v1-import/extension';
import { buildV1Record, createNoFiles, createV1TestSource } from '@heynixie/v1-import/test-utils';
import { buildV1CorrectionsSQL } from './test-utils/build-v1-corrections-sql.ts';
import { buildV1ServerSQL } from './test-utils/build-v1-server-sql.ts';
import type { V1ServerFixture } from './test-utils/build-v1-server-sql.ts';
import { v1MCP } from './v1-mcp.ts';

// A v1 source that holds the servers and each seed's corrections, and a staged store with a real event
// log.
async function setupTest(
  servers: readonly V1ServerFixture[],
  corrections: readonly unknown[] = [],
) {
  const v1 = createV1TestSource({
    records: [buildV1Record({ sequence: 1, kind: 'mcp.server_changed' })],
    extraSQL: [...buildV1ServerSQL(servers), ...buildV1CorrectionsSQL(corrections)],
  });

  onTestFinished(() => {
    v1.close();
  });

  const ids = createTestIDs();

  const store = await createTestStore(listOwnerSchemas([]));

  const log = openEventLog({
    keyRing: openLocalKeyRing(ids.bytes(32)),
    ids,
    projections: [],
    inMemory: [
      {
        name: 'mcp.servers',
        kinds: Object.values(MCP_KINDS),
        apply: () => {},
        forget: () => {},
        clear: () => {},
      },
    ],
  });

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  const target: StagedStore = {
    write: (work) => store.withWriteTransaction((tx) => work(tx, log)),
    read: (work) => store.withReadTransaction((tx) => work(tx, log)),
    eventIDOf: String,
    fingerprint: () => '',
    files: createNoFiles(),
    actors: { ownerID: ids.uuid(), assistantID: ids.uuid(), systemID: 'system/history' },
  };

  return {
    source: v1.source,
    target,
    importer: v1MCP({ v1ConfigFile: null, isUsedName: (name) => name === 'time' }),
  };
}

test('it brings each added server, accounts for the rest, and verify finds nothing', async () => {
  const ctx = await setupTest([
    { serverID: 'orchard', privateRange: '10.0.0.0/8' },
    { serverID: 'meadow', state: 'removed' },
    { serverID: 'pond', privateRange: '127.0.0.0/8' },
  ]);

  const refusals = await ctx.importer.check(ctx.source);
  const report = await ctx.importer.run(ctx.source, ctx.target);
  const mismatches = await ctx.importer.verify(ctx.source, ctx.target);

  expect({ refusals, report, mismatches }).toStrictEqual({
    refusals: [],
    report: {
      counts: { 'mcp.servers': 1 },
      accounted: {
        mcp_servers: { kind: 'rows', imported: 1, skipped: 2, pending: 0, unrepresentable: 0 },
      },
      excluded: [
        { table: 'mcp_servers', rows: 1, reason: 'meadow: it was removed from v1' },
        { table: 'mcp_servers', rows: 1, reason: expect.stringMatching(/^pond: /u) },
      ],
    },
    mismatches: [],
  });
});

test('it finds a server that the store lacks', async () => {
  const ctx = await setupTest([{ serverID: 'orchard' }]);
  const mismatches = await ctx.importer.verify(ctx.source, ctx.target);

  expect(mismatches).toStrictEqual([
    {
      what: 'MCP server orchard',
      detail: 'what the store holds of it differs from what v1 held',
    },
  ]);
});

test('it finds a server that the store holds twice', async () => {
  const ctx = await setupTest([{ serverID: 'orchard' }]);

  await ctx.importer.run(ctx.source, ctx.target);
  await ctx.importer.run(ctx.source, ctx.target);

  const mismatches = await ctx.importer.verify(ctx.source, ctx.target);

  expect(mismatches.map((mismatch) => mismatch.what)).toStrictEqual(['MCP server orchard']);
});

test('it finds a server that the store holds and v1 lacks', async () => {
  const ctx = await setupTest([{ serverID: 'orchard' }]);
  const empty = await setupTest([]);

  await ctx.importer.run(ctx.source, ctx.target);

  const mismatches = await ctx.importer.verify(empty.source, ctx.target);

  expect(mismatches.map((mismatch) => mismatch.what)).toStrictEqual(['MCP server orchard']);
});

test('it finds a server that the store holds with another address', async () => {
  const ctx = await setupTest([{ serverID: 'orchard', url: 'https://orchard.example/mcp' }]);
  const other = await setupTest([{ serverID: 'orchard', url: 'https://meadow.example/mcp' }]);

  await ctx.importer.run(ctx.source, ctx.target);

  const mismatches = await ctx.importer.verify(other.source, ctx.target);

  expect(mismatches.map((mismatch) => mismatch.what)).toStrictEqual(['MCP server orchard']);
});

test("it lists what waits for you: a sign-in to each server that came over, and the descriptions when v1's config file was not given", async () => {
  const ctx = await setupTest([{ serverID: 'orchard' }, { serverID: 'time' }]);

  const converted = await ctx.importer.convert?.(ctx.source, {
    act: () => Promise.reject(new Error('it acts nothing')),
  });

  expect(converted?.pending.map((item) => item.what)).toStrictEqual([
    'mcp.sign-in.orchard',
    'mcp.description',
  ]);
});

test('it prints the corrections that v1 worked by last, in the form of the settings file', async () => {
  const correction = {
    effects: ['communicate'],
    destinations: ['to'],
    amount: null,
    content: null,
    reconcile: null,
  };

  const ctx = await setupTest(
    [{ serverID: 'orchard' }],
    [{ orchard: { prune: correction } }, { orchard: { order: correction } }],
  );

  const converted = await ctx.importer.convert?.(ctx.source, {
    act: () => Promise.reject(new Error('it acts nothing')),
  });

  const printed = converted?.pending.find((item) => item.what === 'mcp_tool_overrides');
  const [, ...yaml] = (printed?.detail ?? '').split('\n');

  expect(Bun.YAML.parse(yaml.join('\n'))).toStrictEqual({
    mcp_tool_overrides: {
      'orchard.order': { changes_data: true, destinations: { to: null } },
    },
  });
});

test('it refuses corrections that break the shape of v1', async () => {
  const ctx = await setupTest([{ serverID: 'orchard' }], [{ orchard: { prune: 7 } }]);
  const refusals = await ctx.importer.check(ctx.source);

  expect(refusals.map((refusal) => refusal.code)).toStrictEqual(['source-damaged']);
});

test('it refuses a table that breaks the shape of v1', async () => {
  const ctx = await setupTest([{ serverID: 'orchard', url: '' }]);

  const refusals = await v1MCP({ v1ConfigFile: null, isUsedName: () => false }).check({
    ...ctx.source,
    all: () => [{ server_id: 7 }],
  });

  expect(refusals.map((refusal) => refusal.code)).toStrictEqual(['source-damaged']);
});
