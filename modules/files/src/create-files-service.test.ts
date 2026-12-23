import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import type { Actor } from '@heynixie/kernel';
import { buildSubjectsService, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { files } from './files.ts';
import { createOutsideStorage, createShed } from './test-utils/index.ts';

async function setupTest() {
  const assistant: Actor = { id: 'assistant', label: 'the assistant' };
  const outside = createOutsideStorage();

  const createParts = () => {
    const shed = createShed();

    const services = [
      files.create({
        storage: outside.storage,
        userID: 'user',
        threadType: 'desk.thread',
        uploads: [],
      }),
      buildSubjectsService('desk', ['thread']),
    ];

    return { shed, services };
  };

  const first = createParts();

  const testHost = await startTestHost({
    features: [first.shed.feature],
    services: first.services,
    actors: [assistant],
    workers: 'running',
  });

  const home = testHost.host.capability(assistant, ['shed.paint'], {
    cause: [{ type: 'desk.thread', id: 'home' }],
  });

  return {
    outside,
    paint: async () => {
      const painted = await home.actByName('shed.paint', { subject: 'beans' });

      invariant(painted.kind === 'done', `painting ended ${JSON.stringify(painted)}`);
    },
    forgetPainted: async () => {
      const sittings = await testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('subject_id')
          .where('kind', '=', 'shed.sat')
          .execute(),
      );

      await testHost.host.writePorts(async (wired) => {
        for (const sitting of sittings) {
          await first.shed.forget(wired, sitting.subject_id);
        }
      });
    },

    // Keeps each remove waiting until released.
    holdRemoves: () => {
      const reached = Promise.withResolvers<void>();
      const gate = Promise.withResolvers<void>();

      outside.at = (moment) => {
        if (moment !== 'remove') {
          return Promise.resolve();
        }

        reached.resolve();

        return gate.promise;
      };

      return { reached: reached.promise, release: gate.resolve };
    },
    stop: () => testHost.host.stop({ graceMs: 30_000 }),
    startAgain: async () => {
      const next = createParts();

      await testHost.restart([next.shed.feature], next.services);
    },
  };
}

test('it removes the bytes of a forgotten file as soon as the forget commits', async () => {
  const ctx = await setupTest();

  await ctx.paint();
  await ctx.forgetPainted();

  await waitForQuiet();

  expect(ctx.outside.held.size).toBe(0);
});

test('it removes the bytes of no other file once nixie begins to stop, and removes them after the next start', async () => {
  const ctx = await setupTest();

  await ctx.paint();
  await ctx.paint();

  const removing = ctx.holdRemoves();

  await ctx.forgetPainted();

  await removing.reached;

  const stopping = ctx.stop();

  removing.release();

  await stopping;

  const heldAtStop = ctx.outside.held.size;

  await ctx.startAgain();

  await waitForQuiet();

  expect({ heldAtStop, afterStart: ctx.outside.held.size }).toStrictEqual({
    heldAtStop: 1,
    afterStart: 0,
  });
});
