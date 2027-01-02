import { buildToolStep, createSurfaceHost, openSurfaces } from '@heynixie/agent/test-utils';
import { createKernelPorts } from '@heynixie/kernel';
import type { Actor } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { threads } from '@heynixie/threads';
import { buildChores } from '@heynixie/threads/test-utils';
import { createTime } from '@heynixie/time';
import { timers } from '@heynixie/timers';
import { createToolSurface } from '@heynixie/tool-surface';
import { z } from 'zod';

// The model's tools over a thread that waits for a time, in a zone where the clocks change.
export async function startTimeSurface() {
  const kernelPorts = createKernelPorts();
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };
  const zone = 'Australia/Sydney';
  const readZone = () => Promise.resolve(zone);
  const chores = buildChores();

  const service = threads.create({
    capability: kernelPorts.capability,
    worker: 'assistant',
    isUserMessage: (id) => id === user.id,
    operationsFor: () => [
      'threads.wait',
      'threads.stop-wait',
      'time.at',
      'time.repeats',
      'time.skip',
    ],
    isKindNamed: () => true,
    wakeLimit: { times: 4 },
  });

  const testHost = await startTestHost({
    ports: kernelPorts,
    features: [
      chores.feature,
      createTime({ readZone, readZoneSource: () => Promise.resolve('settings') }).feature,
    ],
    services: [service, timers.create({ readZone })],
    actors: [user, assistant],
    startMs: Date.UTC(2027, 0, 1),
  });

  await testHost.write(chores.feature, (tx) =>
    chores.work.open(tx.wired, { id: 'home/1', cause: [] }),
  );

  const surface = openSurfaces(
    createSurfaceHost({ host: testHost.host, zone }),
    { ownerName: 'your human', startsLoaded: 'all', triggers: service.readTriggers },
    [createToolSurface()],
  );

  const tools = surface.forStep(
    buildToolStep({
      threadID: 'home/1',
      capability: testHost.host.capability(
        assistant,
        ['threads.wait', 'threads.stop-wait', 'time.skip'],
        {
          cause: [{ type: 'threads.thread', id: 'home/1' }],
        },
      ),
    }),
  );

  const readWaits = async () => {
    const listed = await testHost.capability().actByName('threads.list-waits', {});

    const wait = z.object({ triggerID: z.string(), match: z.unknown() });

    return z.object({ value: z.array(wait) }).parse(listed).value;
  };

  return {
    useTool: (name: string, input: unknown) =>
      tools.use({
        toolUseID: 'use-1',
        name,
        input,
        threadID: 'home/1',
        seenItems: [],
        loaded: null,
        signal: new AbortController().signal,
      }),
    readMatches: async () => {
      const waits = await readWaits();

      return waits.map((wait) => wait.match);
    },

    // The short ID of the one wait there is.
    readWaitShortID: async () => {
      const [wait] = await readWaits();

      return testHost.host.shortIDs.readShortID({
        type: 'threads.wait',
        id: wait?.triggerID ?? '',
      });
    },
  };
}
