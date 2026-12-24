import { expect, test } from 'bun:test';
import { CREDENTIAL_STAND_IN } from '@heynixie/wire';
import invariant from 'tiny-invariant';
import type { GuestFrame } from '../protocol/types.ts';
import { buildMessagesStream } from '../test-utils/build-messages-stream.ts';
import { buildScriptedFetch } from '../test-utils/build-scripted-fetch.ts';
import type { ScriptedAnswer } from '../test-utils/build-scripted-fetch.ts';
import type { ProviderProfile } from '../types.ts';
import { runModelGuest } from './run-model-guest.ts';

function setupTest(answers: readonly ScriptedAnswer[]) {
  const scripted = buildScriptedFetch(answers);
  const written: GuestFrame[] = [];
  const aborted: string[] = [];
  const firstWrite = Promise.withResolvers<void>();
  const input = Promise.withResolvers<ReadableStreamDefaultController<unknown>>();

  const frames = new ReadableStream<unknown>({
    start: (controller) => {
      input.resolve(controller);
    },
  });

  const profile: ProviderProfile = {
    api: 'anthropic-messages',
    model: 'claude-haiku-5-5',
    baseURL: 'https://model.test',
    credential: { kind: 'api_key' },
    effort: 'medium',
    cacheLifetime: 'short',
  };

  const requestFrame = (
    request: number,
    pictures: readonly Readonly<Record<string, unknown>>[] = [],
  ) => ({
    type: 'request',
    request,
    profile,
    body: {
      cacheKey: 'thread-garden',
      system: '',
      tools: [],
      messages: [{ role: 'user', text: 'Plant?', ...(pictures.length === 0 ? {} : { pictures }) }],
    },
  });

  const run = runModelGuest({
    frames,
    write: (frame) => {
      written.push(frame);
      firstWrite.resolve();

      return Promise.resolve();
    },
    send: (url, init) => {
      init.signal?.addEventListener('abort', () => {
        aborted.push(url);
      });

      return scripted.send(url, init);
    },
  });

  const sendFrame = async (frame: unknown): Promise<void> => {
    const controller = await input.promise;

    controller.enqueue(frame);
  };

  const close = async (): Promise<void> => {
    const controller = await input.promise;

    controller.close();
  };

  return {
    requests: scripted.requests,
    scripted,
    written,
    aborted,
    firstWrite: firstWrite.promise,
    requestFrame,
    sendFrame,
    close,
    run,
  };
}

