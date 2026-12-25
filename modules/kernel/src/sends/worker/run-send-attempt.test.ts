import { expect, test } from 'bun:test';
import { z } from 'zod';
import { NeedsUserError } from '../../authoring/needs-user-error.ts';
import { SendRefusedError } from '../../authoring/send-refused-error.ts';
import type { AnyOperation, AttemptContext } from '../../types.ts';
import { runSendAttempt } from './run-send-attempt.ts';

type Send = NonNullable<AnyOperation['send']>;

function setupTest() {
  const error = new Error('the attempt made a request');

  const refuse = () => Promise.reject(error);

  return {
    network: { fetch: refuse, connect: refuse },
    requests: { hasLeft: () => false, hasThrown: () => false },
  };
}

test('it returns what the service sent', async () => {
  const ctx = setupTest();

  const send: Send = {
    intent: z.object({ to: z.string() }),
    attempt: () => Promise.resolve({ receipt: 'r-7' }),
    retry: { kind: 'never' },
    record: () => Promise.resolve(),
  };

  const result = await runSendAttempt(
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
      given: null,
      destinations: [],
      network: ctx.network,
      signal: new AbortController().signal,
      log: () => {},
      read: () => Promise.reject(new Error('the attempt read its tables')),
      write: () => Promise.reject(new Error('the attempt wrote its tables')),
      checkDestination: () => Promise.reject(new Error('the attempt checked a destination')),
    },
    ctx.requests,
  );

  expect(result).toStrictEqual({ kind: 'sent', sent: { receipt: 'r-7' } });
});

test('it maps a refusal error to refused, with when to try again', async () => {
  const ctx = setupTest();

  const send: Send = {
    intent: z.object({ to: z.string() }),
    attempt: () =>
      Promise.reject(
        new SendRefusedError('rate limited', {
          changed: 'nothing',
          canClear: true,
          retryAfterMs: 90_000,
        }),
      ),
    retry: { kind: 'never' },
    record: () => Promise.resolve(),
  };

  const result = await runSendAttempt(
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
      given: null,
      destinations: [],
      network: ctx.network,
      signal: new AbortController().signal,
      log: () => {},
      read: () => Promise.reject(new Error('the attempt read its tables')),
      write: () => Promise.reject(new Error('the attempt wrote its tables')),
      checkDestination: () => Promise.reject(new Error('the attempt checked a destination')),
    },
    ctx.requests,
  );

  expect(result).toStrictEqual({
    kind: 'refused',
    reason: 'rate limited',
    canClear: true,
    retryAfterMs: 90_000,
    mayHaveChanged: false,
  });
});

test('it maps a needs-user error to held, with the sentence and the fields to ask with', async () => {
  const ctx = setupTest();

  const send: Send = {
    intent: z.object({ to: z.string() }),
    attempt: () =>
      Promise.reject(
        new NeedsUserError('garden asks: How deep?', {
          changed: 'nothing',
          fields: [{ label: 'depth', edit: { path: ['depth'], kind: 'text' } }],
        }),
      ),
    retry: { kind: 'never' },
    record: () => Promise.resolve(),
  };

  const result = await runSendAttempt(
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
      given: null,
      destinations: [],
      network: ctx.network,
      signal: new AbortController().signal,
      log: () => {},
      read: () => Promise.reject(new Error('the attempt read its tables')),
      write: () => Promise.reject(new Error('the attempt wrote its tables')),
      checkDestination: () => Promise.reject(new Error('the attempt checked a destination')),
    },
    ctx.requests,
  );

  expect(result).toStrictEqual({
    kind: 'held',
    sentence: 'garden asks: How deep?',
    fields: [{ label: 'depth', edit: { path: ['depth'], kind: 'text' } }],
    mayHaveChanged: false,
  });
});

test('it maps any other throw to unknown, because the service may have acted', async () => {
  const ctx = setupTest();

  const error = new Error('socket hang up');

  const send: Send = {
    intent: z.object({ to: z.string() }),
    attempt: () => Promise.reject(error),
    retry: { kind: 'never' },
    record: () => Promise.resolve(),
  };

  const result = await runSendAttempt(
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
      given: null,
      destinations: [],
      network: ctx.network,
      signal: new AbortController().signal,
      log: () => {},
      read: () => Promise.reject(new Error('the attempt read its tables')),
      write: () => Promise.reject(new Error('the attempt wrote its tables')),
      checkDestination: () => Promise.reject(new Error('the attempt checked a destination')),
    },
    ctx.requests,
  );

  expect(result).toStrictEqual({ kind: 'unknown', thrown: { error } });
});

test('it maps an attempt cut by an abort to unknown', async () => {
  const ctx = setupTest();

  const controller = new AbortController();

  const send: Send = {
    intent: z.object({ to: z.string() }),
    attempt: (_intent: unknown, context: AttemptContext) => {
      controller.abort();

      return Promise.reject(z.instanceof(Error).parse(context.signal.reason));
    },
    retry: { kind: 'never' },
    record: () => Promise.resolve(),
  };

  const result = await runSendAttempt(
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
      given: null,
      destinations: [],
      network: ctx.network,
      signal: controller.signal,
      log: () => {},
      read: () => Promise.reject(new Error('the attempt read its tables')),
      write: () => Promise.reject(new Error('the attempt wrote its tables')),
      checkDestination: () => Promise.reject(new Error('the attempt checked a destination')),
    },
    ctx.requests,
  );

  expect(result).toStrictEqual({ kind: 'unknown', thrown: { error: controller.signal.reason } });
});

test('it passes the key it is given to the service', async () => {
  const ctx = setupTest();
  const keys: string[] = [];

  const send: Send = {
    intent: z.object({ to: z.string() }),
    attempt: (_intent: unknown, context: AttemptContext) => {
      keys.push(context.key);

      return Promise.resolve(null);
    },
    retry: { kind: 'never' },
    record: () => Promise.resolve(),
  };

  await runSendAttempt(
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
      attempt: 2,
      times: { approvedAtMs: null, queuedAtMs: 0, startedAtMs: 1000 },
      given: null,
      destinations: [],
      network: ctx.network,
      signal: new AbortController().signal,
      log: () => {},
      read: () => Promise.reject(new Error('the attempt read its tables')),
      write: () => Promise.reject(new Error('the attempt wrote its tables')),
      checkDestination: () => Promise.reject(new Error('the attempt checked a destination')),
    },
    ctx.requests,
  );

  expect(keys).toStrictEqual(['k-1']);
});
