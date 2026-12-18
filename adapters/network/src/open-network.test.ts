import { expect, onTestFinished, test } from 'bun:test';
import { createServer } from 'node:http';
import { z } from 'zod';
import { AddressRefusedError, openNetwork } from './open-network.ts';

// Serves on one loopback address, and records the host each request named.
async function setupTest(answers: readonly (readonly string[])[]) {
  const reached: string[] = [];
  const left = [...answers];
  const lookups: string[] = [];

  const server = createServer((request, response) => {
    reached.push(`${request.headers.host ?? ''}${request.url ?? ''}`);
    response.end('the shed');
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });

  onTestFinished(() => {
    server.close();
  });

  const address = server.address();
  const port = z.object({ port: z.number() }).parse(address).port;

  const network = openNetwork({
    deniedRanges: ['198.41.0.0/24'],
    resolveHost: (host) => {
      lookups.push(host);

      return Promise.resolve(left.shift() ?? []);
    },
  });

  return { network, reached, lookups, url: `http://shed.test:${String(port)}/tools`, port };
}

test('it connects to the address it checked when a second lookup would answer another', async () => {
  const ctx = await setupTest([['127.0.0.1'], ['10.0.0.7']]);

  const fetchShed = ctx.network.allowing(() => Promise.resolve('127.0.0.1/32'));

  const reply = await fetchShed(ctx.url, {});
  const text = await reply.text();

  expect(text).toBe('the shed');
  expect(ctx.lookups).toStrictEqual(['shed.test']);
  expect(ctx.reached).toStrictEqual([`shed.test:${String(ctx.port)}/tools`]);
});

test.each([
  { name: 'loopback', addresses: ['127.0.0.1'] },
  { name: 'a home network', addresses: ['192.168.1.4'] },
  { name: 'a cloud metadata service', addresses: ['169.254.169.254'] },
  { name: 'a public address beside a private one', addresses: ['93.184.216.34', '127.0.0.1'] },
  { name: 'loopback written as IPv6', addresses: ['::ffff:127.0.0.1'] },
  { name: 'a range the host denies', addresses: ['198.41.0.9'] },
  { name: 'nothing', addresses: [] },
])('it refuses a host that resolves to $name, and connects to nothing', async (row) => {
  const ctx = await setupTest([row.addresses]);

  const sent = ctx.network.fetch(ctx.url, {});

  await Promise.allSettled([sent]);

  expect(sent).rejects.toThrow(AddressRefusedError);
  expect(ctx.reached).toStrictEqual([]);
});

test('it refuses a host the user named once it resolves outside its range', async () => {
  const ctx = await setupTest([['127.0.0.1']]);

  const sent = ctx.network.allowing(() => Promise.resolve('10.0.0.0/24'))(ctx.url, {});

  await Promise.allSettled([sent]);

  expect(sent).rejects.toThrow(AddressRefusedError);
  expect(ctx.reached).toStrictEqual([]);
});

test('it sends nothing when it is cut while the host resolves', async () => {
  const ctx = await setupTest([['127.0.0.1']]);

  const controller = new AbortController();

  const sent = ctx.network.allowing(() => {
    controller.abort(new Error('the account was disconnected'));

    return Promise.resolve('127.0.0.1/32');
  })(ctx.url, { signal: controller.signal });

  await Promise.allSettled([sent]);

  expect(sent).rejects.toThrow('the account was disconnected');
  expect(ctx.reached).toStrictEqual([]);
});
