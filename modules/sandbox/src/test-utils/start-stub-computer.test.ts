import { expect, test } from 'bun:test';
import { computerReplySchema, encodeComputerMessage } from '@heynixie/wire/computer';
import { startStubComputer } from './start-stub-computer';

function setupTest() {
  const stream = startStubComputer((request) => ({
    kind: 'failed',
    ok: false,
    reason: 'failed',
    message: `no ${request.op}`,
  }));

  return { stream };
}

test('it answers each valid computer request with the reply of its answer', async () => {
  const ctx = setupTest();

  await ctx.stream.send(encodeComputerMessage({ op: 'close', tab: 't1' }));
  await ctx.stream.send(encodeComputerMessage({ op: 'close', tab: 't2' }));
  await ctx.stream.stop();

  const messages = await Array.fromAsync(ctx.stream.messages);

  const replies = messages.map((message) =>
    computerReplySchema.parse(JSON.parse(new TextDecoder().decode(message))),
  );

  expect(replies).toStrictEqual([
    { kind: 'failed', ok: false, reason: 'failed', message: 'no close' },
    { kind: 'failed', ok: false, reason: 'failed', message: 'no close' },
  ]);
});

test('it exits with SIGTERM on a stop', async () => {
  const ctx = setupTest();

  const exited = await ctx.stream.stop();

  expect(exited).toMatchObject({ code: null, signal: 'SIGTERM' });
});
