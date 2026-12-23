import { expect, onTestFinished, test } from 'bun:test';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { buildMessagesStream, serveScriptedModelAPI } from '@heynixie/model-provider/test-utils';
import type { Guest, SandboxRuntime } from '@heynixie/sandbox';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { setupProcessSandboxes } from '../test-utils/setup-process-sandboxes.ts';
import type { InstalledStore } from '../test-utils/write-installed-store.ts';
import { startModelHost } from './test-utils/start-model-host.ts';

// Each text is the model's next answer, and null is one that never comes.
async function setupTest(texts: readonly (string | null)[]) {
  const processes = setupProcessSandboxes();

  const api = serveScriptedModelAPI(
    texts.map((text) =>
      text === null
        ? { kind: 'stream', events: [{ type: 'ping' }], isHeldOpen: true }
        : buildMessagesStream({ blocks: [{ type: 'text', text }], stopReason: 'end_turn' }),
    ),
  );

  onTestFinished(() => api.stop());

  const made: string[] = [];
  const woken: string[] = [];

  // What the next wakes of a sandbox do in place of a real one, in order.
  const wakes: ((guest: Guest | null) => Promise<Guest | null>)[] = [];

  const runtime: SandboxRuntime = {
    ...processes,
    create: (id, spec, answer) => {
      made.push(id);

      return processes.create(id, spec, answer);
    },
    open: async (id, spec, answer) => {
      const guest = await processes.open(id, spec, answer);

      woken.push(id);

      const wake = wakes.shift();

      return wake === undefined ? guest : wake(guest);
    },
  };

  const host = await startModelHost({ runtime, baseURL: api.baseURL });

  const encoder = new TextEncoder();

  return {
    ...host,
    requests: api.requests,
    made,
    woken,
    wakes,
    probeHeld: processes.probeHeld,

    // Starts nixie on the same runtime, whose guest script takes the request and gives this answer.
    startWithScript: (text: string, store?: InstalledStore) => {
      const frame = {
        request: 0,
        kind: 'answer',
        stop: 'end',
        message: {
          role: 'assistant',
          content: [{ type: 'text', text }],
          source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-haiku-5-5' },
        },
      };

      // Each frame is its length in 4 bytes, then its text.
      const script = `
        await Bun.stdin.stream().getReader().read();
        const frame = Buffer.from(${JSON.stringify(JSON.stringify(frame))});
        const length = Buffer.alloc(4);
        length.writeUInt32BE(frame.length);
        process.stdout.write(Buffer.concat([length, frame]));
      `;

      return startModelHost({
        runtime,
        baseURL: api.baseURL,
        readGuestScript: () => Promise.resolve(encoder.encode(script)),
        ...(store === undefined ? {} : { store }),
      });
    },

    // Waits until the conversation shows this many messages.
    waitForTexts: (count: number) =>
      waitFor(async () => {
        const read = await host.readTexts();

        expect(read).toHaveLength(count);

        return read;
      }),
  };
}

test('it gives up a sandbox that wakes and starts no guest, and answers from a new one', async () => {
  const ctx = await setupTest(['Sow the peas in March.', 'Plant the onions in April.']);

  await ctx.post('When should I sow the peas?');
  await ctx.waitForTexts(2);

  ctx.wakes.push((guest) => {
    invariant(guest !== null, 'the sandbox is still there');

    return Promise.resolve({
      ...guest,
      spawn: () => Promise.reject(new Error('the sandbox starts no process')),
    });
  });

  await ctx.post('And the onions?');

  await waitFor(async () => {
    const wait = await ctx.readRetryWait();

    expect(wait).toMatchObject({ kind: 'retry-wait', reason: 'sandbox' });
  });

  ctx.clock.advance(30_000);

  const texts = await ctx.waitForTexts(4);

  expect({ last: texts.at(-1), made: ctx.made.length }).toStrictEqual({
    last: 'Plant the onions in April.',
    made: 2,
  });
});

test('it ends a wake that never answers at its limit, and answers after it', async () => {
  const ctx = await setupTest(['Sow the peas in March.', 'Plant the onions in April.']);

  await ctx.post('When should I sow the peas?');
  await ctx.waitForTexts(2);

  ctx.wakes.push(() => new Promise(() => {}));

  await ctx.post('And the onions?');

  await waitFor(() => {
    expect(ctx.woken).toHaveLength(1);
  });

  ctx.clock.advance(120_000);

  await waitFor(async () => {
    const wait = await ctx.readRetryWait();

    expect(wait).toMatchObject({ kind: 'retry-wait', reason: 'sandbox' });
  });

  ctx.clock.advance(30_000);

  const texts = await ctx.waitForTexts(4);

  expect(texts.at(-1)).toBe('Plant the onions in April.');
});

test('it ends a wake that never answers when you interrupt the turn, and answers your next message', async () => {
  const ctx = await setupTest(['Sow the peas in March.', 'Plant the onions in April.']);

  await ctx.post('When should I sow the peas?');
  await ctx.waitForTexts(2);

  ctx.wakes.push(() => new Promise(() => {}));

  await ctx.post('And the leeks?');

  await waitFor(() => {
    expect(ctx.woken).toHaveLength(1);
  });

  await ctx.you.act('agent.interrupt', { threadID: CONVERSATION_THREAD_ID });
  await ctx.post('And the onions?');

  const texts = await ctx.waitForTexts(5);

  expect(texts.at(-1)).toBe('Plant the onions in April.');
});

test('it runs the new guest script in a kept sandbox after a restart with another one', async () => {
  const ctx = await setupTest([]);
  const before = await ctx.startWithScript('The old script answers.');

  await before.post('Who answers?');

  await waitFor(async () => {
    const texts = await before.readTexts();

    expect(texts).toHaveLength(2);
  });

  await before.stop();

  const after = await ctx.startWithScript('The new script answers.', before.store);

  await after.post('And now?');

  const texts = await waitFor(async () => {
    const read = await after.readTexts();

    expect(read).toHaveLength(4);

    return read;
  });

  // both hosts share a store, and the first one's clean-up removes it
  await after.stop();

  expect({ texts, made: ctx.made.length }).toStrictEqual({
    texts: ['Who answers?', 'The old script answers.', 'And now?', 'The new script answers.'],
    made: 1,
  });
});

test('it leaves no sandbox for a task that ends', async () => {
  const ctx = await setupTest(['Compared the kettles.']);

  await ctx.you.act('tasks.create', {
    name: 'Compare kettles',
    brief: 'Compare three kettles and report the quietest.',
  });

  await waitFor(() => {
    expect(ctx.made.map(ctx.probeHeld)).toStrictEqual([false]);
  });
});

test('it leaves no sandbox for a running task that you forget', async () => {
  const ctx = await setupTest([null]);

  const created = await ctx.you.act('tasks.create', {
    name: 'Compare kettles',
    brief: 'Compare three kettles and report the quietest.',
  });

  invariant(created.kind === 'done' && created.value.kind === 'created', 'the task was not made');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  const before = ctx.made.map(ctx.probeHeld);

  await ctx.you.act('tasks.forget', { taskID: created.value.taskID });

  await waitFor(() => {
    expect({ before, after: ctx.made.map(ctx.probeHeld) }).toStrictEqual({
      before: [true],
      after: [false],
    });
  });
});