test('it answers a request with its deltas and answer, each under the request number', async () => {
  const ctx = setupTest([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.sendFrame(ctx.requestFrame(7));
  await ctx.close();

  await ctx.run;

  expect(ctx.written).toMatchObject([
    { request: 7, kind: 'text-delta', text: 'Peas.' },
    { request: 7, kind: 'answer', stop: 'end' },
  ]);
});

test('it sends the limit of a request that asks for a short answer', async () => {
  const ctx = setupTest([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
  ]);

  const frame = ctx.requestFrame(1);

  invariant(frame.type === 'request');

  await ctx.sendFrame({ ...frame, body: { ...frame.body, maxTokens: 48 } });
  await ctx.close();

  await ctx.run;

  const body: unknown = JSON.parse(ctx.scripted.requests[0]?.body ?? '{}');

  expect(body).toMatchObject({ max_tokens: 48 });
});

test('it answers two open requests on one channel', async () => {
  const ctx = setupTest([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.sendFrame(ctx.requestFrame(1));
  await ctx.sendFrame(ctx.requestFrame(2));
  await ctx.close();

  await ctx.run;

  const answered = ctx.written
    .filter((frame) => frame.kind === 'answer')
    .map((frame) => frame.request);

  expect(answered.toSorted((left, right) => left - right)).toStrictEqual([1, 2]);
});

test('it ends an aborted request with a failure', async () => {
  const ctx = setupTest([
    {
      ...buildMessagesStream({ blocks: [{ type: 'text', text: 'Pe' }], stopReason: null }),
      isHeldOpen: true,
    },
  ]);

  await ctx.sendFrame(ctx.requestFrame(3));

  await ctx.firstWrite;

  await ctx.sendFrame({ type: 'abort', request: 3 });
  await ctx.close();

  await ctx.run;

  expect(ctx.written.at(-1)).toMatchObject({
    request: 3,
    kind: 'failed',
    detail: 'the request was stopped',
  });
});

test('it carries no reply that repeats the stand-in out of the guest', async () => {
  const ctx = setupTest([
    {
      kind: 'error',
      status: 401,
      body: { error: { type: 'authentication_error', message: `bad key ${CREDENTIAL_STAND_IN}` } },
    },
  ]);

  await ctx.sendFrame(ctx.requestFrame(4));
  await ctx.close();

  await ctx.run;

  expect({
    frames: ctx.written,
    leaked: JSON.stringify(ctx.written).includes(CREDENTIAL_STAND_IN),
  }).toStrictEqual({
    frames: [
      {
        request: 4,
        kind: 'failed',
        error: 'auth',
        detail: 'the model API answered 401 (auth)',
      },
    ],
    leaked: false,
  });
});

test('it ends a request it cannot route as a guest failure', async () => {
  const ctx = setupTest([]);
  const frame = ctx.requestFrame(6);

  await ctx.sendFrame({
    ...frame,
    profile: {
      api: 'openai-responses',
      model: 'gpt-6.2-sol',
      baseURL: 'https://model.test',
      credential: { kind: 'claude_plan' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
  });

  await ctx.close();

  await ctx.run;

  expect(ctx.written).toStrictEqual([
    {
      request: 6,
      kind: 'failed',
      error: 'sandbox',
      detail:
        'the guest failed: no route sends a claude_plan credential to the openai-responses API',
    },
  ]);
});

test('it ends a request whose answer the host would refuse as a guest failure', async () => {
  const ctx = setupTest([
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'Peas.' }],
      stopReason: 'end_turn',
      usage: { input: 40, output: 2.5, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 },
    }),
  ]);

  await ctx.sendFrame(ctx.requestFrame(7));
  await ctx.close();

  await ctx.run;

  expect(ctx.written).toStrictEqual([
    { request: 7, kind: 'text-delta', text: 'Peas.' },
    {
      request: 7,
      kind: 'failed',
      error: 'sandbox',
      detail: 'the guest built an answer the host would refuse',
    },
  ]);
});

test('it rejects a host frame it cannot read, so the guest exits', async () => {
  const ctx = setupTest([]);

  await ctx.sendFrame({ type: 'request', request: 5, profile: { api: 'gemini' } });

  const error = await ctx.run.catch(String);

  expect(error).toContain("the host sent a frame the guest can't read");
});

test('it rejects a host frame it cannot read and aborts the open requests', async () => {
  const ctx = setupTest([
    {
      ...buildMessagesStream({ blocks: [{ type: 'text', text: 'Pe' }], stopReason: null }),
      isHeldOpen: true,
    },
  ]);

  await ctx.sendFrame(ctx.requestFrame(3));

  await ctx.firstWrite;

  await ctx.sendFrame({ type: 'request', request: 4 });

  await expect(ctx.run).toReject();

  expect(ctx.aborted).toStrictEqual(['https://model.test/v1/messages?beta=true']);
});

test('it rejects a request that reuses the number of an open request', async () => {
  const ctx = setupTest([
    {
      ...buildMessagesStream({ blocks: [{ type: 'text', text: 'Pe' }], stopReason: null }),
      isHeldOpen: true,
    },
  ]);

  await ctx.sendFrame(ctx.requestFrame(6));
  await ctx.sendFrame(ctx.requestFrame(6));

  await expect(ctx.run).rejects.toThrowWithMessage(Error, /request 6 while it is open/u);
});

test('it holds back answer text that holds the stand-in', async () => {
  const ctx = setupTest([
    buildMessagesStream({
      blocks: [{ type: 'text', text: `Your token is ${CREDENTIAL_STAND_IN}.` }],
      stopReason: 'end_turn',
    }),
  ]);

  await ctx.sendFrame(ctx.requestFrame(14));
  await ctx.close();

  await ctx.run;

  expect(ctx.written).toStrictEqual([
    {
      request: 14,
      kind: 'failed',
      error: 'sandbox',
      detail: 'the guest held back an answer that holds the stand-in credential',
    },
    {
      request: 14,
      kind: 'failed',
      error: 'sandbox',
      detail: 'the guest held back an answer that holds the stand-in credential',
    },
  ]);
});

test('it rejects when an answer fails to write', async () => {
  const frames = new ReadableStream<unknown>({
    start: (controller) => {
      controller.enqueue({
        type: 'request',
        request: 2,
        profile: {
          api: 'anthropic-messages',
          model: 'claude-haiku-5-5',
          baseURL: 'https://model.test',
          credential: { kind: 'api_key' },
          effort: 'medium',
          cacheLifetime: 'short',
        },
        body: {
          cacheKey: 'thread-garden',
          system: '',
          tools: [],
          messages: [{ role: 'user', text: 'Plant?' }],
        },
      });

      controller.close();
    },
  });

  const scripted = buildScriptedFetch([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale.' }], stopReason: 'end_turn' }),
  ]);

  const run = runModelGuest({
    frames,
    write: () => Promise.reject(new Error('stdout closed')),
    send: scripted.send,
  });

  await expect(run).rejects.toThrowWithMessage(Error, /stdout closed/u);
});

test('it stops reading, aborts every open request and writes nothing more on the first failed write', async () => {
  const input = Promise.withResolvers<ReadableStreamDefaultController<unknown>>();

  const frames = new ReadableStream<unknown>({
    start: (controller) => {
      input.resolve(controller);
    },
  });

  const scripted = buildScriptedFetch([
    {
      ...buildMessagesStream({ blocks: [], stopReason: null }),
      isHeldOpen: true,
    },
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Kale.' }], stopReason: 'end_turn' }),
  ]);

  const aborted: string[] = [];
  const writes = { count: 0 };

  const run = runModelGuest({
    frames,
    write: () => {
      writes.count += 1;

      return Promise.reject(new Error('stdout closed'));
    },
    send: (url, init) => {
      init.signal?.addEventListener('abort', () => {
        aborted.push(url);
      });

      return scripted.send(url, init);
    },
  });

  const controller = await input.promise;

  const frame = {
    type: 'request',
    profile: {
      api: 'anthropic-messages',
      model: 'claude-haiku-5-5',
      baseURL: 'https://model.test',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    body: { system: '', tools: [], messages: [{ role: 'user', text: 'Plant?' }] },
  };

  controller.enqueue({ ...frame, request: 1, body: { ...frame.body, cacheKey: 'held' } });
  controller.enqueue({ ...frame, request: 2, body: { ...frame.body, cacheKey: 'answered' } });

  await Promise.allSettled([run]);

  controller.enqueue({ ...frame, request: 3, body: { ...frame.body, cacheKey: 'after' } });

  expect({
    result: await Promise.allSettled([run]),
    requests: scripted.requests.length,
    aborted,
    writes: writes.count,
  }).toStrictEqual({
    result: [{ status: 'rejected', reason: new Error('stdout closed') }],
    requests: 2,
    aborted: [
      'https://model.test/v1/messages?beta=true',
      'https://model.test/v1/messages?beta=true',
    ],
    writes: 1,
  });
});

test('it sends on the pictures of a frame', async () => {
  const ctx = setupTest([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'A fern.' }], stopReason: 'end_turn' }),
  ]);

  await ctx.sendFrame(ctx.requestFrame(1, [{ mediaType: 'image/png', data: 'QQ==' }]));
  await ctx.close();

  await ctx.run;

  expect(ctx.requests[0]?.body).toContain('"media_type":"image/png","data":"QQ=="');
});

test('it stops at a frame whose picture is of a type that no model takes', async () => {
  const ctx = setupTest([]);

  await ctx.sendFrame(ctx.requestFrame(1, [{ mediaType: 'image/svg+xml', data: 'QQ==' }]));

  await expect(ctx.run).rejects.toThrow("the host sent a frame the guest can't read");
});
