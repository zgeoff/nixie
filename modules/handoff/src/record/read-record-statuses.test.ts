import { expect, onTestFinished, test } from 'bun:test';
import { decisionContexts, writeRecords } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { withDataFiles } from '../check/with-data-files';
import { seedTestSwappedRecordKey } from '../test-utils/seed-test-swapped-record-key';
import { startTestSource } from '../test-utils/start-test-source';
import { readRecordStatuses } from './read-record-statuses';

async function setupTest() {
  const source = await startTestSource();

  return {
    source,
    readStatuses: (afterSequence: number, limit: number) =>
      withDataFiles(source.sourceDir, (reader) =>
        readRecordStatuses(
          { writer: reader, deploymentKey: source.log.deploymentKey },
          { afterSequence, limit },
        ),
      ),
  };
}

test('it reads a readable, a forgotten and a damaged record, oldest first', async () => {
  const ctx = await setupTest();
  const kept = await ctx.source.writeSealedMessage('Pack the tent.');
  const lost = await ctx.source.writeSealedMessage('Mend the sail.');
  const damaged = await ctx.source.writeSealedMessage('Buy oat milk.');

  await ctx.source.forget(lost);
  await ctx.source.stop();

  await seedTestSwappedRecordKey(ctx.source.sourceDir, ctx.source.log.deploymentKey, damaged);

  const statuses = await ctx.readStatuses(kept - 1, 3);

  expect(statuses).toStrictEqual([
    { sequence: kept, kind: 'owner_message', status: 'readable' },
    { sequence: lost, kind: 'owner_message', status: 'shredded' },
    { sequence: damaged, kind: 'owner_message', status: 'unreadable' },
  ]);
});

test('it reads a record whose decision names a context this host never listed', async () => {
  const ctx = await setupTest();

  onTestFinished(() => {
    decisionContexts.set([]);
  });

  decisionContexts.set(['orchard']);

  const [record] = await writeRecords(ctx.source.log, [
    {
      kind: 'tool_called',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      contentSource: 'owner',
      decision: {
        outcome: 'allow',
        stage: 2,
        rule: null,
        inputs: {
          toolList: ['garden.water'],
          context: 'orchard',
          definitionID: null,
          sources: ['owner'],
          turnMessageSequence: null,
        },
      },
      erasable: { text: 'Water the pear trees.' },
    },
  ]);

  invariant(record !== undefined);

  await ctx.source.stop();

  decisionContexts.set([]);

  const statuses = await ctx.readStatuses(record.sequence - 1, 1);

  expect(statuses).toStrictEqual([
    { sequence: record.sequence, kind: 'tool_called', status: 'readable' },
  ]);
});
