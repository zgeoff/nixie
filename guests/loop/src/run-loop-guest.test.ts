import { expect, test } from 'bun:test';
import { waitForCondition } from '@heynixie/testing';
import { brokerPlaceholder, encodeFrame, makeFrameDecoder } from '@heynixie/wire/guest';
import type { LoopGuestFrame, ModelAnswer } from '@heynixie/wire/loop';
import { loopGuestFrameSchema } from '@heynixie/wire/loop';
import { runLoopGuest } from './run-loop-guest';
import { buildMockModelAnswer } from './test-utils/build-mock-model-answer';
import { buildMockRequestFrame } from './test-utils/build-mock-request-frame';
import type { ModelAdapter } from './types';

function setupTest() {
  const input = new TransformStream<Uint8Array, Uint8Array>();

  const inputWriter = input.writable.getWriter();
  const frames: LoopGuestFrame[] = [];
  const decode = makeFrameDecoder(1 << 24);

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  return {
    frames,
    sendFrame: (frame: unknown) => {
      const bytes = encoder.encode(JSON.stringify(frame));

      return inputWriter.write(encodeFrame(bytes));
    },
    endInput: () => inputWriter.close(),
    runGuest: (adapter: ModelAdapter) =>
      runLoopGuest({
        input: input.readable,
        write: (bytes) => {
          for (const message of decode(bytes)) {
            const frame: unknown = JSON.parse(decoder.decode(message));

            frames.push(loopGuestFrameSchema.parse(frame));
          }

          return Promise.resolve();
        },
        pickAdapter: () => adapter,
      }),
  };
}

test('it answers a request with one frame that holds the same request', async () => {
  const ctx = setupTest();
  const running = ctx.runGuest({ request: () => Promise.resolve(buildMockModelAnswer('Kale.')) });

  await ctx.sendFrame(buildMockRequestFrame({ request: 31 }));
  await ctx.endInput();

  await running;

  expect(ctx.frames).toStrictEqual([{ request: 31, ...buildMockModelAnswer('Kale.') }]);
});

test('it answers a second request while the first is still open', async () => {
  const ctx = setupTest();
  const first = Promise.withResolvers<ModelAnswer>();

  const running = ctx.runGuest({
    request: (input) =>
      input.cacheKey === 'first' ? first.promise : Promise.resolve(buildMockModelAnswer('Second.')),
  });

  await ctx.sendFrame(buildMockRequestFrame({ request: 1, input: { cacheKey: 'first' } }));
  await ctx.sendFrame(buildMockRequestFrame({ request: 2, input: { cacheKey: 'second' } }));

  await waitForCondition(() => ctx.frames.length === 1);

  first.resolve(buildMockModelAnswer('First.'));

  await ctx.endInput();

  await running;

  expect(ctx.frames).toStrictEqual([
    { request: 2, ...buildMockModelAnswer('Second.') },
    { request: 1, ...buildMockModelAnswer('First.') },
  ]);
});

test('it answers an aborted request as failed with the error aborted', async () => {
  const ctx = setupTest();

  const running = ctx.runGuest({
    request: (_input, _profile, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          reject(new Error('the request was aborted'));
        });
      }),
  });

  await ctx.sendFrame(buildMockRequestFrame({ request: 5 }));
  await ctx.sendFrame({ type: 'abort', request: 5 });
  await ctx.endInput();

  await running;

  expect(ctx.frames).toStrictEqual([
    { request: 5, type: 'failed', error: 'aborted', detail: 'Error: the request was aborted' },
  ]);
});

test('it answers an aborted request as failed with aborted when its adapter answers anyway', async () => {
  const ctx = setupTest();

  const running = ctx.runGuest({
    request: (_input, _profile, signal) =>
      new Promise((resolve) => {
        signal.addEventListener('abort', () => {
          resolve({ type: 'failed', error: 'model_not_found', detail: 'no model kale-1' });
        });
      }),
  });

  await ctx.sendFrame(buildMockRequestFrame({ request: 8 }));
  await ctx.sendFrame({ type: 'abort', request: 8 });
  await ctx.endInput();

  await running;

  expect(ctx.frames).toStrictEqual([
    { request: 8, type: 'failed', error: 'aborted', detail: 'no model kale-1' },
  ]);
});

