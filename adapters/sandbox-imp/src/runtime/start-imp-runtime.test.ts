import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { Guest, NetworkAccess, RuntimeSpec } from '@heynixie/sandbox';
import {
  GUEST_PROXY_PORT,
  GUEST_TOOL_PORT,
  GUEST_TUNNEL_PORT,
  HostSilentError,
} from '@heynixie/sandbox';
import { sandboxes } from '@heynixie/sandboxes';
import { createImpClient } from '@impz/client';
import type { TestExecHandler } from '@impz/testing';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { readForwardedBody } from '../test-utils/read-forwarded-body.ts';
import { startHostImpd } from '../test-utils/start-host-impd.ts';
import type { ImpForward, ImpPort, PinnedImage } from '../types.ts';
import { startImpRuntime } from './start-imp-runtime.ts';

async function setupTest() {
  const imp = await startHostImpd();

  const limits = { vcpus: 1, memoryMiB: 256, diskMiB: 1024 };

  const specOf = (network: NetworkAccess): RuntimeSpec => ({
    image: 'nixie-desk',
    limits,
    network,
  });

  // The name of the imp under the sandbox ID's label, or null once impd holds none.
  const readImpName = async (id: string) => {
    const imps = await imp.impd.client.imps.list();

    return imps.find((row) => row.labels?.['nixie-sandbox'] === id)?.name ?? null;
  };

  return {
    imp,
    specOf,

    // another test impd, for a test that needs one set up otherwise
    startImpd: startHostImpd,

    readHeldImages: async () => {
      const images = await imp.port.listImages();

      // impd holds its own builder image
      return images
        .filter((image) => image.name !== 'imp-builder')
        .toSorted((one, other) => one.name.localeCompare(other.name));
    },
    stubImages: (...refs: readonly string[]) => {
      for (const ref of refs) {
        imp.impd.stubImage(ref, { digest: ref.slice(ref.indexOf('@') + 1) });
      }
    },

    // Has impd hold an image before the test starts, past the record of what impd was asked.
    addHeldImage: async (name: string, ref: string, digest: string) => {
      imp.impd.stubImage(ref, { digest });

      const client = createImpClient({ url: imp.impd.impdUrl, token: imp.token });

      await client.images.add({ ref, name });
    },
    answerKey: () => Promise.resolve(new Response('key')),
    readImpName,
    startRuntime: (...images: readonly PinnedImage[]) =>
      startImpRuntime({ port: imp.port, images }),
    readInputs: (procedure: string) =>
      imp.impd.calls.filter((call) => call.procedure === procedure).map((call) => call.input),
    readState: async (id: string) => {
      const name = await readImpName(id);

      invariant(name !== null, 'the runtime made the imp');

      const row = await imp.impd.client.imps.get({ name });

      return row.state;
    },

    // A server on the loopback of this machine that answers with the text. Returns its port.
    serveText: (text: string) => {
      const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response(text) });

      onTestFinished(() => server.stop(true));

      return server.port ?? 0;
    },

    // What the guest's port answers, through the forward the runtime opened.
    readAnswer: async (id: string, guestPort = GUEST_TOOL_PORT) => {
      const name = await readImpName(id);

      invariant(name !== null, 'the runtime made the imp');

      const guest = await imp.impd.startGuest(name);

      return readForwardedBody(guest, guestPort);
    },

    // Starts a host whose one feature has a sandbox kind with this network, on the runtime.
    startHostWith: async (port: ImpPort, network: NetworkAccess) => {
      const kit = defineFeature<object>()({
        name: 'bench',
        subjects: {},
        migrations: [],
        uses: {
          desk: sandboxes.persistent({ name: 'desk', ...specOf(network), carryOver: null }),
        },
      });

      const runtime = await startImpRuntime({ port, images: [] });

      return startTestHost({
        features: [kit.feature({ operations: {} })],
        services: [sandboxes.create({ runtime, onFailure: () => {} })],
      });
    },
  };
}

