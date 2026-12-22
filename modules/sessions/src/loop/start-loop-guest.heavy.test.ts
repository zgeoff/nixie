import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProcessSandboxAdapter } from '@heynixie/sandbox';
import {
  buildMockGrantSpec,
  buildMockSandboxSpec,
  setupTestRecorder,
} from '@heynixie/sandbox/test-utils';
import { startLoopGuest } from './start-loop-guest';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const recorder = await setupTestRecorder();
  const rootDir = await mkdtemp(join(tmpdir(), 'nixie-loop-guest-'));

  stack.defer(() => rm(rootDir, { recursive: true, force: true }));

  // A guest that answers each abort frame with a failure, whose detail for request 4 names what it
  // read from its environment. Request 7 gets a frame of no known type, request 8 ends the process,
  // and request 9 gets no answer.
  const guestScript = `
const reply = (frame) => {
  const body = new TextEncoder().encode(JSON.stringify(frame));
  const out = new Uint8Array(4 + body.byteLength);
  new DataView(out.buffer).setUint32(0, body.byteLength);
  out.set(body, 4);
  process.stdout.write(out);
};
let buffer = new Uint8Array(0);
for await (const chunk of Bun.stdin.stream()) {
  const joined = new Uint8Array(buffer.byteLength + chunk.byteLength);
  joined.set(buffer);
  joined.set(chunk, buffer.byteLength);
  buffer = joined;
  while (buffer.byteLength >= 4) {
    const length = new DataView(buffer.buffer, buffer.byteOffset).getUint32(0);
    if (buffer.byteLength < 4 + length) break;
    const frame = JSON.parse(new TextDecoder().decode(buffer.slice(4, 4 + length)));
    buffer = buffer.slice(4 + length);
    if (frame.request === 7) reply({ request: 7, type: 'unexpected' });
    else if (frame.request === 8) process.exit(0);
    else if (frame.request !== 9) reply({
      request: frame.request,
      type: 'failed',
      error: 'guest',
      detail: frame.request === 4 ? JSON.stringify({
        marker: process.env.NIXIE_LOOP_GUEST ?? null,
        proxy: process.env.NODE_USE_ENV_PROXY ?? null,
        sandboxHeaders: process.env.OPENAI_CUSTOM_HEADERS ?? null,
        commandLog: process.env.ANTHROPIC_LOG ?? null,
      }) : 'answered',
    });
  }
}
`;

  const adapter = createProcessSandboxAdapter({
    recorder: recorder.recorder,
    rootDir,
    toolTarget: () => ({ path: join(rootDir, 'tools.sock') }),
  });

  // a sandbox whose grant sets a variable that adds a header to each OpenAI SDK request
  const sandbox = await adapter.create(
    buildMockSandboxSpec({
      grants: [buildMockGrantSpec({ env: { OPENAI_CUSTOM_HEADERS: 'x-planted: 1' } })],
    }),
  );

  stack.defer(() => sandbox.destroy());

  return {
    startGuest: () =>
      startLoopGuest(sandbox, {
        argv: [process.execPath, '-e', guestScript],
        env: { NODE_USE_ENV_PROXY: '1', ANTHROPIC_LOG: 'debug' },
      }),
  };
}

test("it starts the guest with only its listed variables, so neither a sandbox's grant nor the command adds one the SDKs read", async () => {
  const ctx = await setupTest();
  const guest = await ctx.startGuest();

  onTestFinished(() => guest.stop());

  const frames = guest.frames[Symbol.asyncIterator]();

  await guest.send({ type: 'abort', request: 4 });

  const answered = await frames.next();

  expect(answered).toStrictEqual({
    done: false,
    value: {
      request: 4,
      type: 'failed',
      error: 'guest',
      detail: JSON.stringify({
        marker: '1',
        proxy: '1',
        sandboxHeaders: null,
        commandLog: null,
      }),
    },
  });
});

test('it sends frames to the guest and reads the frames it sends back', async () => {
  const ctx = await setupTest();
  const guest = await ctx.startGuest();

  onTestFinished(() => guest.stop());

  const frames = guest.frames[Symbol.asyncIterator]();

  await guest.send({ type: 'abort', request: 3 });

  const answered = await frames.next();

  expect(answered).toStrictEqual({
    done: false,
    value: { request: 3, type: 'failed', error: 'guest', detail: 'answered' },
  });
});

test('it rejects the read of a frame that fails its schema', async () => {
  const ctx = await setupTest();
  const guest = await ctx.startGuest();

  onTestFinished(() => guest.stop());

  const frames = guest.frames[Symbol.asyncIterator]();

  await guest.send({ type: 'abort', request: 7 });

  await expect(frames.next()).rejects.toThrow('the guest sent a frame that fails its schema');
});

test('it ends the frames when the guest process exits', async () => {
  const ctx = await setupTest();
  const guest = await ctx.startGuest();

  onTestFinished(() => guest.stop());

  const frames = guest.frames[Symbol.asyncIterator]();

  await guest.send({ type: 'abort', request: 8 });

  const ended = await frames.next();

  expect(ended).toStrictEqual({ done: true, value: undefined });
});

test('it ends the frames of a guest that answers nothing once stop returns', async () => {
  const ctx = await setupTest();
  const guest = await ctx.startGuest();

  const frames = guest.frames[Symbol.asyncIterator]();

  await guest.send({ type: 'abort', request: 9 });
  await guest.stop();

  const ended = await frames.next();

  expect(ended).toStrictEqual({ done: true, value: undefined });
});
