import { expect, test } from 'bun:test';
import { manualClock } from '@heynixie/kernel/test-utils';
import type { ExecStream, Guest } from '@heynixie/sandbox';
import { waitFor } from '@zgeoff/testing';
import { createFakeRuntime } from '../test-utils/index.ts';
import { toLimitedGuest } from './to-limited-guest.ts';

async function setupTest() {
  const fake = createFakeRuntime();

  const guest = await fake.runtime.create(
    'box-1',
    { image: 'kind:1', limits: { vcpus: 1, memoryMiB: 256, diskMiB: 2048 }, network: 'none' },
    null,
  );

  const spawned = Promise.withResolvers<ExecStream>();
  const stops: string[] = [];

  // A program that runs until it is stopped.
  const stream: ExecStream = {
    messages: new ReadableStream(),
    send: () => Promise.resolve(),
    exit: new Promise(() => {}),
    stop: () => {
      stops.push('stopped');

      return new Promise(() => {});
    },
  };

  const clock = manualClock(0);

  const ended = new AbortController();

  const whole: Guest = { ...guest, spawn: () => spawned.promise };

  return {
    fake,
    clock,
    ended,
    stops,
    startLate: () => {
      spawned.resolve(stream);
    },
    guest: toLimitedGuest(whole, { clock, signal: ended.signal }),
  };
}

test('it stops a program that runs for 120 s', async () => {
  const ctx = await setupTest();

  ctx.startLate();

  await ctx.guest.spawn({ argv: ['cat'], maxMessageBytes: 1 });

  ctx.clock.advance(119_999);

  const before = [...ctx.stops];

  ctx.clock.advance(1);

  await waitFor(() => {
    expect({ before, after: ctx.stops }).toStrictEqual({ before: [], after: ['stopped'] });
  });
});

test('it stops a program that starts after the carry-over ended', async () => {
  const ctx = await setupTest();

  const spawning = ctx.guest.spawn({ argv: ['cat'], maxMessageBytes: 1 });

  ctx.ended.abort();

  await expect(spawning).rejects.toThrow();

  ctx.startLate();

  await waitFor(() => {
    expect(ctx.stops).toStrictEqual(['stopped']);
  });
});

test('it gives up a read of memory kills that takes 120 s', async () => {
  const ctx = await setupTest();

  ctx.fake.hangsOnMemoryRead = true;

  const reading = ctx.guest.readMemoryKills();

  ctx.clock.advance(120_000);

  await expect(reading).resolves.toStrictEqual({ kind: 'failed' });
});

test('it refuses a command once the carry-over ended', async () => {
  const ctx = await setupTest();

  ctx.ended.abort(new Error('the key was given up'));

  await expect(ctx.guest.exec({ argv: ['ls'] })).rejects.toThrow('the key was given up');
});
