import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTestWriter } from '@heynixie/log/test-utils';
import invariant from 'tiny-invariant';
import { createPathSource } from '../definition/create-path-source';
import { runSeed } from '../rule/run-seed';
import { buildTestTaskSeed } from '../test-utils/build-test-task-seed';
import { buildTestToolDeclaration } from '../test-utils/build-test-tool-declaration';
import { makeSnapshotPolicyReader } from './make-snapshot-policy-reader';
import { readSnapshotPolicy } from './read-snapshot-policy';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-snapshot-policy-reader-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const root = join(directory, 'definitions');

  await mkdir(root);
  await writeFile(join(root, 'nixie.yaml'), 'format: 7\n');
  await writeFile(join(root, 'persona.md'), '# Persona\n');

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const startWriter = async (name: string) => {
    const dataDir = join(directory, name);

    await mkdir(dataDir);

    const writer = await startTestWriter({ dataDir });

    onTestFinished(() => writer.stop());

    return writer;
  };

  const writer = await startWriter('main');
  const otherWriter = await startWriter('other');

  const runPolicySeed = async (seedWriter: typeof writer, toolName: string) => {
    const result = await runSeed({
      tasks: buildTestTaskSeed(),
      log: { writer: seedWriter, deploymentKey, projections: [] },
      source: createPathSource({ directory: root }),
      buildPolicy: () => ({
        rules: [{ id: 'allow-reads' }],
        tools: [buildTestToolDeclaration(toolName)],
      }),
    });

    invariant(result.status === 'seeded');

    return result.inForce.snapshotHash;
  };

  return {
    runPolicySeed: (toolName: string) => runPolicySeed(writer, toolName),
    runOtherPolicySeed: (toolName: string) => runPolicySeed(otherWriter, toolName),
    readPolicy: makeSnapshotPolicyReader(writer.db),
    readStoredPolicy: (snapshotHash: string) => readSnapshotPolicy(writer.db, snapshotHash),
  };
}

test('it reads the policy that the snapshot stores', async () => {
  const ctx = await setupTest();
  const hash = await ctx.runPolicySeed('notes.send');
  const stored = await ctx.readStoredPolicy(hash);
  const read = await ctx.readPolicy(hash);

  expect(read).toStrictEqual(stored);
});

test('it returns the policy it read before for a second read of the same snapshot', async () => {
  const ctx = await setupTest();
  const hash = await ctx.runPolicySeed('notes.send');
  const stored = await ctx.readStoredPolicy(hash);
  const first = await ctx.readPolicy(hash);
  const second = await ctx.readPolicy(hash);

  expect({ isSame: second === first, second }).toStrictEqual({ isSame: true, second: stored });
});

test('it reads a snapshot again after a read of another snapshot', async () => {
  const ctx = await setupTest();
  const hash = await ctx.runPolicySeed('notes.send');
  const other = await ctx.runPolicySeed('notes.archive');
  const first = await ctx.readPolicy(hash);

  await ctx.readPolicy(other);

  const again = await ctx.readPolicy(hash);

  expect(again).not.toBe(first);
  expect(again).toStrictEqual(first);
});

test('it reads a snapshot that is stored after a read found none', async () => {
  const ctx = await setupTest();
  const hash = await ctx.runOtherPolicySeed('notes.send');
  const missed = await ctx.readPolicy(hash);

  await ctx.runPolicySeed('notes.send');

  const stored = await ctx.readStoredPolicy(hash);
  const read = await ctx.readPolicy(hash);

  expect(missed).toStrictEqual({
    rules: [],
    tools: new Map(),
    places: [],
    legacyPlaces: [],
    legacyRules: [],
    isBeforeMarks: false,
  });

  expect(read).toStrictEqual(stored);
});
