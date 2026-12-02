import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildStubSemanticSearch } from './build-stub-semantic-search';
import { readLogIndexVectors } from './read-log-index-vectors';
import { startTestMemory } from './start-test-memory';
import { waitForLogIndex } from './wait-for-log-index';
import { writeOwnerMessageRecord } from './write-owner-message-record';

test('it lists the sequences that hold a vector', async () => {
  const memory = await startTestMemory({
    hasLogIndex: true,
    semanticSearch: buildStubSemanticSearch([['loaf', 'bread']]),
  });

  invariant(memory.logIndex, 'the test memory started a log index');

  const sequence = await writeOwnerMessageRecord(memory.log, {
    thread: 'conversation',
    text: 'The loaf came out golden',
    spans: [],
  });

  await waitForLogIndex(memory.logIndex, 'meaning');

  const index = memory.logIndex;

  await waitFor(async () => {
    const found = await readLogIndexVectors(index);

    expect(found).toStrictEqual([sequence]);
  });
});
