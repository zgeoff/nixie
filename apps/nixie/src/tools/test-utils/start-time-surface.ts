import type { Thread } from '@heynixie/agent';
import type { Actor } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { threads } from '@heynixie/threads';
import { buildChores } from '@heynixie/threads/test-utils';
import { createTime } from '@heynixie/time';
import { timers } from '@heynixie/timers';
import { makeToolSurface } from '../make-tool-surface.ts';

// The model's tools over a feature that waits for a time, in a zone where the clocks change.
export async function startTimeSurface() {
  const user: Actor = { id: 'user', label: 'User' };
  const zone = 'Australia/Sydney';
  const readZone = () => Promise.resolve(zone);
  const chores = buildChores({ workOn: () => 'over' });

  const service = threads.create({
    actorID: 'assistant',
    userID: user.id,
    operationsFor: () => ['chores.create', 'time.at', 'time.repeats', 'time.skip'],
    isKindNamed: () => true,
    wakeLimit: { times: 4, tells: 'home' },
  });

  const testHost = await startTestHost({
    features: [chores.feature, createTime({ readZone })],
    services: [service, timers.create({ readZone })],
    actors: [user, { id: 'assistant', label: 'Assistant' }],
    startMs: Date.UTC(2027, 0, 1),
  });

  await testHost.write(chores.feature, (tx) =>
    chores.work.open(tx.wired, { id: 'home/1', name: 'home/1', cause: [] }),
  );

  const listed = await testHost.read(chores.feature, (tx) =>
    service.readTriggers(tx.wired, 'home/1'),
  );

  const surface = makeToolSurface({
    gate: null,
    shortIDs: testHost.host.shortIDs,
    zone: () => zone,
    collectResultMarks: null,
    triggers: () => listed,
  });

  const thread: Thread = {
    threadID: 'home/1',
    capability: testHost.capability(['chores.create', 'time.skip']),
    read: () => Promise.reject(new Error('a tool surface reads no messages')),
    deliver: () => Promise.reject(new Error('a tool surface delivers nothing')),
    receiptType: 'home.receipt',
  };

  const tools = surface(thread);

  // The wait of the one chore there is.
  const readWait = () =>
    testHost.read(chores.feature, async (tx) => {
      const [chore] = await chores.readChores(tx);

      return chores.waits.read(tx.wired, chore?.choreID ?? '');
    });

  return {
    useTool: (name: string, input: unknown) =>
      tools.use({
        toolUseID: 'use-1',
        name,
        input,
        threadID: 'home/1',
        seen: [],
        seenMarks: [],
        signal: new AbortController().signal,
      }),
    readChores: () => testHost.read(chores.feature, (tx) => chores.readChores(tx)),

    readMatch: async () => {
      const wait = await readWait();

      return wait?.match;
    },

    // The short ID of the wait of the one chore there is.
    readWaitShortID: async () => {
      const wait = await readWait();

      return testHost.host.shortIDs.readShortID({ type: 'threads.wait', id: wait?.waitID ?? '' });
    },
  };
}
