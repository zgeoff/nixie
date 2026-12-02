import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { readLogIndexRows } from './read-log-index-rows';
import { startTestMemory } from './start-test-memory';
import { waitForLogIndex } from './wait-for-log-index';
import { writeOwnerMessageRecord } from './write-owner-message-record';

test('it lists the sequences of the rows the index holds', async () => {
  const memory = await startTestMemory({ hasLogIndex: true });

  invariant(memory.logIndex, 'the test memory started a log index');

  const sequence = await writeOwnerMessageRecord(memory.log, {
    thread: 'conversation',
    text: 'Plant the beans by the fence',
    spans: [],
  });

  await waitForLogIndex(memory.logIndex, 'words');

  const index = memory.logIndex;

  await waitFor(async () => {
    const found = await readLogIndexRows(index);

    expect(found).toStrictEqual([sequence]);
  });
});
