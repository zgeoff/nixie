import { expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readSnapshotPolicy } from '@heynixie/definitions';
import { withWriteTransaction } from '@heynixie/log/records';
import { readPlaces, writePlaceChanged } from '@heynixie/policy/place';
import { runDefinitionsSeed } from '../definition/run-definitions-seed';
import { startPlacesHarness } from '../test-utils/start-places-harness';
import { readPolicyPlaces } from '../utils/read-policy-places';
import { makeBlockedPlaceFinder } from './make-blocked-place-finder';

async function setupTest() {
  const harness = await startPlacesHarness();

  return {
    ...harness,
    startFinder: makeBlockedPlaceFinder(harness.log),
    addBlock: (domain: string) =>
      harness.setLevel({ key: { kind: 'site', domain, subdomains: true }, level: 'blocked' }),
    readSnapshotPlaces: async (snapshotHash: string) => {
      const read = await readSnapshotPolicy(harness.log.writer.db, snapshotHash);

      return readPolicyPlaces(harness.log, read.places);
    },
    liftBlock: (domain: string) =>
      withWriteTransaction(harness.log.writer, (tx) =>
        harness.places.writeLevel(tx, {
          key: { kind: 'site', domain, subdomains: true },
          level: 'known',
          addedBy: 'you',
          isUnblocking: true,
          isLowering: true,
        }),
      ),
    renamePlace: (placeID: string, name: string) =>
      writePlaceChanged(harness.places, { placeID, name }),
    addBlockWithFailingSeed: (domain: string) =>
      withWriteTransaction(harness.log.writer, async (tx) => {
        await harness.places.writeLevel(tx, {
          key: { kind: 'site', domain, subdomains: true },
          level: 'blocked',
          addedBy: 'you',
          isUnblocking: true,
          isLowering: true,
        });

        throw new Error('the seed failed');
      }),
    readPlaces: () => readPlaces(harness.log),
    writeRepoRule: async (yaml: string) => {
      await writeFile(join(harness.root, 'nixie.yaml'), 'format: 7\n');
      await mkdir(join(harness.root, 'rules'), { recursive: true });
      await writeFile(join(harness.root, 'rules', 'block.yaml'), yaml);
      await runDefinitionsSeed(harness.parts);
    },
  };
}

test('it finds the ID of the deny rule that the call snapshot holds, for a subdomain of a blocked site', async () => {
  const ctx = await setupTest();

  await ctx.addBlock('tracker.example.org');

  const callSequence = await ctx.recordCall();
  const found = await ctx.startFinder(callSequence)('https://cdn.tracker.example.org/page?q=1');

  expect(found).toBe('place-blocked');
});

test('it finds nothing for a site that no rule covers, and nothing for a URL that is no address', async () => {
  const ctx = await setupTest();

  await ctx.addBlock('tracker.example.org');

  const sequence = await ctx.recordCall();

  const find = ctx.startFinder(sequence);

  const found = await Promise.all([find('https://library.example.org/'), find('not a url')]);

  expect(found).toStrictEqual([null, null]);
});

test('it finds nothing for a block that came after the call snapshot', async () => {
  const ctx = await setupTest();
  const callSequence = await ctx.recordCall();

  await ctx.addBlock('tracker.example.org');

  const found = await ctx.startFinder(callSequence)('https://tracker.example.org/');

  expect(found).toBeNull();
});

test('it still finds a block that was lifted between the call snapshot and a hop', async () => {
  const ctx = await setupTest();

  await ctx.addBlock('tracker.example.org');

  const callSequence = await ctx.recordCall();

  const find = ctx.startFinder(callSequence);

  await ctx.liftBlock('tracker.example.org');

  const blocked = await find('https://tracker.example.org/');

  expect(blocked).toBe('place-blocked');
});

test('it denies the next call to a site that a block covers, and names the rule', async () => {
  const ctx = await setupTest();

  await ctx.addBlock('tracker.example.org');

  const policy = await ctx.decideFetch('https://cdn.tracker.example.org/page');

  expect(policy.decision).toMatchObject({
    outcome: 'deny',
    stage: 3,
    rule: { id: 'place-blocked' },
  });
});

test('#readPolicyPlaces keeps the name a place had in an older snapshot after you rename it', async () => {
  const ctx = await setupTest();

  const placeID = await ctx.setLevel({
    key: { kind: 'address', address: 'sam@example.org' },
    level: 'known',
    name: 'Sam',
  });

  const before = ctx.readSnapshotHash();

  await ctx.renamePlace(placeID, 'Sam at work');

  const listed = await ctx.readSnapshotPlaces(before);

  expect(listed.map((place) => place.name)).toStrictEqual(['Sam']);
});

test('#readPolicyPlaces reads the new name of a place in the snapshot its rename put in force', async () => {
  const ctx = await setupTest();

  const placeID = await ctx.setLevel({
    key: { kind: 'address', address: 'sam@example.org' },
    level: 'known',
    name: 'Sam',
  });

  await ctx.renamePlace(placeID, 'Sam at work');

  const listed = await ctx.readSnapshotPlaces(ctx.readSnapshotHash());

  expect(listed.map((place) => place.name)).toStrictEqual(['Sam at work']);
});

test('it keeps no block and the same snapshot in force when the seed fails after the write', async () => {
  const ctx = await setupTest();

  const before = ctx.readSnapshotHash();

  const settled = await Promise.allSettled([ctx.addBlockWithFailingSeed('tracker.example.org')]);
  const policy = await ctx.decideFetch('https://tracker.example.org/');

  expect({
    outcomes: settled.map((outcome) => outcome.status),
    places: await ctx.readPlaces(),
    isSnapshotKept: ctx.readSnapshotHash() === before,
    decision: policy.decision.outcome,
  }).toStrictEqual({
    outcomes: ['rejected'],
    places: [],
    isSnapshotKept: true,
    decision: 'ask',
  });
});

test('it finds a deny rule that the repo wrote with only destinations, for the host of a hop', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoRule(
    'block-evil:\n  outcome: deny\n  destinations: ["evil.example", "*.evil.example"]\n',
  );

  const callSequence = await ctx.recordCall();

  const find = ctx.startFinder(callSequence);

  const found = await Promise.all([
    find('https://evil.example/'),
    find('https://cdn.evil.example/a'),
    find('https://good.example/'),
  ]);

  expect(found).toStrictEqual(['block-evil', 'block-evil', null]);
});

test('it never takes a deny rule that names a tool as a block of the site', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoRule(
    'deny-evil-mail:\n  outcome: deny\n  tools: [mail.send]\n  destinations: ["evil.example"]\n',
  );

  const callSequence = await ctx.recordCall();
  const found = await ctx.startFinder(callSequence)('https://evil.example/');

  expect(found).toBeNull();
});
