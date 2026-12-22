import { expect, mock, test } from 'bun:test';
import { buildAllowingDecisionPoint } from '@heynixie/policy/test-utils';
import { ORPCError } from '@orpc/server';
import { buildHostTestClient } from '../test-utils/build-host-test-client';
import { collectRepeatedMiddleware } from '../test-utils/collect-repeated-middleware';
import { startTestAPI } from '../test-utils/start-test-api';
import { createHostRouter } from './create-host-router';
import { makeHostResponder } from './make-host-responder';

function setupTest() {
  return startTestAPI();
}

test('#makeHostResponder answers a host procedure call with its output, dates included', async () => {
  const ctx = await setupTest();

  const respond = makeHostResponder({
    context: ctx.context,
    readMemory: () => null,
    readBackups: () => null,
    decide: buildAllowingDecisionPoint(),
    runInForceSeed: () => Promise.resolve(),
    readDefinitions: () => null,
    readPlaces: () => null,
    readInForce: () => null,
    wakeExports: () => {},
    runReset: () =>
      Promise.resolve({
        resetAt: new Date('2026-10-11T12:15:00.000Z'),
        lastSequence: 42,
        keptSessions: 2,
      }),
    runConversationReset: mock(),
    gate: { runCall: (call) => call() },
  });

  const client = buildHostTestClient(respond);

  const reset = await client.reset();

  expect(reset).toStrictEqual({
    resetAt: new Date('2026-10-11T12:15:00.000Z'),
    lastSequence: 42,
    keptSessions: 2,
  });
});

test('#makeHostResponder answers 404 to a request outside the procedures', async () => {
  const ctx = await setupTest();

  const respond = makeHostResponder({
    context: ctx.context,
    readMemory: () => null,
    readBackups: () => null,
    decide: buildAllowingDecisionPoint(),
    runInForceSeed: () => Promise.resolve(),
    readDefinitions: () => null,
    readPlaces: () => null,
    readInForce: () => null,
    wakeExports: () => {},
    runReset: mock(),
    runConversationReset: mock(),
    gate: { runCall: (call) => call() },
  });

  const response = await respond(
    new Request('http://localhost/enrolment-codes', { method: 'POST' }),
  );

  expect(response.status).toBe(404);
});

test('#makeHostResponder answers 500 with the reason when a procedure fails', async () => {
  const ctx = await setupTest();

  const respond = makeHostResponder({
    context: ctx.context,
    readMemory: () => null,
    readBackups: () => null,
    decide: buildAllowingDecisionPoint(),
    runInForceSeed: () => Promise.resolve(),
    readDefinitions: () => null,
    readPlaces: () => null,
    readInForce: () => null,
    wakeExports: () => {},
    runReset: () => Promise.reject(new Error('the database is locked')),
    runConversationReset: mock(),
    gate: { runCall: (call) => call() },
  });

  const client = buildHostTestClient(respond);
  const reset = client.reset();

  await reset.catch(() => {});

  await expect(reset).rejects.toMatchObject({
    code: 'INTERNAL_SERVER_ERROR',
    cause: { response: { status: 500 } },
    message: 'the database is locked',
  });
});

test('#makeHostResponder answers 503 to a memory procedure before the memory store starts', async () => {
  const ctx = await setupTest();

  const respond = makeHostResponder({
    context: ctx.context,
    readMemory: () => null,
    readBackups: () => null,
    decide: buildAllowingDecisionPoint(),
    runInForceSeed: () => Promise.resolve(),
    readDefinitions: () => null,
    readPlaces: () => null,
    readInForce: () => null,
    wakeExports: () => {},
    runReset: mock(),
    runConversationReset: mock(),
    gate: { runCall: (call) => call() },
  });

  const client = buildHostTestClient(respond);
  const listed = client.memory.subjects();

  await listed.catch(() => {});

  await expect(listed).rejects.toMatchObject({
    code: 'MEMORY_NOT_STARTED',
    cause: { response: { status: 503 } },
  });
});