test('it keeps the usage of an answer that ends after its abort', async () => {
  const ctx = setupTest();

  const running = ctx.runGuest({
    request: (_input, _profile, signal) =>
      new Promise((resolve) => {
        signal.addEventListener('abort', () => {
          resolve(buildMockModelAnswer('Kale.'));
        });
      }),
  });

  await ctx.sendFrame(buildMockRequestFrame({ request: 12 }));
  await ctx.sendFrame({ type: 'abort', request: 12 });
  await ctx.endInput();

  await running;

  expect(ctx.frames).toStrictEqual([
    {
      request: 12,
      type: 'failed',
      error: 'aborted',
      detail: 'the host aborted the request',
      usage: {
        uncachedInputTokens: 40,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 9,
      },
    },
  ]);
});

test('it answers a request whose adapter throws as failed with the error guest', async () => {
  const ctx = setupTest();

  const running = ctx.runGuest({
    request: () => Promise.reject(new Error('the adapter broke')),
  });

  await ctx.sendFrame(buildMockRequestFrame({ request: 9 }));
  await ctx.endInput();

  await running;

  expect(ctx.frames).toStrictEqual([
    { request: 9, type: 'failed', error: 'guest', detail: 'Error: the adapter broke' },
  ]);
});

test('it passes the output schema of a check to the adapter', async () => {
  const ctx = setupTest();
  const outputs: unknown[] = [];

  const running = ctx.runGuest({
    request: (_input, _profile, _signal, output) => {
      outputs.push(output);

      return Promise.resolve(buildMockModelAnswer('{}'));
    },
  });

  await ctx.sendFrame(buildMockRequestFrame({ output: { type: 'object' } }));
  await ctx.endInput();

  await running;

  expect(outputs).toStrictEqual([{ type: 'object' }]);
});

test('it rejects a frame that fails its schema and aborts the open requests', async () => {
  const ctx = setupTest();
  const aborted: boolean[] = [];

  const running = ctx.runGuest({
    request: (_input, _profile, signal) =>
      new Promise((resolve) => {
        signal.addEventListener('abort', () => {
          aborted.push(true);

          resolve(buildMockModelAnswer('Late.'));
        });
      }),
  });

  await ctx.sendFrame(buildMockRequestFrame({ request: 3 }));
  await ctx.sendFrame({ type: 'request', request: 4 });

  await expect(running).toReject();

  expect(aborted).toStrictEqual([true]);
});

test('it rejects when an answer fails to write', async () => {
  const input = new TransformStream<Uint8Array, Uint8Array>();

  const inputWriter = input.writable.getWriter();

  const bytes = new TextEncoder().encode(JSON.stringify(buildMockRequestFrame({ request: 2 })));

  const running = runLoopGuest({
    input: input.readable,
    write: () => Promise.reject(new Error('stdout closed')),
    pickAdapter: () => ({ request: () => Promise.resolve(buildMockModelAnswer('Kale.')) }),
  });

  await inputWriter.write(encodeFrame(bytes));
  await inputWriter.close();

  await expect(running).rejects.toThrowWithMessage(Error, /stdout closed/u);
});

