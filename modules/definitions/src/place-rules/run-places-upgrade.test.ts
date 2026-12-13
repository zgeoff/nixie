import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeRecords } from '@heynixie/log/records';
import { startTestWriter } from '@heynixie/log/test-utils';
import { placesProjection } from '@heynixie/policy/place';
import invariant from 'tiny-invariant';
import { createPathSource } from '../definition/create-path-source';
import { readRulesInForce } from '../rule/read-rules-in-force';
import { runSeed } from '../rule/run-seed';
import { readSnapshotPolicy } from '../snapshot/read-snapshot-policy';
import { buildTestTaskSeed } from '../test-utils/build-test-task-seed';
import { seedSnapshotBeforeMarks } from '../test-utils/seed-snapshot-before-marks';

interface SeedWarnings {
  readonly kept: string[];
  readonly trusts: string[];
  readonly legacy: (readonly string[])[];
}

interface LeveledSite {
  readonly domain: string;
  readonly subdomains: boolean;
}

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const directory = await mkdtemp(join(tmpdir(), 'nixie-upgrade-'));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const root = join(directory, 'definitions');

  const writer = await startTestWriter({ dataDir: directory });

  stack.defer(() => writer.stop());

  await mkdir(join(root, 'rules'), { recursive: true });
  await writeFile(join(root, 'nixie.yaml'), 'format: 7\n');
  await writeFile(join(root, 'persona.md'), '# Persona\n');

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const log = { writer, deploymentKey, projections: [placesProjection] };
  const warnings: SeedWarnings = { kept: [], trusts: [], legacy: [] };

  const runUpgradeSeed = () =>
    runSeed({
      tasks: buildTestTaskSeed(),
      log,
      source: createPathSource({ directory: root }),
      buildPolicy: () => ({ rules: [], tools: [] }),
      onPlaceRuleKept: (ruleID) => {
        warnings.kept.push(ruleID);
      },
      onPlaceTrust: (warning) => {
        warnings.trusts.push(`${warning.place} ${warning.trust}`);
      },
      onLegacyRules: (ruleIDs) => {
        warnings.legacy.push(ruleIDs);
      },
    });

  return {
    root,
    log,
    warnings,
    runUpgradeSeed,

    // the snapshot in force as a release before the marks wrote it: its form has no list of old rules
    makeSnapshotOld: () => seedSnapshotBeforeMarks(writer.db),

    // an entry as a release before the marks wrote it: a record with a level
    addLeveledPlace: async (placeID: string, level: string, site: LeveledSite) => {
      await writeRecords(log, [
        {
          kind: 'places.added',
          definitions: { snapshotHash: 'snapshot-1' },
          payload: {
            placeID,
            shortID: placeID.slice(0, 8),
            kind: 'site',
            trust: level,
            addedBy: 'you',
            domain: site.domain,
            subdomains: site.subdomains,
          },
        },
      ]);
    },
    readRules: async () => {
      const rules = await readRulesInForce(writer.db);

      return new Map(rules.map((entry) => [entry.ruleID, entry.rule.rule]));
    },
    readLegacy: async (snapshotHash: string) => {
      const read = await readSnapshotPolicy(writer.db, snapshotHash);

      return { rules: read.legacyRules, isBeforeMarks: read.isBeforeMarks };
    },
  };
}

test('it writes a place rule for each level of a deployment from before the marks, once', async () => {
  const ctx = await setupTest();

  await ctx.runUpgradeSeed();
  await ctx.addLeveledPlace('p-blocked', 'blocked', { domain: 'bad.example', subdomains: false });
  await ctx.addLeveledPlace('p-read', 'read', { domain: 'docs.example.net', subdomains: false });
  await ctx.addLeveledPlace('p-act', 'act', { domain: 'example.org', subdomains: true });

  await ctx.addLeveledPlace('p-inside', 'read', {
    domain: 'private.example.org',
    subdomains: false,
  });

  await ctx.addLeveledPlace('p-known', 'known', { domain: 'lobby.example.org', subdomains: false });
  await ctx.makeSnapshotOld();

  const upgraded = await ctx.runUpgradeSeed();
  const rules = await ctx.readRules();

  expect({
    status: upgraded.status,
    blocked: rules.get('place-blocked')?.destinations,
    read: rules.get('place-read')?.destinations,
    act: rules.get('place-act')?.destinations,
    limits: rules.get('place-limits')?.destinations,
    limitsOutcome: rules.get('place-limits')?.outcome,
  }).toStrictEqual({
    status: 'seeded',
    blocked: ['bad.example'],
    read: ['*.example.org', 'docs.example.net', 'private.example.org'],
    act: ['*.example.org', '@owner'],
    limits: ['lobby.example.org', 'private.example.org'],
    limitsOutcome: 'ask',
  });
});

test('it does not write the place rules again for a snapshot that already holds the marks', async () => {
  const ctx = await setupTest();

  await ctx.runUpgradeSeed();
  await ctx.addLeveledPlace('p-blocked', 'blocked', { domain: 'bad.example', subdomains: false });
  await ctx.makeSnapshotOld();
  await ctx.runUpgradeSeed();

  const first = await ctx.readRules();

  await ctx.addLeveledPlace('p-act', 'act', { domain: 'example.org', subdomains: false });
  await ctx.runUpgradeSeed();

  const second = await ctx.readRules();

  expect(second.get('place-blocked')).toStrictEqual(first.get('place-blocked'));
  expect(second.get('place-act')?.destinations).toStrictEqual(['@owner']);
});

