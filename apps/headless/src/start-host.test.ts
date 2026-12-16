import { expect, expectTypeOf, onTestFinished, test } from 'bun:test';
import { createFakeClock } from '@zgeoff/testing/clock';
import { parseHistoryInput } from './build-history-operations';
import { startHost } from './start-host';
import type { Decision, OperationTable, Policy, PolicyCall } from './types';

function setupTest() {
  const ran: string[] = [];
  const logged: unknown[] = [];

  const delivery: {
    started: PromiseWithResolvers<void>;
    release: PromiseWithResolvers<void>;
    isHeld: boolean;
    error: Error | null;
  } = {
    started: Promise.withResolvers<void>(),
    release: Promise.withResolvers<void>(),
    isHeld: false,
    error: null,
  };

  const operations: OperationTable = {
    'reminders.pending': {
      parse: () => ({ kind: 'valid', input: {} }),
      run: () => {
        ran.push('reminders.pending');

        return Promise.resolve([]);
      },
    },
    'reminders.deliver_due': {
      parse: () => ({ kind: 'valid', input: {} }),
      run: async () => {
        ran.push('reminders.deliver_due');
        delivery.started.resolve();

        if (delivery.isHeld) {
          await delivery.release.promise;
        }

        if (delivery.error !== null) {
          throw delivery.error;
        }

        return { sent: ['reminder-1'], failed: [] };
      },
    },
    'history.read': {
      parse: parseHistoryInput,
      run: () => {
        ran.push('history.read');

        return Promise.resolve({ records: [] });
      },
    },
  };

  const start = (policy: Policy, pass: () => Promise<unknown> = () => Promise.resolve()) => {
    const host = startHost({
      operations,
      policy,
      pass: { everyMs: 3_600_000, run: pass },
      clock: createFakeClock(),
      logger: (event, fields) => {
        logged.push({ event, fields });
      },
    });

    onTestFinished(() => host.stop());

    return host;
  };

  return { ran, logged, delivery, start };
}

test('it refuses an operation outside the grant before the policy runs', async () => {
  const ctx = setupTest();
  const asked: string[] = [];

  const host = ctx.start((call) => {
    asked.push(call.operation);

    return Promise.resolve({ kind: 'allow' });
  });

  const client = host.client({ id: 'operator-1', role: 'operator' }, ['reminders.pending']);

  const result: unknown = await Reflect.apply(client.call, client, ['reminders.deliver_due', {}]);

  expect({ result, asked, ran: ctx.ran }).toStrictEqual({
    result: { kind: 'out-of-scope', operation: 'reminders.deliver_due' },
    asked: [],
    ran: [],
  });
});

test.each([
  [
    'throws',
    (): Promise<Decision> => {
      throw new Error('rules unreadable');
    },
  ],
  ['rejects', (): Promise<Decision> => Promise.reject(new Error('rules unreadable'))],
  ['answers nothing', (): Promise<Decision> => Promise.resolve(JSON.parse('null'))],
  [
    'answers with no decision',
    (): Promise<Decision> => Promise.resolve(JSON.parse('{"kind":"maybe"}')),
  ],
])('it denies a call and runs nothing when the policy %s', async (_how, policy) => {
  const ctx = setupTest();
  const host = ctx.start(policy);

  const result = await host
    .client({ id: 'operator-1', role: 'operator' }, ['reminders.deliver_due'])
    .call('reminders.deliver_due', {});

  expect({ kind: result.kind, ran: ctx.ran }).toStrictEqual({ kind: 'denied', ran: [] });
});

test('it hands the policy the actor and the parsed input of the call', async () => {
  const ctx = setupTest();
  const seen: PolicyCall[] = [];

  const host = ctx.start((call) => {
    seen.push(call);

    return Promise.resolve({ kind: 'allow' });
  });

  await host
    .client({ id: 'operator-1', role: 'operator' }, ['history.read'])
    .call('history.read', { afterSequence: 4, limit: 2 });

  expect(seen).toStrictEqual([
    {
      actor: { id: 'operator-1', role: 'operator' },
      operation: 'history.read',
      input: { afterSequence: 4, limit: 2 },
    },
  ]);
});

test('it answers stopped and runs nothing when stop begins while the policy decides', async () => {
  const ctx = setupTest();
  const answer = Promise.withResolvers<Decision>();
  const host = ctx.start(() => answer.promise);

  const call = host
    .client({ id: 'operator-1', role: 'operator' }, ['reminders.deliver_due'])
    .call('reminders.deliver_due', {});

  const stopping = host.stop();

  answer.resolve({ kind: 'allow' });

  const result = await call;

  await stopping;

  expect({ result, ran: ctx.ran }).toStrictEqual({ result: { kind: 'stopped' }, ran: [] });
});

test('it stops while a policy never answers, and the call never runs', async () => {
  const ctx = setupTest();
  const silent = Promise.withResolvers<Decision>();
  const host = ctx.start(() => silent.promise);

  void host
    .client({ id: 'operator-1', role: 'operator' }, ['reminders.deliver_due'])
    .call('reminders.deliver_due', {});

  await host.stop();

  expect(ctx.ran).toStrictEqual([]);
});

