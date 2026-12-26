import { expect, test } from 'bun:test';
import type { Guest } from '@heynixie/sandbox';
import { createFakeRuntime } from '../test-utils/index.ts';
import { toEndableGuest } from './to-endable-guest.ts';

async function setupTest() {
  const fake = createFakeRuntime();

  const shared = await fake.runtime.create(
    'box-1',
    { image: 'kind:1', limits: { vcpus: 1, memoryMiB: 256, diskMiB: 2048 }, network: 'none' },
    null,
  );

  const use = new AbortController();

  return { fake, shared, use, guest: toEndableGuest(shared, use.signal) };
}

test.each([
  ['a command', (guest: Guest) => guest.exec({ argv: ['ls'] })],
  ['a program that stays', (guest: Guest) => guest.spawn({ argv: ['cat'], maxMessageBytes: 1 })],
  ['files to put in', (guest: Guest) => guest.copyIn([])],
  ['files to take out', (guest: Guest) => guest.copyOut([])],
  ['a list of files', (guest: Guest) => guest.readFilePaths('/')],
] as const)('it refuses %s once the use has ended', async (_name, call) => {
  const ctx = await setupTest();

  ctx.use.abort();

  await expect(call(ctx.guest)).rejects.toThrow('the use of this sandbox has ended');
});

test('it stops a command that runs when the use ends, and leaves the sandbox to its other users', async () => {
  const ctx = await setupTest();

  const run = ctx.fake.exec;

  ctx.fake.exec = (_command, _files, signal) =>
    new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => {
        reject(new Error('stopped'));
      });
    });

  const running = ctx.guest.exec({ argv: ['sleep', '60'] });

  ctx.use.abort();

  await expect(running).rejects.toThrow('stopped');

  ctx.fake.exec = run;

  const other = await ctx.shared.exec({ argv: ['ls'] });

  expect(other.code).toBe(0);
});

test('it stops a program that stays once the use ends', async () => {
  const ctx = await setupTest();

  const stops: string[] = [];
  const exited = Promise.withResolvers<never>();

  const guest = toEndableGuest(
    {
      ...ctx.shared,
      spawn: () =>
        Promise.resolve({
          messages: new ReadableStream(),
          send: () => Promise.resolve(),
          exit: exited.promise,
          stop: () => {
            stops.push('stopped');

            return exited.promise;
          },
        }),
    },
    ctx.use.signal,
  );

  await guest.spawn({ argv: ['cat'], maxMessageBytes: 1 });

  ctx.use.abort();

  expect(stops).toStrictEqual(['stopped']);
});

test('it says that a count of memory kills failed once the use has ended', async () => {
  const ctx = await setupTest();

  ctx.use.abort();

  const read = await ctx.guest.readMemoryKills();

  expect(read).toStrictEqual({ kind: 'failed' });
});

test('it leaves the guest of an open with no signal as it is', async () => {
  const ctx = await setupTest();

  expect(toEndableGuest(ctx.shared, undefined)).toBe(ctx.shared);
});
