import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildHostReads } from './build-host-reads.ts';

test.each(['interrupt', 'timeout'])(
  'it frees the store on %s before other context readers time out',
  async (reason) => {
    const host = await startTestHost({ features: [] });

    const reads = buildHostReads(host.clock);

    reads.bind(host.host);

    const started = Promise.withResolvers<void>();
    const held = Promise.withResolvers<void>();

    const stop = new AbortController();

    const reading = reads.read(() => {
      started.resolve();

      return held.promise;
    }, stop.signal);

    await started.promise;

    const next = host.host.readPorts(() => Promise.resolve('free'));

    if (reason === 'interrupt') {
      stop.abort();
    } else {
      host.clock.advance(1000);
    }

    try {
      await expect(reading).toReject();
      await expect(next).resolves.toBe('free');
    } finally {
      held.resolve();
    }
  },
);

test('it holds a read asked before the host started, and answers it from the host', async () => {
  const kit = defineFeature<object>()({
    name: 'garden',
    subjects: {},
    migrations: [],
  });

  const readNow = kit.readPort((tx) => Promise.resolve(tx.nowMs));

  const testHost = await startTestHost({
    features: [kit.feature({ about: 'grow a garden.', operations: {} })],
    startMs: 5000,
  });

  const reads = buildHostReads(testHost.clock);
  const early = reads.read((wired) => readNow(wired));

  reads.bind(testHost.host);

  const nowMs = await early;

  expect(nowMs).toBe(5000);
});
