import { expect, test } from 'bun:test';
import { z } from 'zod';
import type { AnyOperation } from '../../types.ts';
import { runSendProbe } from './run-send-probe.ts';

type Send = NonNullable<AnyOperation['send']>;

function setupTest() {
  const error = new Error('the probe made a request');

  const refuse = () => Promise.reject(error);

  return { network: { fetch: refuse, connect: refuse } };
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
        holds: () => false,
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
        holds: () => false,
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
  );

  expect(found).toStrictEqual({ kind: 'unknown' });
});

test('it cannot tell when the probe throws', async () => {
  const ctx = setupTest();

  const send: Send = {
    intent: z.object({ to: z.string() }),
    attempt: () => Promise.resolve(null),
    probe: () => Promise.reject(new Error('lookup timed out')),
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
        holds: () => false,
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
  );

  expect(found).toStrictEqual({ kind: 'unknown' });
});
