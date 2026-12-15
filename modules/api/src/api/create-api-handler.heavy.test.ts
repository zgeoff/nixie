// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { expect, onTestFinished, test } from 'bun:test';
import { buildRPCLink, readErrorStatus } from '@heynixie/contract';
import { ORPCError, createORPCClient } from '@orpc/client';
import type { RouterClient } from '@orpc/server';
import { eventIterator, os } from '@orpc/server';
import { waitFor } from '@zgeoff/testing';
import { z } from 'zod';
import type { APIRequestContext } from '../types';
import { createAPIHandler } from './create-api-handler';

function setupTest() {
  const base = os.$context<APIRequestContext>();
  const notReady = { NOT_READY: { message: 'The bed is not dug yet' } };
  const drip = { stopped: false };

  const router = {
    water: base
      .input(z.object({ bed: z.string() }))
      .output(z.object({ bed: z.string(), wateredAt: z.date() }))
      .handler((options) => ({
        bed: options.input.bed,
        wateredAt: new Date('2026-03-04T05:06:07.000Z'),
      })),

    dig: base.errors(notReady).handler((options) => {
      throw options.errors.NOT_READY();
    }),

    fail: base.input(z.object({ code: z.string() })).handler((options) => {
      throw new ORPCError(options.input.code);
    }),

    crash: base.handler(() => {
      throw Object.assign(new Error('no such file or directory, open seeds.txt'), {
        code: 'ENOENT',
      });
    }),

    count: base.output(eventIterator(z.number())).handler(async function* count() {
      yield await Promise.resolve(1);
      yield 2;
    }),

    wilt: base
      .errors(notReady)
      .output(eventIterator(z.number()))
      .handler(async function* wilt(options) {
        yield await Promise.resolve(1);
        throw options.errors.NOT_READY();
      }),

    drip: base.output(eventIterator(z.number())).handler(async function* run(options) {
      try {
        yield 1;

        await new Promise((resolve) => {
          options.signal?.addEventListener('abort', resolve, { once: true });
        });
      } finally {
        drip.stopped = true;
      }
    }),
  };

  const handler = createAPIHandler(router);

  const server = Bun.serve({
    port: 0,
    idleTimeout: 0,
    fetch: async (request) => {
      const result = await handler.handle(request, {
        context: { sessionToken: undefined, tokenSource: 'none' },
        prefix: '/rpc',
      });

      return result.matched ? result.response : new Response('not found', { status: 404 });
    },
  });

  onTestFinished(() => server.stop(true));

  const client = createORPCClient<RouterClient<typeof router>>(
    buildRPCLink({ fetch: (input, init) => fetch(input, init), baseURL: server.url.origin }),
  );

  const postCall = (path: string, input: unknown): Promise<Response> =>
    fetch(new URL(path, server.url), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ json: input }),
    });

  return { client, drip, postCall, origin: server.url.origin };
}

test('it answers a call with its output, a date included', async () => {
  const ctx = setupTest();

  const watered = await ctx.client.water({ bed: 'north' });

  expect(watered).toStrictEqual({ bed: 'north', wateredAt: new Date('2026-03-04T05:06:07.000Z') });
});

test('it answers a declared error with its code, its message and its status', async () => {
  const ctx = setupTest();

  const outcome = await ctx.client.dig().catch((error: unknown) => error);

  expect(outcome).toBeInstanceOf(ORPCError);

  expect(outcome).toMatchObject({
    code: 'NOT_READY',
    defined: true,
    message: 'The bed is not dug yet',
  });

  expect(readErrorStatus(outcome)).toBe(409);
});

