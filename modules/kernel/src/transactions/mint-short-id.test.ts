import { expect, test } from 'bun:test';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';

async function setupTest() {
  const kit = defineFeature<object>()({
    name: 'shed',
    subjects: { rake: { shortIDPrefix: 'rak', forget: 'plain' } },
    migrations: [],
  });

  const sweep = kit.operation({
    description: 'Sweeps the shed.',
    input: z.object({}),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Sweep the shed.', fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  const shed = kit.feature({
    operations: { 'shed.sweep': sweep },
    projections: [
      kit.projection({
        name: 'rakes',
        version: 1,
        kinds: ['shed.rake-hung'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  const ids = createTestIDs();
  const nextDraws: number[] = [];

  const testHost = await startTestHost({
    features: [shed],
    ids: {
      uuid: ids.uuid,
      bytes: (count) =>
        count === 4 ? new Uint8Array(count).fill(nextDraws.shift() ?? 7) : ids.bytes(count),
    },
  });

  return {
    ...testHost,
    sweep: () => testHost.capability().act('shed.sweep', {}),
    queueDraws: (draws: readonly number[]) => {
      nextDraws.push(...draws);
    },
    hangRake: () =>
      testHost.write(shed, (tx) =>
        tx.append({
          kind: 'shed.rake-hung',
          subject: tx.newSubject('shed.rake'),
          copies: [],
          payload: {},
        }),
      ),
    forgetRake: (rakeID: string) =>
      testHost.write(shed, (tx) => tx.forget({ type: 'shed.rake', id: rakeID })),
  };
}

test('it fails an action once every short ID of its type is taken', async () => {
  const ctx = await setupTest();

  await ctx.sweep();

  await expect(ctx.sweep()).rejects.toThrowWithMessage(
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

test('it draws again when an erased subject holds the drawn short ID', async () => {
  const ctx = await setupTest();
  const first = await ctx.hangRake();

  await ctx.forgetRake(first.subject.id);

  ctx.queueDraws([7, 8]);

  const second = await ctx.hangRake();

  expect([first.shortID, second.shortID]).toStrictEqual(['rak_7777', 'rak_8888']);
});

test('it fails an append once erased subjects hold every short ID of its type', async () => {
  const ctx = await setupTest();
  const rake = await ctx.hangRake();

  await ctx.forgetRake(rake.subject.id);

  await expect(ctx.hangRake()).rejects.toThrowWithMessage(
    Error,
    'no free short ID for shed.rake after 256 draws',
  );
});
