import { expect, onTestFinished, test } from 'bun:test';
import { SendRefusedError } from '@heynixie/kernel';
import { createTestCertificate } from './create-test-certificate.ts';
import { openTestNetwork } from './open-test-network.ts';

// A TLS site on loopback whose certificate names shed.test, and a network that trusts its
// certificate and lets the test's hosts reach loopback.
async function setupTest() {
  const certificate = await createTestCertificate(['shed.test']);

  const lookups: string[] = [];
  const hosts: string[] = [];

  const answerSite = (request: Request, server: Bun.Server<undefined>): Response | undefined => {
    hosts.push(request.headers.get('host') ?? '');

    return server.upgrade(request) ? undefined : new Response('the shed');
  };

  const site = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    tls: certificate,
    fetch: answerSite,
    websocket: {
      message: (socket, message) => {
        socket.send(`heard ${String(message)}`);
      },
    },
  });

  onTestFinished(() => site.stop(true));

  const network = openTestNetwork(
    {
      deniedRanges: [],
      resolveHost: (host) => {
        lookups.push(host);

        return Promise.resolve(['127.0.0.1']);
      },
    },
    certificate.cert,
  ).allowing(() => Promise.resolve('127.0.0.1/32'));

  return { network, lookups, hosts, port: site.port ?? 0 };
}

test('#fetch reaches an https site under its name, after one lookup', async () => {
  const ctx = await setupTest();
  const reply = await ctx.network.fetch(`https://shed.test:${String(ctx.port)}/`);

  expect({ text: await reply.text(), lookups: ctx.lookups, hosts: ctx.hosts }).toStrictEqual({
    text: 'the shed',
    lookups: ['shed.test'],
    hosts: [`shed.test:${String(ctx.port)}`],
  });
});

test('#connect reaches a wss site under its name, after one lookup', async () => {
  const ctx = await setupTest();

  const socket = await ctx.network.connect(`wss://shed.test:${String(ctx.port)}/talk`, {
    headers: new Headers(),
    signal: new AbortController().signal,
  });

  socket.send('one');

  const first = await socket.messages[Symbol.asyncIterator]().next();

  const heard: unknown = first.value;

  socket.close();

  expect({ first: heard, lookups: ctx.lookups, hosts: ctx.hosts }).toStrictEqual({
    first: 'heard one',
    lookups: ['shed.test'],
    hosts: [`shed.test:${String(ctx.port)}`],
  });
});

test('#fetch refuses an https site whose certificate names another host', async () => {
  const ctx = await setupTest();

  const sent = ctx.network.fetch(`https://other.test:${String(ctx.port)}/`);

  await expect(sent).rejects.toThrowWithMessage(
    SendRefusedError,
    /does not match certificate's altnames/u,
  );

  expect(ctx.hosts).toStrictEqual([]);
});

test('#connect refuses a wss site whose certificate names another host', async () => {
  const ctx = await setupTest();

  const opening = ctx.network.connect(`wss://other.test:${String(ctx.port)}/talk`, {
    headers: new Headers(),
    signal: new AbortController().signal,
  });

  await expect(opening).rejects.toThrowWithMessage(
    SendRefusedError,
    /does not match certificate's altnames/u,
  );

  expect(ctx.hosts).toStrictEqual([]);
});
