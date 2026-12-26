import { expect, test } from 'bun:test';
import { tmpdir } from 'node:os';
import type { RuntimeSpec } from '@heynixie/sandbox';
import { startProcessSandboxes } from '@heynixie/sandbox/test-utils';
import invariant from 'tiny-invariant';
import { createTestStack } from './create-test-stack.ts';
import { setupProcessSandboxes } from './setup-process-sandboxes.ts';

function setupTest() {
  const spec: RuntimeSpec = {
    image: 'unused',
    limits: { vcpus: 1, memoryMiB: 512, diskMiB: 1024 },
    network: 'none',
  };

  const stack = createTestStack();

  return { id: crypto.randomUUID(), spec, stack, sandboxes: setupProcessSandboxes(stack) };
}

test('it runs a script copied in before a sleep, whose requests reach the answer and nothing else', async () => {
  const ctx = setupTest();
  const asked: string[] = [];

  const answer = async (request: Request) => {
    asked.push(`${new URL(request.url).pathname} ${await request.text()}`);

    return new Response('from the answer');
  };

  // each message is a frame: its length in 4 bytes, then its text
  const script = `
    for (const url of ['http://127.0.0.1:8901/route', 'http://127.0.0.1:8902/elsewhere']) {
      const text = await fetch(url, { method: 'POST', body: 'peas' }).then((response) => response.text(), (error) => error.message);
      const length = Buffer.alloc(4);
      length.writeUInt32BE(Buffer.byteLength(text));
      process.stdout.write(Buffer.concat([length, Buffer.from(text)]));
    }
  `;

  const made = await ctx.sandboxes.create(ctx.id, ctx.spec, answer);

  await made.copyIn([{ path: '/tmp/ask.js', content: new TextEncoder().encode(script) }]);
  await ctx.sandboxes.sleep(ctx.id);

  const later = startProcessSandboxes(tmpdir());

  const guest = await later.open(ctx.id, ctx.spec, answer);

  invariant(guest !== null, 'the folder outlives the runtime that made it');

  const stream = await guest.spawn({
    argv: ['bun', '/tmp/ask.js'],
    env: { PATH: '/usr/bin:/bin' },
    maxMessageBytes: 1024,
  });

  const messages = await Array.fromAsync(stream.messages, (bytes) =>
    new TextDecoder().decode(bytes),
  );

  await later.sleep(ctx.id);

  expect({ messages, asked }).toStrictEqual({
    messages: ['from the answer', 'the sandbox has no route to http://127.0.0.1:8902/elsewhere'],
    asked: ['/route peas'],
  });
});

test('it ends the processes of a sandbox with SIGTERM and holds it no more once it is destroyed', async () => {
  const ctx = setupTest();

  const guest = await ctx.sandboxes.create(ctx.id, ctx.spec, null);

  const stream = await guest.spawn({
    argv: ['sleep', '60'],
    env: { PATH: '/usr/bin:/bin' },
    maxMessageBytes: 1024,
  });

  await ctx.sandboxes.destroy(ctx.id);

  const exit = await stream.exit;
  const opened = await ctx.sandboxes.open(ctx.id, ctx.spec, null);

  expect({ signal: exit.signal, opened }).toStrictEqual({ signal: 'SIGTERM', opened: null });
});

test('it keeps a later guest until the host stops and removes it even if the stop fails', async () => {
  const ctx = setupTest();

  const failure = new Error('the host failed to stop');

  let sawGuest = false;

  ctx.stack.defer(async () => {
    sawGuest = (await ctx.sandboxes.open(ctx.id, ctx.spec, null)) !== null;
    throw failure;
  });

  await ctx.sandboxes.create(ctx.id, ctx.spec, null);

  await expect(ctx.stack.disposeAsync()).rejects.toBe(failure);

  const remaining = await ctx.sandboxes.open(ctx.id, ctx.spec, null);

  expect({ sawGuest, remaining }).toStrictEqual({ sawGuest: true, remaining: null });
});