test.each<{ network: 'none' | 'public' }>([{ network: 'none' }, { network: 'public' }])(
  'it creates an imp with no network of its own for the access $network, out of every backup, under the sandbox ID label',
  async (row) => {
    const ctx = await setupTest();

    await ctx.imp.impd.seedImage('nixie-desk');

    const runtime = await ctx.startRuntime();

    await runtime.create('desk-1', ctx.specOf(row.network), null);

    expect(ctx.readInputs('imps/create')).toStrictEqual([
      {
        name: expect.stringMatching(/^nixie-sbx-[\da-f]{21}$/u),
        image: 'nixie-desk',
        vcpus: 1,
        memoryMib: 256,
        diskMib: 1024,
        labels: { 'nixie-sandbox': 'desk-1' },
        policy: { mode: 'none', allow: [] },
        backup: false,
      },
    ]);
  },
);

test('it offers public network on an impd without public egress, because each imp has only its forwards', async () => {
  const ctx = await setupTest();
  const imp = await ctx.startImpd({ features: { publicEgress: false } });
  const runtime = await startImpRuntime({ port: imp.port, images: [] });

  expect(runtime.networks).toStrictEqual(['none', 'public']);
});

test('it carries each forward of a sandbox to its own port, and to the port given at the next open', async () => {
  const ctx = await setupTest();

  await ctx.imp.impd.seedImage('nixie-desk');

  const runtime = await ctx.startRuntime();

  const spec = ctx.specOf('public');

  await runtime.create('desk-1', spec, null, [
    { guestPort: GUEST_PROXY_PORT, hostPort: ctx.serveText('proxy') },
    { guestPort: GUEST_TUNNEL_PORT, hostPort: ctx.serveText('tunnel') },
  ]);

  const first = [
    await ctx.readAnswer('desk-1', GUEST_PROXY_PORT),
    await ctx.readAnswer('desk-1', GUEST_TUNNEL_PORT),
  ];

  await runtime.sleep('desk-1');

  await runtime.open('desk-1', spec, null, [
    { guestPort: GUEST_PROXY_PORT, hostPort: ctx.serveText('next proxy') },
  ]);

  const next = await ctx.readAnswer('desk-1', GUEST_PROXY_PORT);

  expect({ first, next }).toStrictEqual({ first: ['proxy', 'tunnel'], next: 'next proxy' });
});

test('it refuses to start on an impd without the backup opt-out, naming the feature impd must offer', async () => {
  const ctx = await setupTest();
  const imp = await ctx.startImpd({ features: { backupOptOut: false } });

  await expect(startImpRuntime({ port: imp.port, images: [] })).rejects.toThrow(
    'impd does not offer features.backupOptOut, so it cannot leave a sandbox out of its backups and nixie holds no sandbox. Run nixie on an impd that offers features.backupOptOut.',
  );
});

test('it refuses an answer from the host for a sandbox with public network, before impd makes it', async () => {
  const ctx = await setupTest();
  const runtime = await ctx.startRuntime();

  const creating = runtime.create('fetch-1', ctx.specOf('public'), () =>
    Promise.resolve(new Response('key')),
  );

  await expect(creating).rejects.toThrow(
    'a sandbox with public network gets no answer from the host',
  );

  expect(ctx.readInputs('imps/create')).toStrictEqual([]);
});

test('it puts the imp to sleep, and wakes it on open', async () => {
  const ctx = await setupTest();

  await ctx.imp.impd.seedImage('nixie-desk');

  const runtime = await ctx.startRuntime();

  await runtime.create('desk-1', ctx.specOf('none'), null);
  await runtime.sleep('desk-1');

  const slept = await ctx.readState('desk-1');
  const guest = await runtime.open('desk-1', ctx.specOf('none'), null);
  const woken = await ctx.readState('desk-1');

  expect({ slept, opened: guest !== null, woken }).toStrictEqual({
    slept: 'sleeping',
    opened: true,
    woken: 'running',
  });
});

test('it takes a sleep of an imp that sleeps, or is gone, as no error', async () => {
  const ctx = await setupTest();

  await ctx.imp.impd.seedImage('nixie-desk');

  const runtime = await ctx.startRuntime();

  await runtime.create('desk-1', ctx.specOf('none'), null);
  await runtime.sleep('desk-1');

  const sleeps = await Promise.allSettled([runtime.sleep('desk-1'), runtime.sleep('desk-2')]);

  expect(sleeps.map((settled) => settled.status)).toStrictEqual(['fulfilled', 'fulfilled']);
});

