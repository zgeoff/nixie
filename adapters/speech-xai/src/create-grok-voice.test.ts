import { expect, test } from 'bun:test';
import { manualClock, waitForQuiet } from '@heynixie/kernel/test-utils';
import { createGrokVoice } from './create-grok-voice.ts';
import { createGrokStandIn } from './test-utils/create-grok-stand-in.ts';
import type { GrokOpening } from './types.ts';

interface KeyedInit {
  readonly secret: string;
}

function setupTest() {
  const clock = manualClock(0);
  const asked: { url: string; secret: string }[] = [];

  const opening: GrokOpening = {
    model: 'grok-voice-3.0',
    instructions: 'Speak briefly.',
    voice: 'eve',
    tools: [{ name: 'garden_dig', description: 'Dig a bed.', inputSchema: { type: 'object' } }],
    signal: new AbortController().signal,
  };

  // Answers what the service says of the key.
  const answerWith =
    (status: number) =>
    (url: string, init: KeyedInit): Promise<Response> => {
      asked.push({ url, secret: init.secret });

      return Promise.resolve(new Response('{}', { status }));
    };

  return {
    clock,
    asked,
    opening,
    answerWith,
    voice: createGrokVoice({ clock }),
    refuse: () => Promise.reject(new Error('the upgrade was refused')),
  };
}

test('it opens the model that was chosen, and says how to speak before anything else', async () => {
  const ctx = setupTest();
  const service = createGrokStandIn();

  const opened = await ctx.voice.open(
    { ...ctx.opening, model: 'grok voice&model=other' },
    { fetch: ctx.answerWith(200), connect: service.connect, secret: 'sealed' },
  );

  const socket = service.sockets.at(0);

  expect({ kind: opened.kind, url: socket?.url, sent: socket?.sent }).toStrictEqual({
    kind: 'opened',
    url: 'wss://api.grok.com/v1/realtime?model=grok+voice%26model%3Dother',
    sent: [
      {
        type: 'session.update',
        session: {
          resumption: { enabled: false },
          instructions: 'Speak briefly.',
          voice: 'eve',
          turn_detection: { type: 'server_vad' },
          audio: {
            input: { format: { type: 'audio/pcm', rate: 24_000 } },
            output: { format: { type: 'audio/pcm', rate: 24_000 } },
          },
          tools: [
            {
              type: 'function',
              name: 'garden_dig',
              description: 'Dig a bed.',
              parameters: { type: 'object' },
            },
          ],
        },
      },
    ],
  });
});

test.each([400, 401, 403])(
  'it says that the key is refused when the service answers %i to it',
  async (status) => {
    const ctx = setupTest();

    const opened = await ctx.voice.open(ctx.opening, {
      fetch: ctx.answerWith(status),
      connect: ctx.refuse,
      secret: 'sealed',
    });

    expect({ opened, asked: ctx.asked }).toStrictEqual({
      opened: { kind: 'key-refused' },
      asked: [{ url: 'https://api.grok.com/v1/api-key', secret: 'sealed' }],
    });
  },
);

test.each([200, 429, 503])(
  'it throws why the socket failed when the service answers %i to the key',
  async (status) => {
    const ctx = setupTest();

    const opening = ctx.voice.open(ctx.opening, {
      fetch: ctx.answerWith(status),
      connect: ctx.refuse,
      secret: 'sealed',
    });

    await expect(opening).rejects.toThrow('the upgrade was refused');
  },
);

test('it throws why the socket failed when the service says nothing of the key', async () => {
  const ctx = setupTest();

  const opening = ctx.voice.open(ctx.opening, {
    fetch: () => Promise.reject(new Error('no answer')),
    connect: ctx.refuse,
    secret: 'sealed',
  });

  await expect(opening).rejects.toThrow('the upgrade was refused');
});

test('it gives up after 12 seconds, and closes the socket', async () => {
  const ctx = setupTest();
  const service = createGrokStandIn({ isSilent: true });

  const opening = ctx.voice.open(ctx.opening, {
    fetch: ctx.answerWith(200),
    connect: service.connect,
    secret: 'sealed',
  });

  const settled = Promise.allSettled([opening]);

  await waitForQuiet();

  ctx.clock.advance(12_000);

  const [result] = await settled;

  expect([result?.status, service.sockets.at(0)?.isClosed(), ctx.asked]).toStrictEqual([
    'rejected',
    true,
    [],
  ]);
});

test('it throws when the service refuses the session', async () => {
  const ctx = setupTest();
  const service = createGrokStandIn({ isSilent: true });

  const opening = ctx.voice.open(ctx.opening, {
    fetch: ctx.answerWith(200),
    connect: service.connect,
    secret: 'sealed',
  });

  const settled = Promise.allSettled([opening]);

  await waitForQuiet();

  service.sockets.at(0)?.emit({ type: 'error', error: { code: 'invalid_voice' } });

  const [result] = await settled;

  expect(result).toMatchObject({
    status: 'rejected',
    reason: new Error('the service sent the error invalid_voice'),
  });
});
