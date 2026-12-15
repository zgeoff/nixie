import { expect, test } from 'bun:test';
import type { Logger } from '@heynixie/logger';
import type { ServerPartValues } from '../part/server-part-values';
import { startPartGraph } from '../part/start-part-graph';
import { buildCleanup } from './build-cleanup';
import { waitForHostCommands } from './wait-for-host-commands';

function setupTest() {
  const work = buildCleanup();
  const events: Parameters<Logger>[] = [];

  const log: Logger = (...args) => {
    events.push(args);
  };

  return { work, events, log };
}

test('it reports a failed stop and keeps the startup error when rollback also fails', async () => {
  const ctx = setupTest();

  const failure = new Error('reset could not start');

  const graph = startPartGraph<ServerPartValues>([
    {
      name: 'reset',
      needs: [],
      start: async () => {
        await ctx.work.defer(() => Promise.reject(new Error('worker did not stop')));

        throw failure;
      },
    },
    { name: 'host_commands', needs: ['reset'], start: () => Promise.resolve() },
  ]);

  const started = waitForHostCommands(graph, ctx.work, ctx.log);

  await Promise.allSettled([started]);

  expect(started).rejects.toBe(failure);

  expect(ctx.events).toStrictEqual([
    ['stop.failed', { error: 'AggregateError', message: 'a part failed to stop' }],
  ]);
});
