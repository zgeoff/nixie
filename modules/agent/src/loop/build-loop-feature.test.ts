import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { threads } from '@heynixie/threads';
import { pollingLoop } from './service/polling-loop.ts';
import { buildScriptedSurface } from './test-utils/build-scripted-surface.ts';

test('it installs beside the threads service in one host', async () => {
  const agent = pollingLoop.create({
    actorID: 'owner',
    readModel: () => Promise.resolve(null),
    readContext: () => [],
    contextOperations: [],
    zone: 'UTC',
    ownerName: 'Robin',
    buildSurface: () => buildScriptedSurface([]).tools,
    threads: () => ({ fixed: [], pools: [] }),
  });

  const service = threads.create({
    actorID: 'owner',
    userID: 'owner',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 20, tells: 'chat' },
  });

  const testHost = await startTestHost({ features: [], services: [service, agent] });

  expect(testHost.host.capability).toBeFunction();
});
