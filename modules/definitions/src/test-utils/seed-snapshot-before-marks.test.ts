import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTestWriter } from '@heynixie/log/test-utils';
import invariant from 'tiny-invariant';
import { createPathSource } from '../definition/create-path-source';
import { runSeed } from '../rule/run-seed';
import { readSnapshotLegacy } from '../snapshot/read-snapshot-policy';
import { buildTestTaskSeed } from './build-test-task-seed';
import { seedSnapshotBeforeMarks } from './seed-snapshot-before-marks';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const directory = await mkdtemp(join(tmpdir(), 'nixie-old-snapshot-'));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const root = join(directory, 'definitions');

  const writer = await startTestWriter({ dataDir: directory });

  stack.defer(() => writer.stop());

  await mkdir(root, { recursive: true });
  await writeFile(join(root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(root, 'persona.md'), '# Persona\n');

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  return { writer, log: { writer, deploymentKey, projections: [] }, root };
}

test('it makes the snapshot in force read as one from before the marks', async () => {
  const ctx = await setupTest();

  const seeded = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: createPathSource({ directory: ctx.root }),
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  invariant(seeded.inForce);

  const before = await readSnapshotLegacy(ctx.writer.db, seeded.inForce.snapshotHash);

  await seedSnapshotBeforeMarks(ctx.writer.db);

  const after = await readSnapshotLegacy(ctx.writer.db, seeded.inForce.snapshotHash);

  expect({ before, after }).toStrictEqual({
    before: { isBeforeMarks: false, legacyRules: [] },
    after: { isBeforeMarks: true, legacyRules: [] },
  });
});