test('#makeHostResponder refuses a session, memory, skill or prompt procedure with 503 while the gate is closed', async () => {
  const ctx = await setupTest();

  const respond = makeHostResponder({
    context: ctx.context,
    readMemory: () => null,
    readBackups: () => null,
    decide: buildAllowingDecisionPoint(),
    runInForceSeed: () => Promise.resolve(),
    readDefinitions: () => null,
    readPlaces: () => null,
    readInForce: () => null,
    wakeExports: () => {},
    runReset: mock(),
    runConversationReset: mock(),
    gate: { runCall: (_call, onClosed) => onClosed() },
  });

  const client = buildHostTestClient(respond);

  const calls = [
    client.sessions.list(),
    client.memory.subjects(),
    client.skills.written.list(),
    client.prompts.proposals.list(),
  ];

  await expect(Promise.allSettled(calls)).resolves.toMatchObject([
    {
      status: 'rejected',
      reason: {
        code: 'SERVICE_UNAVAILABLE',
        cause: { response: { status: 503 } },
        message: 'nixie is resetting',
      },
    },
    {
      status: 'rejected',
      reason: {
        code: 'SERVICE_UNAVAILABLE',
        cause: { response: { status: 503 } },
        message: 'nixie is resetting',
      },
    },
    {
      status: 'rejected',
      reason: {
        code: 'SERVICE_UNAVAILABLE',
        cause: { response: { status: 503 } },
        message: 'nixie is resetting',
      },
    },
    {
      status: 'rejected',
      reason: {
        code: 'SERVICE_UNAVAILABLE',
        cause: { response: { status: 503 } },
        message: 'nixie is resetting',
      },
    },
  ]);
});

test('#makeHostResponder runs both resets while the gate is closed', async () => {
  const ctx = await setupTest();

  const respond = makeHostResponder({
    context: ctx.context,
    readMemory: () => null,
    readBackups: () => null,
    decide: buildAllowingDecisionPoint(),
    runInForceSeed: () => Promise.resolve(),
    readDefinitions: () => null,
    readPlaces: () => null,
    readInForce: () => null,
    wakeExports: () => {},
    runReset: () =>
      Promise.resolve({
        resetAt: new Date('2026-10-11T12:15:00.000Z'),
        lastSequence: 42,
        keptSessions: 2,
      }),
    runConversationReset: () =>
      Promise.resolve({
        resetAt: new Date('2026-10-11T12:20:00.000Z'),
        lastSequence: 57,
        removedKeys: 14,
        shreddedRecords: 14,
        backup: { state: 'pending' },
      }),
    gate: { runCall: (_call, onClosed) => onClosed() },
  });

  const client = buildHostTestClient(respond);

  const [reset, conversationReset] = await Promise.all([
    client.reset(),
    client.resetConversations(),
  ]);

  expect(reset).toStrictEqual({
    resetAt: new Date('2026-10-11T12:15:00.000Z'),
    lastSequence: 42,
    keptSessions: 2,
  });

  expect(conversationReset).toStrictEqual({
    resetAt: new Date('2026-10-11T12:20:00.000Z'),
    lastSequence: 57,
    removedKeys: 14,
    shreddedRecords: 14,
    backup: { state: 'pending' },
  });
});

test('#makeHostResponder answers an error that carries a code no host procedure declares as an internal error with 500', async () => {
  const ctx = await setupTest();

  const respond = makeHostResponder({
    context: ctx.context,
    readMemory: () => null,
    readBackups: () => null,
    decide: buildAllowingDecisionPoint(),
    runInForceSeed: () => Promise.resolve(),
    readDefinitions: () => null,
    readPlaces: () => null,
    readInForce: () => null,
    wakeExports: () => {},
    runReset: () =>
      Promise.reject(
        Object.assign(new Error('no such file or directory, open seeds.txt'), { code: 'ENOENT' }),
      ),
    runConversationReset: mock(),
    gate: { runCall: (call) => call() },
  });

  const response = await respond(
    new Request('http://localhost/rpc/reset', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }),
  );

  expect([response.status, await response.json()]).toStrictEqual([
    500,
    {
      json: {
        defined: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'no such file or directory, open seeds.txt',
      },
    },
  ]);
});

