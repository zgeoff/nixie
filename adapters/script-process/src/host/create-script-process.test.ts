import { expect, test } from 'bun:test';
import type { FileSpec, SpawnSpec, StreamExit } from '@heynixie/sandbox';
import type { Next, SandboxGuest } from '@heynixie/script-replay';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { parseReplayJob } from '../protocol/parse-replay-job.ts';
import { createScriptProcess } from './create-script-process.ts';

function setupTest() {
  const clock = createFakeClock();

  const guestScript = new TextEncoder().encode('the program');

  const process = createScriptProcess({ image: 'guest:1', guestScript, clock });
  const copied: string[] = [];
  const spawned: SpawnSpec[] = [];
  const exits: PromiseWithResolvers<StreamExit>[] = [];

  const createGuest = (sandboxID: string): SandboxGuest => ({
    sandboxID,
    copyIn: (files: readonly FileSpec[]) => {
      copied.push(...files.map((file) => `${sandboxID}:${file.path}`));

      return Promise.resolve();
    },
    spawn: (command) => {
      const exit = Promise.withResolvers<StreamExit>();

      spawned.push(command);
      exits.push(exit);

      return Promise.resolve({
        messages: new ReadableStream<Uint8Array<ArrayBuffer>>(),
        send: () => Promise.resolve(),
        exit: exit.promise,
        stop: () => exit.promise,
      });
    },
    exec: () => Promise.reject(new Error('the process runs no command')),
    copyOut: () => Promise.reject(new Error('the process reads no file')),
    readFilePaths: () => Promise.reject(new Error('the process reads no file')),
    readMemoryKills: () => Promise.resolve({ kind: 'unsupported' }),
  });

  return {
    script: { code: 'return 1', functions: [], startedAtMs: 0, zone: 'UTC', seed: '' },
    clock,
    process,
    copied,
    spawned,
    createGuest,
    exit: (index: number) => {
      exits[index]?.reject(new Error('the sandbox slept'));
    },
    getOpening: (index: number) => Object.values(spawned[index]?.env ?? {})[0] ?? '',
    ask: (body: object | string) =>
      process.answer(
        new Request('http://127.0.0.1:8901/', {
          method: 'POST',
          body: typeof body === 'string' ? body : JSON.stringify(body),
        }),
      ),
  };
}

test('it starts one program for a sandbox, and another once that ended or the sandbox is new', async () => {
  const ctx = setupTest();
  const guest = ctx.createGuest('one');

  await Promise.all([ctx.process.start(guest), ctx.process.start(guest)]);

  const once = ctx.spawned.length;

  ctx.exit(0);

  const again = await waitFor(async () => {
    await ctx.process.start(guest);

    expect(ctx.spawned).toHaveLength(2);

    return ctx.spawned.length;
  });

  await ctx.process.start(ctx.createGuest('two'));

  expect({ once, again, last: ctx.spawned.length, copied: ctx.copied }).toStrictEqual({
    once: 1,
    again: 2,
    last: 3,
    copied: ['one:/tmp/script-guest.js', 'one:/tmp/script-guest.js', 'two:/tmp/script-guest.js'],
  });
});

test('it hands a replay to the program that asks, and settles it with what the program sends', async () => {
  const ctx = setupTest();

  await ctx.process.start(ctx.createGuest('one'));

  const opening = ctx.getOpening(0);
  const replay = ctx.process.replay(ctx.script, [], new AbortController().signal);

  const given = await ctx.ask({ opening, done: null });
  const text = await given.text();

  const job = parseReplayJob(text);
  const next: Next = { kind: 'ended', end: { kind: 'returned', value: 1 } };

  void ctx.ask({ opening, done: { jobID: job.jobID, next } });
  expect({ script: job.script, next: await replay }).toStrictEqual({ script: ctx.script, next });
});

test('it turns away a program whose place another took, and asks an idle one to ask again', async () => {
  const ctx = setupTest();

  await ctx.process.start(ctx.createGuest('one'));
  await ctx.process.start(ctx.createGuest('two'));

  const old = await ctx.ask({ opening: ctx.getOpening(0), done: null });

  const idle = ctx.ask({ opening: ctx.getOpening(1), done: null });

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  ctx.clock.advance(20_000);

  const asked = await idle;

  expect({ old: old.status, idle: asked.status }).toStrictEqual({ old: 410, idle: 204 });
});

test.each([
  ['text that is no JSON', '{'],
  ['an answer of another shape', { opening: 'a', done: { jobID: 'b', next: { kind: 'won' } } }],
])('it refuses %s', async (_what, body) => {
  const ctx = setupTest();

  const response = await ctx.ask(body);

  expect(response.status).toBe(400);
});