test('it opens nothing for a sandbox that impd no longer holds', async () => {
  const ctx = await setupTest();
  const runtime = await ctx.startRuntime();
  const guest = await runtime.open('desk-1', ctx.specOf('none'), null);

  expect(guest).toBeNull();
});

test('it destroys the imp, and takes a second destroy as no error', async () => {
  const ctx = await setupTest();

  await ctx.imp.impd.seedImage('nixie-desk');

  const runtime = await ctx.startRuntime();

  await runtime.create('desk-1', ctx.specOf('none'), null);
  await runtime.destroy('desk-1');
  await runtime.destroy('desk-1');

  const name = await ctx.readImpName('desk-1');

  expect(name).toBeNull();
});

test('it answers the guest’s port from the create, closes it on sleep, and answers again on open', async () => {
  const ctx = await setupTest();

  await ctx.imp.impd.seedImage('nixie-desk');

  const runtime = await ctx.startRuntime();

  await runtime.create('desk-1', ctx.specOf('none'), () =>
    Promise.resolve(new Response('created')),
  );

  const created = await ctx.readAnswer('desk-1');

  await runtime.sleep('desk-1');

  const slept = await ctx.readAnswer('desk-1');

  await runtime.open('desk-1', ctx.specOf('none'), () => Promise.resolve(new Response('opened')));

  const opened = await ctx.readAnswer('desk-1');

  expect({ created, slept, opened }).toStrictEqual({
    created: 'created',
    slept: null,
    opened: 'opened',
  });
});

test('it answers the guest’s port with nothing when the answer throws', async () => {
  const ctx = await setupTest();

  await ctx.imp.impd.seedImage('nixie-desk');

  const runtime = await ctx.startRuntime();

  await runtime.create('desk-1', ctx.specOf('none'), () =>
    Promise.reject(new Error('the marrowfat bed flooded')),
  );

  const answer = await ctx.readAnswer('desk-1');

  expect(answer).toBe('');
});

test('it leaves nothing on the guest’s port of a sandbox with no answer', async () => {
  const ctx = await setupTest();

  await ctx.imp.impd.seedImage('nixie-desk');

  const runtime = await ctx.startRuntime();

  await runtime.create('desk-1', ctx.specOf('none'), null);

  const answer = await ctx.readAnswer('desk-1');

  expect(answer).toBeNull();
});

test('it closes the guest’s port when it destroys the sandbox', async () => {
  const ctx = await setupTest();

  await ctx.imp.impd.seedImage('nixie-desk');

  const runtime = await ctx.startRuntime();

  const name = 'nixie-desk';

  await runtime.create('desk-1', ctx.specOf('none'), () => Promise.resolve(new Response(name)));

  const before = await ctx.readAnswer('desk-1');
  const impName = await ctx.readImpName('desk-1');

  invariant(impName !== null, 'the runtime made the imp');

  // impd finds no imp by name once it is destroyed
  const guest = await ctx.imp.impd.startGuest(impName);

  await runtime.destroy('desk-1');

  const after = await readForwardedBody(guest, GUEST_TOOL_PORT);

  expect({ before, after }).toStrictEqual({ before: name, after: null });
});

test('it leaves no forward and no server of a sandbox destroyed while impd still holds its forward up', async () => {
  const ctx = await setupTest();

  await ctx.imp.impd.seedImage('nixie-desk');

  const opened = Promise.withResolvers<{
    readonly forward: ImpForward;
    readonly connect: Parameters<typeof ctx.imp.port.openReverseForward>[2];
  }>();

  const runtime = await startImpRuntime({
    images: [],
    port: {
      ...ctx.imp.port,
      openReverseForward: (name, guestPort, connect) => {
        const forward = ctx.imp.port.openReverseForward(name, guestPort, connect);

        opened.resolve({ forward, connect });

        // impd never says that it listens, so only the forward's end settles the wait for it
        const listening = async () => {
          await forward.ended;

          throw new Error('the forward stopped');
        };

        return { ...forward, listening: listening() };
      },
    },
  });

  const creating = Promise.allSettled([
    runtime.create('desk-1', ctx.specOf('none'), ctx.answerKey),
  ]);

  const impd = await opened.promise;

  await runtime.destroy('desk-1');

  const end = await impd.forward.ended;
  const [created] = await creating;

  const reached = Promise.withResolvers<'answered' | 'refused'>();

  // a connection that impd hands over late
  impd.connect((handlers) => {
    void handlers.onData(new TextEncoder().encode('GET / HTTP/1.1\r\nHost: guest\r\n\r\n'));

    return {
      send: () => {
        reached.resolve('answered');

        return true;
      },
      waitForRoom: () => Promise.resolve(),
      sendEof: () => {},
      close: () => {
        reached.resolve('refused');
      },
    };
  });

  const server = await reached.promise;

  expect({ created: created.status, forward: end.kind, server }).toStrictEqual({
    created: 'rejected',
    forward: 'stopped',
    server: 'refused',
  });
});

