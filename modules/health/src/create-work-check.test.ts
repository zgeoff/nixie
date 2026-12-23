import { expect, test } from 'bun:test';
import type { KernelPorts } from '@heynixie/kernel';
import { createWorkCheck } from './create-work-check.ts';

type Status = Awaited<ReturnType<KernelPorts['readStatus']>>;

function setupTest() {
  return {
    readReport: (status: Partial<Status>) => {
      const check = createWorkCheck(() =>
        Promise.resolve({ holds: [], failing: [], leftOut: [], refusedPlaces: [], ...status }),
      );

      return check.check(new AbortController().signal);
    },
  };
}

test('it is ready when nothing fails', async () => {
  const ctx = setupTest();

  const report = await ctx.readReport({});

  expect(report).toStrictEqual({ isReady: true });
});

test('it names each worker that keeps failing once, and never why', async () => {
  const ctx = setupTest();

  const report = await ctx.readReport({
    failing: [
      { worker: 'mail.poll', times: 3, sinceMs: 1000, reason: 'no answer from shed.example' },
      { worker: 'kernel.sends', times: 1, sinceMs: 2000, reason: 'the rules broke' },
      { worker: 'kernel.sends', times: 2, sinceMs: 2000, reason: 'the rules broke' },
    ],
  });

  expect(report).toStrictEqual({
    isReady: false,
    reason: 'this work keeps failing: mail.poll, kernel.sends',
  });
});

test('it stays ready, with a note, while the rules keep work from a place', async () => {
  const ctx = setupTest();

  const report = await ctx.readReport({
    refusedPlaces: [
      { work: 'mail.poll', origin: 'https://a.example', reason: 'denied', sinceMs: 1000 },
      { work: 'mail.poll', origin: 'https://b.example', reason: 'denied', sinceMs: 1000 },
    ],
  });

  expect(report).toStrictEqual({
    isReady: true,
    note: 'your rules keep this work from a place: mail.poll',
  });
});

test('it counts what the kernel left out, and never names it', async () => {
  const ctx = setupTest();

  const report = await ctx.readReport({
    failing: [{ worker: 'mail.poll', times: 3, sinceMs: 1000, reason: 'the rules broke' }],
    leftOut: [{ name: 'orchard', reason: 'its name is taken' }],
  });

  expect(report).toStrictEqual({
    isReady: false,
    reason: 'this work keeps failing: mail.poll; features or operations left out: 1',
  });
});