test('#makeHostResponder runs the gate once for a gated call', async () => {
  const ctx = await setupTest();

  const gate = { calls: 0 };

  const respond = makeHostResponder({
    context: ctx.context,
    readMemory: () => null,
    readBackups: () => null,
    decide: buildAllowingDecisionPoint(),
    runInForceSeed: () => Promise.resolve(),
    readDefinitions: () => null,
    readPlaces: () => null,
    readInForce: () => null,
    wakeExports: () => {},
    runReset: mock(),
    runConversationReset: mock(),
    gate: {
      runCall: (call) => {
        gate.calls += 1;

        return call();
      },
    },
  });

  await buildHostTestClient(respond).sessions.list();

  expect(gate.calls).toBe(1);
});

test('#createHostRouter gives no procedure the same middleware twice', async () => {
  const ctx = await setupTest();

  const router = createHostRouter({
    context: ctx.context,
    readMemory: () => null,
    readBackups: () => null,
    decide: buildAllowingDecisionPoint(),
    runInForceSeed: () => Promise.resolve(),
    readDefinitions: () => null,
    readPlaces: () => null,
    readInForce: () => null,
    wakeExports: () => {},
    runReset: mock(),
    runConversationReset: mock(),
    gate: { runCall: (call) => call() },
  });

  expect(collectRepeatedMiddleware(router)).toStrictEqual([]);
});

test('#makeHostResponder answers an error with an empty message with the internal error message', async () => {
  const ctx = await setupTest();

  const respond = makeHostResponder({
    context: ctx.context,
    readMemory: () => null,
    readBackups: () => null,
    decide: buildAllowingDecisionPoint(),
    runInForceSeed: () => Promise.resolve(),
    readDefinitions: () => null,
    readPlaces: () => null,
    readInForce: () => null,
    wakeExports: () => {},
    runReset: () => Promise.reject(Object.assign(new Error('the reset failed'), { message: '' })),
    runConversationReset: mock(),
    gate: { runCall: (call) => call() },
  });

  const response = await respond(
    new Request('http://localhost/rpc/reset', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }),
  );

  expect([response.status, await response.json()]).toStrictEqual([
    500,
    { json: { defined: false, code: 'INTERNAL_SERVER_ERROR', message: 'Internal Server Error' } },
  ]);
});

test('#makeHostResponder answers 500 for an oRPC error whose code no contract declares', async () => {
  const ctx = await setupTest();

  const respond = makeHostResponder({
    context: ctx.context,
    readMemory: () => null,
    readBackups: () => null,
    decide: buildAllowingDecisionPoint(),
    runInForceSeed: () => Promise.resolve(),
    readDefinitions: () => null,
    readPlaces: () => null,
    readInForce: () => null,
    wakeExports: () => {},
    runReset: () => Promise.reject(new ORPCError('WILTED')),
    runConversationReset: mock(),
    gate: { runCall: (call) => call() },
  });

  const response = await respond(
    new Request('http://localhost/rpc/reset', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }),
  );

  expect([response.status, await response.json()]).toStrictEqual([
    500,
    { json: { defined: false, code: 'WILTED', message: 'Wilted' } },
  ]);
});

test('#makeHostResponder refuses a GET to a procedure with METHOD_NOT_SUPPORTED and 405', async () => {
  const ctx = await setupTest();

  const respond = makeHostResponder({
    context: ctx.context,
    readMemory: () => null,
    readBackups: () => null,
    decide: buildAllowingDecisionPoint(),
    runInForceSeed: () => Promise.resolve(),
    readDefinitions: () => null,
    readPlaces: () => null,
    readInForce: () => null,
    wakeExports: () => {},
    runReset: () => Promise.reject(new Error('the reset ran')),
    runConversationReset: mock(),
    gate: { runCall: (call) => call() },
  });

  const response = await respond(new Request('http://localhost/rpc/recovery/read'));

  expect([response.status, await response.json()]).toStrictEqual([
    405,
    { json: { defined: false, code: 'METHOD_NOT_SUPPORTED', message: 'Method Not Supported' } },
  ]);
});