test('it opens the forward again before the guest’s next process once impd ended it', async () => {
  const ctx = await setupTest();

  await ctx.imp.impd.seedImage('nixie-desk');

  const runtime = await ctx.startRuntime();

  const guest = await runtime.create('desk-1', ctx.specOf('none'), () =>
    Promise.resolve(new Response('again')),
  );

  ctx.imp.impd.closeTunnels(1001, 'impd put the imp to sleep');

  await waitFor(async () => {
    const ended = await ctx.readAnswer('desk-1');

    expect(ended).toBeNull();
  });

  await guest.exec({ argv: ['true'] });

  const answer = await ctx.readAnswer('desk-1');

  expect(answer).toBe('again');
});

test('it opens the forward again once a process starts after impd ended it on the way', async () => {
  const ctx = await setupTest();

  await ctx.imp.impd.seedImage('nixie-desk');

  const forwards: ImpForward[] = [];

  // impd sleeps the imp between the route's open and the exec's arrival, and wakes it for the exec
  const runtime = await startImpRuntime({
    images: [],
    port: {
      ...ctx.imp.port,
      openReverseForward: (name, guestPort, onAccept) => {
        const forward = ctx.imp.port.openReverseForward(name, guestPort, onAccept);

        forwards.push(forward);

        return forward;
      },
      openExec: async (name, argv, options) => {
        const forward = forwards.at(-1);

        invariant(forward !== undefined, 'the runtime opened a forward');

        ctx.imp.impd.closeTunnels(1001, 'impd put the imp to sleep');

        await forward.ended;

        return ctx.imp.port.openExec(name, argv, options);
      },
    },
  });

  const guest = await runtime.create('desk-1', ctx.specOf('none'), () =>
    Promise.resolve(new Response('woken')),
  );

  await guest.exec({ argv: ['true'] });

  const answer = await ctx.readAnswer('desk-1');

  expect(answer).toBe('woken');
});

test('it adds each image it is asked to take under its name, at the digest of its reference, and none before', async () => {
  const ctx = await setupTest();

  ctx.stubImages(
    `example.test/guest@sha256:${'a'.repeat(64)}`,
    `example.test/code@sha256:${'c'.repeat(64)}`,
  );

  const runtime = await ctx.startRuntime(
    { name: 'nixie-guest', ref: `example.test/guest@sha256:${'a'.repeat(64)}` },
    { name: 'nixie-code', ref: `example.test/code@sha256:${'c'.repeat(64)}` },
  );

  const askedAtStart = ctx.readInputs('images/add');

  await runtime.takeImage('nixie-guest', new AbortController().signal);
  await runtime.takeImage('nixie-code', new AbortController().signal);

  const held = await ctx.readHeldImages();

  expect({ askedAtStart, asked: ctx.readInputs('images/add'), held }).toStrictEqual({
    askedAtStart: [],
    asked: [
      { name: 'nixie-guest', ref: `example.test/guest@sha256:${'a'.repeat(64)}` },
      { name: 'nixie-code', ref: `example.test/code@sha256:${'c'.repeat(64)}` },
    ],
    held: [
      {
        name: 'nixie-code',
        digest: `sha256:${'c'.repeat(64)}`,
        ref: `example.test/code@sha256:${'c'.repeat(64)}`,
      },
      {
        name: 'nixie-guest',
        digest: `sha256:${'a'.repeat(64)}`,
        ref: `example.test/guest@sha256:${'a'.repeat(64)}`,
      },
    ],
  });
});

