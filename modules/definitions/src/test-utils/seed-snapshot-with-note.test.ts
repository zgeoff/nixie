import { expect, test } from 'bun:test';
import { withWriteTransaction } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { runSeed } from '../rule/run-seed';
import { readSnapshotToolEffects } from '../seed/read-snapshot-tool-effects';
import { readSnapshotPolicy } from '../snapshot/read-snapshot-policy';
import { buildTestTaskSeed } from './build-test-task-seed';
import { buildTestToolDeclaration } from './build-test-tool-declaration';
import { seedSnapshotWithNote } from './seed-snapshot-with-note';
import { startTestDefinitions } from './start-test-definitions';

test('it reads the note effect from a snapshot written before its retirement', async () => {
  const ctx = await startTestDefinitions();

  const seeded = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [buildTestToolDeclaration('notes.send')] }),
  });

  invariant(seeded.status === 'seeded');

  const hash = seeded.inForce.snapshotHash;

  await withWriteTransaction(ctx.writer, (tx) => seedSnapshotWithNote(tx, hash));

  const read = await readSnapshotPolicy(ctx.writer.db, hash);
  const effects = await readSnapshotToolEffects(ctx.writer.db, hash);

  expect(read.tools.get('notes.send')?.effects).toStrictEqual(['note']);
  expect(effects.get('notes.send')).toStrictEqual(['note']);
});
