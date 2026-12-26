import { expect, test } from 'bun:test';
import { z } from 'zod';
import type { AnyOperation } from '../../types.ts';
import { runSendProbe } from './run-send-probe.ts';

type Send = NonNullable<AnyOperation['send']>;

function setupTest() {
  const error = new Error('the probe made a request');

  const refuse = () => Promise.reject(error);
  const broken: unknown[] = [];

  return {
    network: { fetch: refuse, connect: refuse },
    broken,
    noteBroken: (thrown: unknown) => {
      broken.push(thrown);
    },
  };
}

test('it returns what the probe found', async () => {
  const ctx = setupTest();

  const send: Send = {
    intent: z.object({ to: z.string() }),
    attempt: () => Promise.resolve(null),
    probe: () => Promise.resolve({ kind: 'landed', sent: { receipt: 'r-7' } }),
    retry: { kind: 'never' },
    record: () => Promise.resolve(),
  };

  const found = await runSendProbe(
    send,
    { to: 'garden' },
    {
      action: {
        actor: { id: 'owner', label: 'you' },
        cause: [],
        onlyUses: [],
        mayUse: () => false,
      },
      key: 'k-1',
      attempt: 1,
      times: { approvedAtMs: null, queuedAtMs: 0, startedAtMs: 1000 },
      isRestored: false,
      network: ctx.network,
      signal: new AbortController().signal,
      log: () => {},
      read: () => Promise.reject(new Error('the attempt read its tables')),
    },
    ctx.noteBroken,
  );

  expect(found).toStrictEqual({ kind: 'landed', sent: { receipt: 'r-7' } });
});

test('it cannot tell for a send with no probe', async () => {
  const ctx = setupTest();

  const send: Send = {
    intent: z.object({ to: z.string() }),
    attempt: () => Promise.resolve(null),
    retry: { kind: 'never' },
    record: () => Promise.resolve(),
  };

  const found = await runSendProbe(
    send,
    { to: 'garden' },
    {
      action: {
        actor: { id: 'owner', label: 'you' },
        cause: [],
        onlyUses: [],
        mayUse: () => false,
      },
      key: 'k-1',
      attempt: 1,
      times: { approvedAtMs: null, queuedAtMs: 0, startedAtMs: 1000 },
      isRestored: false,
      network: ctx.network,
      signal: new AbortController().signal,
      log: () => {},
      read: () => Promise.reject(new Error('the attempt read its tables')),
    },
    ctx.noteBroken,
  );

  expect(found).toStrictEqual({ kind: 'unknown' });
});

test('it cannot tell when the probe throws, and hands on the error', async () => {
  const ctx = setupTest();

  const error = new Error('lookup timed out');

  const send: Send = {
    intent: z.object({ to: z.string() }),
    attempt: () => Promise.resolve(null),
    probe: () => Promise.reject(error),
    retry: { kind: 'never' },
    record: () => Promise.resolve(),
  };

  const found = await runSendProbe(
    send,
    { to: 'garden' },
    {
      action: {
        actor: { id: 'owner', label: 'you' },
        cause: [],
        onlyUses: [],
        mayUse: () => false,
      },
      key: 'k-1',
      attempt: 1,
      times: { approvedAtMs: null, queuedAtMs: 0, startedAtMs: 1000 },
      isRestored: false,
      network: ctx.network,
      signal: new AbortController().signal,
      log: () => {},
      read: () => Promise.reject(new Error('the attempt read its tables')),
    },
    ctx.noteBroken,
  );

  expect({ found, broken: ctx.broken }).toStrictEqual({
    found: { kind: 'unknown' },
    broken: [error],
  });
});

test('it cannot tell when the probe is cut off, and hands on no error', async () => {
  const ctx = setupTest();

  const send: Send = {
    intent: z.object({ to: z.string() }),
    attempt: () => Promise.resolve(null),
    probe: () => Promise.reject(new Error('cut off')),
    retry: { kind: 'never' },
    record: () => Promise.resolve(),
  };

  const found = await runSendProbe(
    send,
    { to: 'garden' },
    {
      action: {
        actor: { id: 'owner', label: 'you' },
        cause: [],
        onlyUses: [],
        mayUse: () => false,
      },
      key: 'k-1',
      attempt: 1,
      times: { approvedAtMs: null, queuedAtMs: 0, startedAtMs: 1000 },
      isRestored: false,
      network: ctx.network,
      signal: AbortSignal.abort(),
      log: () => {},
      read: () => Promise.reject(new Error('the attempt read its tables')),
    },
    ctx.noteBroken,
  );

  expect({ found, broken: ctx.broken }).toStrictEqual({ found: { kind: 'unknown' }, broken: [] });
});
