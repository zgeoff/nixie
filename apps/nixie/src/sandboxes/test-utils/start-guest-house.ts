import { onTestFinished } from 'bun:test';
import type { ModelEvent } from '@heynixie/agent';
import { allowAll } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { sandboxHarness } from '@heynixie/model-provider';
import type { GuestChannel } from '@heynixie/model-provider';
import {
  buildMessagesStream,
  serveScriptedModelAPI,
  spawnProcessGuest,
} from '@heynixie/model-provider/test-utils';
import type { ProcessGuest, ScriptedModelAPI } from '@heynixie/model-provider/test-utils';
import type { AnswerGuest, SandboxRuntime } from '@heynixie/sandbox';
import { keptSandbox, sandboxes } from '@heynixie/sandboxes';
import { createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import { systemClock } from '@zgeoff/std';

// A kept kind of sandbox for a model's guests, on the stand-in runtime, with the real guest program as
// its process.
export async function startGuestHouse() {
  const listening = createListeningRuntime();
  const guests: ProcessGuest[] = [];

  // Every address a guest asked for.
  const asked: string[] = [];
  const garden = serveScriptedModelAPI([buildWords('Peas.'), buildWords('Peas again.')]);
  const orchard = serveScriptedModelAPI([buildWords('Apples.'), buildWords('Apples again.')]);

  onTestFinished(async () => {
    for (const guest of guests) {
      guest.kill();
    }

    await garden.stop();
    await orchard.stop();
  });

  // What the guest's process is to a sandbox's own spawn.
  const startGuest = async (key: string): Promise<GuestChannel> => {
    const box = await kind.open(key);

    const guest = spawnProcessGuest({ env: { PATH: Bun.env['PATH'] ?? '' } });

    guests.push(guest);

    return {
      ...guest.channel,
      stop: async () => {
        await guest.channel.stop();
        await box.close();
      },
    };
  };

  const model = sandboxHarness({ clock: systemClock, startGuest, guestURL: listening.getURL });

  const kind = keptSandbox({
    name: 'guest',
    image: 'guest:1',
    limits: { vcpus: 1, memoryMiB: 384, diskMiB: 1024 },
    answer: (key, request) => {
      asked.push(request.url);

      return model.answer(key, request);
    },
  });

  await startTestHost({
    features: [],
    services: [
      sandboxes({ runtime: listening.runtime, lent: { model: kind }, onFailure: () => {} }),
    ],
    policy: allowAll,
  });

  const ask = async (
    api: Pick<ScriptedModelAPI, 'baseURL'>,
    name: string,
    cacheKey = 'thread-garden',
  ) => {
    const provider = model.harness(
      {
        api: 'anthropic-messages',
        model: 'claude-haiku-5-5',
        baseURL: api.baseURL,
        credential: { kind: 'api_key' },
        effort: 'medium',
        cacheLifetime: 'short',
      },
      (url, init) => {
        const headers = new Headers(init.headers);

        headers.set('x-api-key', `key-of-${name}`);

        return fetch(url, { ...init, headers });
      },
    );

    const events: ModelEvent[] = [];

    for await (const event of provider.stream(
      { cacheKey, system: 'Help.', tools: [], messages: [{ role: 'user', text: 'What now?' }] },
      new AbortController().signal,
    )) {
      events.push(event);
    }

    return events.at(-1);
  };

  return { listening, guests, asked, garden, orchard, ask, kind, model };
}

// The stand-in runtime, which listens for its guests as a real one must: one port for each sandbox,
// open for as long as it is awake.
function createListeningRuntime() {
  const fake = createFakeRuntime();

  const ports = new Map<string, Bun.Server<undefined>>();

  const listened: string[] = [];

  const listen = (id: string, reply: AnswerGuest | null) => {
    if (reply !== null && !ports.has(id)) {
      listened.push(id);
      ports.set(id, Bun.serve({ hostname: '127.0.0.1', port: 0, idleTimeout: 0, fetch: reply }));
    }
  };

  const hush = async (id: string) => {
    await ports.get(id)?.stop(true);

    ports.delete(id);
  };

  const runtime: SandboxRuntime = {
    ...fake.runtime,
    create: async (id, spec, reply) => {
      const guest = await fake.runtime.create(id, spec, reply);

      listen(id, reply);

      return guest;
    },
    open: async (id, spec, reply) => {
      const guest = await fake.runtime.open(id, spec, reply);

      if (guest !== null) {
        listen(id, reply);
      }

      return guest;
    },
    sleep: async (id) => {
      await hush(id);

      await fake.runtime.sleep(id);
    },
    destroy: async (id) => {
      await hush(id);

      await fake.runtime.destroy(id);
    },
  };

  return {
    runtime,
    held: fake.held,
    listened,
    isQuiet: () => ports.size === 0,
    getURL: () => `http://127.0.0.1:${String([...ports.values()].at(-1)?.port)}`,

    // As a crash of the machine it runs on: the disk, the port and the sandbox all go at once.
    lose: async () => {
      for (const id of ports.keys()) {
        fake.held.delete(id);

        await hush(id);
      }
    },
  };
}

function buildWords(text: string) {
  return buildMessagesStream({ blocks: [{ type: 'text', text }], stopReason: 'end_turn' });
}

export function toWords(event: ModelEvent | undefined) {
  return event?.kind === 'answer' ? event.message.content : event;
}