test.each([
  ['BAD_REQUEST', 400],
  ['CONSENT_REFUSED', 400],
  ['ENROLMENT_CODE_INVALID', 400],
  ['EXPORT_PATH_UNWRITABLE', 400],
  ['INVALID', 400],
  ['INVALID_CURSOR', 400],
  ['INVALID_ORIGIN', 400],
  ['INVALID_PLACE', 400],
  ['ISSUER_MISMATCH', 400],
  ['LABEL_INVALID', 400],
  ['ORIGIN_UNSUPPORTED', 400],
  ['PIN_EDIT', 400],
  ['PRF_MISMATCH', 400],
  ['PROMPT_CHECK', 400],
  ['REGISTRATION_FAILED', 400],
  ['RETIREMENT_EDIT', 400],
  ['REVISION_TARGET', 400],
  ['SIGN_IN_REFUSED', 400],
  ['SKILL_CHECK', 400],
  ['TEXT_TOO_LONG', 400],
  ['UNAUTHORIZED', 401],
  ['BROWSER_ACT', 403],
  ['CODE_INVALID', 403],
  ['CODE_REQUIRED', 403],
  ['EXPORT_DENIED', 403],
  ['FORBIDDEN', 403],
  ['KEY_MISMATCH', 403],
  ['NOT_ALLOWED', 403],
  ['NOT_CARRYING_SESSION', 403],
  ['NO_COPY', 403],
  ['NO_PASSKEY', 403],
  ['PASSKEY_FAILED', 403],
  ['PASSKEY_REQUIRED', 403],
  ['REFUSED', 403],
  ['ACCOUNT_NOT_FOUND', 404],
  ['CALL_NOT_FOUND', 404],
  ['CLIENT_NOT_FOUND', 404],
  ['CONNECTION_NOT_FOUND', 404],
  ['CONSENT_NOT_FOUND', 404],
  ['FILE_NOT_FOUND', 404],
  ['IMAGE_NOT_FOUND', 404],
  ['MEMORY_ITEM_NOT_FOUND', 404],
  ['MODEL_KEY_UNKNOWN', 404],
  ['MOMENT_NOT_FOUND', 404],
  ['NOT_DECLARED', 404],
  ['NOT_FOUND', 404],
  ['NOT_SHOWN', 404],
  ['PASSKEY_NOT_FOUND', 404],
  ['RECORD_NOT_FOUND', 404],
  ['REFLECTION_NOT_FOUND', 404],
  ['SERVER_NOT_FOUND', 404],
  ['SESSION_NOT_FOUND', 404],
  ['SIGN_IN_NOT_FOUND', 404],
  ['TASK_NOT_FOUND', 404],
  ['THREAD_NOT_FOUND', 404],
  ['TOOL_NOT_FOUND', 404],
  ['UNKNOWN_PURCHASE', 404],
  ['UNKNOWN_GROUP', 404],
  ['UNKNOWN_IMAGE', 404],
  ['UNKNOWN_NOTE', 404],
  ['ACCOUNT_FORGOTTEN', 409],
  ['ACCOUNT_MISMATCH', 409],
  ['ACTION_NOT_FINISHED', 409],
  ['ALREADY_LINKED', 409],
  ['ALREADY_LOCKED', 409],
  ['BACKUPS_OFF', 409],
  ['BACKUP_SET_WAITING', 409],
  ['BUDGETS_NOT_CONFIGURED', 409],
  ['BUSY_TOO_LONG', 409],
  ['CALL_BUDGET_REACHED', 409],
  ['CALL_CONNECTED', 409],
  ['CALL_RUNNING', 409],
  ['CLIENT_ACTION_ID_REUSED', 409],
  ['CLIENT_EXISTS', 409],
  ['CLIENT_IN_USE', 409],
  ['CLIENT_MISSING', 409],
  ['CLOSED', 409],
  ['CONFLICT', 409],
  ['CONVERSATION_NEVER_CLOSES', 409],
  ['DEFINITION_TASK_NEVER_CLOSES', 409],
  ['EXPORT_PATH_EXISTS', 409],
  ['FEATURE_OFF', 409],
  ['FORGET_IN_PROGRESS', 409],
  ['GROUP_EXISTS', 409],
  ['GROUP_IS_DEFAULT', 409],
  ['GROUP_NOT_EMPTY', 409],
  ['HELD_ELSEWHERE', 409],
  ['KEY_REFUSED', 409],
  ['LAST_COPY', 409],
  ['LIMIT_NOT_RAISED', 409],
  ['LOCK_KEY_EXISTS', 409],
  ['NOTHING_TO_RETRY', 409],
  ['NOT_ACTIVE', 409],
  ['NOT_A_DEVICE', 409],
  ['NOT_CONFIGURED', 409],
  ['NOT_IN_FORCE', 409],
  ['NOT_LINKED', 409],
  ['NOT_LOCKED', 409],
  ['NOT_PRIVATE', 409],
  ['NOT_READY', 409],
  ['NOT_TAKEN_OVER', 409],
  ['NOT_UNCONFIRMED', 409],
  ['NO_LOCK_KEY', 409],
  ['NO_PRF', 409],
  ['ONE_SHOT_OVER_REPO', 409],
  ['ONE_SHOT_PAST', 409],
  ['ORIGIN_CHANGED', 409],
  ['PASSKEY_NEEDED', 409],
  ['PINNED_CORE_FULL', 409],
  ['PROPOSAL_CLOSED', 409],
  ['PROPOSAL_HASH', 409],
  ['REPLACED', 409],
  ['REPO_MOVED', 409],
  ['RESTORE_PAUSED', 409],
  ['RUNNER_LACKS_CONTROL', 409],
  ['SELF_NOTE_REFUSED', 409],
  ['SERVER_NOT_ADDED', 409],
  ['SPEND_STOP_STANDS', 409],
  ['STALE', 409],
  ['STALE_BASE', 409],
  ['STALE_VERSION', 409],
  ['TASK_HAS_NO_MARK', 409],
  ['TASK_NOT_AT_LIMIT', 409],
  ['TASK_STATE_REFUSED', 409],
  ['TOO_MANY_PASSKEYS', 409],
  ['VERSION_REMOVED', 409],
  ['VOICE_OFF', 409],
  ['VOICE_PRICE_MISSING', 409],
  ['WALLET_OFF', 409],
  ['WRONG_KIND', 409],
  ['WRONG_STATE', 409],
  ['FILE_FORGOTTEN', 410],
  ['IMAGE_FORGOTTEN', 410],
  ['REMOVED', 410],
  ['AUDIO_REFUSED', 422],
  ['BAD_SPAN', 422],
  ['IMAGE_REFUSED', 422],
  ['INTERNAL_SERVER_ERROR', 500],
  ['DISCOVERY_FAILED', 502],
  ['NO_REFRESH_TOKEN', 502],
  ['TOKEN_EXCHANGE_FAILED', 502],
  ['VOICE_CREDENTIAL_REFUSED', 502],
  ['BACKUPS_NOT_STARTED', 503],
  ['COMPUTER_UNAVAILABLE', 503],
  ['CONNECTIONS_NOT_STARTED', 503],
  ['DEFINITIONS_NOT_STARTED', 503],
  ['ERASURE_NOT_STARTED', 503],
  ['MCP_NOT_STARTED', 503],
  ['MEMORY_NOT_STARTED', 503],
  ['NOTEBOOK_NOT_STARTED', 503],
  ['NOT_STARTED', 503],
  ['OPEN_NOT_RECORDED', 503],
  ['PLACES_NOT_STARTED', 503],
  ['SERVICE_UNAVAILABLE', 503],
  ['SPEECH_UNAVAILABLE', 503],
])('it answers the code %s with %d', async (code, status) => {
  const ctx = setupTest();

  const response = await ctx.postCall('/rpc/fail', { code });

  expect([response.status, await response.json()]).toStrictEqual([
    status,
    { json: { defined: false, code, message: expect.any(String) } },
  ]);
});

