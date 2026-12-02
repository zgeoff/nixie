import { expect, test } from 'bun:test';
import { waitForModelInput } from './wait-for-model-input';

function setupTest() {
  const state = { nowMs: 0, reads: 0 };

  const clock = {
    nowMs: () => state.nowMs,
    sleep: (durationMs: number) => {
      state.nowMs += durationMs;

      return Promise.resolve();
    },
  };

  return { state, clock };
}

test('#waitForModelInput returns the input once it holds the text', async () => {
  const ctx = setupTest();
  const texts = ['null', '{"exitCode":0}'];

  const input = await waitForModelInput(
    () => Promise.resolve({ text: texts.shift() ?? '' }),
    { contains: 'exitCode' },
    ctx.clock,
  );

  expect(input).toStrictEqual({ text: '{"exitCode":0}' });
});

test('#waitForModelInput fails with check-failed when the text never comes', () => {
  const ctx = setupTest();

  const result = waitForModelInput(
    () => Promise.resolve({ text: 'null' }),
    { contains: 'exitCode', waitMs: 1 },
    ctx.clock,
  );

  expect(result).rejects.toMatchObject({ code: 'check-failed' });
});

test('#waitForModelInput fails without the text in --lacks or the input in its message or data', async () => {
  const ctx = setupTest();

  const result = waitForModelInput(
    () => Promise.resolve({ text: '[L1] https://library.test/reset?token=abc' }),
    { contains: '[L1]', lacks: 'token=', waitMs: 1 },
    ctx.clock,
  );

  const [settled] = await Promise.allSettled([result]);

  expect(settled).toStrictEqual({
    status: 'rejected',
    reason: expect.objectContaining({
      code: 'check-failed',
      message: "the model's last message holds the text in --lacks at character 32 of 41",
      data: undefined,
    }),
  });
});

test('#waitForModelInput refuses a match that arrives after the wait', () => {
  const ctx = setupTest();

  const result = waitForModelInput(
    () => {
      ctx.state.nowMs += 500;

      return Promise.resolve({ text: '{"exitCode":0}' });
    },
    { contains: 'exitCode', waitMs: 10 },
    ctx.clock,
  );

  expect(result).rejects.toMatchObject({
    code: 'check-failed',
    message: 'the match came 490 ms after the 10 ms wait ran out',
  });
});

test('#waitForModelInput never sleeps past the wait', async () => {
  const ctx = setupTest();

  const result = waitForModelInput(
    () => {
      ctx.state.reads += 1;

      return Promise.resolve({ text: 'null' });
    },
    { contains: 'exitCode', waitMs: 50 },
    ctx.clock,
  );

  await Promise.allSettled([result]);

  expect(ctx.state).toStrictEqual({ nowMs: 50, reads: 2 });
});