test('it stops reading, aborts the open request and writes nothing more on the first failed write', async () => {
  const input = new TransformStream<Uint8Array, Uint8Array>();

  const inputWriter = input.writable.getWriter();

  const encoder = new TextEncoder();

  const requested: string[] = [];
  const aborted: string[] = [];
  let writes = 0;

  const running = runLoopGuest({
    input: input.readable,
    write: () => {
      writes += 1;

      return Promise.reject(new Error('stdout closed'));
    },
    pickAdapter: () => ({
      request: (frameInput, _profile, signal) => {
        requested.push(frameInput.cacheKey);

        if (frameInput.cacheKey !== 'held') {
          return Promise.resolve(buildMockModelAnswer('Kale.'));
        }

        return new Promise((resolve) => {
          signal.addEventListener('abort', () => {
            aborted.push(frameInput.cacheKey);

            resolve(buildMockModelAnswer('Late.'));
          });
        });
      },
    }),
  });

  const sendFrame = (frame: unknown) => {
    const bytes = encoder.encode(JSON.stringify(frame));

    return inputWriter.write(encodeFrame(bytes));
  };

  await sendFrame(buildMockRequestFrame({ request: 1, input: { cacheKey: 'held' } }));
  await sendFrame(buildMockRequestFrame({ request: 2, input: { cacheKey: 'answered' } }));

  await Promise.allSettled([running]);

  await sendFrame(buildMockRequestFrame({ request: 3, input: { cacheKey: 'after' } }));

  await Promise.allSettled([inputWriter.closed]);

  expect({
    result: await Promise.allSettled([running]),
    requested,
    aborted,
    writes,
  }).toStrictEqual({
    result: [{ status: 'rejected', reason: new Error('stdout closed') }],
    requested: ['held', 'answered'],
    aborted: ['held'],
    writes: 1,
  });
});

test.each([
  {
    name: 'a failure detail that echoes the API key stand-in',
    answer: {
      type: 'failed' as const,
      error: 'auth' as const,
      detail: `bad key ${brokerPlaceholder}`,
    },
  },
  {
    name: 'answer text that holds the Claude plan stand-in',
    answer: buildMockModelAnswer(`Your token is sk-ant-oat-${brokerPlaceholder}.`),
  },
])('it writes a fixed failure in place of $name', async (row) => {
  const ctx = setupTest();
  const running = ctx.runGuest({ request: () => Promise.resolve(row.answer) });

  await ctx.sendFrame(buildMockRequestFrame({ request: 14 }));
  await ctx.endInput();

  await running;

  expect(ctx.frames).toStrictEqual([
    {
      request: 14,
      type: 'failed',
      error: 'guest',
      detail: 'the guest held back an answer that holds the stand-in credential',
    },
  ]);
});

test('it writes a fixed failure in place of an answer that fails the wire schema', async () => {
  const ctx = setupTest();

  const running = ctx.runGuest({
    request: () =>
      Promise.resolve({
        type: 'failed',
        error: 'unknown',
        detail: 'Overloaded',
        usage: {
          uncachedInputTokens: 40,
          cacheReadTokens: 0,
          cacheWrite5mTokens: 0,
          cacheWrite1hTokens: 0,
          outputTokens: -1,
        },
      }),
  });

  await ctx.sendFrame(buildMockRequestFrame({ request: 15 }));
  await ctx.endInput();

  await running;

  expect(ctx.frames).toStrictEqual([
    {
      request: 15,
      type: 'failed',
      error: 'guest',
      detail: 'the guest built an answer that fails the wire schema',
    },
  ]);
});

test('it lets go of an answered request while it waits for the next frame', async () => {
  const ctx = setupTest();
  const inputs: WeakRef<object>[] = [];

  // Each successful deref() keeps the input alive for the rest of that job.
  let collected = false;

  const registry = new FinalizationRegistry(() => {
    collected = true;
  });

  const running = ctx.runGuest({
    request: (frameInput) => {
      inputs.push(new WeakRef(frameInput));
      registry.register(frameInput, null);

      return Promise.resolve(buildMockModelAnswer('Kale.'));
    },
  });

  await ctx.sendFrame(buildMockRequestFrame({ request: 16 }));

  await waitForCondition(() => ctx.frames.length === 1);

  await waitForCondition(() => {
    Bun.gc(true);

    return collected;
  });

  expect(inputs.map((input) => input.deref())).toStrictEqual([undefined]);

  await ctx.endInput();

  await running;
});

test('it rejects a request that reuses the number of an open request', async () => {
  const ctx = setupTest();
  const running = ctx.runGuest({ request: () => new Promise<ModelAnswer>(() => {}) });

  await ctx.sendFrame(buildMockRequestFrame({ request: 6 }));
  await ctx.sendFrame(buildMockRequestFrame({ request: 6 }));

  await expect(running).rejects.toThrowWithMessage(Error, /request 6 while it is open/u);
});
