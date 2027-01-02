import { expect, test } from 'bun:test';
import { wiredKey } from '../feature-kit/wired-key.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import type { Policy, PolicyInput, WiredRead } from '../types.ts';
import { POLICY_STOPPED, runPolicy } from './run-policy.ts';

function setupTest() {
  const clock = manualClock(10_000);

  const stop = new AbortController();

  const wired: WiredRead = {
    [wiredKey]: 'read',
    hasFeature: () => false,
    readInstalled: () => ({ operations: [], subjectTypes: new Set(), works: new Set() }),
  };

  const input: PolicyInput = {
    check: { kind: 'new' },
    actor: { id: 'gardener', label: 'Gardener' },
    operation: 'garden.water',
    input: { bed: 'b1' },
    inputDigest: 'digest-1',
    contentArgs: null,
    impact: {
      changesData: true,
      undoable: true,
      destinations: [],
      contacts: [],
      widensAccess: false,
    },
    effects: [],
    cause: [],
    presence: null,
    atMs: 10_000,
  };

  return {
    clock,
    stop,
    run: (policy: Policy) =>
      runPolicy({ policy, wired, input, clock, timeoutMs: 1000, signal: stop.signal }),
  };
}

test('it returns the ruling the policy gives in time', async () => {
  const ctx = setupTest();

  const ruling = await ctx.run(() =>
    Promise.resolve({ kind: 'allow', reason: { text: 'fine', credits: [] } }),
  );

  expect(ruling).toStrictEqual({ kind: 'allow', reason: { text: 'fine', credits: [] } });
});

test('it gives a fault when the policy throws', async () => {
  const ctx = setupTest();

  const ruling = await ctx.run(() => Promise.reject(new Error('rules unreadable')));

  expect(ruling).toStrictEqual({ kind: 'fault', reason: 'the rules failed: rules unreadable' });
});

test('it gives a fault when the policy has not answered by the timeout', async () => {
  const ctx = setupTest();
  const never = Promise.withResolvers<never>();
  const pending = ctx.run(() => never.promise);

  ctx.clock.advance(1000);

  const ruling = await pending;

  expect(ruling).toStrictEqual({
    kind: 'fault',
    reason: 'the rules took longer than 1000 ms',
  });
});

test('it gives a fault for an allow that came back after the timeout', async () => {
  const ctx = setupTest();

  const ruling = await ctx.run(() => {
    ctx.clock.advance(1001);

    return Promise.resolve({ kind: 'allow', reason: { text: 'fine', credits: [] } });
  });

  expect(ruling).toStrictEqual({
    kind: 'fault',
    reason: 'the rules took longer than 1000 ms',
  });
});

test('it answers stopped when the host stops while the policy runs', async () => {
  const ctx = setupTest();
  const never = Promise.withResolvers<never>();
  const pending = ctx.run(() => never.promise);

  ctx.stop.abort();

  const ruling = await pending;

  expect(ruling).toBe(POLICY_STOPPED);
});
