import { expect, test } from 'bun:test';
import { once } from 'node:events';
import {
  decodeTurnFrame,
  encodeHostFrame,
  guestFrameSchema,
  harnessCapabilities,
} from '@heynixie/wire/guest';
import { buildMockSummarizeFrame, buildMockTurnFrame } from '@heynixie/wire/test-utils';
import invariant from 'tiny-invariant';
import { startStubGuest } from './start-stub-guest';

function setupTest() {
  const purges: string[] = [];

  const stream = startStubGuest({
    onTurn: (_turn, guest) => {
      guest.emit?.([{ type: 'failed', reason: 'error', detail: 'queued' }]);

      return new Promise(() => {});
    },
    onSummary: () => [],
    onPurge: () => {
      purges.push('purged');

      return [];
    },
  });

  return { stream, purges };
}

test('it ends on a stop while a script never settles', async () => {
  const stream = startStubGuest({
    onTurn: () => [],
    onSummary: () => new Promise(() => {}),
    onPurge: () => [],
  });

  await stream.send(encodeHostFrame(harnessCapabilities['agent-sdk'], buildMockSummarizeFrame()));

  const exited = await stream.stop();
  const messages = await Array.fromAsync(stream.messages);

  expect(exited).toMatchObject({ code: null, signal: 'SIGTERM' });
  expect(messages).toStrictEqual([]);
});

test('it sends the frames a script returns, then exits with code 0', async () => {
  const stream = startStubGuest({
    onTurn: () => [],
    onSummary: () => [{ type: 'failed', reason: 'error', detail: 'no session' }],
    onPurge: () => [],
  });

  await stream.send(encodeHostFrame(harnessCapabilities['agent-sdk'], buildMockSummarizeFrame()));

  const messages = await Array.fromAsync(stream.messages);
  const exited = await stream.exit;

  expect(messages).toHaveLength(1);
  expect(exited).toMatchObject({ code: 0, signal: null });
});

test('it aborts the script guest interrupt signal on an interrupt frame', async () => {
  const stream = startStubGuest({
    onTurn: async (_turn, guest) => {
      invariant(guest.interrupt);

      await once(guest.interrupt, 'abort');

      return [{ type: 'failed', reason: 'error', detail: 'interrupted' }];
    },
    onSummary: () => [],
    onPurge: () => [],
  });

  await stream.send(encodeHostFrame(harnessCapabilities['agent-sdk'], buildMockTurnFrame()));
  await stream.send(encodeHostFrame(harnessCapabilities['agent-sdk'], { type: 'interrupt' }));

  const messages = await Array.fromAsync(stream.messages);

  expect(messages.map((message) => decodeTurnFrame(guestFrameSchema, message))).toStrictEqual([
    { type: 'failed', reason: 'error', detail: 'interrupted' },
  ]);
});

test('it answers a frame it cannot decode with a failed frame, then exits 0, as the guest does', async () => {
  const ctx = setupTest();

  await ctx.stream.send(new TextEncoder().encode('{"op":"close","tab":"t1"}'));

  const messages = await Array.fromAsync(ctx.stream.messages);
  const exited = await ctx.stream.exit;

  expect(messages.map((message) => decodeTurnFrame(guestFrameSchema, message))).toStrictEqual([
    { type: 'failed', reason: 'error', detail: expect.stringContaining('discriminator') },
  ]);

  expect(exited).toMatchObject({ code: 0, signal: null });
});

test('it exits on a frame it cannot decode while output waits for a reader, and runs no later frame', async () => {
  const ctx = setupTest();

  await ctx.stream.send(encodeHostFrame(harnessCapabilities['agent-sdk'], buildMockTurnFrame()));
  await ctx.stream.send(new TextEncoder().encode('{"op":"close","tab":"t1"}'));

  const exited = await ctx.stream.exit;

  await ctx.stream.send(new TextEncoder().encode('{"type":"purge"}'));

  expect(exited).toMatchObject({ code: 0, signal: null });
  expect(ctx.purges).toStrictEqual([]);
});

test('it stops with its exit after a frame it cannot decode, with no reader of its output', async () => {
  const ctx = setupTest();

  await ctx.stream.send(encodeHostFrame(harnessCapabilities['agent-sdk'], buildMockTurnFrame()));
  await ctx.stream.send(new TextEncoder().encode('{"op":"close","tab":"t1"}'));

  const settled = await ctx.stream.stop();

  expect(settled).toMatchObject({ code: 0, signal: null });
});
