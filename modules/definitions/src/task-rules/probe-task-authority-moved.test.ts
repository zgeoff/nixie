import { expect, test } from 'bun:test';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { requestDefinitionChange } from '../runtime-task/request-definition-change';
import { buildTestDefineInput } from '../test-utils/build-test-define-input';
import { readTestRuntimeTasks } from '../test-utils/read-test-runtime-tasks';
import { startTestDefinitions } from '../test-utils/start-test-definitions';
import { probeTaskAuthorityMoved } from './probe-task-authority-moved';
import { readAuthorityHash } from './read-authority-hash';
import { taskRulesAnsweredCodec } from './task-rules-answered-codec';

async function setupTest() {
  const ctx = await startTestDefinitions();

  await ctx.seed();

  return {
    ...ctx,
    define: async (brief: string, definitionID?: string) => {
      await requestDefinitionChange(ctx.context, {
        kind: 'define',
        input: buildTestDefineInput({ brief, definitionID }),
      });

      const rows = await readTestRuntimeTasks(ctx.writer);

      const row = rows.at(-1);

      invariant(
        typeof row?.definition_hash === 'string' && row.definition_hash !== '',
        'the define put a version in force',
      );

      return row.definition_hash;
    },

    // an approval of the job's rule changes, as the task_rules handler records it
    writeAnswer: async (definitionHash: string) => {
      const authorityHash = await readAuthorityHash(ctx.writer.db, definitionHash);

      invariant(typeof authorityHash === 'string' && authorityHash !== '', 'the version is stored');

      await withWriteTransaction(ctx.writer, (tx) =>
        writeRecordsInTransaction(tx, ctx.log, [
          {
            kind: taskRulesAnsweredCodec.kind,
            definitions: { snapshotHash: 'sha256:test', personaVersion: 'persona-1' },
            payload: taskRulesAnsweredCodec.encode({
              proposalID: 'proposal-1',
              taskID: 'water-the-tomatoes',
              authorityHash,
              written: [],
            }),
          },
        ]),
      );
    },
    probe: (definitionHash: string) =>
      probeTaskAuthorityMoved(ctx.writer.db, 'water-the-tomatoes', definitionHash),
  };
}

test('it counts a run pinned to an earlier authority than the approved one as moved', async () => {
  const ctx = await setupTest();
  const earlier = await ctx.define('Water the tomatoes.');
  const later = await ctx.define('Water the tomatoes and the basil.', 'water-the-tomatoes');

  await ctx.writeAnswer(later);

  const isMoved = await ctx.probe(earlier);

  expect(isMoved).toBe(true);
});

test('it counts a run pinned to the approved authority as not moved', async () => {
  const ctx = await setupTest();
  const hash = await ctx.define('Water the tomatoes.');

  await ctx.writeAnswer(hash);

  const isMoved = await ctx.probe(hash);

  expect(isMoved).toBe(false);
});

test('it counts a run of a job with no approval of its rules as not moved', async () => {
  const ctx = await setupTest();
  const hash = await ctx.define('Water the tomatoes.');
  const isMoved = await ctx.probe(hash);

  expect(isMoved).toBe(false);
});
