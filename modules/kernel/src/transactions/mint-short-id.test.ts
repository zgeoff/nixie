import { expect, test } from 'bun:test';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';

async function setupTest() {
  const kit = defineFeature<object>()({ name: 'shed', subjects: {}, migrations: [] });

  const sweep = kit.operation({
    description: 'Sweeps the shed.',
    input: z.object({}),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Sweep the shed.', fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  const ids = createTestIDs();

  // Every draw of a short ID gives the same one, so the first action takes the whole range.
  const testHost = await startTestHost({
    features: [kit.feature({ operations: { 'shed.sweep': sweep }, projections: [] })],
    ids: {
      uuid: ids.uuid,
      bytes: (count) => (count === 4 ? new Uint8Array(count).fill(7) : ids.bytes(count)),
    },
  });

  return { ...testHost, sweep: () => testHost.capability().act('shed.sweep', {}) };
}

test('it fails an action once every short ID of its type is taken', async () => {
  const ctx = await setupTest();

  await ctx.sweep();

  expect(ctx.sweep()).rejects.toThrowWithMessage(
    Error,
    'no free short ID for kernel.action after 256 draws',
  );
});

test('it leaves the store answering reads after an action found no free short ID', async () => {
  const ctx = await setupTest();

  await ctx.sweep();

  const headSeq = await ctx.host.readHeadSeq();

  await Promise.allSettled([ctx.sweep()]);

  const next = await ctx.host.readHeadSeq();

  expect(next).toBe(headSeq);
});
