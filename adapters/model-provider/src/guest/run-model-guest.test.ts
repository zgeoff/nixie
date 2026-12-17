import { expect, test } from 'bun:test';
import { CREDENTIAL_STAND_IN } from '@heynixie/wire';
import type { GuestFrame, HostFrame } from '../protocol/types.ts';
import { buildMessagesStream } from '../test-utils/build-messages-stream.ts';
import { buildScriptedFetch } from '../test-utils/build-scripted-fetch.ts';
import type { ScriptedAnswer } from '../test-utils/build-scripted-fetch.ts';
import type { ProviderProfile } from '../types.ts';
import { runModelGuest } from './run-model-guest.ts';

function setupTest(answers: readonly ScriptedAnswer[]) {
  const scripted = buildScriptedFetch(answers);
  const written: GuestFrame[] = [];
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

  const requestFrame = (request: number): HostFrame => ({
    type: 'request',
    request,
    profile,
    body: {
      cacheKey: 'thread-garden',
      system: '',
      tools: [],
      messages: [{ role: 'user', text: 'Plant?' }],
    },
  });

  const run = runModelGuest({
    frames,
    write: (frame) => {
      written.push(frame);
      firstWrite.resolve();

      return Promise.resolve();
    },
    send: scripted.send,
  });

  const sendFrame = async (frame: unknown): Promise<void> => {
    const controller = await input.promise;

    controller.enqueue(frame);
  };

  const close = async (): Promise<void> => {
    const controller = await input.promise;

    controller.close();
  };

  return { written, firstWrite: firstWrite.promise, requestFrame, sendFrame, close, run };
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

test('it holds back an answer that would carry the stand-in out of the guest', async () => {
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
  }).toMatchObject({
    frames: [
      {
        request: 4,
        kind: 'failed',
        detail: 'the guest held back an answer that holds the stand-in credential',
      },
    ],
    leaked: false,
  });
});

test('it rejects a host frame it cannot read, so the guest exits', async () => {
  const ctx = setupTest([]);

  await ctx.sendFrame({ type: 'request', request: 5, profile: { api: 'gemini' } });

  const error = await ctx.run.catch(String);

  expect(error).toContain("the host sent a frame the guest can't read");
});
