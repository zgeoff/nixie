import { expect, test } from 'bun:test';
import type { FaultPointArrival, ScriptedReply } from '@heynixie/testing';
import { waitFor } from '@zgeoff/testing';
import { runKeptReplyKill } from './run-kept-reply-kill';

function setupTest() {
  const calls: unknown[] = [];
  const queued: ScriptedReply[] = [];
  const arrival = Promise.withResolvers<FaultPointArrival>();

  const server = {
    request: (operation: 'arm', args: unknown) => {
      calls.push([operation, args]);

      return Promise.resolve(null);
    },
    waitForArrival: (point: string, workID?: string) => {
      calls.push(['waitForArrival', point, workID]);

      return arrival.promise;
    },
    kill: () => {
      calls.push(['kill']);

      return Promise.resolve(null);
    },
  };

  return {
    calls,
    queued,
    arrive: () => {
      arrival.resolve({
        arrivalID: 1,
        point: 'loop.message.stored',
        work: { kind: 'task', id: 'conversation' },
      });
    },
    exit: () => {
      arrival.reject(new Error('nixie exited'));
    },
    run: () =>
      runKeptReplyKill(
        {
          model: {
            addReplies: (...replies) => {
              queued.push(...replies);
            },
          },
          readServer: () => server,
          isLoopOn: true,
        },
        { text: 'The kettle is on.', closing: 'Tea in 4 minutes.' },
      ),
  };
}

test('it arms the conversation step and queues the kept answer and the closing reply', async () => {
  const ctx = setupTest();

  const replies = await ctx.run();

  expect({ replies, calls: ctx.calls, queued: ctx.queued }).toStrictEqual({
    replies: 2,
    calls: [
      ['arm', { point: 'loop.message.stored', kind: 'task', workID: 'conversation', times: 1 }],
      ['waitForArrival', 'loop.message.stored', 'conversation'],
    ],
    queued: [
      { text: 'The kettle is on.', toolUse: { name: 'time.now', input: {} } },
      { text: 'Tea in 4 minutes.' },
    ],
  });
});

test('it kills nixie once the step arrives at the stored answer', async () => {
  const ctx = setupTest();

  await ctx.run();

  ctx.arrive();

  await waitFor(() => {
    expect(ctx.calls.at(-1)).toStrictEqual(['kill']);
  });
});

test('it kills nothing when nixie exits before the step stores the answer', async () => {
  const ctx = setupTest();

  await ctx.run();

  ctx.exit();

  await Promise.resolve();
  await Promise.resolve();

  expect(ctx.calls).not.toContainEqual(['kill']);
});

test('it refuses a harness that runs no loop harness', () => {
  expect(
    runKeptReplyKill(
      {
        model: { addReplies: () => {} },
        readServer: () => {
          throw new Error('the refusal reads no server');
        },
        isLoopOn: false,
      },
      { text: 'The kettle is on.', closing: 'Tea in 4 minutes.' },
    ),
  ).rejects.toThrow(/NIXIE_VERIFY_LOOP=1/u);
});
