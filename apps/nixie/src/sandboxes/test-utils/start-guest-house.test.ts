import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { startGuestHouse, toWords } from './start-guest-house.ts';

test('it sends two requests at once from one sandbox each to its own provider, with its own key', async () => {
  const ctx = await startGuestHouse();

  const [peas, apples] = await Promise.all([
    ctx.ask(ctx.garden, 'garden'),
    ctx.ask(ctx.orchard, 'orchard'),
  ]);

  expect(toWords(peas)).toMatchObject([{ type: 'text', text: 'Peas.' }]);
  expect(toWords(apples)).toMatchObject([{ type: 'text', text: 'Apples.' }]);
  expect(ctx.listening.listened).toHaveLength(1);

  const keys = [ctx.garden, ctx.orchard].map((api) =>
    api.requests.map((request) => new Headers(request.headers).get('x-api-key')),
  );

  expect(keys).toStrictEqual([['key-of-garden'], ['key-of-orchard']]);

  // Nobody has the sandbox open, so nothing listens for it.
  expect(ctx.listening.isQuiet()).toBeTrue();
});

test('it answers no guest that names an unknown request, or none', async () => {
  const ctx = await startGuestHouse();
  const box = await ctx.kind.open('thread-garden');

  const url = ctx.listening.getURL();

  const unknown = await fetch(`${url}/${crypto.randomUUID()}/v1/messages`, {
    method: 'POST',
    body: '{}',
  });

  const first = await ctx.ask(ctx.garden, 'garden');

  const path = new URL(ctx.garden.requests[0]?.url ?? url).pathname;

  const bare = await fetch(`${url}${path}`, { method: 'POST', body: '{}' });

  await box.close();

  expect(first?.kind).toBe('answer');
  expect([unknown.status, bare.status]).toStrictEqual([403, 403]);
  expect(ctx.garden.requests).toHaveLength(1);
});

test('it fails a request whose sandbox dies under it, and makes a new sandbox for the next', async () => {
  const ctx = await startGuestHouse();

  const hung = Promise.withResolvers<Response>();

  const stuck = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    fetch: () => hung.promise,
  });

  onTestFinished(() => stuck.stop(true));

  const asked = ctx.ask({ baseURL: `http://127.0.0.1:${String(stuck.port)}` }, 'stuck');

  await waitFor(() => {
    expect(stuck.pendingRequests).toBe(1);
  });

  // Its ID is good for its own sandbox alone.
  const other = await ctx.model.answer('thread-orchard', new Request(ctx.asked[0] ?? ''));

  await ctx.listening.lose();

  ctx.guests[0]?.kill();

  const lost = await asked;

  // The host's own request to the provider was cut with the guest's.
  await waitFor(() => {
    expect(stuck.pendingRequests).toBe(0);
  });

  hung.resolve(new Response());

  const next = await ctx.ask(ctx.garden, 'garden');

  // Once the request ended, its ID is good for nothing.
  const late = await ctx.model.answer('thread-garden', new Request(ctx.asked[0] ?? ''));

  expect([other.status, late.status]).toStrictEqual([403, 403]);
  expect(lost).toMatchObject({ kind: 'failed', error: 'guest' });
  expect(toWords(next)).toMatchObject([{ type: 'text', text: 'Peas.' }]);
  expect(ctx.listening.listened).toHaveLength(2);
});