test('it adds the image of a sandbox again before the create when impd dropped it since it took it', async () => {
  const ctx = await setupTest();

  ctx.stubImages(
    `example.test/guest@sha256:${'a'.repeat(64)}`,
    `example.test/code@sha256:${'c'.repeat(64)}`,
  );

  const runtime = await ctx.startRuntime(
    { name: 'nixie-model-guest-aaaaaaaaaaaa', ref: `example.test/guest@sha256:${'a'.repeat(64)}` },
    { name: 'nixie-code-cccccccccccc', ref: `example.test/code@sha256:${'c'.repeat(64)}` },
  );

  await runtime.takeImage('nixie-model-guest-aaaaaaaaaaaa', new AbortController().signal);
  await runtime.takeImage('nixie-code-cccccccccccc', new AbortController().signal);
  await ctx.imp.impd.client.images.delete({ name: 'nixie-model-guest-aaaaaaaaaaaa' });
  await ctx.imp.impd.client.images.delete({ name: 'nixie-code-cccccccccccc' });

  // names as long as nixie's own, which impd checks at a create
  await runtime.create(
    'thread-1',
    { ...ctx.specOf('none'), image: 'nixie-model-guest-aaaaaaaaaaaa' },
    null,
  );

  await runtime.create('run-1', { ...ctx.specOf('none'), image: 'nixie-code-cccccccccccc' }, null);

  const held = await ctx.readHeldImages();

  expect({
    asked: ctx.readInputs('images/add'),
    held: held.map((image) => image.name),
  }).toStrictEqual({
    asked: [
      {
        name: 'nixie-model-guest-aaaaaaaaaaaa',
        ref: `example.test/guest@sha256:${'a'.repeat(64)}`,
      },
      { name: 'nixie-code-cccccccccccc', ref: `example.test/code@sha256:${'c'.repeat(64)}` },
      {
        name: 'nixie-model-guest-aaaaaaaaaaaa',
        ref: `example.test/guest@sha256:${'a'.repeat(64)}`,
      },
      { name: 'nixie-code-cccccccccccc', ref: `example.test/code@sha256:${'c'.repeat(64)}` },
    ],
    held: ['nixie-code-cccccccccccc', 'nixie-model-guest-aaaaaaaaaaaa'],
  });
});

test('it names the image and its reference when impd refuses to add it again at a create', async () => {
  const ctx = await setupTest();

  const ref = `example.test/code@sha256:${'c'.repeat(64)}`;

  ctx.stubImages(ref);

  const runtime = await ctx.startRuntime({ name: 'nixie-code', ref });

  await runtime.takeImage('nixie-code', new AbortController().signal);
  await ctx.imp.impd.client.images.delete({ name: 'nixie-code' });

  ctx.imp.impd.fail('images/add', {
    code: 'FORBIDDEN',
    status: 403,
    message: 'this token may not add images',
  });

  const creating = runtime.create('run-1', { ...ctx.specOf('none'), image: 'nixie-code' }, null);

  await expect(creating).rejects.toThrow(
    `impd did not add the image nixie-code from ${ref}: this token may not add images`,
  );
});

test.each([
  { title: 'at the same digest', digest: 'a', ref: 'example.test/guest', heldRef: 'a' },
  {
    title: 'built from another copy pinned at it',
    digest: 'b',
    ref: 'mirror.test/guest',
    heldRef: 'a',
  },
])(
  'it adds nothing, on an impd that would refuse it, when impd holds the image $title',
  async (row) => {
    const ctx = await setupTest();

    await ctx.addHeldImage(
      'nixie-guest',
      `${row.ref}@sha256:${row.heldRef.repeat(64)}`,
      `sha256:${row.digest.repeat(64)}`,
    );

    ctx.imp.impd.fail('images/add', {
      code: 'FORBIDDEN',
      status: 403,
      message: 'this token may not add images',
    });

    const runtime = await ctx.startRuntime({
      name: 'nixie-guest',
      ref: `example.test/guest@sha256:${'a'.repeat(64)}`,
    });

    await runtime.takeImage('nixie-guest', new AbortController().signal);

    const held = await ctx.readHeldImages();

    expect({
      asked: ctx.readInputs('images/add'),
      held: held.find((image) => image.name === 'nixie-guest'),
    }).toStrictEqual({
      asked: [],
      held: {
        name: 'nixie-guest',
        digest: `sha256:${row.digest.repeat(64)}`,
        ref: `${row.ref}@sha256:${row.heldRef.repeat(64)}`,
      },
    });
  },
);

