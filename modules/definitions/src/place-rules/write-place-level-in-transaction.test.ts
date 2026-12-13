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

test('it adds a place at read, marks it known and lists it in the read rule only', async () => {
  const ctx = await setupTest();
  const result = await ctx.set({ ...ctx.base, level: 'read' });

  expect({
    status: result.status,
    marks: await ctx.readMarks(),
    read: await ctx.readDestinations('place-read'),
    act: await ctx.readDestinations('place-act'),
  }).toStrictEqual({
    status: 'added',
    marks: ['known'],
    read: ['library.example.org'],
    act: undefined,
  });
});

test('it lists a place at act in the read rule and in the act rule, which keeps @owner', async () => {
  const ctx = await setupTest();

  await ctx.set({ ...ctx.base, level: 'act' });

  expect({
    read: await ctx.readDestinations('place-read'),
    act: await ctx.readDestinations('place-act'),
  }).toStrictEqual({ read: ['library.example.org'], act: ['@owner', 'library.example.org'] });
});

test('it adds a blocked place with no mark, listed in the blocked rule only', async () => {
  const ctx = await setupTest();

  await ctx.set({ ...ctx.base, level: 'blocked' });

  expect({
    marks: await ctx.readMarks(),
    blocked: await ctx.readDestinations('place-blocked'),
    read: await ctx.readDestinations('place-read'),
  }).toStrictEqual({ marks: [null], blocked: ['library.example.org'], read: undefined });
});

test('it raises a place from read to act, and says it raised it', async () => {
  const ctx = await setupTest();

  await ctx.set({ ...ctx.base, level: 'read' });

  const raised = await ctx.set({ ...ctx.base, level: 'act' });

  expect({ status: raised.status, act: await ctx.readDestinations('place-act') }).toStrictEqual({
    status: 'raised',
    act: ['@owner', 'library.example.org'],
  });
});

test('it never lowers a level unless the write says so', async () => {
  const ctx = await setupTest();

  await ctx.set({ ...ctx.base, level: 'act' });

  const kept = await ctx.set({ ...ctx.base, level: 'read' });
  const lowered = await ctx.set({ ...ctx.base, level: 'read', isLowering: true });

  expect({
    kept: kept.status,
    lowered: lowered.status,
    act: await ctx.readDestinations('place-act'),
    read: await ctx.readDestinations('place-read'),
  }).toStrictEqual({
    kept: 'unchanged',
    lowered: 'lowered',
    act: ['@owner'],
    read: ['library.example.org'],
  });
});

test('it never lifts a block unless the write says so', async () => {
  const ctx = await setupTest();

  await ctx.set({ ...ctx.base, level: 'blocked' });

  const refused = await ctx.set({ ...ctx.base, level: 'read' });
  const lifted = await ctx.set({ ...ctx.base, level: 'read', isUnblocking: true });

  expect({
    refused: refused.status,
    lifted: lifted.status,
    blocked: await ctx.readDestinations('place-blocked'),
    read: await ctx.readDestinations('place-read'),
  }).toStrictEqual({
    refused: 'blocked',
    lifted: 'raised',
    blocked: undefined,
    read: ['library.example.org'],
  });
});

test('it refuses a mail domain at act, and a key on a whole public suffix', async () => {
  const ctx = await setupTest();

  const mail = await ctx.set({
    ...ctx.base,
    key: { kind: 'mail_domain', domain: 'example.org', subdomains: false },
    level: 'act',
  });

  const suffix = await ctx.set({
    ...ctx.base,
    key: { kind: 'site', domain: 'github.io', subdomains: true },
    level: 'read',
  });

  expect([mail, suffix]).toStrictEqual([
    { status: 'refused', fault: 'trust_not_allowed' },
    { status: 'refused', fault: 'public_suffix' },
  ]);
});

test('it keeps the personal places in the personal rules', async () => {
  const ctx = await setupTest();

  await ctx.set({
    ...ctx.base,
    key: { kind: 'address', address: 'sam@example.org' },
    level: 'act',
  });

  expect({
    sites: await ctx.readDestinations('place-act'),
    personal: await ctx.readDestinations('place-act-personal'),
  }).toStrictEqual({ sites: undefined, personal: ['@owner', 'sam@example.org'] });
});

test('it takes a removed place out of every place rule', async () => {
  const ctx = await setupTest();

  await ctx.set({ ...ctx.base, level: 'act' });
  await ctx.remove(ctx.site);

  expect({
    read: await ctx.readDestinations('place-read'),
    act: await ctx.readDestinations('place-act'),
  }).toStrictEqual({ read: undefined, act: ['@owner'] });
});

test('it puts a snapshot that holds the rules in force in the same transaction', async () => {
  const ctx = await setupTest();
  const before = await ctx.readInForce();

  await ctx.set({ ...ctx.base, level: 'read' });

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
