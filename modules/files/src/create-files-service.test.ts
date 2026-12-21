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
  const shed = createShed();

  const testHost = await startTestHost({
    features: [shed.feature],
    services: [
      files.create({
        storage: outside.storage,
        userID: 'user',
        threadType: 'desk.thread',
        uploads: [],
      }),
      buildSubjectsService('desk', ['thread']),
    ],
    actors: [assistant],
    workers: 'running',
  });

  const home = testHost.host.capability(assistant, ['shed.paint'], {
    cause: [{ type: 'desk.thread', id: 'home' }],
  });

  return {
    outside,
    paint: async () => {
      const painted = await home.actUnchecked('shed.paint', { subject: 'beans' });

      invariant(painted.kind === 'done', `painting ended ${JSON.stringify(painted)}`);
    },
    forgetPainted: async () => {
      const sitting = await testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('subject_id')
          .where('kind', '=', 'shed.sat')
          .executeTakeFirstOrThrow(),
      );

      return testHost.host.writePorts((wired) => shed.forget(wired, sitting.subject_id));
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