test('it refuses to start with an image whose reference has no digest, before it asks impd anything', async () => {
  const ctx = await setupTest();

  ctx.imp.impd.fail('system/info', { status: 503, body: {} });

  const starting = ctx.startRuntime({ name: 'nixie-guest', ref: 'example.test/guest:latest' });

  await expect(starting).rejects.toThrow(
    'the image nixie-guest is not pinned by digest: example.test/guest:latest',
  );
});

test('it takes no image whose name impd holds at another digest', async () => {
  const ctx = await setupTest();

  await ctx.addHeldImage(
    'nixie-guest',
    `example.test/guest@sha256:${'a'.repeat(64)}`,
    `sha256:${'a'.repeat(64)}`,
  );

  const runtime = await ctx.startRuntime({
    name: 'nixie-guest',
    ref: `example.test/guest@sha256:${'b'.repeat(64)}`,
  });

  const taking = runtime.takeImage('nixie-guest', new AbortController().signal);

  await expect(taking).rejects.toThrow(`not sha256:${'b'.repeat(64)}`);
});

test('it takes an image with no reference only while impd holds it', async () => {
  const ctx = await setupTest();

  await ctx.addHeldImage(
    'nixie-guest',
    `example.test/guest@sha256:${'a'.repeat(64)}`,
    `sha256:${'a'.repeat(64)}`,
  );

  const runtime = await ctx.startRuntime();

  const signal = new AbortController().signal;

  const settled = await Promise.allSettled([
    runtime.takeImage('nixie-guest', signal),
    runtime.takeImage('nixie-code', signal),
  ]);

  expect(settled.map((taken) => taken.status)).toStrictEqual(['fulfilled', 'rejected']);
});

test('it names the image and its reference when impd refuses to add it', async () => {
  const ctx = await setupTest();

  ctx.imp.impd.fail('images/add', {
    code: 'FORBIDDEN',
    status: 403,
    message: 'this token may not add images',
  });

  const runtime = await ctx.startRuntime({
    name: 'nixie-guest',
    ref: `example.test/guest@sha256:${'a'.repeat(64)}`,
  });

  const taking = runtime.takeImage('nixie-guest', new AbortController().signal);

  await expect(taking).rejects.toThrow(
    `impd did not add the image nixie-guest from example.test/guest@sha256:${'a'.repeat(64)}: this token may not add images`,
  );
});

test('it answers a ping while impd serves, and touches no sandbox', async () => {
  const ctx = await setupTest();
  const runtime = await ctx.startRuntime();

  const before = ctx.imp.impd.calls.length;

  await runtime.ping(new AbortController().signal);

  const asked = ctx.imp.impd.calls.slice(before).map((call) => call.procedure);

  expect(asked).toStrictEqual(['system/info']);
});

test('it says the host is silent, on every call, once impd has gone', async () => {
  const ctx = await setupTest();

  await ctx.imp.impd.seedImage('nixie-desk');

  const runtime = await ctx.startRuntime();
  const guest = await runtime.create('thread-1', ctx.specOf('none'), null);

  await ctx.imp.impd.stop();

  const signal = new AbortController().signal;

  const settled = await Promise.allSettled([
    runtime.ping(signal),
    runtime.takeImage('nixie-guest', signal),
    runtime.create('thread-2', ctx.specOf('none'), null),
    runtime.open('thread-1', ctx.specOf('none'), null),
    runtime.sleep('thread-1'),
    runtime.destroy('thread-1'),
    guest.exec({ argv: ['true'] }),
  ]);

  expect(
    settled.map((call) =>
      call.status === 'rejected' ? call.reason instanceof HostSilentError : null,
    ),
  ).toStrictEqual([true, true, true, true, true, true, true]);
});

