import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildHostReads } from './build-host-reads.ts';

test('it holds a read asked before the host started, and answers it from the host', async () => {
  const kit = defineFeature<object>()({
    name: 'garden',
    subjects: {},
    migrations: [],
  });

  const readNow = kit.readPort((tx) => Promise.resolve(tx.nowMs));
  const reads = buildHostReads();
  const early = reads.read((wired) => readNow(wired));

  const testHost = await startTestHost({
    features: [kit.feature({ about: 'grow a garden.', operations: {} })],
    startMs: 5000,
  });

  reads.bind(testHost.host.readPorts);

  const nowMs = await early;

  expect(nowMs).toBe(5000);
});
