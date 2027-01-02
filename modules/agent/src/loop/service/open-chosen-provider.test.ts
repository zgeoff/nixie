import { expect, test } from 'bun:test';
import { PlaceRefusedError, SendRefusedError } from '@heynixie/kernel';
import type { ModelEvent, ModelProvider } from '../../types.ts';
import { openChosenProvider } from './open-chosen-provider.ts';

type NetworkFetch = (url: string) => Promise<Response>;

// A provider that asks its model once, and calls any failure to send an error of the server.
function setupTest(
  answerRequest: NetworkFetch,
  refused: { origin: string; reason: string }[] = [],
) {
  const sent: string[] = [];
  const closes: string[] = [];

  return {
    sent,
    closes,
    open: (harness?: () => ModelProvider) =>
      openChosenProvider(
        {
          profile: null,
          reaches: [{ origin: 'https://models.orchard.test' }],
          send: (network, url, init) => network.fetch(url, init),
        },
        {
          feature: 'orchard',
          work: 'orchard.read',
          origin: undefined,
          signal: new AbortController().signal,
          openGuest: () => Promise.reject(new Error('the test opens no sandbox')),
          openNetwork: () =>
            Promise.resolve({
              network: {
                fetch: (url) => {
                  sent.push(url);

                  return answerRequest(url);
                },
                connect: () => Promise.reject(new Error('the test opens no socket')),
              },
              refused,
              close: () => {
                closes.push('closed');
              },
            }),
          tellSent: null,
          harness:
            harness ??
            ((_profile, send) => ({
              async *stream(): AsyncGenerator<ModelEvent> {
                try {
                  const reply = await send('https://models.orchard.test/v1', {});

                  yield { kind: 'text-delta', text: await reply.text() };
                } catch {
                  yield { kind: 'failed', error: 'server_error', detail: 'bad gateway' };
                }
              },
            })),
        },
      ),
    readEvents: (provider: ModelProvider) =>
      Array.fromAsync(
        provider.stream(
          { cacheKey: 'key', system: '', tools: [], messages: [] },
          new AbortController().signal,
        ),
      ),
  };
}

test('it sends on the network of the request', async () => {
  const ctx = setupTest(() => Promise.resolve(new Response('Sow the peas.')));

  const opened = await ctx.open();

  const events = opened.kind === 'open' ? await ctx.readEvents(opened.provider) : null;

  expect({ events, sent: ctx.sent, closes: ctx.closes }).toStrictEqual({
    events: [{ kind: 'text-delta', text: 'Sow the peas.' }],
    sent: ['https://models.orchard.test/v1'],
    closes: [],
  });
});

test('it keeps the most bytes that the provider carries in one request', async () => {
  const ctx = setupTest(() => Promise.resolve(new Response('')));

  const opened = await ctx.open(() => ({
    maxRequestBytes: 6000,
    stream: () => new ReadableStream<ModelEvent>(),
  }));

  expect(opened).toStrictEqual({
    kind: 'open',
    provider: { maxRequestBytes: 6000, stream: expect.any(Function) },
    close: expect.any(Function),
  });
});

test('it closes the network and opens no provider when the rules refuse the place', async () => {
  const ctx = setupTest(
    () => Promise.resolve(new Response('')),
    [{ origin: 'https://models.orchard.test', reason: 'the gate is shut' }],
  );

  const opened = await ctx.open();

  expect({ opened, sent: ctx.sent, closes: ctx.closes }).toStrictEqual({
    opened: {
      kind: 'refused',
      wait: {
        kind: 'place',
        origin: 'https://models.orchard.test',
        text: 'nixie may not send to https://models.orchard.test: the gate is shut.',
      },
    },
    sent: [],
    closes: ['closed'],
  });
});

test.each<{ what: string; refusal: SendRefusedError; error: 'not_allowed' | 'unknown' }>([
  {
    what: 'the place',
    refusal: new PlaceRefusedError(
      'https://models.orchard.test',
      'its address is in a denied range',
    ),
    error: 'not_allowed',
  },
  {
    what: 'the key',
    refusal: new SendRefusedError('the key goes to another place only', { changed: 'nothing' }),
    error: 'not_allowed',
  },
  {
    what: 'a connection that may open later',
    refusal: new SendRefusedError('the connection failed', { changed: 'nothing', canClear: true }),
    error: 'unknown',
  },
])('it ends a request with the reason when nixie refuses $what', async (row) => {
  const ctx = setupTest(() => Promise.reject(row.refusal));

  const opened = await ctx.open();

  const events = opened.kind === 'open' ? await ctx.readEvents(opened.provider) : null;

  expect(events).toStrictEqual([{ kind: 'failed', error: row.error, detail: row.refusal.message }]);
});

test("it leaves a failure of the provider's own as it is", async () => {
  const ctx = setupTest(() => Promise.reject(new Error('the connection broke')));

  const opened = await ctx.open();

  const events = opened.kind === 'open' ? await ctx.readEvents(opened.provider) : null;

  expect(events).toStrictEqual([{ kind: 'failed', error: 'server_error', detail: 'bad gateway' }]);
});

test('it closes the network when the harness refuses the profile', async () => {
  const ctx = setupTest(() => Promise.resolve(new Response('')));

  const opening = ctx.open(() => {
    throw new Error('the harness runs no such profile');
  });

  await expect(opening).rejects.toThrow('the harness runs no such profile');

  expect(ctx.closes).toStrictEqual(['closed']);
});