test('it never says the host is silent for a create that impd refuses', async () => {
  const ctx = await setupTest();
  const runtime = await ctx.startRuntime();

  ctx.imp.impd.fail('imps/create', {
    code: 'EXHAUSTED',
    status: 503,
    message: 'no memory is left',
  });

  const [refused] = await Promise.allSettled([
    runtime.create('thread-1', ctx.specOf('none'), null),
  ]);

  expect(refused).toStrictEqual({
    status: 'rejected',
    reason: expect.objectContaining({
      name: 'Error',
      message: expect.stringContaining('no memory is left'),
    }),
  });
});

test('it refuses to start on an impd that does not enforce egress, naming the feature', async () => {
  const ctx = await setupTest();
  const imp = await ctx.startImpd({ isEgressEnforced: false });

  await expect(startImpRuntime({ port: imp.port, images: [] })).rejects.toThrow(
    'impd does not report egress.isEnforced as true, so it cannot keep a sandbox off the network and nixie holds no sandbox. Run nixie on an impd that enforces egress.',
  );
});

test('it does not start on an impd that is not serving', async () => {
  const ctx = await setupTest();

  ctx.imp.impd.fail('system/info', { status: 503, body: {} });

  await expect(ctx.startRuntime()).rejects.toThrow('Service Unavailable');
});

test.each(['8.0.0', '10.0.0'])(
  'it refuses to start on an impd of version %s, which imp client 9 does not speak',
  async (version) => {
    const ctx = await setupTest();
    const imp = await ctx.startImpd({ version });

    const starting = startImpRuntime({ port: imp.port, images: [] });

    await expect(starting).rejects.toThrow(`impd ${version} does not speak imp client 9.`);
  },
);

test("it fails a create that impd refuses with impd's code and message", async () => {
  const ctx = await setupTest();
  const runtime = await ctx.startRuntime();

  ctx.imp.impd.fail('imps/create', {
    code: 'PRECONDITION_FAILED',
    status: 412,
    message: 'Not possible on this host',
  });

  await expect(runtime.create('desk-1', ctx.specOf('none'), null)).rejects.toThrow(
    'impd refused the create: PRECONDITION_FAILED Not possible on this host',
  );
});

test('it refuses a spec under the smallest guest impd boots before it calls impd', async () => {
  const ctx = await setupTest();
  const runtime = await ctx.startRuntime();

  const creating = runtime.create(
    'desk-1',
    { ...ctx.specOf('none'), limits: { vcpus: 1, memoryMiB: 256, diskMiB: 64 } },
    null,
  );

  await expect(creating).rejects.toThrow('a sandbox needs at least 1024 MiB of disk, not 64');

  expect(ctx.readInputs('imps/create')).toStrictEqual([]);
});

test("it names each field of the input that impd's check refuses", async () => {
  const ctx = await setupTest();

  const creating = ctx.imp.port.createImp({
    name: 'Not-A-Name',
    image: 'nixie-guest',
    vcpus: 1,
    memoryMib: 256,
    diskMib: 1024,
    labels: { 'nixie-sandbox': 'desk-1' },
  });

  await expect(creating).rejects.toThrow(
    'impd refused the create: BAD_REQUEST Input validation failed (name: must be a lowercase letter',
  );
});

test('it carries framed messages on a spawn stream, and a stop sends SIGTERM', async () => {
  const ctx = await setupTest();

  await ctx.imp.impd.seedImage('nixie-desk');

  const runtime = await ctx.startRuntime();
  const guest = await runtime.create('desk-1', ctx.specOf('none'), null);
  const stream = await guest.spawn({ argv: ['cat'], maxMessageBytes: 1024 });

  await stream.send(new TextEncoder().encode('sow the peas'));

  const echoed = await stream.messages[Symbol.asyncIterator]().next();
  const exit = await stream.stop();

  expect({
    echoed,
    signal: exit.signal,
    signals: ctx.imp.execs.map((exec) => exec.signals),
  }).toStrictEqual({
    echoed: { done: false, value: new TextEncoder().encode('sow the peas') },
    signal: 'SIGTERM',
    signals: [['SIGTERM']],
  });
});

