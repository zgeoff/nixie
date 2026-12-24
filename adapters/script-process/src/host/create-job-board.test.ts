import { expect, test } from 'bun:test';
import type { Next } from '@heynixie/script-replay';
import { createFakeClock } from '@zgeoff/testing/clock';
import { createJobBoard } from './create-job-board.ts';

function setupTest() {
  const clock = createFakeClock();
  const board = createJobBoard(clock);

  const live = new AbortController().signal;

  return {
    clock,
    board,
    live,
    returned: (value: string): Next => ({ kind: 'ended', end: { kind: 'returned', value } }),
    run: (code: string, signal: AbortSignal = live) =>
      board.run(
        { script: { code, functions: [], startedAtMs: 0, zone: 'UTC', seed: '' }, heard: [] },
        signal,
      ),
  };
}

test('it gives each replay to one request and settles it with the answer', async () => {
  const ctx = setupTest();

  ctx.board.open('first');

  const early = ctx.board.take('first', ctx.live);
  const replays = [ctx.run('return 1'), ctx.run('return 2')];
  const jobs = [await early, await ctx.board.take('first', ctx.live)];

  for (const job of jobs) {
    ctx.board.end('first', { jobID: job?.jobID ?? '', next: ctx.returned(job?.script.code ?? '') });
  }

  const nexts = await Promise.all(replays);

  expect(nexts).toStrictEqual([ctx.returned('return 1'), ctx.returned('return 2')]);
});

test('it takes one answer for a replay, and none from an opening that does not have it', async () => {
  const ctx = setupTest();

  ctx.board.open('first');

  const replay = ctx.run('return 1');

  const job = await ctx.board.take('first', ctx.live);

  const jobID = job?.jobID ?? '';

  ctx.board.end('other', { jobID, next: ctx.returned('forged') });
  ctx.board.end('first', { jobID, next: ctx.returned('true') });
  ctx.board.end('first', { jobID, next: ctx.returned('late') });

  const next = await replay;

  expect(next).toStrictEqual(ctx.returned('true'));
});

test('it gives what an earlier opening had to the next, with its time started again', async () => {
  const ctx = setupTest();

  ctx.board.open('first');

  const replay = ctx.run('return 1');

  await ctx.board.take('first', ctx.live);

  const waiting = ctx.board.take('first', ctx.live);

  ctx.clock.advance(2900);
  ctx.board.open('second');

  const job = await ctx.board.take('second', ctx.live);

  ctx.clock.advance(2900);
  ctx.board.end('second', { jobID: job?.jobID ?? '', next: ctx.returned('second') });

  expect({ replay: await replay, left: await waiting }).toStrictEqual({
    replay: ctx.returned('second'),
    left: null,
  });
});

test('it says that nothing answers once a replay had no answer for 3 seconds', async () => {
  const ctx = setupTest();

  ctx.board.open('first');

  const replay = ctx.run('return 1');

  ctx.clock.advance(3000);

  const next = await replay;

  expect(next).toStrictEqual({ kind: 'broke', isSilent: true });
});

test('it drops a replay whose signal aborts, and gives it to nobody', async () => {
  const ctx = setupTest();

  const stop = new AbortController();

  ctx.board.open('first');

  const replay = ctx.run('return 1', stop.signal);

  stop.abort(new Error('the step ended'));

  await expect(replay).rejects.toThrowWithMessage(Error, 'the step ended');

  const over = new AbortController();

  const taking = ctx.board.take('first', over.signal);

  over.abort();

  const taken = await taking;

  expect(taken).toBeNull();
});
