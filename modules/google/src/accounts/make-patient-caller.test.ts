import { expect, test } from 'bun:test';
import { SendRefusedError } from '@heynixie/kernel';
import type { GoogleReply, GoogleRequest } from '../wire/call-google.ts';
import type { CallContext } from './make-account-caller.ts';
import { makePatientCaller } from './make-patient-caller.ts';

// Google ends each request as the test says, one after the other, and then accepts the rest. A wait
// moves the clock on and ends at once.
function setupTest() {
  const time = { nowMs: 0 };

  const abort = new AbortController();

  const ends: (() => GoogleReply)[] = [];
  const sentAtMs: number[] = [];
  const ok: GoogleReply = { kind: 'ok', type: '', bytes: new Uint8Array(), body: null };

  const context: CallContext = {
    read: () => Promise.reject(new Error('no request here reads the store')),
    network: { fetch: () => Promise.reject(new Error('no request here leaves')) },
    signal: abort.signal,
  };

  const callAccount = makePatientCaller(
    () => {
      sentAtMs.push(time.nowMs);

      return Promise.try(ends.shift() ?? (() => ok));
    },
    {
      now: () => time.nowMs,
      sleep: (durationMs) => {
        time.nowMs += durationMs;

        return Promise.resolve();
      },
    },
  );

  const ask = (method: NonNullable<GoogleRequest['method']>) =>
    callAccount(context, 'account-1', {
      url: 'https://www.googleapis.com/drive/v3/files',
      method,
    });

  return { abort, ask, ends, sentAtMs };
}

test('it reads again a second later, and then two seconds later', async () => {
  const ctx = setupTest();

  ctx.ends.push(
    () => ({ kind: 'server-error', status: 503 }),
    () => ({ kind: 'server-error', status: 503 }),
  );

  const reply = await ctx.ask('GET');

  expect(reply.kind).toBe('ok');
  expect(ctx.sentAtMs).toStrictEqual([0, 1000, 3000]);
});

test('it gives what Google said last once three tries failed', async () => {
  const ctx = setupTest();

  ctx.ends.push(
    () => ({ kind: 'server-error', status: 500 }),
    () => ({ kind: 'server-error', status: 502 }),
    () => ({ kind: 'server-error', status: 503 }),
  );

  const reply = await ctx.ask('GET');

  expect(reply).toStrictEqual({ kind: 'server-error', status: 503 });
  expect(ctx.sentAtMs).toHaveLength(3);
});

test('it reads again after a connection that broke', async () => {
  const ctx = setupTest();

  ctx.ends.push(() => {
    throw new Error('the socket closed');
  });

  const reply = await ctx.ask('GET');

  expect(reply.kind).toBe('ok');
});

test.each(['POST', 'PATCH', 'DELETE'] as const)('it never repeats a %s', async (method) => {
  const ctx = setupTest();

  ctx.ends.push(() => ({ kind: 'server-error', status: 503 }));

  const reply = await ctx.ask(method);

  expect(reply.kind).toBe('server-error');
  expect(ctx.sentAtMs).toHaveLength(1);
});

test('it asks once when a repeat can not help', async () => {
  const ctx = setupTest();

  ctx.ends.push(() => {
    throw new SendRefusedError('This Google account is turned off in nixie.', {
      changed: 'nothing',
    });
  });

  await expect(ctx.ask('GET')).rejects.toThrow('turned off');

  expect(ctx.sentAtMs).toHaveLength(1);
});

test('it asks no more once the attempt was cut off', async () => {
  const ctx = setupTest();

  ctx.ends.push(() => {
    ctx.abort.abort();
    throw new Error('the request was aborted');
  });

  await expect(ctx.ask('GET')).rejects.toThrow('aborted');

  expect(ctx.sentAtMs).toHaveLength(1);
});