test('it cuts exec output past 1 MiB, and passes the command env alone', async () => {
  const ctx = await setupTest();

  await ctx.imp.impd.seedImage('nixie-desk');

  const runtime = await ctx.startRuntime();
  const guest = await runtime.create('desk-1', ctx.specOf('none'), null);

  const result = await guest.exec({
    argv: ['head', '-c', '2000000', '/dev/zero'],
    env: { HOME: '/tmp' },
  });

  expect({
    length: result.stdout.bytes.length,
    isCut: result.stdout.isCut,
    env: ctx.imp.execs.map((exec) => exec.env),
  }).toStrictEqual({ length: 1024 * 1024, isCut: true, env: [{ HOME: '/tmp' }] });
});

test('it copies a file in and back out, and lists it, through the guest', async () => {
  const ctx = await setupTest();

  await ctx.imp.impd.seedImage('nixie-desk');

  const runtime = await ctx.startRuntime();
  const guest = await runtime.create('desk-1', ctx.specOf('none'), null);

  const folder = mkdtempSync(join(tmpdir(), 'sandbox-imp-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  await guest.copyIn([
    { path: join(folder, 'north/peas.txt'), content: new TextEncoder().encode('row 1') },
  ]);

  const [copied] = await guest.copyOut([join(folder, 'north/peas.txt')]);
  const listed = await guest.readFilePaths(folder);

  expect({ text: new TextDecoder().decode(copied?.content), listed }).toStrictEqual({
    text: 'row 1',
    listed: ['north/peas.txt'],
  });
});

test('it refuses a guest path that climbs', async () => {
  const ctx = await setupTest();

  await ctx.imp.impd.seedImage('nixie-desk');

  const runtime = await ctx.startRuntime();
  const guest = await runtime.create('desk-1', ctx.specOf('none'), null);

  await expect(guest.copyOut(['/tmp/../etc/passwd'])).rejects.toThrow('must not climb');
});

test.each<{
  memoryKills: string;
  answer: TestExecHandler;
  read: Awaited<ReturnType<Guest['readMemoryKills']>>;
}>([
  {
    memoryKills: '2',
    answer: (run) => {
      run.stdout.write('low 0\nhigh 0\nmax 2\noom 2\noom_kill 2\noom_group_kill 0\n');

      return { code: 0 };
    },
    read: { kind: 'count', kills: 2 },
  },
  { memoryKills: 'missing', answer: () => ({ code: 0 }), read: { kind: 'unsupported' } },
  {
    memoryKills: 'lost',
    answer: (run) => {
      run.drop();

      return { code: 0 };
    },
    read: { kind: 'failed' },
  },
])('it reads a guest whose memory kills are $memoryKills as $read.kind', async (row) => {
  const ctx = await setupTest();

  // the one command that reads the guest's memory events, which exits 0 where there is no file
  const imp = await ctx.startImpd({
    guest: {
      exec: (run) => {
        invariant(
          Bun.deepEquals(run.argv, [
            'sh',
            '-c',
            'cat /sys/fs/cgroup/memory.events 2>/dev/null; exit 0',
          ]),
          `not the memory read: ${run.argv.join(' ')}`,
        );

        return row.answer(run);
      },
    },
  });

  await imp.impd.seedImage('nixie-desk');

  const runtime = await startImpRuntime({ port: imp.port, images: [] });
  const guest = await runtime.create('desk-1', ctx.specOf('none'), null);
  const read = await guest.readMemoryKills();

  expect(read).toStrictEqual(row.read);
});

test('it says the host is silent, and not that it refused, when impd goes away during an add', async () => {
  const ctx = await setupTest();

  const runtime = await startImpRuntime({
    port: {
      ...ctx.imp.port,
      addImage: async (image, signal) => {
        await ctx.imp.impd.stop();
        await ctx.imp.port.addImage(image, signal);
      },
    },
    images: [{ name: 'nixie-guest', ref: `example.test/guest@sha256:${'a'.repeat(64)}` }],
  });

  const [taken] = await Promise.allSettled([
    runtime.takeImage('nixie-guest', new AbortController().signal),
  ]);

  expect(taken).toStrictEqual({ status: 'rejected', reason: expect.any(HostSilentError) });
});
