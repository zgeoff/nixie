import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withWriteTransaction } from '@heynixie/log/records';
import { startTestWriter } from '@heynixie/log/test-utils';
import type { PlaceKey, PlaceLevelWrite } from '@heynixie/policy/place';
import { placesProjection, readPlaces } from '@heynixie/policy/place';
import { createPathSource } from '../definition/create-path-source';
import { readDefinitionsInForce } from '../definition/read-definitions-in-force';
import { readRulesInForce } from '../rule/read-rules-in-force';
import { runSeed } from '../rule/run-seed';
import { runInForceSeedInTransaction } from '../seed/run-in-force-seed';
import { buildTestTaskSeed } from '../test-utils/build-test-task-seed';
import {
  removePlaceFromRules,
  writePlaceLevelInTransaction,
} from './write-place-level-in-transaction';

async function setupTest(files: Readonly<Record<string, string>> = {}) {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const directory = await mkdtemp(join(tmpdir(), 'nixie-place-level-'));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const root = join(directory, 'definitions');

  const writer = await startTestWriter({ dataDir: directory });

  stack.defer(() => writer.stop());

  await mkdir(root, { recursive: true });
  await writeFile(join(root, 'nixie.yaml'), 'format: 7\n');
  await writeFile(join(root, 'persona.md'), '# Persona\n');
  await mkdir(join(root, 'rules'));

  for (const [name, body] of Object.entries(files)) {
    await writeFile(join(root, 'rules', name), body);
  }

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const site: PlaceKey = { kind: 'site', domain: 'library.example.org', subdomains: false };
  const log = { writer, deploymentKey, projections: [placesProjection] };
  const policy = { log, buildPolicy: () => ({ rules: [], tools: [] }) };

  await runSeed({
    tasks: buildTestTaskSeed(),
    log,
    source: createPathSource({ directory: root }),
    buildPolicy: policy.buildPolicy,
  });

  const context = {
    log,
    definitions: () => ({ snapshotHash: 'snapshot-1' }),
    runInForce: async (tx: Parameters<typeof runInForceSeedInTransaction>[0]) => {
      await runInForceSeedInTransaction(tx, policy);
    },
  };

  return {
    log,
    set: (
      write: Omit<PlaceLevelWrite, 'addedBy'> & { readonly addedBy?: PlaceLevelWrite['addedBy'] },
    ) =>
      withWriteTransaction(writer, (tx) =>
        writePlaceLevelInTransaction(tx, context, { addedBy: 'you', ...write }),
      ),
    remove: (key: PlaceKey) =>
      withWriteTransaction(writer, async (tx) => {
        await removePlaceFromRules(tx, context, key);

        await context.runInForce(tx);
      }),
    readDestinations: async (id: string) => {
      const rules = await readRulesInForce(writer.db);

      return rules.find((entry) => entry.ruleID === id)?.rule.rule.destinations;
    },
    readMarks: async () => {
      const places = await readPlaces(log);

      return places.map((place) => place.mark);
    },
    readInForce: () => readDefinitionsInForce(writer.db),
    site,
    base: { key: site, isUnblocking: false, isLowering: false } as const,
  };
}

test('it adds a known place with a known mark and lists it in no rule', async () => {
  const ctx = await setupTest();
  const result = await ctx.set({ ...ctx.base, level: 'known' });

  expect({
    status: result.status,
    marks: await ctx.readMarks(),
    blocked: await ctx.readDestinations('place-blocked'),
  }).toStrictEqual({ status: 'added', marks: ['known'], blocked: undefined });
});

test('it adds a blocked place with no mark, listed in the blocked rule only', async () => {
  const ctx = await setupTest();

  await ctx.set({ ...ctx.base, level: 'blocked' });

  expect({
    marks: await ctx.readMarks(),
    blocked: await ctx.readDestinations('place-blocked'),
  }).toStrictEqual({ marks: [null], blocked: ['library.example.org'] });
});

test('it never lowers a level unless the write says so', async () => {
  const ctx = await setupTest();

  await ctx.set({ ...ctx.base, level: 'known' });

  const kept = await ctx.set({ ...ctx.base, level: 'blocked' });
  const lowered = await ctx.set({ ...ctx.base, level: 'blocked', isLowering: true });

  expect({
    kept: kept.status,
    lowered: lowered.status,
    blocked: await ctx.readDestinations('place-blocked'),
  }).toStrictEqual({ kept: 'unchanged', lowered: 'lowered', blocked: ['library.example.org'] });
});

test('it never lifts a block unless the write says so', async () => {
  const ctx = await setupTest();

  await ctx.set({ ...ctx.base, level: 'blocked' });

  const refused = await ctx.set({ ...ctx.base, level: 'known' });
  const lifted = await ctx.set({ ...ctx.base, level: 'known', isUnblocking: true });

  expect({
    refused: refused.status,
    lifted: lifted.status,
    blocked: await ctx.readDestinations('place-blocked'),
  }).toStrictEqual({ refused: 'blocked', lifted: 'raised', blocked: undefined });
});

test('it refuses a key on a whole public suffix', async () => {
  const ctx = await setupTest();

  const suffix = await ctx.set({
    ...ctx.base,
    key: { kind: 'site', domain: 'github.io', subdomains: true },
    level: 'known',
  });

  expect(suffix).toStrictEqual({ status: 'refused', fault: 'public_suffix' });
});

test('it keeps a blocked address in the personal rule', async () => {
  const ctx = await setupTest();

  await ctx.set({
    ...ctx.base,
    key: { kind: 'address', address: 'sam@example.org' },
    level: 'blocked',
  });

  expect({
    sites: await ctx.readDestinations('place-blocked'),
    personal: await ctx.readDestinations('place-blocked-personal'),
  }).toStrictEqual({ sites: undefined, personal: ['sam@example.org'] });
});

test('it takes a removed place out of the blocked rule', async () => {
  const ctx = await setupTest();

  await ctx.set({ ...ctx.base, level: 'blocked' });
  await ctx.remove(ctx.site);

  const blocked = await ctx.readDestinations('place-blocked');

  expect(blocked).toBeUndefined();
});

test('it leaves a stored place-act rule alone when it removes a place', async () => {
  const ctx = await setupTest({
    'act.yaml': "place-act:\n  outcome: allow\n  destinations: ['library.example.org']\n",
  });

  await ctx.remove(ctx.site);

  const stored = await ctx.readDestinations('place-act');

  expect(stored).toStrictEqual(['library.example.org']);
});

test('it puts a snapshot that holds the rules in force in the same transaction', async () => {
  const ctx = await setupTest();
  const before = await ctx.readInForce();

  await ctx.set({ ...ctx.base, level: 'blocked' });

  const after = await ctx.readInForce();

  expect(after?.snapshotHash).not.toBe(before?.snapshotHash);
});

test.each(['@owner', '@self', '@assistant'])(
  'it keeps %s blocked when removing a different place',
  async (role) => {
    const ctx = await setupTest({
      'blocks.yaml': `place-blocked:\n  outcome: deny\n  destinations: ['${role}', 'library.example.org']\n`,
    });

    await ctx.remove(ctx.base.key);

    const destinations = await ctx.readDestinations('place-blocked');

    expect(destinations).toStrictEqual([role]);
  },
);