test('it leaves a place rule that the repo holds as the repo wrote it, and says so', async () => {
  const ctx = await setupTest();

  await writeFile(
    join(ctx.root, 'rules', 'places.yaml'),
    'place-blocked:\n  outcome: deny\n  destinations: [worse.example]\n',
  );

  await ctx.runUpgradeSeed();
  await ctx.addLeveledPlace('p-blocked', 'blocked', { domain: 'bad.example', subdomains: false });
  await ctx.makeSnapshotOld();
  await ctx.runUpgradeSeed();

  const rules = await ctx.readRules();

  expect({
    blocked: rules.get('place-blocked')?.destinations,
    kept: ctx.warnings.kept,
  }).toStrictEqual({
    blocked: ['worse.example'],
    kept: ['place-blocked'],
  });
});

test('it leaves out an entry that places.yaml added, which the file keeps in its own rules', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 7\n');
  await writeFile(join(ctx.root, 'places.yaml'), '- place: docs.example.net\n  trust: read\n');

  await ctx.runUpgradeSeed();
  await ctx.makeSnapshotOld();
  await ctx.runUpgradeSeed();

  const rules = await ctx.readRules();

  expect(rules.get('place-read')?.destinations).toStrictEqual(['docs.example.net']);
});

test('it reads the trust of places.yaml into the place rules, and warns that it belongs in a rules file', async () => {
  const ctx = await setupTest();

  await writeFile(
    join(ctx.root, 'places.yaml'),
    [
      '- place: docs.example.net',
      '  trust: read',
      '- place: tickets.example.com',
      '  trust: act',
      '- place: bad.example',
      '  trust: blocked',
      '- place: lobby.example.org',
      '  trust: known',
      '',
    ].join('\n'),
  );

  const result = await ctx.runUpgradeSeed();
  const rules = await ctx.readRules();

  invariant(result.inForce);

  expect({
    blocked: rules.get('place-blocked')?.destinations,
    read: rules.get('place-read')?.destinations,
    act: rules.get('place-act')?.destinations,
    warned: ctx.warnings.trusts,
  }).toStrictEqual({
    blocked: ['bad.example'],
    read: ['docs.example.net', 'tickets.example.com'],
    act: ['@owner', 'tickets.example.com'],
    warned: ['docs.example.net read', 'tickets.example.com act', 'bad.example blocked'],
  });
});

test('it reads an allow rule with no destinations as the 3 keywords while the snapshot before it did, and warns with its ID', async () => {
  const ctx = await setupTest();

  await writeFile(
    join(ctx.root, 'rules', 'sends.yaml'),
    'allow-sends:\n  outcome: allow\n  effects: [send]\nallow-reads:\n  outcome: allow\n  effects: [read, fetch]\n',
  );

  await ctx.runUpgradeSeed();
  await ctx.makeSnapshotOld();

  const result = await ctx.runUpgradeSeed();

  invariant(result.inForce);

  expect({
    legacy: await ctx.readLegacy(result.inForce.snapshotHash),
    warned: ctx.warnings.legacy.at(-1),
  }).toStrictEqual({
    legacy: { rules: ['allow-sends'], isBeforeMarks: false },
    warned: ['allow-sends'],
  });
});

test('it ends the old reading for good once every such rule names its destinations', async () => {
  const ctx = await setupTest();

  await writeFile(
    join(ctx.root, 'rules', 'sends.yaml'),
    'allow-sends:\n  outcome: allow\n  effects: [send]\n',
  );

  await ctx.runUpgradeSeed();
  await ctx.makeSnapshotOld();
  await ctx.runUpgradeSeed();

  await writeFile(
    join(ctx.root, 'rules', 'sends.yaml'),
    'allow-sends:\n  outcome: allow\n  effects: [send]\n  destinations: ["@known"]\n',
  );

  const named = await ctx.runUpgradeSeed();

  await writeFile(
    join(ctx.root, 'rules', 'more.yaml'),
    'allow-writes:\n  outcome: allow\n  effects: [write]\n',
  );

  const later = await ctx.runUpgradeSeed();

  invariant(named.inForce && later.inForce);

  expect({
    named: await ctx.readLegacy(named.inForce.snapshotHash),
    later: await ctx.readLegacy(later.inForce.snapshotHash),
  }).toStrictEqual({
    named: { rules: [], isBeforeMarks: false },
    later: { rules: [], isBeforeMarks: false },
  });
});

test('it never reads a rule as old on the first seed of a deployment', async () => {
  const ctx = await setupTest();

  await writeFile(
    join(ctx.root, 'rules', 'sends.yaml'),
    'allow-sends:\n  outcome: allow\n  effects: [send]\n',
  );

  const result = await ctx.runUpgradeSeed();

  invariant(result.inForce);

  expect({
    legacy: await ctx.readLegacy(result.inForce.snapshotHash),
    warned: ctx.warnings.legacy,
  }).toStrictEqual({ legacy: { rules: [], isBeforeMarks: false }, warned: [] });
});