test('it answers 500 for a code that no contract declares, and keeps the code', async () => {
  const ctx = setupTest();

  const response = await ctx.postCall('/rpc/fail', { code: 'WILTED' });

  expect([response.status, await response.json()]).toStrictEqual([
    500,
    { json: { defined: false, code: 'WILTED', message: 'Wilted' } },
  ]);
});

test('it refuses a GET to a procedure with METHOD_NOT_SUPPORTED and 405, and runs no procedure', async () => {
  const ctx = setupTest();

  const response = await fetch(new URL('/rpc/fail', ctx.origin));

  expect([response.status, await response.json()]).toStrictEqual([
    405,
    { json: { defined: false, code: 'METHOD_NOT_SUPPORTED', message: 'Method Not Supported' } },
  ]);
});

test('it answers an error that carries a code of its own as an internal error with 500', async () => {
  const ctx = setupTest();

  const response = await ctx.postCall('/rpc/crash', undefined);

  expect([response.status, await response.json()]).toStrictEqual([
    500,
    { json: { defined: false, code: 'INTERNAL_SERVER_ERROR', message: 'Internal Server Error' } },
  ]);
});

test('it ends the stream of a client when the procedure ends it', async () => {
  const ctx = setupTest();

  const stream = await ctx.client.count();
  const counted = await Array.fromAsync(stream);

  expect(counted).toStrictEqual([1, 2]);
});

test('it sends an error from the middle of a stream after the events before it', async () => {
  const ctx = setupTest();

  const stream = await ctx.client.wilt();
  const first = await stream.next();
  const outcome = await stream.next().catch((error: unknown) => error);

  expect(first).toStrictEqual({ done: false, value: 1 });
  expect(outcome).toBeInstanceOf(ORPCError);
  expect(outcome).toMatchObject({ code: 'NOT_READY', message: 'The bed is not dug yet' });
  expect(readErrorStatus(outcome)).toBe(409);
});

test('it stops the stream of a procedure when its client aborts', async () => {
  const ctx = setupTest();

  const abort = new AbortController();

  const stream = await ctx.client.drip(undefined, { signal: abort.signal });

  await stream.next();

  abort.abort();

  await waitFor(() => {
    expect(ctx.drip.stopped).toBeTrue();
  });
});
