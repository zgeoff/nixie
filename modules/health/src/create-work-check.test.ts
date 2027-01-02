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

      return check.check(new AbortController().signal, () =>
        Promise.reject(new Error('this check reads no store')),
      );
    },
  };
}

test('it is ready when nothing fails', async () => {
  const ctx = setupTest();

  const report = await ctx.readReport({});

  expect(report).toStrictEqual({ isReady: true });
});

test('it finds one issue for each worker that keeps failing, and never says why', async () => {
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
    issues: [
      { key: 'mail.poll', text: 'Background work keeps failing: mail.poll.', needsUser: false },
      {
        key: 'kernel.sends',
        text: 'Background work keeps failing: kernel.sends.',
        needsUser: false,
      },
    ],
  });
});

test.each([
  { title: 'waits for a restart', failure: { untilRestart: true } },
  { title: 'waits for a rebuild', failure: { needsRebuild: true } },
  { title: 'is never tried again', failure: { notRetried: true } },
])('it says that only you can mend work that $title', async (row) => {
  const ctx = setupTest();

  const report = await ctx.readReport({
    failing: [
      { worker: 'mail.poll', times: 3, sinceMs: 1000, reason: 'the rules broke', ...row.failure },
    ],
  });

  expect(report).toMatchObject({ issues: [{ key: 'mail.poll', needsUser: true }] });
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

test('it finds one issue for a feature left out, and one that counts the operations left out of a feature', async () => {
  const ctx = setupTest();

  const report = await ctx.readReport({
    leftOut: [
      { name: 'orchard', reason: 'its name is taken' },
      { name: 'shed.prune-everything', reason: 'its name is taken' },
      { name: 'shed.lock', reason: 'its name is taken' },
    ],
  });

  expect(report).toStrictEqual({
    isReady: false,
    issues: [
      { key: 'left-out:orchard', text: 'nixie left out the feature orchard.', needsUser: true },
      {
        key: 'left-out-operations:shed',
        text: 'nixie left out 2 operations of shed.',
        needsUser: true,
      },
    ],
  });
});
