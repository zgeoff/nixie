import { expect, onTestFinished, test } from 'bun:test';
import { networkInterfaces } from 'node:os';
import type { AnswerGuest, Guest, RuntimeSpec } from '@heynixie/sandbox';
import { GUEST_TOOL_PORT } from '@heynixie/sandbox';
import invariant from 'tiny-invariant';
import { TEST_IMAGE } from '../test-utils/constants.ts';
import { setupTestRuntime } from '../test-utils/setup-test-runtime.ts';

async function setupTest() {
  const docker = await setupTestRuntime();

  const decoder = new TextDecoder();

  const spec: RuntimeSpec = {
    image: TEST_IMAGE,
    limits: { vcpus: 1, memoryMiB: 128, diskMiB: 1024 },
    network: 'none',
  };

  // What the guest gets from a POST to the URL: the body, or the error's code.
  const readFrom = async (guest: Guest, url: string) => {
    const result = await guest.exec({
      argv: [
        'bun',
        '-e',
        `await fetch('${url}', { method: 'POST', body: 'peas' }).then(async (r) => console.log(await r.text()), (e) => console.log(e.code))`,
      ],
    });

    return decoder.decode(result.stdout.bytes).trim();
  };

  return {
    spec,
    runtime: docker.runtime,
    create: (answer: AnswerGuest | null) =>
      docker.runtime.create(crypto.randomUUID(), spec, answer),
    readFrom,
    readAnswer: (guest: Guest) =>
      readFrom(guest, `http://127.0.0.1:${String(GUEST_TOOL_PORT)}/turn`),

    // A server on every address of the host, as a test server or a host service would listen.
    serveOnHost: () => {
      const server = Bun.serve({ hostname: '0.0.0.0', port: 0, fetch: () => new Response('host') });

      onTestFinished(() => server.stop(true));

      const address = Object.values(networkInterfaces())
        .flat()
        .find((entry) => entry?.family === 'IPv4' && !entry.internal);

      return { port: String(server.port), address: address?.address ?? '' };
    },
  };
}

test('it answers each guest with its own sandbox’s answer', async () => {
  const ctx = await setupTest();

  const garden = await ctx.create(
    async (request) =>
      new Response(`garden ${new URL(request.url).pathname} ${await request.text()}`),
  );

  const orchard = await ctx.create(
    async (request) => new Response(`orchard ${await request.text()}`),
  );

  const answers = await Promise.all([ctx.readAnswer(garden), ctx.readAnswer(orchard)]);

  expect(answers).toStrictEqual(['garden /turn peas', 'orchard peas']);
});

test('it leaves nothing listening on the guest’s port for a sandbox with no answer', async () => {
  const ctx = await setupTest();
  const guest = await ctx.create(null);
  const answer = await ctx.readAnswer(guest);

  expect(answer).toBe('ECONNREFUSED');
});

test('it gives the guest no way to reach the host or a server on it', async () => {
  const ctx = await setupTest();

  const host = ctx.serveOnHost();

  const guest = await ctx.create(() => Promise.resolve(new Response('answer')));

  const reached = await Promise.all([
    ctx.readFrom(guest, `http://127.0.0.1:${host.port}/`),
    ctx.readFrom(guest, `http://${host.address}:${host.port}/`),
  ]);

  expect(reached).toStrictEqual(['ECONNREFUSED', 'ENETUNREACH']);
});

test('it closes the guest’s port while the sandbox sleeps', async () => {
  const ctx = await setupTest();

  const id = crypto.randomUUID();

  const guest = await ctx.runtime.create(id, ctx.spec, () =>
    Promise.resolve(new Response('awake')),
  );

  await ctx.runtime.sleep(id);
  await Bun.spawn(['docker', 'unpause', `nixie-sandboxes-${id}`]).exited;

  const answer = await ctx.readAnswer(guest);

  expect(answer).toBe('ECONNREFUSED');
});

test('it answers the guest again once a slept sandbox opens', async () => {
  const ctx = await setupTest();

  const id = crypto.randomUUID();

  await ctx.runtime.create(id, ctx.spec, () => Promise.resolve(new Response('first')));
  await ctx.runtime.sleep(id);

  const guest = await ctx.runtime.open(id, ctx.spec, () => Promise.resolve(new Response('again')));

  invariant(guest !== null, 'the slept sandbox is still there');

  const answer = await ctx.readAnswer(guest);

  expect(answer).toBe('again');
});
