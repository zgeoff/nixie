import { expect, test } from 'bun:test';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { NoAnswerError } from './no-answer-error.ts';
import { runWithinLimit } from './run-within-limit.ts';

function setupTest() {
  const timer = buildStubTimer();
  const signals: AbortSignal[] = [];

  return {
    timer,
    signals,
    run: (answer: Promise<string>, limitMs?: number) =>
      runWithinLimit(
        timer,
        { operation: 'garden.water', ...(limitMs === undefined ? {} : { limitMs }) },
        (signal) => {
          signals.push(signal);

          return answer;
        },
      ),
  };
}

test('it answers what the request answered, and leaves no timer', async () => {
  const ctx = setupTest();

  const answer = await ctx.run(Promise.resolve('a fern'));

  expect({ answer, timers: ctx.timer.countPending() }).toStrictEqual({
    answer: 'a fern',
    timers: 0,
  });
});

test.each([
  { name: 'a minute', limitMs: undefined, passedMs: 60_000 },
  { name: 'the limit it was given', limitMs: 1000, passedMs: 1000 },
])('it throws that no answer came, and aborts the request, after $name', async (row) => {
  const ctx = setupTest();
  const gate = Promise.withResolvers<string>();
  const answered = ctx.run(gate.promise, row.limitMs);

  ctx.timer.advance(row.passedMs - 1);

  const abortedBefore = ctx.signals.map((signal) => signal.aborted);

  ctx.timer.advance(1);

  await expect(answered).rejects.toThrowWithMessage(NoAnswerError, 'garden.water got no answer');

  expect({
    before: abortedBefore,
    after: ctx.signals.map((signal) => signal.aborted),
  }).toStrictEqual({ before: [false], after: [true] });
});

test('it throws what the request threw, and leaves no timer', async () => {
  const ctx = setupTest();
  const answered = ctx.run(Promise.reject(new Error('refused')));

  await expect(answered).rejects.toThrowWithMessage(Error, 'refused');

  expect(ctx.timer.countPending()).toBe(0);
});