test('it answers stopped to a call whose policy never answers, once stop begins', async () => {
  const ctx = setupTest();
  const silent = Promise.withResolvers<Decision>();
  const host = ctx.start(() => silent.promise);

  const calling = host
    .client({ id: 'operator-1', role: 'operator' }, ['reminders.deliver_due'])
    .call('reminders.deliver_due', {});

  await host.stop();

  const result = await calling;

  expect(result).toStrictEqual({ kind: 'stopped' });
});

test('it finishes a running call with its own result before stop resolves', async () => {
  const ctx = setupTest();
  const host = ctx.start(() => Promise.resolve({ kind: 'allow' }));
  const order: string[] = [];

  ctx.delivery.isHeld = true;

  const calling = (async () => {
    const result = await host
      .client({ id: 'operator-1', role: 'operator' }, ['reminders.deliver_due'])
      .call('reminders.deliver_due', {});

    order.push('call');

    return result;
  })();

  await ctx.delivery.started.promise;

  const stopping = (async () => {
    await host.stop();

    order.push('stop');
  })();

  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  order.push('released');
  ctx.delivery.release.resolve();

  const result = await calling;

  await stopping;

  expect({ result, order }).toStrictEqual({
    result: { kind: 'done', value: { sent: ['reminder-1'], failed: [] } },
    order: ['released', 'call', 'stop'],
  });
});

test('it answers stopped to a call made after stop', async () => {
  const ctx = setupTest();
  const host = ctx.start(() => Promise.resolve({ kind: 'allow' }));

  await host.stop();

  const result = await host
    .client({ id: 'operator-1', role: 'operator' }, ['reminders.pending'])
    .call('reminders.pending', {});

  expect({ result, ran: ctx.ran }).toStrictEqual({ result: { kind: 'stopped' }, ran: [] });
});

test('it answers a failing operation with a fixed reason and logs only the error class', async () => {
  const ctx = setupTest();
  const host = ctx.start(() => Promise.resolve({ kind: 'allow' }));

  ctx.delivery.error = new TypeError('the destination refused "Unload the kiln."');

  const result = await host
    .client({ id: 'operator-1', role: 'operator' }, ['reminders.deliver_due'])
    .call('reminders.deliver_due', {});

  expect({ result, logged: ctx.logged }).toStrictEqual({
    result: { kind: 'failed', reason: 'reminders.deliver_due failed' },
    logged: [
      {
        event: 'headless.call_failed',
        fields: { operation: 'reminders.deliver_due', error: 'TypeError' },
      },
    ],
  });
});

test('it logs only the class of an error from the pass', async () => {
  const ctx = setupTest();

  const host = ctx.start(
    () => Promise.resolve({ kind: 'allow' }),
    () => Promise.reject(new RangeError('the destination refused "Unload the kiln."')),
  );

  await host.stop();

  expect(ctx.logged).toStrictEqual([
    { event: 'headless.pass_failed', fields: { error: 'RangeError' } },
  ]);
});

test('it keeps the actor and the grant a client was made with', async () => {
  const ctx = setupTest();
  const roles: string[] = [];

  const host = ctx.start((call) => {
    roles.push(call.actor.role);

    const decision: Decision =
      call.actor.role === 'operator' ? { kind: 'allow' } : { kind: 'deny', reason: 'no' };

    return Promise.resolve(decision);
  });

  const actor = { id: 'guest-1', role: 'guest' };
  const grant: ('history.read' | 'reminders.deliver_due')[] = ['history.read'];
  const client = host.client(actor, grant);

  actor.role = 'operator';

  grant.push('reminders.deliver_due');

  const results = [
    await client.call('history.read', { afterSequence: 0, limit: 1 }),
    await client.call('reminders.deliver_due', {}),
  ];

  expect({ results, roles, ran: ctx.ran }).toStrictEqual({
    results: [
      { kind: 'denied', reason: 'no' },
      { kind: 'out-of-scope', operation: 'reminders.deliver_due' },
    ],
    roles: ['guest'],
    ran: [],
  });
});

test('it runs the pass once at start and again on tick', async () => {
  const ctx = setupTest();

  const host = ctx.start(
    () => Promise.resolve({ kind: 'allow' }),
    () => {
      ctx.ran.push('pass');

      return Promise.resolve();
    },
  );

  await host.tick();

  expect(ctx.ran).toStrictEqual(['pass', 'pass']);
});

test('it types a client by its grant and each input by its operation', () => {
  const ctx = setupTest();
  const host = ctx.start(() => Promise.resolve({ kind: 'allow' }));
  const reader = host.client({ id: 'operator-1', role: 'operator' }, ['history.read']);

  expectTypeOf<Parameters<typeof reader.call>[0]>().toEqualTypeOf<'history.read'>();

  expectTypeOf<Parameters<typeof reader.call>[1]>().toEqualTypeOf<{
    readonly afterSequence: number;
    readonly limit: number;
  }>();

  expectTypeOf<Extract<PolicyCall, { operation: 'history.read' }>['input']>().toEqualTypeOf<{
    readonly afterSequence: number;
    readonly limit: number;
  }>();
});
